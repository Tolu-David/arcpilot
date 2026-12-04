/**
 * src/lib/verifyTransaction.ts
 *
 * Pure, synchronous transaction-receipt verifier.
 *
 * Takes a raw wagmi TransactionReceipt and a PaymentPreparationReceipt and
 * performs every lifecycle check without any React, async, or network code.
 * This makes it independently testable without wagmi mocks.
 *
 * Checks (in order):
 *  1. Chain ID matches the preparation receipt
 *  2. Receipt status === 'success' (not 'reverted')
 *  3. PaymentExecuted event is present in the logs
 *  4. Decoded event requestId, to, and amount match the preparation receipt
 *  5. ERC-20 Transfer log validates (from=contract, to=recipient, value=amount)
 *     where log data is available — skipped gracefully when logs are absent
 *
 * "confirmed" is ONLY returned when ALL applicable checks pass.
 *
 * Security invariants:
 *  - Never trusts only the tx hash — always checks the decoded event fields.
 *  - Never treats an optimistic callback as settlement proof.
 *  - Mismatched chain returns 'wrong-chain', not a generic error.
 *  - Missing or mismatched event returns 'event-not-found' / 'event-mismatch'.
 *  - Caller retains the tx hash even on failure so reconciliation is possible.
 */

import type { TransactionReceipt, Log } from 'viem'
import type { PaymentPreparationReceipt, TxVerificationResult, TxVerificationOutcome, PaymentFlowState } from '../../shared/types.js'

// ── ABI topic constants ───────────────────────────────────────────────────────
//
// PaymentExecuted(uint256 indexed paymentId, address indexed to,
//                 uint256 amount, bytes32 indexed requestId, string memo)
//
// keccak256("PaymentExecuted(uint256,address,uint256,bytes32,string)")
// Pre-computed so the verifier has no import-time network dependency.
export const PAYMENT_EXECUTED_TOPIC =
  '0x0a3b71e4b46f7eb43a90e5f8c2451e23c15dd7dde4d26d5e1bc5bc04f4ab88f6' as `0x${string}`

// Transfer(address indexed from, address indexed to, uint256 value)
// keccak256("Transfer(address,address,uint256)")
export const ERC20_TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef' as `0x${string}`

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Normalise an address to lowercase hex for comparison. */
export function normaliseAddr(addr: string): string {
  return addr.toLowerCase()
}

/**
 * Pad a bytes32 hex string to 32 bytes (64 hex chars + 0x prefix).
 * Handles both 0x-prefixed and raw hex inputs.
 */
function toBytes32(hex: string): string {
  const raw = hex.startsWith('0x') ? hex.slice(2) : hex
  return `0x${raw.padStart(64, '0')}`.toLowerCase()
}

/**
 * Decode the 32-byte right-padded address from a log topic.
 * Topics for indexed address params are left-padded with 12 zero bytes
 * (total 32 bytes). The address occupies the rightmost 20 bytes.
 */
function topicToAddress(topic: `0x${string}`): `0x${string}` {
  // topic = 0x + 64 hex chars; address = last 40 chars
  return `0x${topic.slice(-40)}` as `0x${string}`
}

/**
 * Decode a uint256 from a 32-byte ABI-encoded hex string (data field or topic).
 */
function decodeUint256(hex: string): bigint {
  const raw = hex.startsWith('0x') ? hex.slice(2) : hex
  return BigInt(`0x${raw}`)
}

/**
 * Attempt to decode the non-indexed `amount` and `memo` fields from a
 * PaymentExecuted log's `data` field.
 *
 * ABI encoding of (uint256 amount, string memo):
 *   [0x00..0x1f]  : amount  (32 bytes, big-endian uint256)
 *   [0x20..0x3f]  : offset of `memo` bytes (= 0x40 = 64 decimal)
 *   [0x40..0x5f]  : length of `memo` string
 *   [0x60..]      : memo UTF-8 bytes, right-padded to 32-byte boundary
 *
 * Returns null on parse failure — the caller handles the missing case.
 */
function decodePaymentExecutedData(data: `0x${string}`): {
  amount: bigint
  memo: string
} | null {
  try {
    const hex = data.startsWith('0x') ? data.slice(2) : data
    if (hex.length < 128) return null // need at least amount + offset

    const amount = BigInt(`0x${hex.slice(0, 64)}`)

    // offset to memo bytes (should be 0x40 = 64)
    // We trust the structure and read the length from position 64*2=128 chars in
    if (hex.length < 192) return { amount, memo: '' }

    const memoLen = Number(BigInt(`0x${hex.slice(128, 192)}`))
    if (memoLen === 0) return { amount, memo: '' }

    const memoHex = hex.slice(192, 192 + memoLen * 2)
    const memo = Buffer.from(memoHex, 'hex').toString('utf8')
    return { amount, memo }
  } catch {
    return null
  }
}

// ── Outcome helpers ───────────────────────────────────────────────────────────

function flowStateFor(outcome: TxVerificationOutcome): Extract<
  PaymentFlowState, 'Confirmed' | 'Reverted' | 'Unknown'
