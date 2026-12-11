import { z } from "zod";
import { generateAskSegment, generateTeachSegment } from "./engine";
import type { BoardEvent, LessonObjective } from "./events";
import type { BoardState } from "./board";
import {
  countQuestionsToday,
  countTopicLessonsToday,
  findCurriculumLesson,
  getLesson,
  getSession,
  hashSlides,
  insertAnnotation,
  insertLesson,
  insertMessage,
  insertSegment,
  insertSession,
  insertUsage,
  isEnrolled,
  listLessonSegments,
  listProgress,
  loadModule,
  markLesson,
  monthSpendUsd,
  readSettings,
  rememberProgress,
  saveBoardSnapshot,
  TutorStorageError,
  updateSession,
  type LessonRow,
  type SegmentRow,
  type SessionRow,
} from "./store";

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

const startSchema = z
  .object({
    language: z.enum(["en", "fr"]).optional(),
    topic: z.string().trim().min(3).max(200).optional(),
    courseId: uuid.optional(),
    moduleId: uuid.optional(),
  })
  .refine((value) => Boolean(value.topic) !== Boolean(value.moduleId), {
    message: "Start from a course module or a topic.",
  });

const askSchema = z.object({
  sessionId: uuid,
  content: z.string().trim().min(2).max(2000),
  via: z.enum(["text", "voice"]).optional(),
  positionMs: z.number().int().min(0).max(3_600_000).optional(),
});

export type ClientSegment = {
  id: string;
  index: number;
  kind: SegmentRow["kind"];
  grounding: SegmentRow["grounding"];
  title: string;
  narration: string;
  events: BoardEvent[];
  annotations: BoardEvent[];
};

export type TutorSessionView = {
  done: boolean;
  session: {
    id: string;
    status: string;
    language: "en" | "fr";
    segmentIndex: number;
    positionMs: number;
    playbackRate: number;
    resumePoint: SessionRow["resume_point"];
  };
  lesson: {
    id: string;
    title: string;
    scope: LessonRow["scope"];
    language: "en" | "fr";
    level: string | null;
    objectives: LessonObjective[];
  };
  segments: ClientSegment[];
  detours: ClientSegment[];
};

export type TutorResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

function fail(status: number, error: string): TutorResult<never> {
  return { ok: false, status, error };
}

function fromStorage(error: unknown): TutorResult<never> {
  if (error instanceof TutorStorageError) {
    return fail(error.code === "schema" ? 503 : 500, error.message);
  }
  console.error("AI tutor:", error);
  return fail(500, "The tutor could not prepare that section. Try again.");
}

function present(session: SessionRow, lesson: LessonRow, segments: SegmentRow[], done: boolean): TutorSessionView {
  const toClient = (segment: SegmentRow): ClientSegment => ({
    id: segment.id,
    index: segment.index,
    kind: segment.kind,
    grounding: segment.grounding,
    title: segment.title,
    narration: segment.narration,
    events: segment.events,
    annotations: segment.annotations,
  });
  return {
    done,
    session: {
      id: session.id,
      status: session.status,
      language: session.language,
      segmentIndex: session.segment_index,
      positionMs: session.position_ms,
      playbackRate: session.playback_rate,
      resumePoint: session.resume_point,
    },
    lesson: {
      id: lesson.id,
      title: lesson.title,
      scope: lesson.scope,
      language: lesson.language,
      level: lesson.level,
      objectives: lesson.objectives,
    },
    segments: segments.filter((segment) => segment.session_id === null).map(toClient),
    detours: segments.filter((segment) => segment.session_id === session.id).map(toClient),
  };
}

async function assertBudget() {
  const settings = await readSettings();
  const spent = await monthSpendUsd();
  if (spent >= settings.monthlyBudgetUsd) {
    return "The tutor is paused because this month's teaching budget is used. An admin can raise it in ai_tutor_settings.";
  }
  return null;
}

