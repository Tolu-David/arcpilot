/**
 * payee.test.tsx
 *
 * Covers the payee allowlist form: pure validation, and the panel's behaviour
 * for owner / non-owner / wrong-network wallets and the exact transaction it
 * sends. wagmi is mocked, so no wallet or network is involved.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import React from 'react'
import { validatePayeeInput, MAX_LABEL_LENGTH } from '@/lib/payee'

vi.mock('framer-motion', () => {
  function passthrough(tag: string) {
    return function Component({
      children,
      initial: _i,
      animate: _a,
      exit: _e,
      transition: _t,
      ...rest
    }: Record<string, unknown> & { children?: React.ReactNode }) {
      return React.createElement(tag as keyof React.JSX.IntrinsicElements, rest as Record<string, unknown>, children)
    }
  }
  return {
    motion: new Proxy({}, { get: (_t, tag: string) => passthrough(tag) }),
    AnimatePresence: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  }
})

const OWNER = '0x0Fc4b61f38aF54C08051E6Da8da97D2390E71bDc'
const OTHER = '0x2222222222222222222222222222222222222222'
const PAYEE = '0x1111111111111111111111111111111111111111'
const CONTRACT = '0xcf2c0ca484a6844e6b40940766badd428e66338f' as const

const writeContract = vi.fn()
const switchChain = vi.fn()
const state = {
  address: OWNER as string | undefined,
  chainId: 5042002 as number | undefined,
  isConnected: true,
  owner: OWNER as string | undefined,
  existing: undefined as unknown,
}

vi.mock('wagmi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('wagmi')>()
  return {
    ...actual,
    useAccount: () => ({ address: state.address, chainId: state.chainId, isConnected: state.isConnected }),
    useSwitchChain: () => ({ switchChain }),
    useReadContract: (args: { functionName: string }) => {
      if (args.functionName === 'owner') return { data: state.owner }
      if (args.functionName === 'payees') return { data: state.existing, refetch: vi.fn() }
      return { data: undefined }
    },
    useWriteContract: () => ({
      writeContract,
      data: undefined,
      isPending: false,
      error: null,
      reset: vi.fn(),
    }),
    useWaitForTransactionReceipt: () => ({ isLoading: false, isSuccess: false }),
  }
})

import { PayeePanel } from '@/components/PayeePanel'

beforeEach(() => {
  writeContract.mockReset()
  switchChain.mockReset()
  state.address = OWNER
  state.chainId = 5042002
  state.isConnected = true
  state.owner = OWNER
  state.existing = undefined
})
afterEach(() => cleanup())

// ── Pure validation ───────────────────────────────────────────────────────────

describe('validatePayeeInput', () => {
  const ok = { address: PAYEE, label: 'Data Scraper', dailyLimit: '10', noLimit: false }

  it('accepts a valid payee and converts the limit to base units', () => {
    const r = validatePayeeInput(ok)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.payee).toBe(PAYEE)
      expect(r.label).toBe('Data Scraper')
      expect(r.dailyLimit).toBe(10_000_000n)
    }
  })

  it('keeps fractional USDC exactly (2.5 USDC = 2500000)', () => {
    const r = validatePayeeInput({ ...ok, dailyLimit: '2.5' })
    expect(r.ok && r.dailyLimit).toBe(2_500_000n)
  })

  it('accepts exactly 6 decimals and rejects 7', () => {
    expect(validatePayeeInput({ ...ok, dailyLimit: '0.000001' }).ok).toBe(true)
    expect(validatePayeeInput({ ...ok, dailyLimit: '0.0000001' }).ok).toBe(false)
  })

  it('rejects an empty or malformed address', () => {
    expect(validatePayeeInput({ ...ok, address: '' }).ok).toBe(false)
    expect(validatePayeeInput({ ...ok, address: '0x123' }).ok).toBe(false)
    expect(validatePayeeInput({ ...ok, address: 'not-an-address' }).ok).toBe(false)
  })

  it('rejects a mixed-case address with a bad checksum', () => {
    const bad = '0x0fC4b61f38aF54C08051E6Da8da97D2390E71bDc'
    expect(validatePayeeInput({ ...ok, address: bad }).ok).toBe(false)
  })

  it('rejects the zero address', () => {
    const r = validatePayeeInput({ ...ok, address: '0x0000000000000000000000000000000000000000' })
    expect(r.ok).toBe(false)
  })

  it('trims whitespace around the address and label', () => {
    const r = validatePayeeInput({ ...ok, address: `  ${PAYEE}  `, label: '  Seller  ' })
    expect(r.ok && r.label).toBe('Seller')
  })

  it('requires a label and caps its length', () => {
    expect(validatePayeeInput({ ...ok, label: '   ' }).ok).toBe(false)
    expect(validatePayeeInput({ ...ok, label: 'x'.repeat(MAX_LABEL_LENGTH) }).ok).toBe(true)
    expect(validatePayeeInput({ ...ok, label: 'x'.repeat(MAX_LABEL_LENGTH + 1) }).ok).toBe(false)
  })

  it('rejects control characters in the label', () => {
    expect(validatePayeeInput({ ...ok, label: 'a\nb' }).ok).toBe(false)
  })

  it('rejects a limit of 0 and tells the user to choose No daily limit', () => {
    const r = validatePayeeInput({ ...ok, dailyLimit: '0' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/No daily limit/)
  })

  it('rejects empty, negative, scientific and comma-formatted limits', () => {
    for (const v of ['', '-5', '1e6', '1,000', 'abc', '.5']) {
      expect(validatePayeeInput({ ...ok, dailyLimit: v }).ok, v).toBe(false)
    }
  })

  it('noLimit sends 0 and ignores the limit field', () => {
    const r = validatePayeeInput({ ...ok, dailyLimit: '', noLimit: true })
    expect(r.ok && r.dailyLimit).toBe(0n)
  })
})

// ── Panel behaviour ───────────────────────────────────────────────────────────

function fill(address = PAYEE, label = 'Data Scraper', limit = '10') {
  fireEvent.change(screen.getByTestId('payee-address-input'), { target: { value: address } })
  fireEvent.change(screen.getByTestId('payee-label-input'), { target: { value: label } })
  fireEvent.change(screen.getByTestId('payee-limit-input'), { target: { value: limit } })
}

describe('PayeePanel', () => {
  it('sends setPayee with exactly the validated arguments when the owner submits', () => {
    render(<PayeePanel contractAddress={CONTRACT} />)
    fill()
    fireEvent.click(screen.getByTestId('payee-submit'))
    expect(writeContract).toHaveBeenCalledTimes(1)
    const call = writeContract.mock.calls[0][0]
    expect(call.functionName).toBe('setPayee')
    expect(call.address).toBe(CONTRACT)
    expect(call.chainId).toBe(5042002)
    expect(call.args).toEqual([PAYEE, 'Data Scraper', 10_000_000n])
  })

  it('sends a zero limit only when "No daily limit" is chosen', () => {
    render(<PayeePanel contractAddress={CONTRACT} />)
    fill(PAYEE, 'Seller', '')
    fireEvent.click(screen.getByTestId('payee-nolimit'))
    fireEvent.click(screen.getByTestId('payee-submit'))
    expect(writeContract.mock.calls[0][0].args).toEqual([PAYEE, 'Seller', 0n])
  })

  it('disables the button until the form is valid and shows why', () => {
    render(<PayeePanel contractAddress={CONTRACT} />)
    expect(screen.getByTestId('payee-submit')).toBeDisabled()
    fill('0x123', 'X', '10')
    expect(screen.getByTestId('payee-submit')).toBeDisabled()
    expect(screen.getByTestId('payee-validation-error').textContent).toMatch(/valid address/)
    fireEvent.click(screen.getByTestId('payee-submit'))
    expect(writeContract).not.toHaveBeenCalled()
  })

  it('blocks a connected wallet that is not the owner and names the owner', () => {
    state.address = OTHER
    render(<PayeePanel contractAddress={CONTRACT} />)
    expect(screen.getByTestId('payee-not-owner').textContent).toMatch(/not the contract owner/)
    fill()
    expect(screen.getByTestId('payee-submit')).toBeDisabled()
    fireEvent.click(screen.getByTestId('payee-submit'))
    expect(writeContract).not.toHaveBeenCalled()
  })

  it('compares the owner address case-insensitively', () => {
    state.address = OWNER.toLowerCase()
    render(<PayeePanel contractAddress={CONTRACT} />)
    fill()
    expect(screen.getByTestId('payee-submit')).not.toBeDisabled()
  })

  it('does not let anyone submit while the owner is still unknown', () => {
    state.owner = undefined
    render(<PayeePanel contractAddress={CONTRACT} />)
    fill()
    expect(screen.getByTestId('payee-submit')).toBeDisabled()
  })

  it('blocks submit on the wrong network and offers a switch', () => {
    state.chainId = 1
    render(<PayeePanel contractAddress={CONTRACT} />)
    fill()
    expect(screen.getByTestId('payee-wrong-chain')).toBeTruthy()
    expect(screen.getByTestId('payee-submit')).toBeDisabled()
    fireEvent.click(screen.getByText('Switch'))
    expect(switchChain).toHaveBeenCalledWith({ chainId: 5042002 })
  })

  it('blocks submit when no wallet is connected', () => {
    state.isConnected = false
    state.address = undefined
    render(<PayeePanel contractAddress={CONTRACT} />)
    fill()
    expect(screen.getByTestId('payee-submit')).toBeDisabled()
  })

  it('shows the current onchain entry for an address already allowlisted', () => {
    state.existing = ['Old Label', 5_000_000n, 0n, 1n, true]
    render(<PayeePanel contractAddress={CONTRACT} />)
    fireEvent.change(screen.getByTestId('payee-address-input'), { target: { value: PAYEE } })
    const note = screen.getByTestId('payee-existing').textContent ?? ''
    expect(note).toMatch(/Already allowlisted as "Old Label"/)
    expect(note).toMatch(/keeps today's spending/)
  })

  it('says so when the address is not on the allowlist yet', () => {
    state.existing = ['', 0n, 0n, 0n, false]
    render(<PayeePanel contractAddress={CONTRACT} />)
    fireEvent.change(screen.getByTestId('payee-address-input'), { target: { value: PAYEE } })
    expect(screen.getByTestId('payee-existing').textContent).toMatch(/Not on the allowlist yet/)
  })
})
