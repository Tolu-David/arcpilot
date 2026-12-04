import { isAddress } from 'viem'
import { parseUSDC } from './utils'

export const MAX_LABEL_LENGTH = 32

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'

export interface PayeeInput {
  address: string
  label: string
  /** Daily limit in USDC, a decimal string such as "10" or "2.5". */
  dailyLimit: string
  /** True when the payee should have no per-payee daily limit (contract value 0). */
  noLimit: boolean
}

export type PayeeValidation =
  | { ok: true; payee: `0x${string}`; label: string; dailyLimit: bigint }
  | { ok: false; error: string }

/**
 * Validate the "allowlist a payee" form before anything is sent to a wallet.
 * Pure function: the contract still enforces every rule onchain, this only
 * stops obvious mistakes (wrong address, empty label, a limit typed as 0).
 */
export function validatePayeeInput(input: PayeeInput): PayeeValidation {
  const address = input.address.trim()
  if (!address) return { ok: false, error: 'Enter the payee wallet address.' }
  if (!isAddress(address)) {
    return { ok: false, error: 'That is not a valid address. Check every character, including capitals.' }
  }
  if (address.toLowerCase() === ZERO_ADDRESS) {
    return { ok: false, error: 'The zero address cannot be a payee.' }
  }

  const label = input.label.trim()
  if (!label) return { ok: false, error: 'Enter a label for this payee.' }
  if (label.length > MAX_LABEL_LENGTH) {
    return { ok: false, error: `Keep the label to ${MAX_LABEL_LENGTH} characters or fewer.` }
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(label)) {
    return { ok: false, error: 'The label contains characters that are not allowed.' }
  }

  let dailyLimit = 0n
  if (!input.noLimit) {
    const raw = input.dailyLimit.trim()
    if (!raw) return { ok: false, error: 'Enter a daily limit in USDC, or choose "No daily limit".' }
    if (!/^\d{1,12}(\.\d{1,6})?$/.test(raw)) {
      return { ok: false, error: 'The daily limit must be a number in USDC with up to 6 decimals.' }
    }
    dailyLimit = parseUSDC(raw)
    if (dailyLimit === 0n) {
      return { ok: false, error: 'A limit of 0 would mean no limit. Choose "No daily limit" if you want that.' }
    }
  }

  return { ok: true, payee: address as `0x${string}`, label, dailyLimit }
}
