# ArcPilot: Product Requirements Document

| Field | Value |
|---|---|
| Product | ArcPilot |
| Version | 1.0 |
| Date | 2026-12-03 (revised; mainnet state verified 2026-11-24) |
| Status | Live on Arc Mainnet (hackathon candidate); not independently audited |
| Repository | https://github.com/Tolu-David/arcpilot |
| Built for | Arc Microgrants 2 ("Built with Arc Studio") |

This document describes what ArcPilot is, who it is for, what it must do, how it is built, and what is known to be missing. Every requirement carries a status: **Done** (built and tested), **Partial** (built with a stated gap), or **Open** (not built). Section 13 lists known issues in plain terms. Nothing here claims a property that has not been tested.

---

## 1. Summary

ArcPilot is a security-first USDC treasury with a controlled way for software agents to be paid from it. An owner funds a treasury contract on Arc, defines who may be paid and how much, and sets aside a protected reserve. When an AI agent or service requests payment, a deterministic policy engine decides whether the payment is allowed. An AI model may add an advisory opinion, but it can never authorise a payment or override a denial. The smart contract is the final enforcement point for every limit, whatever the app says.

One sentence: **a treasury where the contract enforces the rules, a deterministic engine applies the policy, an AI only advises, and every payment is confirmed from a verified onchain receipt.**

### 1.1 Why Arc

Arc is Circle's EVM chain where USDC is the native gas token. Fees are paid in USDC, finality is sub-second, and USDC has a fixed predeploy ERC-20 address, `0x3600000000000000000000000000000000000000`, with 6 decimals. ArcPilot treats USDC and the native gas asset as one pool and always works in the 6-decimal ERC-20 view.

### 1.2 Current live state (verified onchain 2026-11-24)

| Item | Value |
|---|---|
| Network | Arc Mainnet, chain ID 5042 |
| Treasury contract | `0xCa28CeDf2DF218Da3929e74355A081669751d91C` |
| Explorer | https://explorer.arc.io/address/0xCa28CeDf2DF218Da3929e74355A081669751d91C |
| Owner, pauser, rescuer | all `0x0Fc4b61f38aF54C08051E6Da8da97D2390E71bDc` |
| Treasury balance | 0.065000 USDC |
| Payments executed | 1 (0.005000 USDC to the seller wallet, 2026-11-03 06:25 UTC) |
| Allowlisted payees | 1 ("Data Scraper", daily limit 10 USDC) |
| Settings | 10% reserve, 10,000 USDC per payment, 50,000 USDC global daily limit |

### 1.3 Testnet release candidate v4 (deployed 2026-12-03)

| Item | Value |
|---|---|
| Network | Arc Testnet, chain ID 5042002 |
| Treasury contract | `0xcf2c0ca484a6844e6b40940766badd428e66338f` |
| Deploy transaction | `0x336611e1a2b0888d84b1d8a37e3cc065240bad734b0e80de2109379a84e9ddad` |
| Explorer | https://explorer.testnet.arc.io/address/0xcf2c0ca484a6844e6b40940766badd428e66338f |
| Owner, pauser, rescuer | all `0x0Fc4b61f38aF54C08051E6Da8da97D2390E71bDc` (verified by onchain reads) |
| Settings | 10% reserve, 10,000 USDC per payment, 50,000 USDC global daily limit |
| State | Empty. Needs `setPayee` and a deposit before payments |
| Changes vs v3 | Daily windows snap to the current day after idle periods (fixes KI-1). Re-added payees keep their spending counters |
| Tests | 183 contract tests pass (35 new) |

The project's `.env` points at this testnet contract. The mainnet contract (v3) is unchanged and still has KI-1.

The payment's transaction hash was not provided to this document. It must be copied from the explorer for the hackathon submission (see section 12).

---

## 2. Problem and goals

### 2.1 Problem

Teams that let software spend money face three risks at once:
1. **Overspending**: a bug, a prompt injection, or a compromised agent drains funds.
2. **False confirmation**: an app shows "paid" before the chain proves it, or after a timeout it cannot actually verify.
3. **Trust in the wrong component**: an AI model, a browser, or a client-supplied number is allowed to decide who gets paid and how much.

### 2.2 Goals

