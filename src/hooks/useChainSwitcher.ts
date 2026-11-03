import { useState } from 'react'
import { useSwitchChain } from 'wagmi'
import { ARC_CHAIN_ID } from '@/lib/network'

export function useChainSwitcher() {
  const { switchChainAsync } = useSwitchChain()
  const [isSwitching, setIsSwitching] = useState(false)

  /** Switch the wallet to the Arc network this build targets. */
  async function switchToArcNetwork() {
    try {
      setIsSwitching(true)
      await switchChainAsync({ chainId: ARC_CHAIN_ID })
    } catch {
      // User rejected or unsupported — silently ignore
    } finally {
      setIsSwitching(false)
    }
  }

  return { switchToArcNetwork, isSwitching }
}
