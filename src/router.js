// Routing policy: pick the cheapest model tier that meets the quality floor
// for a task, subject to a hard budget cap. Pure functions, fully unit-tested.

export const TIERS = [
  {
    id: "free",
    label: "Free tier (mock / free-quota models)",
    provider: "mock",
    model: "free-mini",
    // USD per 1k tokens (input+output blended estimate)
    pricePer1kUsd: 0,
    quality: { chat: 6, code: 5, reasoning: 4, vision: 0 },
    latencyMs: 900,
  },
  {
    id: "budget",
    label: "Budget tier (low-cost hosted models)",
    provider: "openai-compatible",
    model: process.env.BUDGET_MODEL || "budget-mini",
    pricePer1kUsd: 0.0004,
    quality: { chat: 8, code: 7, reasoning: 7, vision: 6 },
    latencyMs: 1400,
  },
  {
    id: "quality",
    label: "Quality tier (frontier models)",
    provider: "openai-compatible",
    model: process.env.QUALITY_MODEL || "quality-max",
    pricePer1kUsd: 0.006,
    quality: { chat: 10, code: 10, reasoning: 10, vision: 9 },
    latencyMs: 2600,
  },
];

export const TASK_TYPES = ["chat", "code", "reasoning", "vision"];

/** Rough token estimate: ~4 chars/token, plus a fixed reply allowance. */
export function estimateTokens(prompt) {
  const input = Math.max(1, Math.ceil(String(prompt || "").length / 4));
  const output = 220;
  return { input, output, total: input + output };
}

export function estimateCostUsd(tier, tokens) {
  return (tokens.total / 1000) * tier.pricePer1kUsd;
}

/**
 * Decide where a call goes.
 * @param {object} req { taskType, prompt, minQuality (0-10), maxLatencyMs, allowDowngrade }
 * @param {object} budget { limitUsd, spentUsd }
 * @returns {{ok:true, tier, estTokens, estCostUsd, reason, downgraded:boolean}
 *          | {ok:false, code:string, reason:string}}
 */
export function route(req, budget, tiers = TIERS) {
  const taskType = TASK_TYPES.includes(req.taskType) ? req.taskType : "chat";
  const minQuality = req.minQuality ?? 6;
  const tokens = estimateTokens(req.prompt);
  const remaining = Math.max(0, budget.limitUsd - budget.spentUsd);

  const capable = tiers
    .filter((t) => (t.quality[taskType] ?? 0) >= minQuality)
    .filter((t) => !req.maxLatencyMs || t.latencyMs <= req.maxLatencyMs)
    .sort((a, b) => a.pricePer1kUsd - b.pricePer1kUsd);

  if (capable.length === 0) {
    return {
      ok: false,
      code: "NO_CAPABLE_TIER",
      reason: `No tier meets quality ${minQuality} for ${taskType}` +
        (req.maxLatencyMs ? ` within ${req.maxLatencyMs}ms` : ""),
    };
  }

  const best = capable[0];
  const bestCost = estimateCostUsd(best, tokens);
  if (bestCost <= remaining) {
    return {
      ok: true, tier: best, estTokens: tokens, estCostUsd: bestCost,
      downgraded: false,
      reason: `Cheapest tier meeting quality ${minQuality} for ${taskType}`,
    };
  }

  // Hard budget cap: never overspend. Downgrade to a free tier if allowed.
  if (req.allowDowngrade !== false) {
    const free = tiers
      .filter((t) => t.pricePer1kUsd === 0 && (t.quality[taskType] ?? 0) > 0)
      .sort((a, b) => (b.quality[taskType] ?? 0) - (a.quality[taskType] ?? 0))[0];
    if (free) {
      return {
        ok: true, tier: free, estTokens: tokens, estCostUsd: 0,
        downgraded: true,
        reason: `Budget cap: ${best.id} would cost $${bestCost.toFixed(4)} ` +
          `but only $${remaining.toFixed(4)} remains; downgraded to free tier`,
      };
    }
  }

  return {
    ok: false,
    code: "BUDGET_EXCEEDED",
    reason: `Budget cap hit: cheapest capable tier costs $${bestCost.toFixed(4)}, ` +
      `remaining budget is $${remaining.toFixed(4)}`,
  };
}