| ID | Goal |
|---|---|
| G1 | The contract, not the app, enforces payee allowlist, per-payment cap, per-payee and global daily limits, reserve, and obligations. |
| G2 | The server decides price and recipient from its own catalogue. The browser and the AI never supply either. |
| G3 | A payment is "Confirmed" only after the transaction receipt is verified against the expected contract, recipient, amount, and request ID. |
| G4 | A retry, double click, or timeout never causes a second transfer. |
| G5 | The AI is advisory. A policy denial cannot be overridden by any AI output. |
| G6 | The same code runs on testnet and mainnet, selected by one setting, and fails closed if configured inconsistently. |
| G7 | The product is honest: fixtures are labelled, off-chain records are not called tamper-proof, and gaps are documented. |

### 2.3 Non-goals

- Custody of user funds by ArcPilot or Arc Studio. The owner's wallet holds all authority.
- Multi-signature or timelock administration (recommended for production, not built).
- Fiat on/off-ramps, bridging, or swaps.
- A hosted multi-tenant service. This version is one treasury per deployment.
- Automatic autonomous payments with no human review. Payments are prepared by the server and signed by the owner's wallet.
- Persistent database storage of payment history (see section 13).

---

## 3. Users

| Persona | Needs | How ArcPilot serves them |
|---|---|---|
| **Treasury owner** | Control spend, protect a reserve, prove what was paid | Dashboard, contract limits, review modal, audit log |
| **Operator / reviewer** | See requests, approve large ones, reconcile ambiguous payments | Agent Services, Payments, Audit Log views |
| **AI agent / service buyer** | Discover prices, request a service, get a clear answer | Public catalogue and request endpoints, pay-per-call endpoints |
| **Hackathon judge** | Verify real USDC moved on Arc Mainnet | Contract address, explorer links, receipt verification |

---

## 4. System overview

```
Browser (React, wagmi, ConnectKit)
  - reads treasury state from the contract (live reads only)
  - asks the server to evaluate and prepare a payment
  - owner wallet signs pay(); the browser verifies the receipt
        |  /api/*
        v
API server (Express, TypeScript)
  - catalogue: canonical price and recipient
  - spending policy engine (deterministic, pure)
  - AI advisory (Google AI Studio, advisory only)
  - payment preparation: idempotency, requestId, audit log
  - reconciler: re-checks ambiguous payments from the chain
        |  eth_call / wallet-signed transactions
        v
Arc (Mainnet 5042 or Testnet 5042002)
  - ArcPilotTreasury.sol: USDC treasury and policy enforcement
  - USDC ERC-20 at 0x3600...0000
```

| Layer | Location | Responsibility |
|---|---|---|
| Contract | `contracts/ArcPilotTreasury.sol` | Holds USDC, enforces all limits, emits payment events |
| Server | `server/` | Catalogue, policy, AI advice, preparation, audit, reconciliation |
| Frontend | `src/` | Dashboard, request flow, wallet signing, receipt verification |
| Shared | `shared/` | Types and the single network definition (`shared/network.ts`) |

### 4.1 Frontend views

| View | Purpose |
|---|---|
| Overview | Live balance, reserve, obligations, spendable, limits, status |
| Treasury | Detailed treasury state and policy values |
| Agent Services | Browse services, request one, see AI advice and policy verdict, review and sign payment |
| Agent Activity | Placeholder labelled "Development". A live log of agent requests is **Open** |
| Payments | Payment history with flow state and delivery status |
| Audit Log | Onchain payment records plus off-chain metadata, clearly separated |
| Settings | Network, contract, RPC, explorer and environment reference |

### 4.2 Trust boundaries

| Component | Trusted for | Never trusted for |
|---|---|---|
| Contract | Final enforcement of every limit | n/a |
| Server | Price, recipient, requestId, policy decision | Authorising a transfer (it cannot sign) |
| Browser | Showing information, relaying the wallet | Price, recipient, balances (it supplies only a snapshot the server sanity-checks) |
| AI model | Advice text | Any decision, address, price, or calldata |
| Receipt (verified) | Declaring a payment confirmed | n/a |

---

## 5. Functional requirements: smart contract

Source: `contracts/ArcPilotTreasury.sol`. Solidity 0.8.20, OpenZeppelin 5.1.0 (`Ownable2Step`, `Pausable`, `ReentrancyGuard`, `SafeERC20`).

### 5.1 Roles

| Role | Can | Cannot |
|---|---|---|
| Owner | `pay`, `withdraw`, set payees, obligations, reserve, caps, daily limit, pauser, rescuer; transfer ownership in two steps | Renounce ownership (disabled, reverts) |
| Pauser | `pause`, `unpause` | Move funds |
| Rescuer | `rescueToken` for any token that is not USDC | Touch USDC |
| Anyone | `deposit` (after approving USDC), read all views | Everything else |

