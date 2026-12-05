import { describe, it, expect } from 'vitest'
import { clearWalletStorage, isWalletStorageKey } from '@/lib/wallet-reset'

function fakeStorage(entries: Record<string, string>): Storage {
  const data = new Map(Object.entries(entries))
  return {
    get length() { return data.size },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v) },
    removeItem: (k: string) => { data.delete(k) },
    clear: () => data.clear(),
  } as Storage
}

describe('wallet-reset', () => {
  it('recognises wallet library keys, case-insensitively', () => {
    for (const k of ['wagmi.store', 'wagmi.recentConnectorId', 'wc@2:client:0.3//session', 'WCM_VERSION', 'walletconnect', '-walletlink:https://www.walletlink.org:version', 'connectkit.recentWallet']) {
      expect(isWalletStorageKey(k), k).toBe(true)
    }
  })

  it('does not match unrelated keys', () => {
    for (const k of ['theme', 'arcpilot.settings', 'sidebar-collapsed', 'language']) {
      expect(isWalletStorageKey(k), k).toBe(false)
    }
  })

  it('removes only wallet keys from every storage and reports them', () => {
    const local = fakeStorage({ 'wagmi.store': '{}', theme: 'dark', 'wc@2:core:0.3//keychain': 'x' })
    const session = fakeStorage({ 'WCM_VERSION': '1', other: 'keep' })
    const removed = clearWalletStorage([local, session])
    expect(removed.sort()).toEqual(['WCM_VERSION', 'wagmi.store', 'wc@2:core:0.3//keychain'].sort())
    expect(local.getItem('theme')).toBe('dark')
    expect(local.getItem('wagmi.store')).toBeNull()
    expect(session.getItem('other')).toBe('keep')
  })

  it('is safe when nothing is stored', () => {
    expect(clearWalletStorage([fakeStorage({})])).toEqual([])
  })
})