async function ownedSession(userId: string, role: string, sessionId: string) {
  const session = await getSession(sessionId);
  if (!session || (session.user_id !== userId && role !== "admin")) return null;
  return session;
}

async function teachInto(input: {
  userId: string;
  lesson: LessonRow;
  session: SessionRow;
  objectiveIndex: number;
  slides: { id: string; title: string | null; body: string }[];
  courseTitle?: string;
  moduleTitle?: string;
  priorTitles: string[];
}) {
  const objective = input.lesson.objectives[input.objectiveIndex];
  const grounding = input.lesson.scope === "curriculum" ? "curriculum" : "general";
  const generated = await generateTeachSegment({
    language: input.lesson.language,
    grounding,
    topic: input.lesson.topic ?? undefined,
    courseTitle: input.courseTitle,
    moduleTitle: input.moduleTitle,
    slides: input.slides,
    objectives: input.lesson.objectives.length > 0 ? input.lesson.objectives : undefined,
    objectiveIndex: input.lesson.objectives.length > 0 ? input.objectiveIndex : undefined,
    priorTitles: input.priorTitles,
  });
  if (!generated.ok) return generated;

  const segment = generated.segment;
  const requested = segment.kind === "detour" ? "teach" : segment.kind;
  const kind = objective?.kind ?? requested;
  await insertUsage({
    userId: input.userId,
    sessionId: input.session.id,
    model: generated.usage.model,
    inputTokens: generated.usage.inputTokens,
    outputTokens: generated.usage.outputTokens,
    costUsd: generated.usage.costUsd,
  });
  await insertSegment({
    lessonId: input.lesson.id,
    index: input.objectiveIndex,
    kind,
    grounding,
    title: segment.title,
    narration: segment.narration,
    events: segment.events,
    answerKey: segment.answerKey,
  });
  return { ok: true as const, lessonTitle: segment.lessonTitle, level: segment.level, objectives: segment.objectives, model: generated.usage.model };
}