### 5.2 Requirements

| ID | Requirement | Status |
|---|---|---|
| C-1 | `pay(to, amount, requestId, memo)` is owner-only, non-reentrant, and blocked while paused. | Done |
| C-2 | A `requestId` can be used once. Reuse reverts with `DuplicateRequestId`. | Done |
| C-3 | The recipient must be on the payee allowlist, or `NotAllowedPayee`. | Done |
| C-4 | An amount of zero reverts. An amount above `maxTxAmount` reverts (0 means no cap). | Done |
| C-5 | Global and per-payee daily limits are enforced in fixed 24-hour windows aligned to the window start (0 means no limit). | **Done in v4** (testnet). The mainnet contract (v3) still has KI-1. Windows are fixed 24-hour windows, see KI-13 |
| C-6 | Spendable = balance minus (active obligations + balance x reserveBps / 10000), floored at zero. A payment above spendable reverts. | Done |
| C-7 | `withdraw` is owner-only, blocked while paused, and limited to spendable. | Done |
| C-8 | `setPayee` on an existing payee preserves its spent-today counter and window start. | Done |
| C-9 | Obligations are tracked with a running total (constant-time reads). | Done |
| C-10 | `rescueToken` cannot move USDC. | Done |
| C-11 | Constructor rejects zero addresses, a non-contract USDC, and reserve above 10,000 bps. | Done |
| C-12 | Ownership uses a two-step transfer. `renounceOwnership` always reverts. | Done |
| C-13 | Each payment emits `PaymentExecuted(paymentId, to, amount, requestId, memo)` and is stored by index for paging (`getPayments`). | Done |
| C-14 | State is updated and the event emitted before the USDC transfer. | Done |

Key events: `PaymentExecuted`, `Deposited`, `Withdrawn`, `PayeeSet`, `PayeeRemoved`, `ObligationSet`, `ObligationRemoved`, `ReserveBpsSet`, `MaxTxAmountSet`, `GlobalDailyLimitSet`, `PauserSet`, `RescuerSet`, `TokenRescued`.

---

## 6. Functional requirements: server

### 6.1 Service catalogue

| ID | Requirement | Status |
|---|---|---|
| S-1 | The catalogue is the only source of service price and recipient. Prices are integer USDC base units. | Done |
| S-2 | Availability is derived by the server: inactive or not allowlisted is unavailable; above the auto-approve threshold (default 1 USDC) is approval-required; otherwise allowed. | Done |
| S-3 | The recipient defaults to `SELLER_ADDRESS`. On mainnet there is no fallback and an invalid value stops startup. | Done |

Demo services: Data Scraper (0.50 USDC, allowed), Deep Analysis (50 USDC, approval required), Prohibited Endpoint (150 USDC, unavailable), Spend Policy Recommendation (0.01 USDC), Audit Summary (0.005 USDC).

### 6.2 Deterministic spending policy

Pure function, no network, no AI. Checks run in a fixed order and return one reason code.

Order: stale snapshot, service known, service available and allowlisted, treasury paused, per-payment cap, daily limit, reserve and funds, approval threshold.

Reason codes (12): `POLICY_OK`, `APPROVAL_REQUIRED`, `SERVICE_NOT_FOUND`, `SERVICE_UNAVAILABLE`, `SERVICE_NOT_ALLOWLISTED`, `INVALID_AMOUNT`, `TX_LIMIT_EXCEEDED`, `DAILY_LIMIT_EXCEEDED`, `RESERVE_BREACH`, `INSUFFICIENT_FUNDS`, `TREASURY_PAUSED`, `STALE_STATE`.

| ID | Requirement | Status |
|---|---|---|
| P-1 | A snapshot older than 60 seconds is rejected with `STALE_STATE`. | Done |
| P-2 | Exact-limit requests pass and one base unit over fails, at every check. | Done |
| P-3 | The snapshot must be plausible (spendable not above balance, reserve not above balance, remaining not above limit, obligations not above balance) or the request is rejected. | Done |
| P-4 | The snapshot is browser-supplied and therefore only a sanity-checked input. The contract remains the real enforcement point. | Partial: the server does not yet read chain state itself (KI-5) |

### 6.3 AI advisory