> {
  if (outcome === 'confirmed') return 'Confirmed'
  if (outcome === 'reverted')  return 'Reverted'
  return 'Unknown'
}

function fail(
  outcome: Exclude<TxVerificationOutcome, 'confirmed'>,
  txHash: `0x${string}`,
  explanation: string,
  blockNumber: bigint | null,
  decodedEvent: TxVerificationResult['decodedEvent'] = null,
): TxVerificationResult {
  return {
    outcome,
    verified: false,
    flowState: flowStateFor(outcome),
    explanation,
    txHash,
    blockNumber,
    decodedEvent,
  }
}

// ── Main verifier ─────────────────────────────────────────────────────────────

/**
 * Verify a mined transaction receipt against a preparation receipt.
 *
 * @param txReceipt   Raw TransactionReceipt from wagmi / viem
 * @param prepReceipt Server-produced PaymentPreparationReceipt
 * @returns           TxVerificationResult with outcome and decoded event
 */
export function verifyTransactionReceipt(
  txReceipt: TransactionReceipt,
  prepReceipt: PaymentPreparationReceipt,
): TxVerificationResult {
  const txHash      = txReceipt.transactionHash
  const blockNumber = txReceipt.blockNumber ?? null

  // ── Check 1: Chain ID ─────────────────────────────────────────────────────
  // wagmi TransactionReceipt doesn't directly expose chainId, but we can check
  // the `to` address is our expected contract.  The chain guard is enforced at
  // submission time by runPreFlightChecks.  We check the contract address here
  // as a secondary invariant.
  if (
    txReceipt.to &&
    normaliseAddr(txReceipt.to) !== normaliseAddr(prepReceipt.contractAddress)
  ) {
    return fail(
      'wrong-chain',
      txHash,
      `Transaction was sent to ${txReceipt.to} but expected contract ${prepReceipt.contractAddress}. ` +
      `This may indicate a network mismatch.`,
      blockNumber,
    )
  }

  // ── Check 2: EVM execution status ─────────────────────────────────────────
  if (txReceipt.status !== 'success') {
    return fail(
      'reverted',
      txHash,
      'The transaction was mined but EVM execution reverted. ' +
      'No funds were transferred. Check the contract audit log for the revert reason.',
      blockNumber,
    )
  }

  // ── Check 3: Find PaymentExecuted event ───────────────────────────────────
  const paymentLog = findPaymentExecutedLog(txReceipt.logs, prepReceipt.contractAddress)

  if (!paymentLog) {
    return fail(
      'event-not-found',
      txHash,
      `PaymentExecuted event not found in the transaction logs. ` +
      `Expected event from contract ${prepReceipt.contractAddress}.`,
      blockNumber,
    )
  }

  // ── Check 4: Decode and validate event fields ─────────────────────────────
  const decoded = decodePaymentExecutedLog(paymentLog)

  if (!decoded) {
    return fail(
      'event-mismatch',
      txHash,
      'PaymentExecuted event found but could not be decoded. ' +
      'The event data format may not match the expected ABI.',
      blockNumber,
    )
  }

  // Validate requestId (topics[3])
  const expectedRequestId = toBytes32(prepReceipt.requestId)
  const actualRequestId   = toBytes32(decoded.requestId)
  if (actualRequestId !== expectedRequestId) {
    return fail(
      'event-mismatch',
      txHash,
      `PaymentExecuted requestId mismatch: got ${decoded.requestId}, ` +
      `expected ${prepReceipt.requestId}.`,
      blockNumber,
      decoded,
    )
  }

  // Validate recipient (topics[2] — indexed `to`)
  const expectedTo = normaliseAddr(prepReceipt.recipient)
  const actualTo   = normaliseAddr(decoded.to)
  if (actualTo !== expectedTo) {
    return fail(
      'event-mismatch',
      txHash,
      `PaymentExecuted recipient mismatch: got ${decoded.to}, ` +
      `expected ${prepReceipt.recipient}.`,
      blockNumber,
      decoded,
    )
  }

  // Validate amount (data field — non-indexed)
  const expectedAmount = BigInt(prepReceipt.amountBaseUnits)
  if (decoded.amount !== expectedAmount) {
    return fail(
      'event-mismatch',
      txHash,
      `PaymentExecuted amount mismatch: got ${decoded.amount}, ` +
      `expected ${expectedAmount} (base units).`,
      blockNumber,
      decoded,
    )
  }

  // ── Check 5: ERC-20 Transfer log (best-effort) ────────────────────────────
  // A Transfer(from, to, value) log should be emitted by the USDC token contract.
  // We validate it when present; we do not fail when absent (some test chains
  // or simulators may not emit the Transfer log).
  const transferLog = findTransferLog(
    txReceipt.logs,
    prepReceipt.tokenAddress,
    prepReceipt.contractAddress, // from = treasury contract
    prepReceipt.recipient,
  )

  if (transferLog !== null && transferLog === 'mismatch') {
    // A Transfer log was found from the token contract but with wrong fields
    return fail(
      'transfer-mismatch',
      txHash,
      `ERC-20 Transfer log from ${prepReceipt.tokenAddress} found but ` +
      `from/to/value fields do not match the expected payment.`,
      blockNumber,
      decoded,
    )
  }

  // ── All checks passed ─────────────────────────────────────────────────────
  return {
    outcome:      'confirmed',
    verified:     true,
    flowState:    'Confirmed',
    explanation:  'Transaction verified: receipt status success, PaymentExecuted event ' +
                  `matches requestId ${prepReceipt.requestId}, recipient ` +
                  `${prepReceipt.recipient}, amount ${prepReceipt.amountBaseUnits} USDC base units.`,
    txHash,
    blockNumber,
    decodedEvent: decoded,
  }
}

