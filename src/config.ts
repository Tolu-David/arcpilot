import { createConfig, fallback, http } from 'wagmi'
import { getDefaultConfig } from 'connectkit'
import { arc, arcTestnet } from 'viem/chains'
import { ARC_USDC_ADDRESS, ARC_NETWORKS } from '../shared/network'
import { ARC_NETWORK, ARC_CHAIN_ID } from '@/lib/network'

export { ARC_NETWORK, ARC_CHAIN_ID }

// Chain IDs (official Arc docs: mainnet 5042, testnet 5042002)
export const ARC_TESTNET_CHAIN_ID = ARC_NETWORKS.testnet.chainId
export const ARC_MAINNET_CHAIN_ID = ARC_NETWORKS.mainnet.chainId

// USDC on Arc (ERC-20 view, 6 decimals) — same address on mainnet and testnet
export const USDC_ADDRESS = ARC_USDC_ADDRESS

// Deployed ArcPilot treasury contract for the selected network.
// Set VITE_ARCPILOT_CONTRACT in .env.  The testnet fallback below applies ONLY
// to testnet builds; a mainnet build with no address configured resolves to
// undefined so the UI shows "no contract" rather than pointing at a testnet
// address.
const TESTNET_FALLBACK = '0xcf2c0ca484a6844e6b40940766badd428e66338f' // arc-studio-allow-onchain-literal
export const ARCPILOT_ADDRESS = (
  import.meta.env.VITE_ARCPILOT_CONTRACT ??
  (ARC_NETWORK.isMainnet ? undefined : TESTNET_FALLBACK)
) as `0x${string}`

// The selected network is listed first so wallets default to it. Ethereum
// mainnet is deliberately NOT included: the app never uses it, and listing it
// makes wallet libraries query a public Ethereum RPC from the browser (ENS
// lookups), which is rate limited and often fails with an "RPC error".
const chains = ARC_NETWORK.isMainnet
  ? ([arc, arcTestnet] as const)
  : ([arcTestnet, arc] as const)

// WalletConnect compares the app URL declared here with the real site origin;
// a mismatch makes some wallets warn or refuse the connection.
const APP_URL = typeof window !== 'undefined' ? window.location.origin : 'https://arcpilot.app'

function uniqueUrls(primary: string, others: readonly string[]): string[] {
  return Array.from(new Set([primary, ...others]))
}

// Each Arc network publishes several official RPC endpoints (Arc, Blockdaemon,
// dRPC, QuickNode). Using all of them as fallbacks means one endpoint being
// blocked, rate limited or unreachable from a user's network does not break
// the app. The primary (first) endpoint is the official Arc one.
//
// In the browser the first transport is a same-origin relay (/rpc/testnet or
// /rpc/mainnet, forwarded to the official Arc RPC by the host or the Vite dev
// server). Browser blockers and some networks filter third-party RPC domains
// but do not block the app's own origin.
function arcTransport(relayPath: '/rpc/testnet' | '/rpc/mainnet', urls: readonly string[]) {
  const relay = typeof window !== 'undefined' ? [`${window.location.origin}${relayPath}`] : []
  const transports = [...relay, ...urls].map((url) => http(url, { timeout: 8_000, retryCount: 1 }))
  return transports.length > 1 ? fallback(transports) : transports[0]
}

export const config = createConfig(
  getDefaultConfig({
    chains,
    transports: {
      [arc.id]: arcTransport('/rpc/mainnet', uniqueUrls(ARC_NETWORKS.mainnet.rpcUrl, arc.rpcUrls.default.http)),
      [arcTestnet.id]: arcTransport('/rpc/testnet', uniqueUrls(ARC_NETWORKS.testnet.rpcUrl, arcTestnet.rpcUrls.default.http)),
    },
    walletConnectProjectId: import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ?? '',
    appName: 'ArcPilot',
    appDescription: 'Onchain USDC treasury management with deterministic spending policies',
    appUrl: APP_URL,
  }),
)
