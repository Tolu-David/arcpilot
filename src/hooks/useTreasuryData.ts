/**
 * useTreasuryData — single hook for all treasury contract reads.
 *
 * Handles:
 *  - chain ID guard (only reads from the configured Arc network)
 *  - disconnected wallet state
 *  - loading / error / stale states
 *  - dev adapter bypass when ADAPTER_MODE === 'dev'
 *  - bigint-safe arithmetic (no floating-point balance math)
 */

import { useAccount, useBytecode, useChainId, useReadContracts } from 'wagmi'
import { ARCPILOT_ABI } from '@/lib/abi'
import { ARC_CHAIN_ID, ARC_NETWORK } from '@/lib/network'
import {
  ADAPTER_MODE,
  DEV_FIXTURE,
  type TreasurySnapshot,
} from '@/lib/treasury-adapter'

export type TreasuryStatus =
  | 'dev'           // dev adapter active — data is a fixture, not live
  | 'disconnected'  // wallet not connected
  | 'wrong-network' // connected but not on the configured Arc network
  | 'no-contract'   // no contract address provided
  | 'loading'       // initial fetch in flight
  | 'error'         // RPC error or all reads failed
  | 'success'       // data is fresh from chain

export interface TreasuryDataResult {
  status: TreasuryStatus
  data: TreasurySnapshot | null
  /** ISO timestamp of last successful fetch; null when loading/error */
  lastUpdated: string | null
  /** raw error message when status === 'error' */
  errorMessage: string | null
  refetch: () => void
}

const UINT256_MAX = 2n ** 256n - 1n

/** The real reason from the first failed read, e.g. "HTTP request failed. Failed to fetch". */
function firstFailureReason(data: ReadonlyArray<{ status: string; error?: unknown }> | undefined): string | undefined {
  const failed = data?.find((r) => r.status === 'failure')
  const err = failed?.error as { shortMessage?: string; details?: string; message?: string } | undefined
  if (!err) return undefined
  const text = [err.shortMessage ?? err.message, err.details].filter(Boolean).join(' - ')
  return text ? text.slice(0, 300) : undefined
}

/**
 * Turns a failed read into a message that says what is actually wrong.
 * "No contract at this address" is by far the most common cause on a hosted
 * deployment (wrong or stale VITE_ARCPILOT_CONTRACT, or wrong network), and
 * the raw RPC wording hides it.
 */
export function describeReadFailure(args: {
  contractAddress: string
  networkName: string
  bytecode: string | undefined | null
  /** True only when the eth_getCode lookup itself completed successfully. */
  bytecodeFetched: boolean
  /** True when the eth_getCode lookup failed (network error, blocked request). */
  bytecodeFailed?: boolean
  rawMessage?: string | null
}): string {
  const { contractAddress, networkName, bytecode, bytecodeFetched, bytecodeFailed, rawMessage } = args
  if (!bytecodeFetched && (bytecodeFailed || /fetch|network|blocked|timeout|HTTP request failed|ERR_/i.test(rawMessage ?? ''))) {
    return `Your browser could not reach the ${networkName} RPC (${rawMessage ?? 'request failed or was blocked'}). Turn off ad or privacy blockers and VPNs for this site, or try another browser or network.`
  }
  if (bytecodeFetched && (!bytecode || bytecode === '0x')) {
    return `No contract found at ${contractAddress} on ${networkName}. Check VITE_ARCPILOT_CONTRACT and VITE_ARC_NETWORK in your hosting settings, then redeploy.`
  }
  if (bytecodeFetched) {
    return `A contract exists at ${contractAddress} but it did not answer like an ArcPilotTreasury. Check that VITE_ARCPILOT_CONTRACT is the treasury address.`
  }
  return rawMessage ?? 'Failed to read contract. Check RPC connectivity.'
}

