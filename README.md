# AgentPay Router

**Budget-capped model routing for AI agents, with a Stellar receipt for every paid call.**

In 2026, agents got wallets — x402 and agent payments went live on Stellar.
But an agent that *can* pay also needs a spending policy: a hard cap it cannot
exceed, routing that prefers free and cheap models, and an audit trail anyone
can verify. AgentPay Router is that policy layer for LLM spend.

![Dashboard](dashboard.jpg)

## What it does

1. **Routes by task, quality and price.** Each call declares a task type
   (`chat` / `code` / `reasoning` / `vision`) and a minimum quality (0–10).
   The router picks the *cheapest* tier that meets the quality floor —
   free tier first, then budget, then frontier.
2. **Enforces a hard budget cap.** If the cheapest capable tier would exceed
   the remaining budget, the call is **downgraded to the free tier** or
   **rejected** (`402 BUDGET_EXCEEDED`) — never silently overspent.
3. **Settles paid calls on Stellar.** Every paid-tier call sends a small
   Stellar testnet payment whose memo is the SHA-256 hash of the call record
   (id, tier, model, cost, timestamp). Anyone can verify on-chain that the
   agent spent what it claims, without trusting its logs.
4. **Never fakes a receipt.** If Horizon is unreachable, the receipt stays
   `queued` in a local outbox and the dashboard labels it *not on-chain yet*.
   A tx hash is only shown after Horizon accepts the transaction.

## On-chain evidence (testnet)

- Account: [`GBBREOBUBHQWSAIASMDORFLCLILUCSKZAYQ5O6CBY7ABFF4ARGWKQZNC`](https://stellar.expert/explorer/testnet/account/GBBREOBUBHQWSAIASMDORFLCLILUCSKZAYQ5O6CBY7ABFF4ARGWKQZNC)
- Receipt tx 1: [`fc417f7220340c80fb9444d30b161c7cc9462e3c69081484b2313768a324812a`](https://stellar.expert/explorer/testnet/tx/fc417f7220340c80fb9444d30b161c7cc9462e3c69081484b2313768a324812a) (memo type: hash)
- Receipt tx 2: [`1b7acb4050f72dd5b1ec1470cdcf1700cd19b7f5706c9458b0f8da6f331e8bdf`](https://stellar.expert/explorer/testnet/tx/1b7acb4050f72dd5b1ec1470cdcf1700cd19b7f5706c9458b0f8da6f331e8bdf)

## How to run

Requirements: Node.js ≥ 18. No API key, no account, no config needed for the demo.

```bash
npm install
npm start          # → http://localhost:8787
```

Then, in a second terminal, run the scripted demo (free call → paid call with
on-chain receipt → budget-exhausted downgrade):

```bash
npm run demo
npm test           # 10 unit tests: routing, budget cap, receipts, store
```

On first start the app creates a Stellar **testnet** keypair, funds it via
Friendbot, and stores the secret in `.env` (gitignored, mode 600). If the
network is unavailable the demo still runs; receipts queue locally and are
labelled as such.

### Optional: real model calls

The default provider is a deterministic mock so the demo runs offline and
free. To serve budget/quality tiers from any OpenAI-compatible endpoint:

```bash
OPENAI_API_KEY=... OPENAI_BASE_URL=https://api.openai.com/v1 \
BUDGET_MODEL=<cheap-model> QUALITY_MODEL=<frontier-model> npm start
```

Keys are read from the environment only and are never written to the repo.
Without a key, paid tiers fall back to the mock and the API response says so
(`note: "OPENAI_API_KEY not set; served by mock fallback"`) — the routing,
budget and receipt logic under test is identical either way.

## API

| Endpoint | Description |
|---|---|
| `GET /api/state` | Budget, tiers, Stellar account, recent calls + receipts |
| `POST /api/call` | `{prompt, taskType, minQuality, maxLatencyMs?, allowDowngrade?}` → routed answer, cost, receipt. `402` when the cap rejects the call |
| `POST /api/budget` | `{limitUsd}` → set the hard cap |

## Architecture

```
agent / user
    │  POST /api/call {taskType, minQuality, prompt}
    ▼
┌──────────────┐   cheapest tier meeting quality floor   ┌────────────────┐
│   Router     │ ──────────────────────────────────────▶ │ free / budget / │
│  (policy)    │   hard cap: downgrade or reject        │ quality provider│
└──────┬───────┘                                          └────────────────┘
       │ paid call
       ▼
┌──────────────┐   0.0001 XLM payment, memo = SHA-256(call record)
│   Stellar    │ ──────────────────────────────────────▶ Horizon testnet
│   receipt    │   queued locally if offline (labelled)   (verifiable tx)
└──────────────┘
```

- `src/router.js` — pure routing policy (tiers, quality floors, budget cap). Fully unit-tested.
- `src/providers.js` — pluggable providers: offline mock + OpenAI-compatible.
- `src/stellar.js` — testnet keypair, Friendbot funding, receipt payments.
- `src/store.js` — JSON state: budget, call log, receipt outbox.
- `server.js` — zero-framework HTTP API + dashboard hosting.
- `public/index.html` — dashboard: budget bar, tier table, call log with explorer links.

## Who is it for / market fit

Anyone running agents that call paid models: indie hackers with a $20/month
API budget, teams that need per-agent spend limits, and platforms that want
auditable agent payments as x402-style flows go mainstream. The free-first
routing alone typically cuts model spend by sending routine tasks to
free-quota models; the cap + on-chain receipts make the remaining spend safe
to automate.

## Honest status & roadmap

Working now: routing policy, hard cap with downgrade/reject, dashboard,
testnet receipts with offline queue, unit tests, zero-config demo.
Mocked: model answers in the default demo (real providers plug in via env).
Next: mainnet settlement via x402, per-agent sub-budgets, receipt batching
(one tx per N calls), and price-oracle-based tier pricing.

## License

MIT
