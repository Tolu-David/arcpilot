/**
 * network-guards.test.tsx
 *
 * Frontend guards for the configured Arc network:
 *  - a payment receipt for another chain or contract is blocked before the wallet
 *  - policy snapshots come only from live contract reads, never a fixture
 *  - explorer links follow the configured network
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { PaymentPreparationReceipt } from '../../shared/types'

const useTreasuryData = vi.fn()
vi.mock('@/hooks/useTreasuryData', () => ({
  useTreasuryData: (...args: unknown[]) => useTreasuryData(...args),
}))

import { runPreFlightChecks } from '@/hooks/usePaymentExecution'
import { useLiveSnapshot } from '@/hooks/useLiveSnapshot'
import { ARC_NETWORK, explorerTxUrl, explorerAddressUrl } from '@/lib/network'

const OWNER = '0x0000000000000000000000000000000000000abc' as const
const CONTRACT = '0x000000000000000000000000000000000000c0de'

function receipt(over: Partial<PaymentPreparationReceipt> = {}): PaymentPreparationReceipt {
  return {
    prepId: 'p1',
    idempotencyKey: 'k',
    requestId: `0x${'ab'.repeat(32)}`,
    cached: false,
    serviceId: 'data-scraper',
    recipient: '0x0000000000000000000000000000000000000def',
    amountBaseUnits: '500000',
    amountDisplay: '0.500000',
    memo: 'm',
    chain: 'Arc Testnet',
    chainId: 5042002,
    contractAddress: CONTRACT,
    tokenAddress: '0x3600000000000000000000000000000000000000',
    flowState: 'PolicyChecked',
    ...over,
  } as PaymentPreparationReceipt
}

describe('test build targets the testnet defaults', () => {
  it('ARC_NETWORK is testnet in tests', () => {
    expect(ARC_NETWORK.key).toBe('testnet')
    expect(ARC_NETWORK.chainId).toBe(5042002)
  })
  it('explorer links follow the configured network', () => {
    expect(explorerTxUrl('0xabc')).toBe('https://explorer.testnet.arc.io/tx/0xabc')
    expect(explorerAddressUrl('0xdef')).toBe('https://explorer.testnet.arc.io/address/0xdef')
  })
})

describe('runPreFlightChecks: network guard', () => {
  it('passes for a matching chain, wallet and owner', () => {
    expect(runPreFlightChecks(receipt(), OWNER, 5042002, OWNER)).toBeNull()
  })

  it('blocks a mainnet receipt in a testnet build even if the wallet is on mainnet', () => {
    const err = runPreFlightChecks(
      receipt({ chainId: 5042, chain: 'Arc Mainnet' }),
      OWNER,
      5042,
      OWNER,
    )
    expect(err?.code).toBe('WRONG_NETWORK')
  })

  it('blocks when the wallet is on a different chain from the receipt', () => {
    const err = runPreFlightChecks(receipt(), OWNER, 1, OWNER)
    expect(err?.code).toBe('WRONG_NETWORK')
  })
})

describe('useLiveSnapshot', () => {
  beforeEach(() => useTreasuryData.mockReset())

  const liveData = {
    totalBalance: 25_000_000n,
    obligations: 0n,
    reserve: 2_500_000n,
    spendable: 22_500_000n,
    reserveBps: 1000,
    maxTxAmount: 10_000_000_000n,
    globalDailyLimit: 50_000_000_000n,
    globalSpentToday: 0n,
    dailyRemaining: 50_000_000_000n,
    paymentCount: 0n,
    payeeCount: 0n,
    paused: false,
  }

  it.each(['disconnected', 'wrong-network', 'no-contract', 'loading', 'error'] as const)(
    'returns no snapshot while status is %s, and explains why',
    (status) => {
      useTreasuryData.mockReturnValue({ status, data: null, lastUpdated: null })
      const { result } = renderHook(() => useLiveSnapshot())
      expect(result.current.getSnapshot()).toBeNull()
      expect(result.current.unavailableReason).toMatch(/\S/)
    },
  )

  it('builds the snapshot from live reads only', () => {
    const updated = new Date(Date.now() - 5_000).toISOString()
    useTreasuryData.mockReturnValue({ status: 'success', data: liveData, lastUpdated: updated })
    const { result } = renderHook(() => useLiveSnapshot())
    const snap = result.current.getSnapshot()
    expect(snap).not.toBeNull()
    expect(snap?.totalBalance).toBe('25000000')
    expect(snap?.spendableBalance).toBe('22500000')
    expect(snap?.reserveAmount).toBe('2500000')
    expect(snap?.dailyRemainingGlobal).toBe('50000000000')
    expect(result.current.unavailableReason).toBeNull()
  })

  it('stamps fetchedAt with the time of the contract read, not the time of the click', () => {
    const readAt = Date.now() - 45_000
    useTreasuryData.mockReturnValue({
      status: 'success',
      data: liveData,
      lastUpdated: new Date(readAt).toISOString(),
    })
    const { result } = renderHook(() => useLiveSnapshot())
    expect(result.current.getSnapshot()?.fetchedAt).toBe(readAt)
  })

  it('never returns the 4,500 USDC development fixture in live mode', () => {
    useTreasuryData.mockReturnValue({ status: 'disconnected', data: null, lastUpdated: null })
    const { result } = renderHook(() => useLiveSnapshot())
    expect(result.current.getSnapshot()?.spendableBalance).not.toBe('4500000000')
  })
})
