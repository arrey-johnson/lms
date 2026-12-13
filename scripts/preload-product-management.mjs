import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

function loadEnv() {
  const text = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  for (const entry of text.split(/\r?\n/)) {
    const line = entry.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const name = line.slice(0, line.indexOf("=")).trim();
    const value = line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[name]) process.env[name] = value;
  }
}

loadEnv();

const { generateTeachSegment } = await import("../src/lib/ai-tutor/engine.ts");

const COURSE_TITLE = "Product Management";
const LANGUAGE = "en";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stamp() {
  return new Date().toISOString().slice(11, 19);
}

function log(message) {
  console.log(`${stamp()} ${message}`);
}

function hashSlides(slides) {
  const text = slides.map((slide) => `${slide.title ?? ""}\n${slide.body}`).join("\n---\n");
  return createHash("sha256").update(text).digest("hex");
}

function asObjectives(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    if (typeof item.title !== "string") return [];
    if (item.kind !== "teach" && item.kind !== "example" && item.kind !== "check" && item.kind !== "summary") return [];
    return [{ title: item.title, kind: item.kind }];
  });
}

function slideObjectives(slides) {
  return slides.slice(0, 8).map((slide) => ({
    title: (slide.title || "Lesson section").slice(0, 140),
    kind: "teach",
  }));
}

const course = await db.from("courses").select("id, title").eq("title", COURSE_TITLE).maybeSingle();
if (course.error || !course.data) throw new Error(course.error?.message || `Course not found: ${COURSE_TITLE}`);

const modulesResult = await db
  .from("modules")
  .select("id, title, order_index")
  .eq("course_id", course.data.id)
  .order("order_index", { ascending: true });
if (modulesResult.error) throw new Error(modulesResult.error.message);
const modules = modulesResult.data ?? [];

const adminResult = await db.from("profiles").select("id").eq("role", "admin").limit(1);
if (adminResult.error) throw new Error(adminResult.error.message);
const adminId = adminResult.data?.[0]?.id ?? null;

const settingsResult = await db.from("ai_tutor_settings").select("monthly_budget_usd").eq("id", 1).maybeSingle();
if (settingsResult.error) throw new Error(settingsResult.error.message);
const budget = Number(settingsResult.data?.monthly_budget_usd ?? 50);

const monthStart = new Date();
monthStart.setUTCDate(1);
monthStart.setUTCHours(0, 0, 0, 0);
const usageResult = await db.from("ai_tutor_usage").select("cost_usd").gte("created_at", monthStart.toISOString());
if (usageResult.error) throw new Error(usageResult.error.message);
let spent = (usageResult.data ?? []).reduce((sum, row) => sum + Number(row.cost_usd ?? 0), 0);
let stopped = false;

async function recordUsage(usage) {
  spent += usage.costUsd;
  if (!adminId) return;
  const inserted = await db.from("ai_tutor_usage").insert({
    user_id: adminId,
    session_id: null,
    kind: "llm",
    model: usage.model,
    input_tokens: usage.inputTokens,
    output_tokens: usage.outputTokens,
    cost_usd: usage.costUsd,
  });
  if (inserted.error) log(`usage not recorded: ${inserted.error.message}`);
}

async function findLesson(moduleId) {
  const result = await db
    .from("ai_tutor_lessons")
    .select("id, title, objectives, status")
    .eq("scope", "curriculum")
    .eq("module_id", moduleId)
    .eq("language", LANGUAGE)
    .maybeSingle();
  if (result.error) throw new Error(result.error.message);
  if (!result.data) return null;
  return { ...result.data, objectives: asObjectives(result.data.objectives) };
}

async function sharedSegments(lessonId) {
  const result = await db
    .from("ai_tutor_lesson_segments")
    .select("id, index, title")
    .eq("lesson_id", lessonId)
    .is("session_id", null)
    .order("index", { ascending: true });
  if (result.error) throw new Error(result.error.message);
  return result.data ?? [];
}

async function saveSegment(lessonId, index, kind, segment) {
  const inserted = await db
    .from("ai_tutor_lesson_segments")
    .insert({
      lesson_id: lessonId,
      session_id: null,
      index,
      kind,
      grounding: "curriculum",
      title: segment.title,
      narration: segment.narration,
      answer_key: segment.answerKey.length > 0 ? segment.answerKey : null,
    })
    .select("id")
    .single();
  if (inserted.error) throw new Error(inserted.error.message);
  const events = await db.from("ai_tutor_board_events").insert(
    segment.events.map((event) => ({
      segment_id: inserted.data.id,
      seq: event.seq,
      at_char: event.at,
      type: event.type,
      payload: event,
      origin: "tutor",
    }))
  );
  if (events.error) {
    await db.from("ai_tutor_lesson_segments").delete().eq("id", inserted.data.id);
    throw new Error(events.error.message);
  }
}

