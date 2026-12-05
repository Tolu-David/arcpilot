import { describe, it, expect } from 'vitest'
import { describeReadFailure } from '@/hooks/useTreasuryData'

const ADDR = '0xCa28CeDf2DF218Da3929e74355A081669751d91C'
const base = { contractAddress: ADDR, networkName: 'Arc Testnet', bytecodeFetched: true }

describe('describeReadFailure', () => {
  it('says there is no contract when the address has no code (empty "0x")', () => {
    const msg = describeReadFailure({ ...base, bytecode: '0x' })
    expect(msg).toContain('No contract found')
    expect(msg).toContain(ADDR)
    expect(msg).toContain('Arc Testnet')
    expect(msg).toContain('VITE_ARCPILOT_CONTRACT')
  })

  it('says there is no contract when bytecode is undefined after a completed lookup', () => {
    expect(describeReadFailure({ ...base, bytecode: undefined })).toContain('No contract found')
  })

  it('says the contract does not behave like the treasury when code exists but reads failed', () => {
    const msg = describeReadFailure({ ...base, bytecode: '0x6080604052' })
    expect(msg).toContain('did not answer like an ArcPilotTreasury')
  })

  it('falls back to the RPC message while the code lookup is unfinished', () => {
    expect(describeReadFailure({ ...base, bytecodeFetched: false, bytecode: undefined, rawMessage: 'HTTP request failed' })).toBe('HTTP request failed')
    expect(describeReadFailure({ ...base, bytecodeFetched: false, bytecode: undefined })).toBe('Failed to read contract. Check RPC connectivity.')
  })

  it('never reports a missing contract before the lookup has completed', () => {
    expect(describeReadFailure({ ...base, bytecodeFetched: false, bytecode: undefined })).not.toContain('No contract found')
  })
})