| ID | Requirement | Status |
|---|---|---|
| A-1 | Provider is Google AI Studio via `@google/genai`. Key is `AI_STUDIO_API_KEY`. | Done |
| A-2 | Output must match a strict schema: `recommendation`, `serviceId`, `reasoning` (200 chars max), `warnings` (up to 3), `alternatives` (up to 3 catalogue IDs). | Done |
| A-3 | Output containing hex addresses or calldata-like strings is rejected. Alternatives must exist in the catalogue. | Done |
| A-4 | A provider outage, timeout, refusal, or malformed output yields "advisory unavailable" and the policy result still stands. | Done |
| A-5 | The AI verdict never changes the policy verdict. A denied request stays denied. | Done |
| A-6 | Request timeout is 30 seconds. | Done |

### 6.4 Payment preparation

`POST /api/prepare` runs a fixed pipeline: validate the idempotency key, resolve the service, take price and recipient from the catalogue, hash the payload, check the idempotency store, check snapshot freshness, evaluate policy, derive a `bytes32` request ID, record the preparation, and return a receipt.

| ID | Requirement | Status |
|---|---|---|
| R-1 | The same idempotency key with the same payload returns the same receipt (marked cached). | Done |
| R-2 | The same key with a different payload returns HTTP 409 `IDEMPOTENCY_KEY_CONFLICT`. | Done |
| R-3 | A denied request returns HTTP 422 and creates no payment record. | Done |
| R-4 | The request ID is derived server-side (SHA-256) and never accepted from the client. A zero request ID is rejected. | Done |
| R-5 | The receipt carries chain name and ID, contract, token, recipient, amount, request ID, and policy result, all from server config. | Done |
| R-6 | Idempotency and receipt stores expire entries after 24 hours. | Done |
| R-7 | Stores live in process memory. They are lost on restart. | Partial: see KI-3 |

### 6.5 Payment flow states

Flow: `Draft` to `PolicyChecked` to `Ready` to `Submitted` to `Confirmed`.
Exceptions: `Denied`, `ApprovalRequired`, `RejectedByWallet`, `Reverted`, `Cancelled`.
Reconciliation: `Unknown`.

Three independent axes are tracked and never merged: **flow state**, **onchain status**, and **service delivery** (`not-requested`, `pending`, `succeeded`, `failed`, `unknown`). A payment can be Confirmed while delivery is failed.

Error categories: `none`, `policy-denial`, `wallet-rejection`, `rpc-error`, `revert`, `verification-fail`, `timeout`, `service-failure`, `unknown`.

### 6.6 Reconciliation

| ID | Requirement | Status |
|---|---|---|
| RC-1 | A reconciler can re-check any `Submitted` or `Unknown` payment by its stored transaction hash. It never broadcasts a transaction. | Done |
| RC-2 | After 5 consecutive RPC failures a record is marked reconciliation-failed. | Done |
| RC-3 | The reconciler runs on a schedule. | **Open**: the loop exists but the server does not start it (KI-4). It runs only when `POST /api/payments/reconcile` is called with the write token. |

### 6.7 API surface

| Method and path | Auth | Purpose |
|---|---|---|
| `GET /api/catalogue`, `GET /api/catalogue/:id` | none | Read services |
| `POST /api/catalogue/request/:id` | none | Log a service request |
| `POST /api/catalogue/evaluate` | none | Run the deterministic policy |
| `POST /api/catalogue/recommend` | none | Policy plus AI advisory |
| `POST /api/prepare` | none | Prepare a payment receipt |
| `GET /api/payments`, `/:id`, `/:id/audit`, `/by-tx/:hash`, `/by-request/:id` | none | Read history and audit |
| `POST /api/payments/:id/submitted`, `/confirmed`, `/reverted`, `/unknown`, `/delivery` | write token | Update status |
| `POST /api/payments/reconcile` | write token | Run a reconciliation pass |
| `GET /api/agent/health`, `/treasury-status` | none | Health and static config |
| `POST /api/agent/recommend-spend`, `/audit-summary` | pay-per-call | Paid agent endpoints (x402) |

Write endpoints compare the token in constant time. `/confirmed` also checks that the reported recipient, amount, and request ID match the stored preparation.

### 6.8 Pay-per-call agent endpoints

Two endpoints are priced in USDC (0.01 and 0.005) and use the Circle Gateway Nanopayments (x402) protocol through an adapter boundary: `sim` (default, no real money), `testnet`, `mainnet` (also requires `MAINNET_CONFIRMED=true`). This flow is separate from treasury payments. Status: Done for `sim`; the mainnet adapter has not been exercised.

---

## 7. Functional requirements: frontend

### 7.1 Treasury state

