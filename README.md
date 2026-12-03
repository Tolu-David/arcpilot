# ArcPilot

**Security-first onchain USDC treasury and AI-assisted agent-payment application.**

Built for the Arc Microgrants 2 hackathon. Targets Arc — a Circle EVM chain where USDC is the native gas token. The same code runs on Arc Mainnet or Arc Testnet, selected by one setting (see Environment variables). Testnet is the default.

---

## What it does

- **Treasury dashboard** — live USDC balance, configurable reserve (basis points), obligations, and spendable capacity.
- **Spending policies** — allowlist payees, set per-payee daily limits, configure recurring obligations.
- **Payment execution** — owner-gated USDC payments enforced by the smart contract.
- **AI agent payments** — HTTP endpoints priced in USDC via Circle Gateway Nanopayments (x402 protocol). AI agents pay per call; no API key or account needed.
- **Audit log** — every payment is recorded onchain and readable from the UI.

---

## Directory structure

```
arcpilot/
├── contracts/          Solidity (Forge) — ArcPilot treasury contract + tests
├── src/                React + TypeScript frontend (Vite + wagmi + ConnectKit)
├── server/             Express API server (tsx, no compile step)
│   ├── catalogue.ts    Server-controlled service catalogue
│   ├── policy.ts       Deterministic policy engine (pure functions, no AI)
│   └── payment/        Adapter boundary: sim | testnet | mainnet
├── shared/             TypeScript types shared by frontend and backend
└── docs/               Architecture and security review notes
```

---

## Prerequisites

