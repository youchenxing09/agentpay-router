// CLI demo: three calls that show the whole story —
// 1) free tier serves a chat task at $0
// 2) a reasoning task routes to the paid budget tier and settles a
//    Stellar testnet receipt (real tx hash, verifiable on stellar.expert)
// 3) with the budget cap nearly exhausted, the same task is downgraded
//    to the free tier instead of overspending
// Run: npm run demo   (server does not need to be running)
const BASE = process.env.BASE_URL || "http://localhost:8787";

async function call(body) {
  const resp = await fetch(`${BASE}/api/call`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return resp.json();
}

async function setBudget(limitUsd) {
  await fetch(`${BASE}/api/budget`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ limitUsd }),
  });
}

const show = (label, r) => {
  if (!r.ok) return console.log(`${label}: REJECTED ${r.code} — ${r.reason}`);
  const c = r.call;
  console.log(`${label}: tier=${c.tierId} model=${c.model} cost=$${c.costUsd.toFixed(4)} ` +
    `downgraded=${c.downgraded} receipt=${c.receipt.status}` +
    (c.receipt.txHash ? `\n  tx: ${c.receipt.explorerUrl}` : ""));
};

await setBudget(1.0);
show("1 chat q6   ", await call({ taskType: "chat", minQuality: 6, prompt: "Say hello in one line." }));
show("2 reasoning ", await call({ taskType: "reasoning", minQuality: 7, prompt: "Plan a 3-step budget review." }));
await setBudget(0.00001); // cap nearly exhausted
show("3 reasoning ", await call({ taskType: "reasoning", minQuality: 7, prompt: "Plan a 3-step budget review." }));
await setBudget(1.0);
console.log("\nDashboard:", BASE);
