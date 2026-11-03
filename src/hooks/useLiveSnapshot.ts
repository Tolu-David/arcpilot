/**
 * useLiveSnapshot — supplies the treasury snapshot sent with policy,
 * recommendation, and payment-preparation requests.
 *
 * Live mode: the snapshot is built ONLY from values read from the deployed
 * contract by useTreasuryData, stamped with the time those reads completed.
 * If live state is not available (wallet disconnected, wrong network, loading,
 * RPC error) no snapshot is returned and the caller must not proceed. A
 * fixture is never substituted for live data.
 *
 * Dev mode (VITE_TREASURY_ADAPTER=dev, testnet only): returns a clearly
 * labelled development fixture so the UI can be demoed without a wallet.
 *
 * The server still treats the snapshot as untrusted input (plausibility and
 * staleness checks), and the contract remains the final enforcement boundary.
 */

import { useCallback } from 'react'
import { useTreasuryData, type TreasuryStatus } from '@/hooks/useTreasuryData'
import { ADAPTER_MODE } from '@/lib/treasury-adapter'
import { ARC_NETWORK } from '@/lib/network'
import { ARCPILOT_ADDRESS } from '@/config'
import type { SnapshotPayload } from '@/hooks/useRecommendation'

/** Development fixture. Used only when ADAPTER_MODE === 'dev' (never on mainnet). */
function devFixtureSnapshot(): SnapshotPayload {
  return {
    totalBalance:           '5000000000',  // 5 000 USDC
    activeObligationsTotal: '0',
    reserveAmount:          '500000000',   // 10 % reserve
    spendableBalance:       '4500000000',  // 4 500 USDC spendable
    reserveBps:             1000,
    maxTxAmount:            '10000000000',
    globalDailyLimit:       '50000000000',
    dailyRemainingGlobal:   '50000000000',
    paused:                 false,
    fetchedAt:              Date.now(),
  }
}

export interface UseLiveSnapshotReturn {
  /** Returns a snapshot, or null when live contract state is unavailable. */
  getSnapshot: () => SnapshotPayload | null
  /** Why no snapshot is available; null when one is. */
  unavailableReason: string | null
  status: TreasuryStatus
}

function reasonFor(status: TreasuryStatus): string | null {
  switch (status) {
    case 'disconnected':
      return `Connect your wallet on ${ARC_NETWORK.name} to load live treasury state. Policy checks use live contract values only.`
    case 'wrong-network':
      return `Switch your wallet to ${ARC_NETWORK.name} (chain ID ${ARC_NETWORK.chainId}) to load live treasury state.`
    case 'no-contract':
      return 'No treasury contract is configured for this network.'
    case 'loading':
      return 'Loading live treasury state from the contract. Try again in a moment.'
    case 'error':
      return 'Could not read live treasury state from the contract. Check RPC connectivity and try again.'
    default:
      return null
  }
}

export function useLiveSnapshot(): UseLiveSnapshotReturn {
  const { status, data, lastUpdated } = useTreasuryData(ARCPILOT_ADDRESS)

  const getSnapshot = useCallback((): SnapshotPayload | null => {
    if (ADAPTER_MODE === 'dev') return devFixtureSnapshot()
    if (status !== 'success' || !data || !lastUpdated) return null
    return {
      totalBalance:           data.totalBalance.toString(),
      activeObligationsTotal: data.obligations.toString(),
      reserveAmount:          data.reserve.toString(),
      spendableBalance:       data.spendable.toString(),
      reserveBps:             data.reserveBps,
      maxTxAmount:            data.maxTxAmount.toString(),
      globalDailyLimit:       data.globalDailyLimit.toString(),
      dailyRemainingGlobal:   data.dailyRemaining.toString(),
      paused:                 data.paused,
      // Honest timestamp: when the contract reads completed, not "now".
      fetchedAt:              Date.parse(lastUpdated),
    }
  }, [status, data, lastUpdated])

  const unavailableReason =
    ADAPTER_MODE === 'dev' || status === 'success' ? null : reasonFor(status)

  return { getSnapshot, unavailableReason, status }
}