| ID | Requirement | Status |
|---|---|---|
| F-1 | Treasury figures come from live contract reads in one batch, refreshed every 15 seconds. | Done |
| F-2 | Reads happen only when the wallet is connected on the configured Arc network. Otherwise the UI shows a clear state (disconnected, wrong network, no contract, loading, error). | Done |
| F-3 | All money is `bigint` base units. No floating-point arithmetic on balances. | Done |
| F-4 | Native gas balance and USDC balance are never shown as two amounts. One USDC figure is shown. | Done |
| F-5 | Fixture ("dev") data is available on testnet only, labelled as development data, and is impossible to enable on mainnet. | Done |

### 7.2 Request and review flow

| ID | Requirement | Status |
|---|---|---|
| F-6 | Requesting a service sends only a service ID, an intent text, and the live snapshot. It never sends price, recipient, or calldata. | Done |
| F-7 | If live treasury state is unavailable, the request is blocked and the reason is shown. A fixture is never substituted. | Done |
| F-8 | The recommendation panel shows service and canonical price, AI advisory, policy verdict with reason code, and budget (spendable, daily remaining). | Done |
| F-9 | "Review Payment" appears only when the deterministic policy allows. Approval-required services show "Request Approval" instead. | Done |
| F-10 | The review modal shows chain and chain ID, USDC address, contract address, recipient and service, exact USDC amount, request ID, policy limits, and a notice that policy is rechecked at payment time. | Done |

### 7.3 Execution and confirmation

| ID | Requirement | Status |
|---|---|---|
| X-1 | Pre-flight checks block submission unless: wallet connected, wallet on the receipt's chain, receipt chain equals the app's configured chain, receipt contract equals the app's configured contract, connected wallet equals the contract owner, and the request ID is a valid `bytes32`. | Done |
| X-2 | If the owner address has not loaded yet, submission is blocked (fail safe). | Done |
| X-3 | The transaction is built only from the server receipt. The user cannot edit recipient, amount, or request ID. | Done |
| X-4 | Confirmation requires a verified receipt: correct contract, EVM status success, a `PaymentExecuted` event with the expected recipient, amount, and request ID, and a matching USDC `Transfer` log. | Done |
| X-5 | If no receipt arrives within 120 seconds, the state becomes `Unknown`, the hash is kept, and no second payment is submitted. | Done |
| X-6 | A wallet rejection is recorded as `RejectedByWallet`, not as a failed payment. | Done |
| X-7 | Explorer links are generated only for the configured network. | Done |

### 7.4 Interface standards

Restrained motion that respects reduced-motion preferences; each payment state has a distinct label; the network and "real money" status are always visible (a Mainnet badge and a warning on the landing screen).

---

## 8. Network and configuration

### 8.1 Single network definition

`shared/network.ts` is the only place chain facts live.

| Field | Mainnet | Testnet |
|---|---|---|
| Chain ID | 5042 | 5042002 |
| RPC | https://rpc.mainnet.arc.io | https://rpc.testnet.arc.io |
| Explorer | https://explorer.arc.io | https://explorer.testnet.arc.io |
| USDC (ERC-20, 6 decimals) | `0x3600...0000` | same |

Source: official Arc documentation. Selection: `VITE_ARC_NETWORK` for the browser (baked at build time) and `ARC_NETWORK` for the server (defaults to `VITE_ARC_NETWORK`, then testnet). An unrecognised value throws instead of silently choosing testnet.

### 8.2 Fail-closed mainnet rules

| ID | Rule | Status |
|---|---|---|
| N-1 | The server refuses to start on mainnet without `VITE_ARCPILOT_CONTRACT`, `ARCPILOT_WRITE_TOKEN`, and `SELLER_ADDRESS`. | Done |
| N-2 | On mainnet there is no fallback to a testnet contract and no default recipient. | Done |
| N-3 | Demo payment records and fixture mode are disabled on mainnet. | Done |
| N-4 | The browser blocks any receipt whose chain or contract differs from its own configuration. | Done |

### 8.3 Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `VITE_ARC_NETWORK` | build | `testnet` (default) or `mainnet` |
| `VITE_ARCPILOT_CONTRACT` | build and server | Treasury contract address |
| `VITE_WALLETCONNECT_PROJECT_ID` | build | WalletConnect QR flow |
| `ARC_NETWORK` | server | Optional override |
| `SELLER_ADDRESS` | server | Recipient of catalogue payments |
| `ARCPILOT_WRITE_TOKEN` | server | Protects status-update endpoints |
| `ALLOWED_ORIGIN` | server | CORS origin (default `http://localhost:5173`) |
| `AI_STUDIO_API_KEY`, `AI_STUDIO_MODEL` | server | AI advisory |
| `PAYMENT_ADAPTER`, `MAINNET_CONFIRMED` | server | Pay-per-call adapter selection |
| `PORT`, `AGENT_SERVER_PORT` | server | Listening port |

