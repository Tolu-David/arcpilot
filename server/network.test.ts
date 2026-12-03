/**
 * server/network.test.ts
 *
 * Network selection: testnet/mainnet values, fail-closed behaviour on bad
 * input, and that payment receipts follow the configured network.
 */
import { describe, it, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { resolveArcNetwork, ARC_NETWORKS, ARC_USDC_ADDRESS } from '../shared/network.js'
import { getServerNetwork } from './network.js'
import { preparePayment, _clearPrepareStore } from './payment-prepare.js'
import { resolveDefaultRecipient } from './catalogue.js'
import { _clearPaymentLog } from './payment-log.js'
import type { ContractStateSnapshot } from '../shared/types.js'

const MAINNET_CONTRACT = '0xCa28CeDf2DF218Da3929e74355A081669751d91C' // arc-studio-allow-onchain-literal

function snapshot(): ContractStateSnapshot {
  return {
    totalBalance: 25_000_000n,
    activeObligationsTotal: 0n,
    reserveAmount: 2_500_000n,
    spendableBalance: 22_500_000n,
    reserveBps: 1000,
    maxTxAmount: 10_000_000_000n,
    globalDailyLimit: 50_000_000_000n,
    dailyRemainingGlobal: 50_000_000_000n,
    paused: false,
    fetchedAt: Date.now(),
  }
}

describe('resolveArcNetwork', () => {
  it('defaults to testnet when unset or empty', () => {
    assert.equal(resolveArcNetwork(undefined).key, 'testnet')
    assert.equal(resolveArcNetwork('').key, 'testnet')
    assert.equal(resolveArcNetwork('  ').key, 'testnet')
  })

  it('selects mainnet only for the exact word mainnet (case-insensitive)', () => {
    assert.equal(resolveArcNetwork('mainnet').key, 'mainnet')
    assert.equal(resolveArcNetwork('MAINNET').key, 'mainnet')
  })

  it('throws on unrecognised values instead of silently using testnet', () => {
    assert.throws(() => resolveArcNetwork('mainet'), /Unrecognised Arc network/)
    assert.throws(() => resolveArcNetwork('prod'), /Unrecognised Arc network/)
    assert.throws(() => resolveArcNetwork('5042'), /Unrecognised Arc network/)
  })

  it('matches the official Arc values', () => {
    assert.equal(ARC_NETWORKS.mainnet.chainId, 5042)
    assert.equal(ARC_NETWORKS.mainnet.rpcUrl, 'https://rpc.mainnet.arc.io')
    assert.equal(ARC_NETWORKS.mainnet.explorerUrl, 'https://explorer.arc.io')
    assert.equal(ARC_NETWORKS.mainnet.isMainnet, true)
    assert.equal(ARC_NETWORKS.testnet.chainId, 5042002)
    assert.equal(ARC_NETWORKS.testnet.isMainnet, false)
    assert.equal(ARC_USDC_ADDRESS, '0x3600000000000000000000000000000000000000')
  })
})

describe('payment receipts follow ARC_NETWORK', () => {
  const saved = { net: process.env.ARC_NETWORK, contract: process.env.VITE_ARCPILOT_CONTRACT }

  beforeEach(() => {
    _clearPrepareStore()
    _clearPaymentLog()
  })

  afterEach(() => {
    if (saved.net === undefined) delete process.env.ARC_NETWORK
    else process.env.ARC_NETWORK = saved.net
    if (saved.contract === undefined) delete process.env.VITE_ARCPILOT_CONTRACT
    else process.env.VITE_ARCPILOT_CONTRACT = saved.contract
  })

  it('testnet (default): receipt carries chain 5042002', () => {
    delete process.env.ARC_NETWORK
    process.env.VITE_ARCPILOT_CONTRACT = '0xc6e83868695525aa7f42032504491b82d7b841d0' // arc-studio-allow-onchain-literal
    const r = preparePayment({ serviceId: 'data-scraper', idempotencyKey: 'net-test-testnet-1' }, snapshot())
    assert.equal(r.ok, true)
    if (r.ok) {
      assert.equal(r.receipt.chainId, 5042002)
      assert.equal(r.receipt.chain, 'Arc Testnet')
    }
  })

  it('mainnet: receipt carries chain 5042 and the configured contract', () => {
    process.env.ARC_NETWORK = 'mainnet'
    process.env.VITE_ARCPILOT_CONTRACT = MAINNET_CONTRACT
    assert.equal(getServerNetwork().chainId, 5042)
    const r = preparePayment({ serviceId: 'data-scraper', idempotencyKey: 'net-test-mainnet-1' }, snapshot())
    assert.equal(r.ok, true)
    if (r.ok) {
      assert.equal(r.receipt.chainId, 5042)
      assert.equal(r.receipt.chain, 'Arc Mainnet')
      assert.equal(r.receipt.contractAddress, MAINNET_CONTRACT)
      assert.equal(r.receipt.tokenAddress, ARC_USDC_ADDRESS)
    }
  })

  it('mainnet with no contract configured never falls back to a testnet address', () => {
    process.env.ARC_NETWORK = 'mainnet'
    delete process.env.VITE_ARCPILOT_CONTRACT
    assert.throws(
      () => preparePayment({ serviceId: 'data-scraper', idempotencyKey: 'net-test-mainnet-2' }, snapshot()),
      /contract address is required on mainnet and in production/i,
    )
  })

  it('an invalid ARC_NETWORK stops payment preparation', () => {
    process.env.ARC_NETWORK = 'mainet'
    process.env.VITE_ARCPILOT_CONTRACT = MAINNET_CONTRACT
    assert.throws(
      () => preparePayment({ serviceId: 'data-scraper', idempotencyKey: 'net-test-bad-1' }, snapshot()),
      /Unrecognised Arc network/,
    )
  })
})

describe('production fails closed', () => {
  const saved: Record<string, string | undefined> = {}
  const KEYS = ['NODE_ENV', 'ARC_NETWORK', 'VITE_ARC_NETWORK', 'SELLER_ADDRESS', 'VITE_ARCPILOT_CONTRACT']
  const VALID = '0x1111111111111111111111111111111111111111' // arc-studio-allow-onchain-literal

  beforeEach(() => {
    for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k] }
  })
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
    _clearPrepareStore()
    _clearPaymentLog()
  })

  it('testnet development may fall back to the placeholder recipient', () => {
    assert.match(resolveDefaultRecipient(), /^0x[0-9a-fA-F]{40}$/)
  })

  it('production on testnet refuses to run without SELLER_ADDRESS', () => {
    process.env.NODE_ENV = 'production'
    assert.throws(() => resolveDefaultRecipient(), /SELLER_ADDRESS must be set/)
  })

  it('production rejects a malformed SELLER_ADDRESS', () => {
    process.env.NODE_ENV = 'production'
    process.env.SELLER_ADDRESS = '0x123'
    assert.throws(() => resolveDefaultRecipient(), /SELLER_ADDRESS must be set/)
  })

  it('production accepts a valid SELLER_ADDRESS', () => {
    process.env.NODE_ENV = 'production'
    process.env.SELLER_ADDRESS = VALID
    assert.equal(resolveDefaultRecipient(), VALID)
  })

  it('the server network follows VITE_ARC_NETWORK when ARC_NETWORK is unset', () => {
    process.env.VITE_ARC_NETWORK = 'mainnet'
    assert.equal(getServerNetwork().chainId, 5042)
    process.env.ARC_NETWORK = 'testnet'
    assert.equal(getServerNetwork().chainId, 5042002)
  })

  it('production without a contract address stops payment preparation', () => {
    process.env.NODE_ENV = 'production'
    assert.throws(
      () => preparePayment({ serviceId: 'data-scraper', idempotencyKey: 'net-test-prod-1' }, snapshot()),
      /contract address is required on mainnet and in production/i,
    )
  })
})
