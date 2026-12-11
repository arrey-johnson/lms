import { createHash } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { BoardEvent, LessonObjective } from "./events";
import { reduceBoard, type BoardState } from "./board";

export class TutorStorageError extends Error {
  constructor(
    message: string,
    readonly code: "schema" | "database"
  ) {
    super(message);
    this.name = "TutorStorageError";
  }
}

export type TutorSettings = {
  topicLessonsPerDay: number;
  questionsPerDay: number;
  monthlyBudgetUsd: number;
};

export type SlideRow = { id: string; title: string | null; body: string; image_path: string | null };

export type LessonRow = {
  id: string;
  scope: "curriculum" | "topic";
  course_id: string | null;
  module_id: string | null;
  owner_id: string | null;
  language: "en" | "fr";
  title: string;
  level: string | null;
  objectives: LessonObjective[];
  source_hash: string | null;
  topic: string | null;
  status: string;
};

export type SegmentRow = {
  id: string;
  lesson_id: string;
  session_id: string | null;
  index: number;
  kind: "teach" | "example" | "check" | "summary" | "detour";
  grounding: "curriculum" | "general";
  title: string;
  narration: string;
  events: BoardEvent[];
  annotations: BoardEvent[];
};

export type SessionRow = {
  id: string;
  user_id: string;
  lesson_id: string;
  course_id: string | null;
  module_id: string | null;
  language: "en" | "fr";
  status: string;
  segment_index: number;
  position_ms: number;
  playback_rate: number;
  resume_point: { segmentIndex: number; positionMs: number } | null;
};

const DEFAULT_SETTINGS: TutorSettings = {
  topicLessonsPerDay: 3,
  questionsPerDay: 40,
  monthlyBudgetUsd: 50,
};

function admin() {
  try {
    return createAdminClient();
  } catch {
    throw new TutorStorageError("The tutor is not configured yet.", "database");
  }
}

function storageError(error: { message?: string; code?: string }) {
  const message = error.message ?? "";
  if (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /ai_tutor_|schema cache|does not exist/i.test(message)
  ) {
    return new TutorStorageError(
      "The AI Tutor tables are not in the database yet. Run supabase/ai-tutor.sql in the Supabase SQL editor, then try again.",
      "schema"
    );
  }
  console.error("AI tutor storage:", error.code, message);
  return new TutorStorageError("The tutor could not save that lesson. Try again.", "database");
}

function asObjectives(value: unknown): LessonObjective[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { title?: unknown; kind?: unknown };
    if (typeof row.title !== "string") return [];
    if (row.kind !== "teach" && row.kind !== "example" && row.kind !== "check" && row.kind !== "summary") return [];
    return [{ title: row.title, kind: row.kind }];
  });
}

function asResume(value: unknown): SessionRow["resume_point"] {
  if (!value || typeof value !== "object") return null;
  const point = value as { segmentIndex?: unknown; positionMs?: unknown };
  if (typeof point.segmentIndex !== "number" || typeof point.positionMs !== "number") return null;
  return { segmentIndex: point.segmentIndex, positionMs: point.positionMs };
}

export function hashSlides(slides: { title: string | null; body: string }[]) {
  const text = slides.map((slide) => `${slide.title ?? ""}\n${slide.body}`).join("\n---\n");
  return createHash("sha256").update(text).digest("hex");
}

export async function readSettings(): Promise<TutorSettings> {
  const { data, error } = await admin().from("ai_tutor_settings").select("topic_lessons_per_day, questions_per_day, monthly_budget_usd").eq("id", 1).maybeSingle();
  if (error) throw storageError(error);
  if (!data) return DEFAULT_SETTINGS;
  return {
    topicLessonsPerDay: data.topic_lessons_per_day,
    questionsPerDay: data.questions_per_day,
    monthlyBudgetUsd: Number(data.monthly_budget_usd),
  };
}

export async function countTopicLessonsToday(userId: string) {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const { count, error } = await admin()
    .from("ai_tutor_lessons")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", userId)
    .eq("scope", "topic")
    .neq("status", "failed")
    .gte("created_at", start.toISOString());
  if (error) throw storageError(error);
  return count ?? 0;
}

