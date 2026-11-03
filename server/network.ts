/**
 * server/network.ts
 *
 * Which Arc network the server prepares payments for, selected by the
 * ARC_NETWORK env var ("testnet" default, or "mainnet").  Resolved on each
 * call so a bad value fails loudly rather than silently selecting testnet.
 * The browser keeps its own VITE_ARC_NETWORK; the frontend refuses any
 * payment receipt whose chain or contract differs from its own setting.
 */
import { resolveArcNetwork, type ArcNetworkInfo } from '../shared/network.js'

export function getServerNetwork(): ArcNetworkInfo {
  // ARC_NETWORK wins; otherwise follow the frontend's VITE_ARC_NETWORK so a
  // single deployment setting cannot leave the server on a different chain.
  return resolveArcNetwork(process.env.ARC_NETWORK ?? process.env.VITE_ARC_NETWORK)
}
