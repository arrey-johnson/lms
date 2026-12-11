import { parseSegment, type NormalizedSegment } from "./events";
import { buildAskPrompt, buildTeachPrompt, type AskPromptInput, type TeachPromptInput } from "./prompt";
import { completeTeachingJson, type ModelUsage } from "./provider";

export type GeneratedSegment = {
  segment: NormalizedSegment;
  usage: ModelUsage;
};

function addUsage(left: ModelUsage | null, right: ModelUsage): ModelUsage {
  return {
    model: right.model,
    inputTokens: (left === null ? 0 : left.inputTokens) + right.inputTokens,
    outputTokens: (left === null ? 0 : left.outputTokens) + right.outputTokens,
    costUsd: (left === null ? 0 : left.costUsd) + right.costUsd,
  };
}

async function generate(system: string, user: string, allowedImageRefs: readonly string[]) {
  let lastError = "The tutor could not prepare that section. Try again.";
  let usage: ModelUsage | null = null;
  let prompt = user;
  const started = Date.now();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await completeTeachingJson(system, prompt);
    if (!result.ok) return { ok: false as const, error: result.error };
    usage = addUsage(usage, result.usage);
    const parsed = parseSegment(result.value, { allowedImageRefs });
    const slow = Date.now() - started > 25_000;
    if (parsed.ok) {
      const pictured = parsed.segment.events.some((event) => event.type === "draw_diagram" || event.type === "draw_shape");
      if (pictured || attempt === 1 || slow) return { ok: true as const, segment: parsed.segment, usage };
      lastError = "Include a colored draw_diagram or two draw_shape marks so the idea is drawn, not only written.";
    } else {
      lastError = parsed.error;
      if (slow) return { ok: false as const, error: lastError };
    }
    prompt = `${user}\n\nThe previous JSON was rejected: ${lastError} Return one corrected JSON object.`;
  }

  return { ok: false as const, error: lastError };
}

export async function generateTeachSegment(input: TeachPromptInput) {
  const prompt = buildTeachPrompt(input);
  const allowedImageRefs = input.grounding === "curriculum" ? (input.slides ?? []).map((slide) => slide.id) : [];
  return generate(prompt.system, prompt.user, allowedImageRefs);
}

export async function generateAskSegment(input: AskPromptInput) {
  const prompt = buildAskPrompt(input);
  const allowedImageRefs = input.grounding === "curriculum" ? (input.slides ?? []).map((slide) => slide.id) : [];
  return generate(prompt.system, prompt.user, allowedImageRefs);
}
