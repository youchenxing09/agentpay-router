// Pluggable model providers. Default demo runs fully offline with the mock
// provider — no API key needed. Real calls use any OpenAI-compatible endpoint;
// the key is read from the environment only, never stored in the repo.

const MOCK_ANSWERS = {
  chat: "Here is a concise answer from the free tier. In production this slot is served by a free-quota model; the router picked it because it met the quality floor at zero cost.",
  code: "```js\n// free-tier draft\nfunction solve(input) {\n  return input.filter(Boolean).map(String);\n}\n```",
  reasoning: "Step 1: restate the constraints. Step 2: enumerate options. Step 3: pick the cheapest option that satisfies every constraint.",
  vision: "(vision is not served by the free tier in this demo)",
};

export async function callMock(tier, req) {
  const started = Date.now();
  // Small artificial delay so latency numbers on the dashboard are honest-ish.
  await new Promise((r) => setTimeout(r, 120));
  return {
    text: MOCK_ANSWERS[req.taskType] || MOCK_ANSWERS.chat,
    provider: "mock",
    model: tier.model,
    latencyMs: Date.now() - started,
    simulated: true,
  };
}

export async function callOpenAiCompatible(tier, req) {
  const baseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    // No key configured: fall back to the mock so the demo never breaks,
    // and say so in the result instead of pretending a real call happened.
    const res = await callMock(tier, req);
    return { ...res, note: "OPENAI_API_KEY not set; served by mock fallback" };
  }
  const started = Date.now();
  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: tier.model,
      messages: [{ role: "user", content: String(req.prompt || "") }],
    }),
  });
  if (!resp.ok) {
    throw new Error(`Provider HTTP ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
  }
  const data = await resp.json();
  return {
    text: data.choices?.[0]?.message?.content ?? "",
    provider: "openai-compatible",
    model: tier.model,
    latencyMs: Date.now() - started,
    simulated: false,
    usage: data.usage || null,
  };
}

export async function callProvider(tier, req) {
  if (tier.provider === "mock") return callMock(tier, req);
  return callOpenAiCompatible(tier, req);
}