No private key is ever read by the app or server. Secrets are never placed under a `VITE_` name.

---

## 9. Security requirements

### 9.1 Properties and how each is evidenced

| Property | Mechanism | Evidence |
|---|---|---|
| Denied requests move no funds | Policy denies before any record or transaction; contract also reverts | E2E scenario 2; contract revert tests |
| Duplicate requests are blocked | Idempotency key plus payload hash; contract `requestIdUsed` | E2E scenario 5; contract tests |
| Status comes from verified receipts | Receipt verifier; timeouts become `Unknown` | 55 verifier tests; E2E scenario 6 |
| AI cannot bypass policy | Policy is computed first and separately; AI output is schema-validated and advisory | 75 AI tests; E2E scenario 9 |
| Browser cannot set price or recipient | Server resolves both from the catalogue | Preparation tests |
| Reserve and obligations protect funds | Spendable formula in the contract and the policy | Boundary and fuzz tests |
| No wrong-network payment | Chain and contract checks in the browser and server | 8 server and 15 frontend network and live-state tests |

### 9.2 Review history

An internal review at maximum depth examined the contract, server, and frontend and produced 24 findings: 0 critical, 3 high, 9 medium, 12 low. All high and medium findings were fixed with regression tests, along with several low findings (see `docs/security-review.md`). Fixed highs: per-payee spend counter reset by `setPayee`; write endpoints open when the token was unset; wildcard CORS.

**This is not an independent audit.** One additional defect was found afterwards (KI-1), in a change made during that remediation.

A second maximum-depth review on 2026-12-03 covered the KI-1 fix. It found (a) that removing and re-adding a payee restarted its daily counter, fixed the same day with tests; (b) the fixed-window 2x property, accepted and documented as KI-13; and (c) defects in the superseded v1 contract, recorded as KI-14. Static analysis found no High issues; its two Medium divide-before-multiply notes are the intentional round-down to whole days. Both reviewers' reports were reviewed and the full contract suite passed (183 tests).

### 9.3 Threats considered

| Threat | Control |
|---|---|
| Compromised or confused AI | Advisory only; cannot supply addresses or prices; output validated |
| Replay or double click | Request ID uniqueness onchain; idempotency offchain |
| Crafted snapshot from a client | Plausibility checks; contract is the real boundary |
| Wrong network or contract | Fail-closed config; browser receipt guards |
| Fake success after a timeout | `Unknown` state, hash kept, reconciler, no auto-resubmit |
| Owner key compromise | Not fully mitigated: owner can `withdraw` spendable funds without daily limits (KI-2) |
| Prompt injection via intent text | Intent is length-limited and sanitised; AI output cannot carry addresses |

---

## 10. Non-functional requirements

| Area | Requirement | Status |
|---|---|---|
| Correctness | All money in integer base units; policy boundaries tested at limit and limit plus 1 | Done |
| Performance | Treasury reads batched; refresh every 15 s; AI call timeout 30 s | Done |
| Availability | API cold start on free hosting can take about a minute | Accepted |
| Observability | Request log without personal data; network printed at startup | Partial |
| Accessibility | Reduced-motion respected; status conveyed by text and not only color | Partial |
| Portability | Server runs under Bun or Node (`tsx`) | Done |
| Maintainability | Contract, policy, and AI are separate modules with their own test suites | Done |

---

## 11. Testing and acceptance

Last full run: 2026-11-03, plus 15 UI and 8 server tests for the network change.

| Suite | Command | Count | Result |
|---|---|---|---|
| Contract (Foundry) | `bun run test:contracts` | 148 | Pass |
| Spending policy | `bun run test:spending-policy` | 65 | Pass |
| Payment preparation | `bun run test:payment-prepare` | 79 | Pass |
| AI advisory | `bun run test:ai-recommend` | 75 | Pass |
| Reconciler | `bun run test:reconciler` | 42 | Pass |
| Security regressions | `bun run test:audit-fixes` | 41 | Pass |
| Network selection | `bun run test:network` | 8 | Pass |
| Frontend (Vitest) | `bun run test:ui` | 334 | Pass |
| End-to-end scenarios | `bun run test:e2e` | 9 | Pass (testnet, mock receipts) |

