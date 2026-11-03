/**
 * shared/network.ts
 *
 * Single source of truth for which Arc network ArcPilot targets.
 * Pure data and one pure function: no import.meta, no process.env, so the
 * frontend (Vite) and the server (Node/Bun) can both use it.
 *
 * Values are taken from the official Arc docs:
 *   https://docs.arc.io/arc/references/connect-to-arc.md
 *   https://docs.arc.io/arc/references/contract-addresses.md
 *
 * Selecting a network is explicit: VITE_ARC_NETWORK (browser) and
 * ARC_NETWORK (server) must each be "testnet" or "mainnet".  An unset value
 * means testnet.  Any other value throws, so a typo can never silently select
 * the wrong chain.
 */

export type ArcNetworkKey = 'testnet' | 'mainnet'

export interface ArcNetworkInfo {
  key: ArcNetworkKey
  /** Human-readable name used in the UI and in payment receipts. */
  name: string
  chainId: number
  rpcUrl: string
  explorerUrl: string
  /** True only for networks where USDC has real value. */
  isMainnet: boolean
}

export const ARC_NETWORKS: Record<ArcNetworkKey, ArcNetworkInfo> = {
  testnet: {
    key: 'testnet',
    name: 'Arc Testnet',
    chainId: 5042002,
    rpcUrl: 'https://rpc.testnet.arc.io',
    explorerUrl: 'https://explorer.testnet.arc.io',
    isMainnet: false,
  },
  mainnet: {
    key: 'mainnet',
    name: 'Arc Mainnet',
    chainId: 5042,
    rpcUrl: 'https://rpc.mainnet.arc.io',
    explorerUrl: 'https://explorer.arc.io',
    isMainnet: true,
  },
}

/**
 * USDC ERC-20 interface on Arc (6 decimals).  Same predeploy address on
 * mainnet and testnet per the official contract-addresses page.
 */
export const ARC_USDC_ADDRESS = '0x3600000000000000000000000000000000000000' as const

/** Resolve a raw env value to a network.  Throws on unrecognised input. */
export function resolveArcNetwork(raw: string | undefined | null): ArcNetworkInfo {
  const value = (raw ?? '').trim().toLowerCase()
  if (value === '' || value === 'testnet') return ARC_NETWORKS.testnet
  if (value === 'mainnet') return ARC_NETWORKS.mainnet
  throw new Error(
    `Unrecognised Arc network "${raw}". Set it to "testnet" or "mainnet".`,
  )
}
