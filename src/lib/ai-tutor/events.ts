import { z } from "zod";

export const BOARD_EVENT_TYPES = [
  "show_heading",
  "write_text",
  "show_formula",
  "show_code",
  "draw_shape",
  "draw_arrow",
  "draw_diagram",
  "highlight",
  "erase",
  "ask_question",
  "show_image",
  "show_summary",
] as const;

export type BoardEventType = (typeof BOARD_EVENT_TYPES)[number];

export const BOARD_COLORS = ["ink", "blue", "green", "red", "amber"] as const;
export type BoardColor = (typeof BOARD_COLORS)[number];
const colorSchema = z.enum(BOARD_COLORS);

const pointSchema = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});

const diagramNodeSchema = z.object({
  id: z.string().trim().min(1).max(16),
  label: z.string().trim().min(1).max(80),
  color: colorSchema.optional(),
});

const diagramEdgeSchema = z.object({
  from: z.string().trim().min(1).max(16),
  to: z.string().trim().min(1).max(16),
  label: z.string().trim().max(40).optional(),
});

const modelEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("show_heading"),
    id: z.string().max(32).optional(),
    at: z.number(),
    text: z.string().trim().min(1).max(160),
    level: z.number().optional(),
    color: colorSchema.optional(),
  }),
  z.object({
    type: z.literal("write_text"),
    id: z.string().max(32).optional(),
    at: z.number(),
    text: z.string().trim().min(1).max(400),
    style: z.enum(["body", "bullet", "definition", "note"]).optional(),
    color: colorSchema.optional(),
  }),
  z.object({
    type: z.literal("show_formula"),
    id: z.string().max(32).optional(),
    at: z.number(),
    latex: z.string().trim().min(1).max(300),
    display: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("show_code"),
    id: z.string().max(32).optional(),
    at: z.number(),
    language: z.string().trim().min(1).max(20),
    code: z.string().min(1).max(2000),
    caption: z.string().trim().max(120).optional(),
  }),
  z.object({
    type: z.literal("draw_shape"),
    id: z.string().max(32).optional(),
    at: z.number(),
    shape: z.enum(["rect", "ellipse", "line"]),
    points: z.array(pointSchema).min(2).max(12),
    label: z.string().trim().max(80).optional(),
    color: colorSchema.optional(),
  }),
  z.object({
    type: z.literal("draw_arrow"),
    id: z.string().max(32).optional(),
    at: z.number(),
    from: z.string().trim().min(1).max(32),
    to: z.string().trim().min(1).max(32),
    label: z.string().trim().max(80).optional(),
    color: colorSchema.optional(),
  }),
  z.object({
    type: z.literal("draw_diagram"),
    id: z.string().max(32).optional(),
    at: z.number(),
    kind: z.enum(["flow", "tree", "cycle", "compare", "timeline", "table"]),
    title: z.string().trim().max(120).optional(),
    columns: z.array(z.string().trim().min(1).max(80)).max(4).optional(),
    rows: z.array(z.array(z.string().trim().max(200)).max(6)).max(8).optional(),
    nodes: z.array(diagramNodeSchema).max(10).optional(),
    edges: z.array(diagramEdgeSchema).max(16).optional(),
    color: colorSchema.optional(),
  }),
  z.object({
    type: z.literal("highlight"),
    id: z.string().max(32).optional(),
    at: z.number(),
    target: z.string().trim().min(1).max(32),
    tone: z.enum(["mark", "warn", "good"]).optional(),
    match: z.string().trim().max(80).optional(),
  }),
  z.object({
    type: z.literal("erase"),
    id: z.string().max(32).optional(),
    at: z.number(),
    target: z.string().trim().max(32).optional(),
    all: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("ask_question"),
    id: z.string().max(32).optional(),
    at: z.number(),
    prompt: z.string().trim().min(1).max(300),
    kind: z.enum(["choice", "open"]).optional(),
    options: z.array(z.string().trim().min(1).max(200)).max(4).optional(),
  }),
  z.object({
    type: z.literal("show_image"),
    id: z.string().max(32).optional(),
    at: z.number(),
    imageRef: z.string().trim().min(1).max(80),
    caption: z.string().trim().max(160).optional(),
  }),
  z.object({
    type: z.literal("show_summary"),
    id: z.string().max(32).optional(),
    at: z.number(),
    points: z.array(z.string().trim().min(1).max(240)).min(1).max(6),
  }),
]);

const objectiveSchema = z.object({
  title: z.string().trim().min(1).max(140),
  kind: z.enum(["teach", "example", "check", "summary"]),
});

