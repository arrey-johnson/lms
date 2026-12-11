const INPUT_USD_PER_TOKEN = 2 / 1_000_000;
const OUTPUT_USD_PER_TOKEN = 6 / 1_000_000;

export type ModelUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

export type ModelResult =
  | { ok: true; value: unknown; usage: ModelUsage }
  | { ok: false; error: string };

function readUsage(model: string, payload: { usage?: { prompt_tokens?: number; completion_tokens?: number } } | null): ModelUsage {
  const inputTokens = payload?.usage?.prompt_tokens ?? 0;
  const outputTokens = payload?.usage?.completion_tokens ?? 0;
  const priced = model.startsWith("grok-4");
  const costUsd = priced ? inputTokens * INPUT_USD_PER_TOKEN + outputTokens * OUTPUT_USD_PER_TOKEN : 0;
  return { model, inputTokens, outputTokens, costUsd };
}

function parseContent(content: string): unknown | null {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced?.[1] ?? content).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

function isTimeout(error: unknown) {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

const MODEL_TIMEOUT_MS = 120_000;

async function requestTeachingJson(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
): Promise<ModelResult | { retryWithoutReasoning: true }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: controller.signal,
  }).finally(() => clearTimeout(timer));

  const payload = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: string | null } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  } | null;

  if (!response.ok) {
    console.error("AI tutor model HTTP", response.status);
    if (response.status === 400 && "reasoning_effort" in body) return { retryWithoutReasoning: true };
    return {
      ok: false,
      error:
        response.status === 401
          ? "The tutor API key was rejected. Check XAI_API_KEY."
          : "The tutor could not prepare that section. Try again.",
    };
  }

  const content = payload?.choices?.[0]?.message?.content;
  const value = typeof content === "string" ? parseContent(content) : null;
  if (!value) {
    return { ok: false, error: "The tutor could not prepare that section. Try again." };
  }
  return { ok: true, value, usage: readUsage(model, payload) };
}

export async function completeTeachingJson(system: string, user: string): Promise<ModelResult> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    return { ok: false, error: "The tutor is not configured yet. Add XAI_API_KEY on the server." };
  }

  const model = process.env.XAI_MODEL || "grok-4.7";
  const messages = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];

  try {
    const first = await requestTeachingJson(apiKey, model, {
      model,
      reasoning_effort: "low",
      temperature: 0.4,
      messages,
      response_format: { type: "json_object" },
    });
    if (!("retryWithoutReasoning" in first)) return first;
    const second = await requestTeachingJson(apiKey, model, {
      model,
      temperature: 0.4,
      messages,
      response_format: { type: "json_object" },
    });
    if ("retryWithoutReasoning" in second) {
      return { ok: false, error: "The tutor could not prepare that section. Try again." };
    }
    return second;
  } catch (error) {
    if (isTimeout(error)) {
      console.error("AI tutor model timed out");
      return { ok: false, error: "The tutor took too long to write that section. Try again." };
    }
    console.error("AI tutor model:", error);
    return { ok: false, error: "The tutor could not prepare that section. Try again." };
  }
}