The nine end-to-end scenarios are: successful low-cost payment, policy denial, spending boundary, reserve protection, duplicate submission, ambiguous transaction, service failure after payment, wrong network, AI failure.

Limits of this evidence: end-to-end scenarios ran against the testnet deployment and used mock receipts for confirmation; they did not broadcast. The mainnet payment is evidenced by contract state (payment count 1, 0.005 USDC), not by an automated test. The contract suite did not cover a long idle period, which is how KI-1 was missed.

### 11.1 Acceptance criteria for release

| # | Criterion | Met |
|---|---|---|
| 1 | Contract deployed on Arc Mainnet and reads match constructor settings | Yes |
| 2 | Seller allowlisted and at least one USDC payment executed through the contract | Yes (payment count 1) |
| 3 | Receipt for that payment verified against expected recipient, amount, and request ID | Open: tx hash not recorded here |
| 4 | Roles reviewed and rotated for production | No (KI-2) |
| 5 | No open critical or high issue | **Mostly**: none known in the current contract. The deployed mainnet contract still has KI-1 (medium); KI-13 is accepted |
| 6 | Live app reachable at a public URL | Open: not deployed from this environment |

---

## 12. Deployment and operations

### 12.1 Contract deployment (done)

Deployed to Arc Mainnet by the owner from their own wallet using Foundry. Constructor: owner, pauser, rescuer, USDC, reserve 1000 bps, per-payment cap 10,000 USDC, global daily limit 50,000 USDC. Post-deploy reads were checked against these values.

Owner runbook (all use `cast` with the owner key from an environment variable, never pasted inline):
1. `setPayee(seller, label, dailyLimitBaseUnits)` to allowlist a recipient.
2. `approve` USDC to the treasury, then `deposit(amount)`.
3. `pay` through the app, or `setObligation`, `setReserveBps`, `setMaxTxAmount`, `setGlobalDailyLimit` as needed.
4. `transferOwnership` then `acceptOwnership` from the new owner; `setPauser`, `setRescuer` to dedicated addresses.

### 12.2 App hosting options

| Option | Fit |
|---|---|
| Hugging Face Docker Space | Runs API and UI together via `bun run start`. Public by design. Not used so far (declined). |
| Render (API) plus Vercel (UI) | API: `npm install --legacy-peer-deps`, start `npm run start:api`. UI: Vite preset, same install flag, `vercel.json` rewrite of `/api/*` to the API host. |
| Any Node host | `npm run start:api` with the environment variables above |

The API must be a long-lived process because idempotency and payment history are in memory. Serverless functions are not suitable.

### 12.3 Hackathon submission checklist

Required by the program: Arc Studio project URL, link to the live app, contract address and one example transaction hash on explorer.arc.io, public repository, video walkthrough showing the build and the mainnet transaction, short description, and a public builder profile. Real USDC moving through the contract on mainnet carries the highest scoring weight.

| Item | Status |
|---|---|
| Contract address | Done |
| Example transaction hash | Open: copy from explorer (payment 0, 2026-11-03 06:25 UTC) |
| Public repo | Done |
| Live app link | Open |
| Video walkthrough | Open |
| Description and builder profile | Open |

---

## 13. Known issues and limitations