const answerKeySchema = z.object({
  eventId: z.string().trim().min(1).max(32),
  accepted: z.string().trim().min(1).max(500),
});

const envelopeSchema = z.object({
  lessonTitle: z.string().trim().min(1).max(140).optional(),
  level: z.string().trim().min(1).max(40).optional(),
  objectives: z.array(objectiveSchema).min(1).max(8).optional(),
  kind: z.enum(["teach", "example", "check", "summary", "detour"]),
  title: z.string().trim().min(1).max(140),
  narration: z.string().trim().min(1).max(1800),
  events: z.array(z.unknown()).min(1).max(16),
  answerKey: z.array(answerKeySchema).max(4).optional(),
});

type EventBase = { id: string; seq: number; at: number };

export type BoardEvent =
  | (EventBase & { type: "show_heading"; text: string; level: 1 | 2 | 3; color?: BoardColor })
  | (EventBase & { type: "write_text"; text: string; style: "body" | "bullet" | "definition" | "note"; color?: BoardColor })
  | (EventBase & { type: "show_formula"; latex: string; display: boolean })
  | (EventBase & { type: "show_code"; language: string; code: string; caption?: string })
  | (EventBase & {
      type: "draw_shape";
      shape: "rect" | "ellipse" | "line";
      points: { x: number; y: number }[];
      label?: string;
      color?: BoardColor;
    })
  | (EventBase & { type: "draw_arrow"; from: string; to: string; label?: string; color?: BoardColor })
  | (EventBase & {
      type: "draw_diagram";
      kind: "flow" | "tree" | "cycle" | "compare" | "timeline" | "table";
      title?: string;
      columns?: string[];
      rows?: string[][];
      nodes?: { id: string; label: string; color?: BoardColor }[];
      edges?: { from: string; to: string; label?: string }[];
      color?: BoardColor;
    })
  | (EventBase & { type: "highlight"; target: string; tone: "mark" | "warn" | "good"; match?: string })
  | (EventBase & { type: "erase"; target?: string; all?: boolean })
  | (EventBase & { type: "ask_question"; prompt: string; kind: "choice" | "open"; options: string[] })
  | (EventBase & { type: "show_image"; imageRef: string; caption?: string })
  | (EventBase & { type: "show_summary"; points: string[] });

export type LessonObjective = { title: string; kind: "teach" | "example" | "check" | "summary" };

export type AnswerKeyEntry = { eventId: string; accepted: string };

export type NormalizedSegment = {
  lessonTitle?: string;
  level?: string;
  objectives?: LessonObjective[];
  kind: "teach" | "example" | "check" | "summary" | "detour";
  title: string;
  narration: string;
  events: BoardEvent[];
  answerKey: AnswerKeyEntry[];
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanId(raw: string | undefined, fallback: string) {
  const cleaned = (raw ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
  return cleaned || fallback;
}

function clampAt(value: number, narrationLength: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(narrationLength, Math.max(0, Math.round(value)));
}

function unwrapPayload(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const segment = record.segment;
  if (!segment || typeof segment !== "object") return value;
  const inner = segment as Record<string, unknown>;
  return {
    lessonTitle: record.lessonTitle ?? inner.lessonTitle,
    level: record.level ?? inner.level,
    objectives: record.objectives ?? inner.objectives,
    kind: inner.kind,
    title: inner.title,
    narration: inner.narration,
    events: inner.events,
    answerKey: record.answerKey ?? inner.answerKey,
  };
}

function diagramFrom(model: z.infer<typeof modelEventSchema>): BoardEvent | null {
  if (model.type !== "draw_diagram") return null;
  if (model.kind === "table") {
    const columns = model.columns ?? [];
    const rows = (model.rows ?? []).map((row) => {
      const cells = row.slice(0, columns.length);
      while (cells.length < columns.length) cells.push("");
      return cells;
    });
    if (columns.length === 0 || rows.length === 0) return null;
    return {
      id: "",
      seq: 0,
      at: 0,
      type: "draw_diagram",
      kind: "table",
      ...(model.title ? { title: model.title } : {}),
      ...(model.color ? { color: model.color } : {}),
      columns,
      rows,
    };
  }
  const nodes = (model.nodes ?? []).map((node) => ({
    id: node.id,
    label: node.label,
    ...(node.color ? { color: node.color } : {}),
  }));
  if (nodes.length < 2) return null;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = (model.edges ?? []).filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to) && edge.from !== edge.to);
  return {
    id: "",
    seq: 0,
    at: 0,
    type: "draw_diagram",
    kind: model.kind,
    ...(model.title ? { title: model.title } : {}),
    ...(model.color ? { color: model.color } : {}),
    nodes,
    edges,
  };
}

