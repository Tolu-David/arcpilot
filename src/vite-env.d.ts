/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string
  /** "testnet" (default) or "mainnet" */
  readonly VITE_ARC_NETWORK?: string
  readonly VITE_ARCPILOT_CONTRACT?: string
  /** "dev" enables fixture data on testnet only; ignored on mainnet */
  readonly VITE_TREASURY_ADAPTER?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
