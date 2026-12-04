/**
 * TreasuryAdapter — payment adapter boundary between the dashboard UI and the
 * onchain contract. Swap ADAPTER_MODE to switch between environments without
 * touching any view or hook.
 *
 *  'live' — reads come from the deployed ArcPilotTreasury contract via wagmi.
 *  'dev'  — reads come from the static DEV_FIXTURE below, clearly labelled as
 *           development data in the UI. Never used in production builds.
 *
 * Set VITE_TREASURY_ADAPTER=dev in .env to activate the dev adapter.
 */

import { ARC_NETWORK } from './network'

export type AdapterMode = 'live' | 'dev'

/** String representation of uint256 max — used to detect "uncapped" daily limit */
export const UINT256_MAX_STR = (2n ** 256n - 1n).toString()

// Fixture data is never allowed on mainnet, whatever the env says.
export const ADAPTER_MODE: AdapterMode =
  !ARC_NETWORK.isMainnet &&
  (import.meta.env.VITE_TREASURY_ADAPTER as AdapterMode | undefined) === 'dev'
    ? 'dev'
    : 'live'

/** Shape returned by useTreasuryData — all monetary values are bigints in
 *  USDC base units (6 decimals).  Never mix with native-token units. */
export interface TreasurySnapshot {
  /** usdc.balanceOf(treasury) — authoritative, read from chain */
  totalBalance: bigint
  /** sum of active obligation amounts */
  obligations: bigint
  /** totalBalance * reserveBps / 10000 */
  reserve: bigint
  /** max(0, totalBalance - obligations - reserve) */
  spendable: bigint
  /** reserveBps config value (0–10000) */
  reserveBps: number
  /** maxTxAmount (0 = no cap) */
  maxTxAmount: bigint
  /** globalDailyLimit (0 = no cap) */
  globalDailyLimit: bigint
  /** amount already spent in current 24 h window */
  globalSpentToday: bigint
  /** dailyRemainingGlobal() — (uint256.max when uncapped) */
  dailyRemaining: bigint
  /** total payment count (all-time) */
  paymentCount: bigint
  /** active payee count */
  payeeCount: bigint
  /** whether the contract is paused */
  paused: boolean
}

/**
 * Development fixture — used only when ADAPTER_MODE === 'dev'.
 * All values are clearly labelled DEV in the UI; none are presented as live.
 */
export const DEV_FIXTURE: TreasurySnapshot = {
  totalBalance:     10_000_000_000n, // 10,000 USDC
  obligations:       3_000_000_000n, //  3,000 USDC
  reserve:           1_000_000_000n, //  1,000 USDC (10%)
  spendable:         6_000_000_000n, //  6,000 USDC
  reserveBps:        1000,
  maxTxAmount:      10_000_000_000n, // 10,000 USDC
  globalDailyLimit: 50_000_000_000n, // 50,000 USDC
  globalSpentToday:  1_250_000_000n, //  1,250 USDC
  dailyRemaining:   48_750_000_000n, // 48,750 USDC
  paymentCount:               14n,
  payeeCount:                  3n,
  paused:                  false,
}
