import { resolveArcNetwork } from '../../shared/network'

/**
 * The Arc network this build targets, chosen by VITE_ARC_NETWORK
 * ("testnet" default, or "mainnet").
 */
export const ARC_NETWORK = resolveArcNetwork(import.meta.env.VITE_ARC_NETWORK)
export const ARC_CHAIN_ID = ARC_NETWORK.chainId

export function explorerTxUrl(hash: string): string {
  return `${ARC_NETWORK.explorerUrl}/tx/${hash}`
}

export function explorerAddressUrl(address: string): string {
  return `${ARC_NETWORK.explorerUrl}/address/${address}`
}

/**
 * The contract address explicitly configured for this build, if any.  Used to
 * cross-check server-supplied payment receipts.  Undefined when unset.
 */
export const CONFIGURED_CONTRACT: string | undefined =
  import.meta.env.VITE_ARCPILOT_CONTRACT || undefined