function toBoardEvent(
  model: z.infer<typeof modelEventSchema>,
  allowedImageRefs: ReadonlySet<string>
): BoardEvent | null {
  if (model.type === "draw_diagram") return diagramFrom(model);
  if (model.type === "show_heading") {
    const level: 1 | 2 | 3 = model.level === 1 ? 1 : model.level === 3 ? 3 : 2;
    return { id: "", seq: 0, at: 0, type: "show_heading", text: model.text, level, ...(model.color ? { color: model.color } : {}) };
  }
  if (model.type === "write_text") {
    return { id: "", seq: 0, at: 0, type: "write_text", text: model.text, style: model.style ?? "body", ...(model.color ? { color: model.color } : {}) };
  }
  if (model.type === "show_formula") {
    return { id: "", seq: 0, at: 0, type: "show_formula", latex: model.latex, display: model.display ?? true };
  }
  if (model.type === "show_code") {
    return {
      id: "",
      seq: 0,
      at: 0,
      type: "show_code",
      language: model.language,
      code: model.code,
      ...(model.caption ? { caption: model.caption } : {}),
    };
  }
  if (model.type === "draw_shape") {
    return {
      id: "",
      seq: 0,
      at: 0,
      type: "draw_shape",
      shape: model.shape,
      points: model.points.map((point) => ({
        x: Math.min(100, Math.max(0, point.x)),
        y: Math.min(100, Math.max(0, point.y)),
      })),
      ...(model.label ? { label: model.label } : {}),
      ...(model.color ? { color: model.color } : {}),
    };
  }
  if (model.type === "draw_arrow") {
    return {
      id: "",
      seq: 0,
      at: 0,
      type: "draw_arrow",
      from: model.from,
      to: model.to,
      ...(model.label ? { label: model.label } : {}),
      ...(model.color ? { color: model.color } : {}),
    };
  }
  if (model.type === "highlight") {
    return {
      id: "",
      seq: 0,
      at: 0,
      type: "highlight",
      target: model.target,
      tone: model.tone ?? "mark",
      ...(model.match ? { match: model.match } : {}),
    };
  }
  if (model.type === "erase") {
    if (!model.all && !model.target) return null;
    return {
      id: "",
      seq: 0,
      at: 0,
      type: "erase",
      ...(model.target ? { target: model.target } : {}),
      ...(model.all ? { all: true } : {}),
    };
  }
  if (model.type === "ask_question") {
    const kind = model.kind ?? (model.options && model.options.length > 0 ? "choice" : "open");
    const options = kind === "choice" ? (model.options ?? []) : [];
    if (kind === "choice" && options.length < 2) return null;
    return { id: "", seq: 0, at: 0, type: "ask_question", prompt: model.prompt, kind, options };
  }
  if (model.type === "show_image") {
    if (!UUID_RE.test(model.imageRef) || !allowedImageRefs.has(model.imageRef)) return null;
    return {
      id: "",
      seq: 0,
      at: 0,
      type: "show_image",
      imageRef: model.imageRef,
      ...(model.caption ? { caption: model.caption } : {}),
    };
  }
  return { id: "", seq: 0, at: 0, type: "show_summary", points: model.points };
}

const OBJECTIVE_KINDS = new Set(["teach", "example", "check", "summary"]);
const SEGMENT_KINDS = new Set(["teach", "example", "check", "summary", "detour"]);

function prepareEnvelope(value: unknown): unknown {
  const unwrapped = unwrapPayload(value);
  if (!unwrapped || typeof unwrapped !== "object") return unwrapped;
  const record = { ...(unwrapped as Record<string, unknown>) };
  if (typeof record.kind !== "string" || !SEGMENT_KINDS.has(record.kind)) record.kind = "teach";
  if (Array.isArray(record.objectives)) {
    const objectives = record.objectives
      .flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as { title?: unknown; kind?: unknown };
        const title = typeof row.title === "string" ? row.title.trim().slice(0, 140) : "";
        if (!title) return [];
        const kind = typeof row.kind === "string" && OBJECTIVE_KINDS.has(row.kind) ? row.kind : "teach";
        return [{ title, kind }];
      })
      .slice(0, 8);
    if (objectives.length > 0) record.objectives = objectives;
    else delete record.objectives;
  }
  if (!Array.isArray(record.answerKey)) {
    if (record.answerKey != null) record.answerKey = [];
  } else {
    record.answerKey = record.answerKey
      .flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as { eventId?: unknown; accepted?: unknown };
        const eventId = typeof row.eventId === "string" ? row.eventId.trim().slice(0, 32) : "";
        const accepted = typeof row.accepted === "string" ? row.accepted.trim().slice(0, 500) : "";
        if (!eventId || !accepted) return [];
        return [{ eventId, accepted }];
      })
      .slice(0, 4);
  }
  return record;
}