| ID | Severity | Issue | Impact | Recommended action |
|---|---|---|---|---|
| KI-1 | **Medium** | After an idle period, the daily-limit window advances by only one day per payment instead of snapping to the current day. Reproduced in a Foundry probe: after 6 idle days, six payments of 100 USDC all passed against a 100 USDC global and per-payee limit. Affects global and per-payee limits. The deployed mainnet contract has this behaviour. | Daily limits can be exceeded by up to the number of idle days. Owner-only, so it weakens the limit as a guard against mistakes and automation, not against an outsider. | **Fixed in v4 (testnet, 2026-12-03)** with 35 regression tests, including a fuzz over idle lengths. The mainnet contract is not changed. Redeploy the fixed source to mainnet when you have funds for gas. Current mainnet exposure is small (0.065 USDC held). |
| KI-2 | Medium | Owner, pauser, and rescuer are one key. `withdraw` is not subject to daily limits. No multisig or timelock. | A stolen owner key can drain spendable funds. | Multisig owner, separate pauser and rescuer before holding meaningful funds. |
| KI-3 | Medium | Idempotency store and payment log are in process memory. | Restart loses them. The contract's `requestId` check still prevents a second transfer. | Persist to a database (for example Postgres or Redis). |
| KI-4 | Medium | The scheduled reconciler is not started by the server. | An `Unknown` payment is resolved only when someone calls the reconcile endpoint. | Start the loop at boot and persist its state. |
| KI-5 | Medium | The server trusts a browser-supplied treasury snapshot (sanity-checked only). | A tampered client can get a misleading policy preview. It cannot move funds, since the contract enforces limits. | Have the server read chain state itself before every evaluation. |
| KI-6 | Low | The browser has no write token, so server status endpoints are not updated by browser-driven payments. | Server-side history may lag the chain. The onchain record is the source of truth. | Let the server verify receipts itself by hash instead of trusting the client. |
| KI-7 | Low | No UI for payee, obligation, reserve, or limit administration. The component exists but is not wired and does not verify the owner. | Admin actions require `cast`. | Build an owner-gated admin view. |
| KI-8 | Low | If USDC blocklists an address, a transfer can revert without a receipt (per Arc documentation). | The app would show `Unknown` rather than `Reverted`. | Detect and explain this case; reconcile by checking chain state. |
| KI-9 | Low | The AI model default is a floating alias. Provider capacity has varied during testing. | Advisory may be unavailable at times. Policy is unaffected. | Pin a model and add a fallback. |
| KI-10 | Low | Production bundle failed to finish in the 4 GB build sandbox (out of memory). Typecheck and tests pass. | Host builds are untested. | Verify on the chosen host. |
| KI-11 | Info | Older contracts remain in the repository and on testnet (`ArcPilot.sol` v1, treasury v2 and v3). Contract source is not confirmed verified on the explorer. | Confusion risk. | Mark superseded, verify the mainnet source. |
| KI-13 | Medium | Daily limits are fixed 24-hour windows. A full-limit payment just before a window boundary and another just after it can total up to 2x the limit within minutes. True of every version, and the same bound applies whether windows are epoch aligned or restart at the first payment. A review rated it High under a stricter reading ("limit per rolling 24 hours"). | Short bursts above the daily limit, owner-only. The limit still holds per window. | Accepted and documented (2026-12-03) by the owner. A rolling-window design (for example a leaky bucket) would remove it and is on the roadmap. Tests named `test_KnownFixedWindowProperty_*` assert the behaviour. |
| KI-14 | Info | The superseded v1 `ArcPilot.sol` still has defects the current contract fixed: owner can renounce ownership and lock all USDC (rated Critical by a review), `setPayee` resets spending counters, and `payeeCount` overcounts re-added payees. | Not used by the app. A previous v1 deployment exists on testnet. | Do not fund or use v1. Consider deleting `ArcPilot.sol` from the repo. |
| KI-12 | Info | Not independently audited. | See section 9.2. | Obtain an independent audit before significant funds. |

---

## 14. Roadmap

| Phase | Items |
|---|---|
| Now | KI-1 is fixed on testnet (v4); redeploy it to mainnet when gas is available; record the mainnet transaction hash; deploy the app; produce the submission video |
| Next | Multisig owner and separate roles (KI-2); database persistence (KI-3); scheduled reconciliation (KI-4); server-side chain reads and receipt verification (KI-5, KI-6) |
| Later | Owner admin UI (KI-7); rate limiting; per-agent budgets; multiple treasuries; independent audit; contract verification on the explorer |

## 15. Open questions

1. Which hosting option will serve the public app, and who owns its secrets?
2. Should daily limits also apply to `withdraw`, or is owner withdrawal intentionally unrestricted?
3. Is human approval for "approval required" services to be recorded onchain, or kept off-chain?
4. What reserve, cap, and daily limit values are right for a production treasury?
5. Should the pay-per-call agent endpoints be enabled on mainnet, given they are a separate payment path?

## 16. Glossary

| Term | Meaning |
|---|---|
| Base units | USDC amount as an integer with 6 decimals (1 USDC = 1,000,000) |
| Reserve | Share of the balance (basis points) that cannot be spent |
| Obligation | A committed amount that reduces spendable funds |
| Spendable | Balance minus obligations minus reserve, never below zero |
| Request ID | Unique `bytes32` per payment; the contract accepts each once |
| Idempotency key | Client token that makes a retry return the same preparation |
| Snapshot | A read of treasury state used for a policy decision |
| Flow state | Where a payment is in its lifecycle |
| Reconciliation | Re-checking an ambiguous payment against the chain without paying again |
| x402 | HTTP 402 pay-per-call protocol used for the agent endpoints |
