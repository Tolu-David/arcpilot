import { createConfig, http } from 'wagmi'
import { mainnet } from 'wagmi/chains'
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
const TESTNET_FALLBACK = '0xc6e83868695525aa7f42032504491b82d7b841d0' // arc-studio-allow-onchain-literal
export const ARCPILOT_ADDRESS = (
  import.meta.env.VITE_ARCPILOT_CONTRACT ??
  (ARC_NETWORK.isMainnet ? undefined : TESTNET_FALLBACK)
) as `0x${string}`

// The selected network is listed first so wallets default to it.
const chains = ARC_NETWORK.isMainnet
  ? ([arc, arcTestnet, mainnet] as const)
  : ([arcTestnet, arc, mainnet] as const)

export const config = createConfig(
  getDefaultConfig({
    chains,
    transports: {
      [arc.id]: http(ARC_NETWORKS.mainnet.rpcUrl),
      [arcTestnet.id]: http(ARC_NETWORKS.testnet.rpcUrl),
      [mainnet.id]: http(),
    },
    walletConnectProjectId: import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ?? '',
    appName: 'ArcPilot',
    appDescription: 'Onchain USDC treasury management with deterministic spending policies',
    appUrl: 'https://arcpilot.app',
  }),
)
