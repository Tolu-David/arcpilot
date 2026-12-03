/**
 * server/index.ts
 *
 * ArcPilot API server entry point.
 *
 * Mounts all route modules and applies shared middleware.  Business logic
 * lives in routes/, catalogue.ts, policy.ts, and payment/ — not here.
 *
 * Start:  bun run server
 * Env:    see env.example for all supported variables
 */

import express from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildAgentRouter } from './routes/agent.js'
import { buildCatalogueRouter } from './routes/catalogue.js'
import { buildPaymentsRouter } from './routes/payments.js'
import { buildPrepareRouter } from './routes/prepare.js'
import { seedDemoPayments } from './payment-log.js'
import { getServerNetwork } from './network.js'

// PORT is set by most hosts; AGENT_SERVER_PORT is the local-dev override.
const PORT = parseInt(process.env.PORT ?? process.env.AGENT_SERVER_PORT ?? '3001', 10)

async function main() {
  // Resolve the target network first: an unrecognised ARC_NETWORK throws here.
  const network = getServerNetwork()
  if (network.isMainnet || process.env.NODE_ENV === 'production') {
    // Fail closed: mainnet and any production deployment need an explicit
    // contract, a write token and a recipient wallet.
    const missing = ['VITE_ARCPILOT_CONTRACT', 'ARCPILOT_WRITE_TOKEN', 'SELLER_ADDRESS'].filter(
      (k) => !process.env[k],
    )
    if (missing.length > 0) {
      throw new Error(`Mainnet and production require these env vars: ${missing.join(', ')}`)
    }
  }
  const app = express()

  // ── Body parsing ──────────────────────────────────────────────────────────
  app.use(express.json({ limit: '64kb' }))

  // ── CORS ──────────────────────────────────────────────────────────────────
  // [security fix H-3] Restrict to a specific origin rather than wildcard '*'.
  // Set ALLOWED_ORIGIN in your environment for production deployments.
  // Use ALLOWED_ORIGIN=* only when running behind a trusted API gateway that
  // enforces its own origin policy.
  const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN ?? 'http://localhost:5173'
  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN)
    res.setHeader(
      'Access-Control-Allow-Headers',
      'content-type,x-payment,payment-required,x-idempotency-key,x-arcpilot-token',
    )
    res.setHeader(
      'Access-Control-Expose-Headers',
      'payment-required,x-payment,x-idempotency-key',
    )
    if (_req.method === 'OPTIONS') {
      res.sendStatus(204)
      return
    }
    next()
  })

  // ── Request logging (minimal, no PII) ────────────────────────────────────
  app.use((req, _res, next) => {
    console.log(`[ArcPilot] ${req.method} ${req.path}`)
    next()
  })

  // ── Routes ────────────────────────────────────────────────────────────────
  // Catalogue is built synchronously; agent router is async (adapter init).
  app.use('/api/catalogue', buildCatalogueRouter())
  app.use('/api/agent', await buildAgentRouter())
  app.use('/api/payments', buildPaymentsRouter())
  app.use('/api/prepare', buildPrepareRouter())

  // Seed demo records in development so the payment history UI is never blank.
  // Never on mainnet: demo records must not appear next to real USDC.
  if (process.env.NODE_ENV !== 'production' && !getServerNetwork().isMainnet) {
    const contract = process.env.VITE_ARCPILOT_CONTRACT ?? 'unknown-contract'
    seedDemoPayments(contract)
  }

  // ── Built frontend (production) ───────────────────────────────────────────
  // When dist/ exists the server also serves the Vite build, so API and UI
  // share one origin on one port. Unknown non-API GET paths return index.html
  // so refreshing a deep link does not 404.
  const distDir = resolve(process.cwd(), 'dist')
  if (existsSync(resolve(distDir, 'index.html'))) {
    app.use(express.static(distDir))
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(resolve(distDir, 'index.html'))
    })
  }

  // ── 404 handler ───────────────────────────────────────────────────────────
  app.use((req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: `${req.method} ${req.path} is not a recognised endpoint. GET /api/catalogue for available services.`,
    })
  })

  // ── Error handler ─────────────────────────────────────────────────────────
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[ArcPilot] Unhandled error:', err)
    res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
    })
  })

  app.listen(PORT, () => {
    const adapterMode = process.env.PAYMENT_ADAPTER ?? 'sim'
    console.log(`[ArcPilot] Server listening on port ${PORT}`)
    console.log(`[ArcPilot] Network: ${network.name} (chain ${network.chainId})`)
    console.log(`[ArcPilot] Payment adapter: ${adapterMode}`)
    console.log(`[ArcPilot] GET http://localhost:${PORT}/api/catalogue  for available services`)
  })
}

main().catch((err) => {
  console.error('[ArcPilot] Fatal startup error:', err)
  process.exit(1)
})