export async function countQuestionsToday(userId: string) {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const { count, error } = await admin()
    .from("ai_tutor_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("role", "student")
    .gte("created_at", start.toISOString());
  if (error) throw storageError(error);
  return count ?? 0;
}

export async function monthSpendUsd() {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const { data, error } = await admin().from("ai_tutor_usage").select("cost_usd").gte("created_at", start.toISOString());
  if (error) throw storageError(error);
  return (data ?? []).reduce((sum, row) => sum + Number(row.cost_usd ?? 0), 0);
}

export async function loadModule(moduleId: string) {
  const db = admin();
  const moduleResult = await db.from("modules").select("id, title, course_id").eq("id", moduleId).maybeSingle();
  if (moduleResult.error) throw storageError(moduleResult.error);
  if (!moduleResult.data) return null;
  const courseResult = await db.from("courses").select("title").eq("id", moduleResult.data.course_id).maybeSingle();
  if (courseResult.error) throw storageError(courseResult.error);
  const slidesResult = await db
    .from("slides")
    .select("id, title, body, image_path")
    .eq("module_id", moduleId)
    .order("order_index", { ascending: true });
  if (slidesResult.error) throw storageError(slidesResult.error);
  const courseTitle = courseResult.data?.title;
  return {
    id: moduleResult.data.id as string,
    title: moduleResult.data.title as string,
    courseId: moduleResult.data.course_id as string,
    courseTitle: courseTitle ?? "Course",
    slides: (slidesResult.data ?? []) as SlideRow[],
  };
}

export async function isEnrolled(userId: string, courseId: string) {
  const { data, error } = await admin().from("enrollments").select("id").eq("user_id", userId).eq("course_id", courseId).maybeSingle();
  if (error) throw storageError(error);
  return Boolean(data);
}

export async function findCurriculumLesson(moduleId: string, language: "en" | "fr") {
  const { data, error } = await admin()
    .from("ai_tutor_lessons")
    .select("id, scope, course_id, module_id, owner_id, language, title, level, objectives, source_hash, topic, status")
    .eq("scope", "curriculum")
    .eq("module_id", moduleId)
    .eq("language", language)
    .maybeSingle();
  if (error) throw storageError(error);
  return data ? toLesson(data) : null;
}

function toLesson(data: {
  id: string;
  scope: string;
  course_id: string | null;
  module_id: string | null;
  owner_id: string | null;
  language: string;
  title: string;
  level: string | null;
  objectives: unknown;
  source_hash: string | null;
  topic: string | null;
  status: string;
}): LessonRow {
  return {
    id: data.id,
    scope: data.scope === "topic" ? "topic" : "curriculum",
    course_id: data.course_id,
    module_id: data.module_id,
    owner_id: data.owner_id,
    language: data.language === "fr" ? "fr" : "en",
    title: data.title,
    level: data.level,
    objectives: asObjectives(data.objectives),
    source_hash: data.source_hash,
    topic: data.topic,
    status: data.status,
  };
}

export async function insertLesson(row: {
  scope: "curriculum" | "topic";
  courseId?: string | null;
  moduleId?: string | null;
  ownerId?: string | null;
  language: "en" | "fr";
  title: string;
  topic?: string | null;
  sourceHash?: string | null;
}) {
  const { data, error } = await admin()
    .from("ai_tutor_lessons")
    .insert({
      scope: row.scope,
      course_id: row.courseId ?? null,
      module_id: row.moduleId ?? null,
      owner_id: row.ownerId ?? null,
      language: row.language,
      title: row.title,
      topic: row.topic ?? null,
      source_hash: row.sourceHash ?? null,
      status: "generating",
    })
    .select("id, scope, course_id, module_id, owner_id, language, title, level, objectives, source_hash, topic, status")
    .single();
  if (error) throw storageError(error);
  return toLesson(data);
}

export async function markLesson(lessonId: string, patch: { status: string; title?: string; level?: string; objectives?: LessonObjective[]; error?: string; model?: string }) {
  const { error } = await admin()
    .from("ai_tutor_lessons")
    .update({
      status: patch.status,
      ...(patch.title ? { title: patch.title } : {}),
      ...(patch.level ? { level: patch.level } : {}),
      ...(patch.objectives ? { objectives: patch.objectives } : {}),
      ...(patch.error ? { error: patch.error } : {}),
      ...(patch.model ? { model: patch.model } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", lessonId);
  if (error) throw storageError(error);
}

export async function getLesson(lessonId: string) {
  const { data, error } = await admin()
    .from("ai_tutor_lessons")
    .select("id, scope, course_id, module_id, owner_id, language, title, level, objectives, source_hash, topic, status")
    .eq("id", lessonId)
    .maybeSingle();
  if (error) throw storageError(error);
  return data ? toLesson(data) : null;
}

async function eventsFor(segmentIds: string[]) {
  const grouped = new Map<string, { events: BoardEvent[]; annotations: BoardEvent[] }>();
  if (segmentIds.length === 0) return grouped;
  const { data, error } = await admin()
    .from("ai_tutor_board_events")
    .select("segment_id, seq, at_char, type, payload, origin")
    .in("segment_id", segmentIds)
    .order("seq", { ascending: true });
  if (error) throw storageError(error);
  for (const row of data ?? []) {
    const payload = row.payload;
    if (!payload || typeof payload !== "object") continue;
    const event = { ...(payload as BoardEvent), seq: row.seq, at: row.at_char, type: row.type };
    const bucket = grouped.get(row.segment_id) ?? { events: [], annotations: [] };
    if (row.origin === "student") bucket.annotations.push(event);
    else bucket.events.push(event);
    grouped.set(row.segment_id, bucket);
  }
  return grouped;
}

function toSegment(row: {
  id: string;
  lesson_id: string;
  session_id: string | null;
  index: number;
  kind: string;
  grounding: string;
  title: string;
  narration: string;
}, grouped?: { events: BoardEvent[]; annotations: BoardEvent[] }): SegmentRow {
  const kind = row.kind === "example" || row.kind === "check" || row.kind === "summary" || row.kind === "detour" ? row.kind : "teach";
  return {
    id: row.id,
    lesson_id: row.lesson_id,
    session_id: row.session_id,
    index: row.index,
    kind,
    grounding: row.grounding === "curriculum" ? "curriculum" : "general",
    title: row.title,
    narration: row.narration,
    events: grouped?.events ?? [],
    annotations: grouped?.annotations ?? [],
  };
}

export async function listLessonSegments(lessonId: string, sessionId?: string) {
  const { data, error } = await admin()
    .from("ai_tutor_lesson_segments")
    .select("id, lesson_id, session_id, index, kind, grounding, title, narration")
    .eq("lesson_id", lessonId)
    .order("index", { ascending: true });
  if (error) throw storageError(error);
  const rows = (data ?? []).filter((row) => row.session_id === null || row.session_id === sessionId);
  const events = await eventsFor(rows.map((row) => row.id));
  return rows.map((row) => toSegment(row, events.get(row.id)));
}

export async function insertSegment(input: {
  lessonId: string;
  sessionId?: string | null;
  index: number;
  kind: SegmentRow["kind"];
  grounding: SegmentRow["grounding"];
  title: string;
  narration: string;
  events: BoardEvent[];
  answerKey: { eventId: string; accepted: string }[];
}) {
  const db = admin();
  const inserted = await db
    .from("ai_tutor_lesson_segments")
    .insert({
      lesson_id: input.lessonId,
      session_id: input.sessionId ?? null,
      index: input.index,
      kind: input.kind,
      grounding: input.grounding,
      title: input.title,
      narration: input.narration,
      answer_key: input.answerKey.length > 0 ? input.answerKey : null,
    })
    .select("id")
    .single();

  if (inserted.error?.code === "23505") {
    const existing = await (input.sessionId
      ? db.from("ai_tutor_lesson_segments").select("id").eq("lesson_id", input.lessonId).eq("index", input.index).eq("session_id", input.sessionId)
      : db.from("ai_tutor_lesson_segments").select("id").eq("lesson_id", input.lessonId).eq("index", input.index).is("session_id", null)
    ).maybeSingle();
    if (existing.error) throw storageError(existing.error);
    return existing.data?.id ?? null;
  }
  if (inserted.error) throw storageError(inserted.error);

  const eventsResult = await db.from("ai_tutor_board_events").insert(
    input.events.map((event) => ({
      segment_id: inserted.data.id,
      seq: event.seq,
      at_char: event.at,
      type: event.type,
      payload: event,
      origin: "tutor",
    }))
  );
  if (eventsResult.error) {
    await db.from("ai_tutor_lesson_segments").delete().eq("id", inserted.data.id);
    throw storageError(eventsResult.error);
  }
  return inserted.data.id as string;
}

export async function insertSession(input: {
  userId: string;
  lessonId: string;
  courseId?: string | null;
  moduleId?: string | null;
  language: "en" | "fr";
}) {
  const { data, error } = await admin()
    .from("ai_tutor_sessions")
    .insert({
      user_id: input.userId,
      lesson_id: input.lessonId,
      course_id: input.courseId ?? null,
      module_id: input.moduleId ?? null,
      language: input.language,
      status: "active",
    })
    .select("id, user_id, lesson_id, course_id, module_id, language, status, segment_index, position_ms, playback_rate, resume_point")
    .single();
  if (error) throw storageError(error);
  return toSession(data);
}

function toSession(data: {
  id: string;
  user_id: string;
  lesson_id: string;
  course_id: string | null;
  module_id: string | null;
  language: string;
  status: string;
  segment_index: number;
  position_ms: number;
  playback_rate: number;
  resume_point: unknown;
}): SessionRow {
  return {
    id: data.id,
    user_id: data.user_id,
    lesson_id: data.lesson_id,
    course_id: data.course_id,
    module_id: data.module_id,
    language: data.language === "fr" ? "fr" : "en",
    status: data.status,
    segment_index: data.segment_index,
    position_ms: data.position_ms,
    playback_rate: Number(data.playback_rate),
    resume_point: asResume(data.resume_point),
  };
}

export async function getSession(sessionId: string) {
  const { data, error } = await admin()
    .from("ai_tutor_sessions")
    .select("id, user_id, lesson_id, course_id, module_id, language, status, segment_index, position_ms, playback_rate, resume_point")
    .eq("id", sessionId)
    .maybeSingle();
  if (error) throw storageError(error);
  return data ? toSession(data) : null;
}

export async function updateSession(sessionId: string, patch: { status?: string; resumePoint?: SessionRow["resume_point"]; segmentIndex?: number; positionMs?: number }) {
  const { error } = await admin()
    .from("ai_tutor_sessions")
    .update({
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.resumePoint ? { resume_point: patch.resumePoint } : {}),
      ...(patch.segmentIndex !== undefined ? { segment_index: patch.segmentIndex } : {}),
      ...(patch.positionMs !== undefined ? { position_ms: patch.positionMs } : {}),
      last_active_at: new Date().toISOString(),
      ...(patch.status === "completed" ? { completed_at: new Date().toISOString() } : {}),
    })
    .eq("id", sessionId);
  if (error) throw storageError(error);
}

export async function rememberProgress(input: { userId: string; lesson: LessonRow; sessionId: string }) {
  const db = admin();
  const existing = await db.from("ai_tutor_progress").select("id, status").eq("user_id", input.userId).eq("lesson_id", input.lesson.id).maybeSingle();
  if (existing.error) throw storageError(existing.error);
  if (!existing.data) {
    const inserted = await db.from("ai_tutor_progress").insert({
      user_id: input.userId,
      lesson_id: input.lesson.id,
      course_id: input.lesson.course_id,
      module_id: input.lesson.module_id,
      topic: input.lesson.topic,
      status: "in_progress",
      last_session_id: input.sessionId,
    });
    if (inserted.error) throw storageError(inserted.error);
    return;
  }
  const updated = await db
    .from("ai_tutor_progress")
    .update({
      status: existing.data.status === "mastered" ? "mastered" : "in_progress",
      last_session_id: input.sessionId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", existing.data.id);
  if (updated.error) throw storageError(updated.error);
}

export async function insertMessage(input: { sessionId: string; userId: string; role: "student" | "tutor"; via: "text" | "voice"; content: string; segmentIndex: number }) {
  const { error } = await admin().from("ai_tutor_messages").insert({
    session_id: input.sessionId,
    user_id: input.userId,
    role: input.role,
    via: input.via,
    content: input.content,
    segment_index: input.segmentIndex,
  });
  if (error) throw storageError(error);
}

export async function insertUsage(input: { userId: string; sessionId: string; model: string; inputTokens: number; outputTokens: number; costUsd: number }) {
  const { error } = await admin().from("ai_tutor_usage").insert({
    user_id: input.userId,
    session_id: input.sessionId,
    kind: "llm",
    model: input.model,
    input_tokens: input.inputTokens,
    output_tokens: input.outputTokens,
    cost_usd: input.costUsd,
  });
  if (error) throw storageError(error);
}

export async function listProgress(userId: string) {
  const { data, error } = await admin()
    .from("ai_tutor_progress")
    .select("lesson_id, course_id, module_id, topic, status, mastery, attempts, last_session_id, updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });
  if (error) throw storageError(error);
  return data ?? [];
}

export async function saveBoardSnapshot(sessionId: string, segmentIndex: number, segments: SegmentRow[]) {
  const events = segments
    .filter((segment) => segment.session_id === null && segment.index <= segmentIndex)
    .flatMap((segment) => segment.events);
  const state: BoardState = reduceBoard(events);
  const { error } = await admin().from("ai_tutor_board_snapshots").upsert(
    { session_id: sessionId, segment_index: segmentIndex, state },
    { onConflict: "session_id,segment_index" }
  );
  if (error) throw storageError(error);
  return state;
}

export async function insertAnnotation(segmentId: string, points: { x: number; y: number }[]) {
  const db = admin();
  const existing = await db
    .from("ai_tutor_board_events")
    .select("seq")
    .eq("segment_id", segmentId)
    .order("seq", { ascending: false })
    .limit(1);
  if (existing.error) throw storageError(existing.error);
  const seq = Math.max(1000, (existing.data?.[0]?.seq ?? 999) + 1);
  const event: BoardEvent = {
    id: `pen${seq}`,
    seq,
    at: 0,
    type: "draw_shape",
    shape: "line",
    points,
  };
  const inserted = await db.from("ai_tutor_board_events").insert({
    segment_id: segmentId,
    seq,
    at_char: 0,
    type: "draw_shape",
    payload: event,
    origin: "student",
  });
  if (inserted.error) throw storageError(inserted.error);
  return event;
}