export function useTreasuryData(
  contractAddress: `0x${string}` | undefined
): TreasuryDataResult {
  const { isConnected } = useAccount()
  const chainId = useChainId()

  // ── Dev adapter bypass ─────────────────────────────────────────────────────
  const devMode = ADAPTER_MODE === 'dev'

  // Determine if we're on the right chain
  const onCorrectChain = chainId === ARC_CHAIN_ID

  const shouldFetch =
    !devMode && isConnected && onCorrectChain && !!contractAddress

  // ── Batch all reads in one multicall ──────────────────────────────────────
  const base = {
    address: contractAddress as `0x${string}`,
    abi: ARCPILOT_ABI,
    chainId: ARC_CHAIN_ID,
  } as const

  const { data, isLoading, isError, error, dataUpdatedAt, refetch } = useReadContracts({
    contracts: [
      { ...base, functionName: 'totalBalance' },
      { ...base, functionName: 'totalObligations' },
      { ...base, functionName: 'reserveAmount' },
      { ...base, functionName: 'spendableBalance' },
      { ...base, functionName: 'reserveBps' },
      { ...base, functionName: 'maxTxAmount' },
      { ...base, functionName: 'globalDailyLimit' },
      { ...base, functionName: 'globalSpentToday' },
      { ...base, functionName: 'dailyRemainingGlobal' },
      { ...base, functionName: 'paymentCount' },
      { ...base, functionName: 'payeeCount' },
      { ...base, functionName: 'paused' },
    ],
    query: {
      enabled: shouldFetch,
      refetchInterval: 15_000, // poll every 15 s
      staleTime: 10_000,
    },
  })

  // Used only to explain a failed read (one cheap eth_getCode call).
  const { data: bytecode, isSuccess: bytecodeFetched, isError: bytecodeFailed } = useBytecode({
    address: contractAddress as `0x${string}`,
    chainId: ARC_CHAIN_ID,
    query: { enabled: shouldFetch },
  })

  // ── Dev adapter ────────────────────────────────────────────────────────────
  if (devMode) {
    return {
      status: 'dev',
      data: DEV_FIXTURE,
      lastUpdated: new Date().toISOString(),
      errorMessage: null,
      refetch: () => {},
    }
  }

  // ── Guard states ──────────────────────────────────────────────────────────
  if (!isConnected) {
    return noData('disconnected', refetch)
  }
  if (!onCorrectChain) {
    return noData('wrong-network', refetch)
  }
  if (!contractAddress) {
    return noData('no-contract', refetch)
  }
  if (isLoading) {
    return noData('loading', refetch)
  }

  // ── Error: all results failed ─────────────────────────────────────────────
  const anySuccess = data?.some((r) => r.status === 'success')
  if (isError || !data || !anySuccess) {
    return {
      status: 'error',
      data: null,
      lastUpdated: null,
      errorMessage: describeReadFailure({
        contractAddress: contractAddress,
        networkName: ARC_NETWORK.name,
        bytecode,
        bytecodeFetched,
        bytecodeFailed,
        rawMessage: (error as Error | null)?.message ?? firstFailureReason(data),
      }),
      refetch,
    }
  }

  // ── Extract results — treat individual failures as 0/false ───────────────
  function bigResult(i: number): bigint {
    const r = data![i]
    return r.status === 'success' ? (r.result as bigint) : 0n
  }
  function numResult(i: number): number {
    const r = data![i]
    return r.status === 'success' ? Number(r.result as number) : 0
  }
  function boolResult(i: number): boolean {
    const r = data![i]
    return r.status === 'success' ? (r.result as boolean) : false
  }

  const totalBalance     = bigResult(0)
  const obligations      = bigResult(1)
  const reserve          = bigResult(2)
  const spendable        = bigResult(3)
  const reserveBps       = numResult(4)
  const maxTxAmount      = bigResult(5)
  const globalDailyLimit = bigResult(6)
  const globalSpentToday = bigResult(7)
  // dailyRemainingGlobal can return uint256.max when uncapped — cap the display
  const rawRemaining     = bigResult(8)
  const dailyRemaining   = rawRemaining === UINT256_MAX ? UINT256_MAX : rawRemaining
  const paymentCount     = bigResult(9)
  const payeeCount       = bigResult(10)
  const paused           = boolResult(11)

  const snapshot: TreasurySnapshot = {
    totalBalance,
    obligations,
    reserve,
    spendable,
    reserveBps,
    maxTxAmount,
    globalDailyLimit,
    globalSpentToday,
    dailyRemaining,
    paymentCount,
    payeeCount,
    paused,
  }

  return {
    status: 'success',
    data: snapshot,
    lastUpdated: dataUpdatedAt ? new Date(dataUpdatedAt).toISOString() : null,
    errorMessage: null,
    refetch,
  }
}

function noData(
  status: TreasuryStatus,
  refetch: () => void
): TreasuryDataResult {
  return { status, data: null, lastUpdated: null, errorMessage: null, refetch }
}