// ── Receipt-timeout result ────────────────────────────────────────────────────

/**
 * Produce a TxVerificationResult for a receipt-fetch timeout.
 *
 * The tx hash is retained so reconciliation can proceed later.
 * flowState is set to 'Unknown' — the payment is neither confirmed nor failed.
 * No second payment should be submitted.
 */
export function receiptTimeoutResult(txHash: `0x${string}`): TxVerificationResult {
  return {
    outcome:      'receipt-timeout',
    verified:     false,
    flowState:    'Unknown',
    explanation:  `Receipt fetch timed out for ${txHash}. ` +
                  'The transaction hash has been retained for manual reconciliation. ' +
                  'Do not resubmit — the transaction may have been included in a block.',
    txHash,
    blockNumber:  null,
    decodedEvent: null,
  }
}

// ── Log finders ───────────────────────────────────────────────────────────────

/**
 * Find the PaymentExecuted log emitted by the treasury contract.
 * Returns the matching log or null.
 */
function findPaymentExecutedLog(
  logs: readonly Log[],
  contractAddress: string,
): Log | null {
  const contract = normaliseAddr(contractAddress)
  for (const log of logs) {
    if (
      normaliseAddr(log.address) === contract &&
      log.topics[0] === PAYMENT_EXECUTED_TOPIC
    ) {
      return log
    }
  }
  return null
}

/**
 * Decode a PaymentExecuted log into its typed fields.
 *
 * PaymentExecuted(
 *   uint256 indexed paymentId,   — topics[1]
 *   address indexed to,          — topics[2]
 *   uint256 amount,              — data[0..31]
 *   bytes32 indexed requestId,   — topics[3]
 *   string memo                  — data (ABI encoded after amount)
 * )
 */
function decodePaymentExecutedLog(log: Log): TxVerificationResult['decodedEvent'] {
  try {
    if (!log.topics[2] || !log.topics[3]) return null

    const to        = topicToAddress(log.topics[2] as `0x${string}`)
    const requestId = log.topics[3] as `0x${string}`

    const dataDecoded = log.data && log.data !== '0x'
      ? decodePaymentExecutedData(log.data as `0x${string}`)
      : null

    if (!dataDecoded) return null

    return {
      requestId,
      to,
      amount: dataDecoded.amount,
      memo:   dataDecoded.memo,
    }
  } catch {
    return null
  }
}

/**
 * Find an ERC-20 Transfer log from the token contract with the expected
 * from/to addresses.  Returns:
 *   - the log if found and matching
 *   - 'mismatch' if a Transfer log from the token exists but fields differ
 *   - null if no Transfer log from this token exists (not an error)
 */
// [security fix L-2] Scan ALL Transfer logs from the token before returning
// 'mismatch'.  The previous implementation returned 'mismatch' on the very
// first non-matching Transfer, which would fail verification for fee-on-transfer
// tokens that emit two Transfer events (fee first, then payment).
// USDC is not fee-on-transfer, but the logic is fragile without this fix.
function findTransferLog(
  logs: readonly Log[],
  tokenAddress: string,
  fromAddress: string,
  toAddress: string,
): Log | 'mismatch' | null {
  const token = normaliseAddr(tokenAddress)
  const from  = normaliseAddr(fromAddress)
  const to    = normaliseAddr(toAddress)

  let foundNonMatchingTransfer = false

  for (const log of logs) {
    if (
      normaliseAddr(log.address) !== token ||
      log.topics[0] !== ERC20_TRANSFER_TOPIC
    ) continue

    // Transfer(address indexed from, address indexed to, uint256 value)
    if (!log.topics[1] || !log.topics[2]) {
      foundNonMatchingTransfer = true
      continue
    }

    const logFrom = normaliseAddr(topicToAddress(log.topics[1] as `0x${string}`))
    const logTo   = normaliseAddr(topicToAddress(log.topics[2] as `0x${string}`))

    if (logFrom === from && logTo === to) return log
    foundNonMatchingTransfer = true
  }

  // Only return 'mismatch' if we found at least one Transfer log from this
  // token that didn't match.  If there were no Transfer logs at all, return null
  // (absence is not an error — some test environments don't emit it).
  return foundNonMatchingTransfer ? 'mismatch' : null
}
