import { test } from "node:test";
import assert from "node:assert/strict";
import { route, estimateTokens, TIERS } from "../src/router.js";
import { callHash } from "../src/stellar.js";
import { Store } from "../src/store.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const rich = { limitUsd: 10, spentUsd: 0 };

test("routes chat at quality 6 to the free tier (cheapest capable)", () => {
  const d = route({ taskType: "chat", prompt: "hi", minQuality: 6 }, rich);
  assert.equal(d.ok, true);
  assert.equal(d.tier.id, "free");
  assert.equal(d.estCostUsd, 0);
});

test("routes reasoning at quality 7 to budget, not quality tier", () => {
  const d = route({ taskType: "reasoning", prompt: "prove it", minQuality: 7 }, rich);
  assert.equal(d.ok, true);
  assert.equal(d.tier.id, "budget");
  assert.ok(d.estCostUsd > 0);
});

test("vision cannot use free tier (quality 0)", () => {
  const d = route({ taskType: "vision", prompt: "describe", minQuality: 6 }, rich);
  assert.equal(d.ok, true);
  assert.notEqual(d.tier.id, "free");
});

test("hard budget cap downgrades to free instead of overspending", () => {
  const broke = { limitUsd: 0.0001, spentUsd: 0.0001 };
  const d = route({ taskType: "reasoning", prompt: "x".repeat(400), minQuality: 7 }, broke);
  assert.equal(d.ok, true);
  assert.equal(d.tier.id, "free");
  assert.equal(d.downgraded, true);
  assert.equal(d.estCostUsd, 0);
});

test("hard budget cap rejects when downgrade is disabled", () => {
  const broke = { limitUsd: 0, spentUsd: 0 };
  const d = route(
    { taskType: "code", prompt: "write code", minQuality: 7, allowDowngrade: false }, broke);
  assert.equal(d.ok, false);
  assert.equal(d.code, "BUDGET_EXCEEDED");
});

test("impossible quality/latency combo is rejected with a reason", () => {
  const d = route({ taskType: "chat", prompt: "hi", minQuality: 10, maxLatencyMs: 100 }, rich);
  assert.equal(d.ok, false);
  assert.equal(d.code, "NO_CAPABLE_TIER");
});

test("token estimate grows with prompt length", () => {
  assert.ok(estimateTokens("x".repeat(4000)).total > estimateTokens("x").total);
});

test("call hash is deterministic and changes with cost", () => {
  const a = { id: "1", tierId: "budget", model: "m", costUsd: 0.001, ts: "t" };
  assert.equal(callHash(a), callHash({ ...a }));
  assert.notEqual(callHash(a), callHash({ ...a, costUsd: 0.002 }));
  assert.match(callHash(a), /^[0-9a-f]{64}$/);
});

test("store tracks spend and queued receipts", () => {
  const dir = mkdtempSync(join(tmpdir(), "agentpay-"));
  const s = new Store(join(dir, "state.json"));
  s.setBudgetLimit(1);
  s.addCall({ id: "a", costUsd: 0.25, receipt: { status: "queued" } });
  s.addCall({ id: "b", costUsd: 0, receipt: { status: "free" } });
  assert.equal(s.spentUsd, 0.25);
  assert.equal(s.budget().limitUsd, 1);
  assert.deepEqual(s.queuedReceipts().map((c) => c.id), ["a"]);
  s.updateCall("a", { receipt: { status: "onchain", txHash: "abc" } });
  assert.equal(s.queuedReceipts().length, 0);
});

test("every tier declares quality for all task types", () => {
  for (const t of TIERS) {
    for (const k of ["chat", "code", "reasoning", "vision"]) {
      assert.equal(typeof t.quality[k], "number", `${t.id}.${k}`);
    }
  }
});
