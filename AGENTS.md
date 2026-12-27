# AgentPay Router — run instructions for judges/agents

- Install: `npm install` (Node ≥ 18, one dependency: @stellar/stellar-sdk)
- Start demo: `npm start` → http://localhost:8787 (zero config, no API key)
- Scripted demo: `npm run demo` (server must be running)
- Tests: `npm test`
- Env vars (all optional): `PORT`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`,
  `BUDGET_MODEL`, `QUALITY_MODEL`, `STELLAR_TESTNET_SECRET`
- On first start a Stellar testnet keypair is auto-created in `.env`
  (gitignored) and funded via Friendbot. Receipts are testnet-only.
- Runtime state lives in `data/state.json` (gitignored). Delete it to reset.
