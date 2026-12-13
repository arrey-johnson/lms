import type { BoardEvent } from "./events";

export const CHARS_PER_SECOND = 13;

const WRITTEN = new Set<BoardEvent["type"]>([
  "show_heading",
  "write_text",
  "show_formula",
  "show_code",
  "show_summary",
  "draw_diagram",
  "draw_shape",
]);

export function charIndexFor(elapsedMs: number, rate: number, length: number) {
  const chars = (elapsedMs / 1000) * CHARS_PER_SECOND * Math.max(0.5, rate);
  return Math.max(0, Math.min(length, Math.floor(chars)));
}

export function captionAt(narration: string, charIndex: number) {
  const sentences = narration.match(/[^.!?]+[.!?]?/g)?.map((sentence) => sentence.trim()).filter(Boolean) ?? [];
  if (sentences.length === 0) return narration;
  let cursor = 0;
  for (const sentence of sentences) {
    const next = cursor + sentence.length;
    if (charIndex <= next + 1) return sentence;
    cursor = next + 1;
  }
  return sentences[sentences.length - 1] ?? "";
}

function writtenLength(event: BoardEvent) {
  if (event.type === "show_heading" || event.type === "write_text") return event.text.length;
  if (event.type === "show_formula") return event.latex.length;
  if (event.type === "show_code") return event.code.length;
  if (event.type === "show_summary") return event.points.join(" ").length;
  if (event.type === "draw_diagram") {
    if (event.kind === "table") return (event.rows ?? []).length * 8;
    return (event.nodes ?? []).length * 8;
  }
  if (event.type === "draw_shape") return 12;
  return 8;
}

export type PlaybackFrame = {
  committed: BoardEvent[];
  active: BoardEvent | null;
  progress: number;
};

function revealSpan(event: BoardEvent, gap: number) {
  // Finish the line about as fast as it can be read. A long pause before the next mark must not slow the pencil.
  const readable = Math.min(writtenLength(event), 36);
  return Math.max(8, Math.min(gap, readable));
}

export function frameAt(events: readonly BoardEvent[], charIndex: number): PlaybackFrame {
  const started = events.filter((event) => event.at <= charIndex);
  const active = started[started.length - 1] ?? null;
  if (!active || !WRITTEN.has(active.type)) {
    return { committed: started, active: null, progress: 1 };
  }
  const next = events.find((event) => event.at > active.at);
  const gap = next ? next.at - active.at : writtenLength(active);
  const span = revealSpan(active, gap);
  const progress = Math.min(1, Math.max(0, (charIndex - active.at) / span));
  if (progress >= 1) return { committed: started, active: null, progress: 1 };
  return { committed: started.slice(0, -1), active, progress };
}

export function charIndexAtTime(starts: readonly number[], currentTime: number) {
  let index = 0;
  for (let i = 0; i < starts.length; i += 1) {
    if (starts[i] <= currentTime + 0.03) index = i + 1;
    else break;
  }
  return index;
}

export function revealText(text: string, progress: number) {
  const count = Math.max(0, Math.min(text.length, Math.ceil(text.length * progress)));
  return text.slice(0, count);
}