export async function startTutorSession(actor: { userId: string; role: string }, body: unknown): Promise<TutorResult<TutorSessionView>> {
  try {
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) return fail(400, "Start from a course module or a topic.");
    const language = parsed.data.language ?? "en";

    if (parsed.data.topic) {
      const settings = await readSettings();
      const used = await countTopicLessonsToday(actor.userId);
      if (used >= settings.topicLessonsPerDay) {
        return fail(429, "You have reached today's topic lesson limit.");
      }
      const budget = await assertBudget();
      if (budget) return fail(429, budget);
      const lesson = await insertLesson({
        scope: "topic",
        ownerId: actor.userId,
        language,
        title: parsed.data.topic,
        topic: parsed.data.topic,
      });
      const session = await insertSession({ userId: actor.userId, lessonId: lesson.id, language });
      const taught = await teachInto({
        userId: actor.userId,
        lesson,
        session,
        objectiveIndex: 0,
        slides: [],
        priorTitles: [],
      });
      if (!taught.ok) {
        await markLesson(lesson.id, { status: "failed", error: taught.error });
        return fail(502, taught.error);
      }
      const objectives = taught.objectives?.length ? taught.objectives : [{ title: lesson.title, kind: "teach" as const }];
      await markLesson(lesson.id, {
        status: "published",
        title: taught.lessonTitle ?? lesson.title,
        level: taught.level,
        objectives,
        model: taught.model,
      });
      const ready = await getLesson(lesson.id);
      if (!ready) return fail(500, "The tutor could not save that lesson. Try again.");
      await rememberProgress({ userId: actor.userId, lesson: ready, sessionId: session.id });
      const segments = await listLessonSegments(ready.id, session.id);
      return { ok: true, data: present(session, ready, segments, false) };
    }

    const moduleRecord = await loadModule(parsed.data.moduleId!);
    if (!moduleRecord || (parsed.data.courseId && moduleRecord.courseId !== parsed.data.courseId)) {
      return fail(404, "That course module is not available.");
    }
    if (actor.role !== "admin" && !(await isEnrolled(actor.userId, moduleRecord.courseId))) {
      return fail(403, "Enroll in the course to start this lesson.");
    }

    let lesson = await findCurriculumLesson(moduleRecord.id, language);
    if (!lesson) {
      try {
        lesson = await insertLesson({
          scope: "curriculum",
          courseId: moduleRecord.courseId,
          moduleId: moduleRecord.id,
          language,
          title: moduleRecord.title,
          sourceHash: hashSlides(moduleRecord.slides),
        });
      } catch (error) {
        if (error instanceof TutorStorageError && /save that lesson/i.test(error.message)) {
          lesson = await findCurriculumLesson(moduleRecord.id, language);
        }
        if (!lesson) throw error;
      }
    }

    const existing = await listLessonSegments(lesson.id);
    const session = await insertSession({
      userId: actor.userId,
      lessonId: lesson.id,
      courseId: moduleRecord.courseId,
      moduleId: moduleRecord.id,
      language,
    });

    if (existing.some((segment) => segment.session_id === null)) {
      await rememberProgress({ userId: actor.userId, lesson, sessionId: session.id });
      const done = lesson.objectives.length > 0 && existing.filter((segment) => segment.session_id === null).length >= lesson.objectives.length;
      return { ok: true, data: present(session, lesson, existing, done) };
    }

    const budget = await assertBudget();
    if (budget) return fail(429, budget);

    const taught = await teachInto({
      userId: actor.userId,
      lesson,
      session,
      objectiveIndex: 0,
      slides: moduleRecord.slides,
      courseTitle: moduleRecord.courseTitle,
      moduleTitle: moduleRecord.title,
      priorTitles: [],
    });
    if (!taught.ok) {
      await markLesson(lesson.id, { status: "failed", error: taught.error });
      return fail(502, taught.error);
    }
    const objectives = taught.objectives?.length ? taught.objectives : [{ title: moduleRecord.title, kind: "teach" as const }];
    await markLesson(lesson.id, {
      status: "published",
      title: taught.lessonTitle ?? moduleRecord.title,
      level: taught.level,
      objectives,
      model: taught.model,
    });
    const ready = await getLesson(lesson.id);
    if (!ready) return fail(500, "The tutor could not save that lesson. Try again.");
    await rememberProgress({ userId: actor.userId, lesson: ready, sessionId: session.id });
    const segments = await listLessonSegments(ready.id, session.id);
    return { ok: true, data: present(session, ready, segments, false) };
  } catch (error) {
    return fromStorage(error);
  }
}

export async function readTutorSession(actor: { userId: string; role: string }, sessionId: string): Promise<TutorResult<TutorSessionView>> {
  try {
    if (!uuid.safeParse(sessionId).success) return fail(400, "Session not found.");
    const session = await ownedSession(actor.userId, actor.role, sessionId);
    if (!session) return fail(404, "Session not found.");
    const lesson = await getLesson(session.lesson_id);
    if (!lesson) return fail(404, "Session not found.");
    const segments = await listLessonSegments(lesson.id, session.id);
    const shared = segments.filter((segment) => segment.session_id === null);
    const done = lesson.objectives.length > 0 && shared.length >= lesson.objectives.length && session.status === "completed";
    return { ok: true, data: present(session, lesson, segments, done) };
  } catch (error) {
    return fromStorage(error);
  }
}