- [Bun](https://bun.sh) >= 1.1
- [Foundry](https://getfoundry.sh) (forge, anvil, cast)
- Node.js >= 20 (for tsx compatibility)

---

## Setup

```bash
# 1. Install dependencies
bun install

# 2. Configure environment
cp env.example .env
# Edit .env — at minimum set VITE_WALLETCONNECT_PROJECT_ID and SELLER_ADDRESS.
# For Arc Mainnet also set VITE_ARC_NETWORK=mainnet, VITE_ARCPILOT_CONTRACT and ARCPILOT_WRITE_TOKEN.

# 3. Start the frontend (Vite dev server, port 5173)
bun run dev

# 4. Start the API server in a second terminal (port 3001)
bun run server
```

The Vite dev server proxies `/api/*` to `localhost:3001`, so the frontend and server work together without CORS issues.

---

## Environment variables

See `env.example` for the full reference with explanations.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `VITE_ARC_NETWORK` | No | `testnet` | `testnet` or `mainnet`. Baked into the frontend at build time. An unrecognised value stops the app. |
| `ARC_NETWORK` | No | `VITE_ARC_NETWORK`, then `testnet` | Server network. Set it only to override the frontend value. |
| `VITE_WALLETCONNECT_PROJECT_ID` | For QR flow | — | https://cloud.walletconnect.com |
| `VITE_ARCPILOT_CONTRACT` | Mainnet: yes | testnet fallback (testnet only) | Deployed treasury contract address |
| `SELLER_ADDRESS` | Mainnet: yes | — | EVM address that receives USDC for catalogue services. No fallback on mainnet. |
| `ARCPILOT_WRITE_TOKEN` | Mainnet / production: yes | random per start in dev | Secret token for the payment status and reconciliation endpoints |
| `ALLOWED_ORIGIN` | No | `http://localhost:5173` | CORS origin for the API server |
| `AI_STUDIO_API_KEY` | For AI advice | — | Google AI Studio key. Without it, advice is unavailable and policy still applies. |
| `AI_STUDIO_MODEL` | No | built-in default | Override the Gemini model |
| `PORT` / `AGENT_SERVER_PORT` | No | `3001` | Server port (`PORT` wins) |
| `PAYMENT_ADAPTER` | No | `sim` | `sim` \| `testnet` \| `mainnet` for the pay-per-call agent endpoints |
| `MAINNET_CONFIRMED` | For mainnet adapter | — | Must be `true` to unlock the mainnet payment adapter |

On mainnet the server refuses to start unless `VITE_ARCPILOT_CONTRACT`, `ARCPILOT_WRITE_TOKEN` and `SELLER_ADDRESS` are set. Demo data and fixture mode are disabled on mainnet.

---|---|---|---|
| `VITE_WALLETCONNECT_PROJECT_ID` | For QR flow | — | https://cloud.walletconnect.com |
| `VITE_ARCPILOT_CONTRACT` | After deploy | hardcoded fallback | Deployed contract address |
| `AGENT_SERVER_PORT` | No | `3001` | Express server port |
| `SELLER_ADDRESS` | For paid endpoints | — | EVM address receiving USDC |
| `PAYMENT_ADAPTER` | No | `sim` | `sim` \| `testnet` \| `mainnet` |
| `MAINNET_CONFIRMED` | For mainnet | — | Must be `true` to unlock mainnet adapter |

---

## Commands

### Frontend
```bash
bun run dev          # Vite dev server (hot reload)
bun run build        # Production build → dist/
bun run preview      # Serve the production build locally
```

### Server
```bash
bun run server       # API server with hot reload (development)
bun run start        # Production: serves the API and the built frontend (dist/) on one port
```

### Type checking and lint
```bash
bun run check        # TypeScript check: frontend + server + shared
```

### Contract tests (Foundry)
```bash
bun run test:contracts              # All Forge tests (unit + invariant)
forge test --root . -vv             # Same, with verbose output
forge test --root . --gas-report    # Include gas report
forge build                         # Compile contracts only
```

### Server, UI and end-to-end tests
```bash
bun run test:spending-policy   # Deterministic spending policy
bun run test:payment-prepare   # Payment preparation and idempotency
bun run test:ai-recommend      # AI advice (advisory only)
bun run test:reconciler        # Receipt reconciliation
bun run test:audit-fixes       # Security regression tests
bun run test:network           # Testnet / mainnet selection
bun run test:ui                # Frontend component tests (Vitest)
bun run test:e2e               # End-to-end scenarios (needs the server running on testnet)
```

---

## Deployed contracts

| Network | Address | Explorer |
|---|---|---|
| Arc Mainnet (5042) | `0xCa28CeDf2DF218Da3929e74355A081669751d91C` | [View on explorer](https://explorer.arc.io/address/0xCa28CeDf2DF218Da3929e74355A081669751d91C) |
| Arc Testnet (5042002), current | `0xcf2c0ca484a6844e6b40940766badd428e66338f` | [View on explorer](https://explorer.testnet.arc.io/address/0xcf2c0ca484a6844e6b40940766badd428e66338f) |
| Arc Testnet (5042002), previous | `0xc6e83868695525aa7f42032504491b82d7b841d0` | [View on explorer](https://explorer.testnet.arc.io/address/0xc6e83868695525aa7f42032504491b82d7b841d0) |

All run `contracts/ArcPilotTreasury.sol`. The current testnet contract includes the fixes for daily-limit windows after idle periods and for re-added payees; the mainnet contract does not yet. Constructor settings: USDC `0x3600000000000000000000000000000000000000`, 10% reserve, 10,000 USDC per-payment cap, 50,000 USDC global daily limit. The mainnet contract is owned by the deployer's own wallet. Pauser and rescuer are the same address as the owner and should be rotated before holding meaningful funds.

## Arc network

| Field | Mainnet | Testnet |
|---|---|---|
| Chain ID | `5042` | `5042002` |
| RPC | `https://rpc.mainnet.arc.io` | `https://rpc.testnet.arc.io` |
| Explorer | `https://explorer.arc.io` | `https://explorer.testnet.arc.io` |
| USDC | `0x3600000000000000000000000000000000000000` | same |
| USDC decimals | 6 (ERC-20 view) | 6 (ERC-20 view) |

Source: official Arc docs. Network settings live in one file, `shared/network.ts`.

USDC is the native gas token on Arc — one pool of funds, two views. Never show or sum the native and ERC-20 balances separately.

---

## Agent payment API

With the server running (`bun run server`), AI agents can discover and call services:

```bash
# Discover all services and their prices
curl http://localhost:3001/api/catalogue

# Free: server health
curl http://localhost:3001/api/agent/health

# Paid (sim mode — no real payment): spend recommendation
curl -X POST http://localhost:3001/api/agent/recommend-spend \
  -H 'Content-Type: application/json' \
  -d '{"context":"low balance with two payees"}'
```

In `sim` mode (default), paid endpoints pass through without collecting real USDC. Switch to `PAYMENT_ADAPTER=testnet` with a real `SELLER_ADDRESS` to enable live Circle Gateway payments.

---

## Security notes

- No private keys or credentials in source code. Use `.env` (never committed).
- The mainnet payment adapter requires `MAINNET_CONFIRMED=true` as an explicit guard.
- Mainnet fails closed: no testnet contract fallback, no default recipient, no fixture data, and the frontend blocks any payment receipt whose chain or contract differs from its own configuration.
- Policy checks use live contract reads only. The contract remains the final enforcement point for every limit.
- Pay-per-call agent endpoints and treasury payments are separate flows.
- All monetary values are USDC integer base units (bigint). No floating-point arithmetic.
- `ArcPilotTreasury.sol` has had an internal max-severity security review and 148 contract tests — see `docs/security-review.md` and `docs/test-report.md`. It has not had an independent professional audit.
- This is a hackathon project. Do not use with real funds without an independent professional audit.

---

## License

MIT
