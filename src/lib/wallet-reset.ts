/**
 * Clears locally stored wallet-connection state (wagmi, WalletConnect,
 * ConnectKit, Coinbase Wallet SDK) so a stuck or half-finished connection can
 * be started again from scratch. Touches only wallet-library keys; nothing
 * about funds or the wallet itself is affected.
 */
const WALLET_KEY_PREFIXES = [
  'wagmi',
  'wc@2',
  'walletconnect',
  'wcm',
  'w3m',
  '@appkit',
  'connectkit',
  '-walletlink',
  'cbwsdk',
  '-cbwsdk',
  'coinbasewallet',
  'recentconnector',
]

export function isWalletStorageKey(key: string): boolean {
  const k = key.toLowerCase()
  return WALLET_KEY_PREFIXES.some((p) => k.startsWith(p))
}

/** Remove wallet-related keys from the given storages. Returns the removed keys. */
export function clearWalletStorage(
  storages: Storage[] = typeof window === 'undefined' ? [] : [window.localStorage, window.sessionStorage],
): string[] {
  const removed: string[] = []
  for (const store of storages) {
    const keys: string[] = []
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key && isWalletStorageKey(key)) keys.push(key)
    }
    for (const key of keys) {
      store.removeItem(key)
      removed.push(key)
    }
  }
  return removed
}
