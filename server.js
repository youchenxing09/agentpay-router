// AgentPay Router — budget-capped model routing for AI agents, with a
// Stellar testnet receipt for every paid call. Zero-config demo:
//   npm install && npm start   →   http://localhost:8787
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { route, TIERS } from "./src/router.js";
import { callProvider } from "./src/providers.js";
import { Store } from "./src/store.js";
import { callHash, ensureFunded, loadOrCreateKeypair, sendReceipt } from "./src/stellar.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8787;
const store = new Store(join(ROOT, "data", "state.json"));
const keypair = loadOrCreateKeypair(join(ROOT, ".env"));

let stellarReady = false;
ensureFunded(keypair.publicKey())
  .then(() => { stellarReady = true; console.log(`Stellar testnet account ready: ${keypair.publicKey()}`); })
  .catch((e) => console.warn(`Stellar testnet unreachable (${e.message}); receipts will queue locally.`));

async function settleReceipt(call) {
  if (call.costUsd <= 0) return { status: "free", note: "Free tier: no payment to settle" };
  try {
    if (!stellarReady) await ensureFunded(keypair.publicKey()).then(() => { stellarReady = true; });
    try {
      return await sendReceipt(keypair, call);
    } catch {
      // One retry for transient Horizon/network blips before queueing.
      await new Promise((r) => setTimeout(r, 1200));
      return await sendReceipt(keypair, call);
    }
  } catch (e) {
    // Offline / Horizon error: queue honestly, never fake a hash.
    return { status: "queued", callHash: callHash(call), error: String(e.message || e).slice(0, 160) };
  }
}

async function handleCall(body) {
  const decision = route(body, store.budget());
  if (!decision.ok) return { status: 402, json: { ok: false, code: decision.code, reason: decision.reason } };

  const result = await callProvider(decision.tier, body);
  const call = {
    id: randomUUID(),
    ts: new Date().toISOString(),
    taskType: body.taskType || "chat",
    promptPreview: String(body.prompt || "").slice(0, 80),
    tierId: decision.tier.id,
    model: result.model,
    provider: result.provider,
    simulated: result.simulated,
    downgraded: decision.downgraded,
    routeReason: decision.reason,
    estTokens: decision.estTokens.total,
    costUsd: decision.estCostUsd,
    latencyMs: result.latencyMs,
    receipt: { status: "pending" },
  };
  store.addCall(call);
  call.receipt = await settleReceipt(call);
  store.updateCall(call.id, { receipt: call.receipt });
  return { status: 200, json: { ok: true, answer: result.text, note: result.note || null, call, budget: store.budget() } };
}

function stateJson() {
  return {
    budget: { ...store.budget(), remainingUsd: Math.max(0, store.budget().limitUsd - store.spentUsd) },
    tiers: TIERS.map(({ id, label, model, pricePer1kUsd, quality, latencyMs }) =>
      ({ id, label, model, pricePer1kUsd, quality, latencyMs })),
    stellar: {
      network: "testnet",
      account: keypair.publicKey(),
      explorerUrl: `https://stellar.expert/explorer/testnet/account/${keypair.publicKey()}`,
      ready: stellarReady,
    },
    calls: [...store.state.calls].reverse().slice(0, 50),
  };
}

const server = createServer(async (req, res) => {
  const send = (status, body, type = "application/json") => {
    res.writeHead(status, { "Content-Type": type });
    res.end(type === "application/json" ? JSON.stringify(body) : body);
  };
  try {
    if (req.method === "GET" && req.url === "/") {
      return send(200, await readFile(join(ROOT, "public", "index.html"), "utf8"), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && req.url === "/api/state") return send(200, stateJson());
    if (req.method === "POST" && (req.url === "/api/call" || req.url === "/api/budget")) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw || "{}");
      if (req.url === "/api/budget") {
        store.setBudgetLimit(Number(body.limitUsd));
        return send(200, { ok: true, budget: store.budget() });
      }
      const { status, json } = await handleCall(body);
      return send(status, json);
    }
    return send(404, { ok: false, reason: "not found" });
  } catch (e) {
    return send(500, { ok: false, reason: String(e.message || e) });
  }
});

server.listen(PORT, () => console.log(`AgentPay Router → http://localhost:${PORT}`));