export async function continueTutorSession(actor: { userId: string; role: string }, sessionId: string): Promise<TutorResult<TutorSessionView>> {
  try {
    if (!uuid.safeParse(sessionId).success) return fail(400, "Session not found.");
    const session = await ownedSession(actor.userId, actor.role, sessionId);
    if (!session || (session.user_id !== actor.userId)) return fail(404, "Session not found.");
    const lesson = await getLesson(session.lesson_id);
    if (!lesson) return fail(404, "Session not found.");
    const segments = await listLessonSegments(lesson.id, session.id);
    const shared = segments.filter((segment) => segment.session_id === null);
    const planned = lesson.objectives.length;
    if ((planned > 0 && shared.length >= planned) || (planned === 0 && shared.length > 0)) {
      await updateSession(session.id, { status: "completed" });
      const finished = await getSession(session.id);
      return { ok: true, data: present(finished ?? { ...session, status: "completed" }, lesson, segments, true) };
    }

    const budget = await assertBudget();
    if (budget) return fail(429, budget);

    const moduleRecord = lesson.module_id ? await loadModule(lesson.module_id) : null;
    const taught = await teachInto({
      userId: actor.userId,
      lesson,
      session,
      objectiveIndex: shared.length,
      slides: moduleRecord?.slides ?? [],
      courseTitle: moduleRecord?.courseTitle,
      moduleTitle: moduleRecord?.title,
      priorTitles: shared.map((segment) => segment.title),
    });
    if (!taught.ok) return fail(502, taught.error);
    if (shared.length === 0 && taught.objectives?.length) {
      await markLesson(lesson.id, { status: "published", objectives: taught.objectives, model: taught.model });
    }
    const ready = (await getLesson(lesson.id)) ?? lesson;
    const next = await listLessonSegments(ready.id, session.id);
    const done = ready.objectives.length > 0 && next.filter((segment) => segment.session_id === null).length >= ready.objectives.length;
    if (done) await updateSession(session.id, { status: "completed" });
    const current = (await getSession(session.id)) ?? session;
    return { ok: true, data: present(current, ready, next, done) };
  } catch (error) {
    return fromStorage(error);
  }
}

export async function askTutorSession(actor: { userId: string; role: string }, body: unknown): Promise<TutorResult<TutorSessionView>> {
  try {
    const parsed = askSchema.safeParse(body);
    if (!parsed.success) return fail(400, "Ask a question about the lesson.");
    const session = await ownedSession(actor.userId, actor.role, parsed.data.sessionId);
    if (!session || session.user_id !== actor.userId) return fail(404, "Session not found.");
    const lesson = await getLesson(session.lesson_id);
    if (!lesson) return fail(404, "Session not found.");

    const settings = await readSettings();
    const asked = await countQuestionsToday(actor.userId);
    if (asked >= settings.questionsPerDay) return fail(429, "You have reached today's question limit.");
    const budget = await assertBudget();
    if (budget) return fail(429, budget);

    const segments = await listLessonSegments(lesson.id, session.id);
    const current = segments.find((segment) => segment.session_id === null && segment.index === session.segment_index) ?? segments.find((segment) => segment.session_id === null);
    const moduleRecord = lesson.module_id ? await loadModule(lesson.module_id) : null;
    const grounding = lesson.scope === "curriculum" ? "curriculum" : "general";
    const generated = await generateAskSegment({
      language: lesson.language,
      grounding,
      question: parsed.data.content,
      lessonTitle: lesson.title,
      segmentTitle: current?.title ?? lesson.title,
      narration: current?.narration ?? "",
      slides: grounding === "curriculum" ? moduleRecord?.slides : [],
    });
    if (!generated.ok) return fail(502, generated.error);

    const detourIndex = 1000 + segments.filter((segment) => segment.session_id === session.id).length;
    await insertMessage({
      sessionId: session.id,
      userId: actor.userId,
      role: "student",
      via: parsed.data.via ?? "text",
      content: parsed.data.content,
      segmentIndex: session.segment_index,
    });
    await insertUsage({
      userId: actor.userId,
      sessionId: session.id,
      model: generated.usage.model,
      inputTokens: generated.usage.inputTokens,
      outputTokens: generated.usage.outputTokens,
      costUsd: generated.usage.costUsd,
    });
    await insertSegment({
      lessonId: lesson.id,
      sessionId: session.id,
      index: detourIndex,
      kind: "detour",
      grounding: "general",
      title: generated.segment.title,
      narration: generated.segment.narration,
      events: generated.segment.events,
      answerKey: generated.segment.answerKey,
    });
    await insertMessage({
      sessionId: session.id,
      userId: actor.userId,
      role: "tutor",
      via: "text",
      content: generated.segment.narration,
      segmentIndex: detourIndex,
    });
    await updateSession(session.id, {
      resumePoint: { segmentIndex: session.segment_index, positionMs: parsed.data.positionMs ?? session.position_ms },
    });
    const currentSession = (await getSession(session.id)) ?? session;
    const next = await listLessonSegments(lesson.id, session.id);
    return { ok: true, data: present(currentSession, lesson, next, false) };
  } catch (error) {
    return fromStorage(error);
  }
}