async function markLesson(lessonId, patch) {
  const updated = await db
    .from("ai_tutor_lessons")
    .update({
      status: patch.status,
      ...(patch.title ? { title: patch.title } : {}),
      ...(patch.level ? { level: patch.level } : {}),
      ...(patch.objectives ? { objectives: patch.objectives } : {}),
      ...(patch.model ? { model: patch.model } : {}),
      ...(patch.error ? { error: patch.error } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", lessonId);
  if (updated.error) throw new Error(updated.error.message);
}

async function generateSection(input) {
  let lastError = "The tutor could not prepare that section.";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (spent >= budget) {
      stopped = true;
      return { ok: false, error: "monthly budget reached" };
    }
    const generated = await generateTeachSegment(input);
    if (generated.ok) {
      await recordUsage(generated.usage);
      return generated;
    }
    lastError = generated.error;
    log(`retry ${attempt} after: ${lastError}`);
    if (spent >= budget) {
      stopped = true;
      return { ok: false, error: "monthly budget reached" };
    }
    await sleep(4000 * attempt);
  }
  return { ok: false, error: lastError };
}

async function preloadModule(moduleRow, position) {
  const slidesResult = await db
    .from("slides")
    .select("id, title, body")
    .eq("module_id", moduleRow.id)
    .order("order_index", { ascending: true });
  if (slidesResult.error) throw new Error(slidesResult.error.message);
  const slides = slidesResult.data ?? [];

  let lesson = await findLesson(moduleRow.id);
  if (!lesson) {
    const created = await db
      .from("ai_tutor_lessons")
      .insert({
        scope: "curriculum",
        course_id: course.data.id,
        module_id: moduleRow.id,
        language: LANGUAGE,
        title: moduleRow.title,
        source_hash: hashSlides(slides),
        status: "generating",
      })
      .select("id, title, objectives, status")
      .single();
    if (created.error) throw new Error(created.error.message);
    lesson = { ...created.data, objectives: [] };
  }

  const label = `[${position}/${modules.length}] ${moduleRow.title}`;
  let shared = await sharedSegments(lesson.id);

  if (!shared.some((segment) => segment.index === 0)) {
    log(`${label} — writing section 1`);
    const generated = await generateSection({
      language: LANGUAGE,
      grounding: "curriculum",
      courseTitle: COURSE_TITLE,
      moduleTitle: moduleRow.title,
      slides,
      priorTitles: [],
    });
    if (!generated.ok) {
      await markLesson(lesson.id, { status: "failed", error: generated.error });
      log(`${label} — stopped: ${generated.error}`);
      return false;
    }
    const objectives = generated.segment.objectives?.length ? generated.segment.objectives.slice(0, 8) : slideObjectives(slides);
    const kind = generated.segment.kind === "detour" ? "teach" : generated.segment.kind;
    await saveSegment(lesson.id, 0, objectives[0]?.kind ?? kind, generated.segment);
    await markLesson(lesson.id, {
      status: "generating",
      title: generated.segment.lessonTitle ?? moduleRow.title,
      level: generated.segment.level,
      objectives,
      model: generated.usage.model,
    });
    lesson.objectives = objectives;
    log(`${label} — saved section 1/${objectives.length} ($${spent.toFixed(2)})`);
  }

  shared = await sharedSegments(lesson.id);
  const objectives = lesson.objectives.length > 0 ? lesson.objectives : slideObjectives(slides);
  if (lesson.objectives.length === 0 && shared.length > 0) {
    await markLesson(lesson.id, { status: "generating", objectives });
    lesson.objectives = objectives;
  }

  for (let index = 1; index < objectives.length; index += 1) {
    if (stopped) return false;
    if (shared.some((segment) => segment.index === index)) continue;
    const objective = objectives[index];
    log(`${label} — writing section ${index + 1}/${objectives.length}`);
    const generated = await generateSection({
      language: LANGUAGE,
      grounding: "curriculum",
      courseTitle: COURSE_TITLE,
      moduleTitle: moduleRow.title,
      slides,
      objectives,
      objectiveIndex: index,
      priorTitles: shared
        .filter((segment) => segment.index < index)
        .sort((left, right) => left.index - right.index)
        .map((segment) => segment.title),
    });
    if (!generated.ok) {
      await markLesson(lesson.id, { status: "generating", error: generated.error });
      log(`${label} — section ${index + 1} failed: ${generated.error}`);
      return false;
    }
    const requested = generated.segment.kind === "detour" ? "teach" : generated.segment.kind;
    await saveSegment(lesson.id, index, objective?.kind ?? requested, generated.segment);
    shared = await sharedSegments(lesson.id);
    log(`${label} — saved section ${index + 1}/${objectives.length} ($${spent.toFixed(2)})`);
  }

  const saved = new Set(shared.map((segment) => segment.index));
  const complete = objectives.every((_, index) => saved.has(index));
  if (complete) {
    await markLesson(lesson.id, { status: "published", objectives });
    log(`${label} — complete, ${objectives.length} sections`);
  }
  return complete;
}

log(`Preloading ${modules.length} ${COURSE_TITLE} lessons. Spent $${spent.toFixed(2)} of $${budget.toFixed(2)}.`);
const queue = modules.map((moduleRow, index) => ({ moduleRow, position: index + 1 }));
let completed = 0;
let failed = 0;

async function worker() {
  while (!stopped) {
    const next = queue.shift();
    if (!next) return;
    try {
      const ok = await preloadModule(next.moduleRow, next.position);
      if (ok) completed += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      log(`[${next.position}/${modules.length}] ${next.moduleRow.title} — error: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
}

await Promise.all([worker(), worker()]);
log(`Finished. Complete ${completed}, incomplete ${failed}, spent $${spent.toFixed(2)} of $${budget.toFixed(2)}.`);