export function parseSegment(
  raw: unknown,
  options?: { allowedImageRefs?: readonly string[] }
): { ok: true; segment: NormalizedSegment } | { ok: false; error: string } {
  const envelope = envelopeSchema.safeParse(prepareEnvelope(raw));
  if (!envelope.success) {
    const issue = envelope.error.issues[0];
    const where = issue?.path?.length ? issue.path.join(".") : "segment";
    return { ok: false, error: `The teaching segment was missing a valid ${where}.` };
  }

  const allowedImageRefs = new Set(options?.allowedImageRefs ?? []);
  const narration = envelope.data.narration;
  const usedIds = new Set<string>();
  const draft: { event: BoardEvent; at: number; modelId: string }[] = [];

  for (const [index, item] of envelope.data.events.entries()) {
    const parsed = modelEventSchema.safeParse(item);
    if (!parsed.success) continue;
    const event = toBoardEvent(parsed.data, allowedImageRefs);
    if (!event) continue;
    let id = cleanId(parsed.data.id, `e${index}`);
    while (usedIds.has(id)) id = `${id}${index}`.slice(0, 24);
    usedIds.add(id);
    event.id = id;
    draft.push({ event, at: clampAt(parsed.data.at, narration.length), modelId: cleanId(parsed.data.id, id) });
  }

  const idMap = new Map<string, string>();
  for (const item of draft) {
    idMap.set(item.modelId, item.event.id);
    idMap.set(item.event.id, item.event.id);
  }

  const events: BoardEvent[] = [];
  const blocks = new Set<string>();
  const removable = new Set<string>();
  for (const item of draft) {
    const event = item.event;
    const at = item.at;
    const seq = () => events.length;
    if (event.type === "highlight") {
      const target = idMap.get(cleanId(event.target, ""));
      if (!target || !blocks.has(target)) continue;
      events.push({ ...event, target, at, seq: seq() });
      continue;
    }
    if (event.type === "draw_arrow") {
      const from = idMap.get(cleanId(event.from, ""));
      const to = idMap.get(cleanId(event.to, ""));
      if (!from || !to || from === to || !blocks.has(from) || !blocks.has(to)) continue;
      events.push({ ...event, from, to, at, seq: seq() });
      continue;
    }
    if (event.type === "erase" && event.all) {
      events.push({ ...event, at, seq: seq() });
      blocks.clear();
      removable.clear();
      continue;
    }
    if (event.type === "erase" && event.target) {
      const target = idMap.get(cleanId(event.target, ""));
      if (!target || !removable.has(target)) continue;
      events.push({ ...event, target, at, seq: seq() });
      blocks.delete(target);
      removable.delete(target);
      continue;
    }
    events.push({ ...event, at, seq: seq() });
    removable.add(event.id);
    if (event.type !== "ask_question") blocks.add(event.id);
  }

  if (events.length === 0) {
    return { ok: false, error: "The teaching segment had no usable whiteboard events." };
  }

  const questionIds = new Set(events.filter((event) => event.type === "ask_question").map((event) => event.id));
  const answerKey = (envelope.data.answerKey ?? [])
    .map((entry) => {
      const eventId = idMap.get(cleanId(entry.eventId, "")) ?? "";
      return { eventId, accepted: entry.accepted };
    })
    .filter((entry) => questionIds.has(entry.eventId));

  return {
    ok: true,
    segment: {
      ...(envelope.data.lessonTitle ? { lessonTitle: envelope.data.lessonTitle } : {}),
      ...(envelope.data.level ? { level: envelope.data.level } : {}),
      ...(envelope.data.objectives ? { objectives: envelope.data.objectives } : {}),
      kind: envelope.data.kind,
      title: envelope.data.title,
      narration,
      events,
      answerKey,
    },
  };
}

export function eventsUntil(events: readonly BoardEvent[], charIndex: number) {
  return events.filter((event) => event.at <= charIndex);
}