export async function readBoard(actor: { userId: string; role: string }, sessionId: string, segmentIndex?: number): Promise<TutorResult<{ segments: ClientSegment[] }>> {
  const view = await readTutorSession(actor, sessionId);
  if (!view.ok) return view;
  const segments = [...view.data.segments, ...view.data.detours].filter((segment) => segmentIndex === undefined || segment.index === segmentIndex);
  if (segmentIndex !== undefined && segments.length === 0) return fail(404, "That section is not in this lesson.");
  return { ok: true, data: { segments } };
}

export async function snapshotBoard(actor: { userId: string; role: string }, body: unknown): Promise<TutorResult<{ state: BoardState }>> {
  try {
    const parsed = z.object({ sessionId: uuid, segmentIndex: z.number().int().min(0) }).safeParse(body);
    if (!parsed.success) return fail(400, "Session not found.");
    const session = await ownedSession(actor.userId, actor.role, parsed.data.sessionId);
    if (!session || session.user_id !== actor.userId) return fail(404, "Session not found.");
    const segments = await listLessonSegments(session.lesson_id, session.id);
    const shared = segments.filter((segment) => segment.session_id === null);
    if (!shared.some((segment) => segment.index === parsed.data.segmentIndex)) {
      return fail(404, "That section is not in this lesson.");
    }
    const state = await saveBoardSnapshot(session.id, parsed.data.segmentIndex, segments);
    return { ok: true, data: { state } };
  } catch (error) {
    return fromStorage(error);
  }
}

export async function saveTutorStroke(actor: { userId: string; role: string }, body: unknown): Promise<TutorResult<{ annotation: BoardEvent }>> {
  try {
    const parsed = z
      .object({
        sessionId: uuid,
        segmentId: uuid,
        points: z
          .array(z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) }))
          .min(2)
          .max(80),
      })
      .safeParse(body);
    if (!parsed.success) return fail(400, "That mark could not be saved.");
    const session = await ownedSession(actor.userId, actor.role, parsed.data.sessionId);
    if (!session || session.user_id !== actor.userId) return fail(404, "Session not found.");
    const segments = await listLessonSegments(session.lesson_id, session.id);
    if (!segments.some((segment) => segment.id === parsed.data.segmentId)) {
      return fail(404, "That section is not in this lesson.");
    }
    const annotation = await insertAnnotation(parsed.data.segmentId, parsed.data.points);
    return { ok: true, data: { annotation } };
  } catch (error) {
    return fromStorage(error);
  }
}

export async function readTutorProgress(userId: string) {
  try {
    const rows = await listProgress(userId);
    return {
      ok: true as const,
      data: {
        progress: rows.map((row) => ({
          lessonId: row.lesson_id,
          courseId: row.course_id,
          moduleId: row.module_id,
          topic: row.topic,
          status: row.status,
          mastery: Number(row.mastery),
          attempts: row.attempts,
          lastSessionId: row.last_session_id,
          updatedAt: row.updated_at,
        })),
      },
    };
  } catch (error) {
    return fromStorage(error);
  }
}
