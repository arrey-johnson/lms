# AI Tutor: audit and implementation plan

Status: approved. Phase 1 in progress. The migration to run is `supabase/ai-tutor.sql`, not `supabase/tutor.sql`.
Audit date: 7 December 2026. Repository at commit `cfc86dd` on `main`.

Decisions, 8 December 2026:

1. Any signed-in account can start a free-topic lesson, inside the daily allowance.
2. The whiteboard is light paper inside the dark site.
3. Live conversation stays on xAI.
4. A generated curriculum lesson stays a draft until an admin publishes it.

This document covers the ten deliverables (A to J) from the brief, followed by the conflicts found and the decisions that need an answer before work starts.

## Summary

Promptstack Classroom is a Next.js 16 and Supabase application with one course, working payments, and a tutor that already exists. That tutor is a text chat with voice notes: it has no whiteboard, no spoken narration, no avatar, and its lesson content is hardcoded for Module 1 only.

The plan keeps the platform as it is and adds the AI Tutor as a separate set of modules beside it. The central design choice is that **a lesson is a timeline, not a live stream**: the AI writes each lesson segment once as narration text plus an ordered list of whiteboard events, the narration is turned into audio with timing data, and the browser plays the board against the audio clock. Pause, replay, speed, seek, resume after a reload, and export all follow from that. Live generation is only needed when a student interrupts.

Three things in the audit shape the plan most:

1. The project already uses xAI (Grok) for the tutor and for speech-to-text. xAI also offers text-to-speech with timing data, and realtime speech-to-speech with temporary browser credentials. One provider can cover every AI need, so no second vendor is required.
2. The live course has 7 modules and 87 slides in the database, but students only ever reach the 6 hardcoded Module 1 tutor lessons. Modules 2 to 7 are unreachable in tutor mode. The new tutor teaches from the database content, which fixes this.
3. Courses are sold once (9,000 FCFA at present), while realtime voice costs money per minute. Fair-use limits are a requirement for the business, not an optional extra.

## A. Existing project architecture

### Stack

| Area | What is there |
| --- | --- |
| Framework | Next.js 16.4.6 (App Router, Turbopack), React 19.3, TypeScript 5 |
| Styling | Tailwind CSS 4.3 with CSS variables in `src/app/globals.css`; no component library |
| Backend | Server Actions in `src/lib/actions/*` and three Route Handlers for payment webhooks and status. No separate API server |
| Database | Supabase Postgres, project `xuddmzuemllhqcaehwrj`, with Row Level Security on every table |
| Auth | Supabase Auth through `@supabase/ssr` cookies; email confirmation by a custom OTP sent over SMTP |
| Request gate | `src/proxy.ts` calls `updateSession` in `src/lib/supabase/middleware.ts` (Next 16 names middleware "proxy") |
| Storage | Two buckets: `course-videos` (private, images only, 20 MB) and `avatars` (public, images only, 5 MB) |
| AI | xAI Grok: chat completions with `XAI_MODEL` (`grok-4.7`), and speech-to-text at `/v1/stt` |
| Payments | Fapshi Direct Pay for mobile money, CamerPay for cards. One-off purchase per course. No subscriptions |
| Email | Nodemailer over SMTP, HTML templates in `src/lib/mail` |
| Realtime | None in use. Supabase Realtime is available but nothing subscribes to it |
| Deployment | Vercel (the code reads `x-vercel-ip-country`). No `vercel.json`; the plan tier is not recorded in the repo |
| Tests | None. No test runner is installed |
| Dependencies | 12 runtime packages. Notable: `@dnd-kit` (admin reordering), `lucide-react` (icons), `clsx`, `tailwind-merge` |

### Directory structure

- `src/app` holds the pages: public (`/`, `/courses`, `/login`, `/signup`, `/verify-email`), student (`/dashboard`, `/browse`, `/course/[courseId]`, `/checkout/[courseId]`, `/settings`), admin (`/admin`, `/admin/courses`, `/admin/students`, `/admin/payments`), and `api/payments/*`.
- `src/components` holds shared UI (`app-shell`, `ui/button`, `ui/input`), student players (`student/course-player`, `student/slide-player`, `student/tutor-player`), and admin editors.
- `src/lib` holds server actions, Supabase clients, payment clients, mail, currency, and types.
- `src/content` holds the hardcoded tutor curriculum for Module 1.
- `supabase/*.sql` holds idempotent SQL files that are run by hand in the Supabase SQL editor. There is no migration tool in use.

### Database (inspected live, read-only)

| Table | Rows | Purpose |
| --- | --- | --- |
| `profiles` | 2 | Extends `auth.users` with `role` (`admin` or `student`), `disabled`, `avatar_url` |
| `courses` | 1 | `title`, `description`, `thumbnail_path`, `price_cents` (whole FCFA), `curriculum_slug` |
| `modules` | 7 | Ordered modules of a course |
| `slides` | 87 | Ordered text slides (`title`, `body`, optional `image_path`) inside a module |
| `enrollments` | 0 | Student to course; written by the payment sync and by admins |
| `progress` | 0 | Per student and module: `completed`, `watched_percentage`, `last_position` |
| `tutor_sessions` | 1 | One row per student and course: `lesson_index`, `messages` (jsonb), `completed` |
| `payments` | 10 | Fapshi and CamerPay payment records |
| `email_otps` | 1 | Hashed confirmation codes |

Helper functions: `is_admin()`, `is_enrolled(course_id)`. A third function, `rls_auto_enable`, exists in the live database but in no SQL file in the repo.

There are no enrolled students and no progress rows yet. Changing how the tutor works carries almost no risk to student records today, and that will not stay true for long.

### Roles and access

- Two roles, `admin` and `student`, stored on `profiles.role`. `requireAdmin()` and `requireStudent()` in `src/lib/auth.ts` guard pages.
- Students read courses, modules, and slides only when enrolled (`is_enrolled`). Admins can preview everything and do not write progress.
- Modules unlock in order: `isModuleUnlocked` in `src/lib/module-access.ts` requires every earlier module to be completed.

### The existing tutor

- A course with `curriculum_slug = "ai-foundations-module-1"` shows `TutorPlayer` instead of the slide player.
- `src/content/ai-foundations-module-1.ts` defines 6 lessons in TypeScript. Each has teaching points, a full pre-written explanation, a mastery rule, and a gate.
- `src/lib/actions/tutor.ts` sends the lesson conversation to Grok, expects `{"reply": "...", "mastered": false}`, and advances `lesson_index` when `mastered` is true.
- Voice input is a recorded voice note, transcribed with `grok-voice-transcribe-2.0` (language fixed to English), then handled as text.
- The whole conversation is stored as one jsonb array on `tutor_sessions`.

What it does well, and what the new tutor keeps: teach first, check understanding once, judge the meaning and not the wording, advance only on evidence, and ignore requests to skip.

## B. Existing systems that can be reused

| Existing piece | Reuse |
| --- | --- |
| Supabase Auth, `getCurrentProfile`, `requireStudent`, `requireAdmin` | Unchanged. Every tutor endpoint authorises through them |
| `is_admin()`, `is_enrolled()` and the RLS pattern | Same pattern for every new table |
| `enrollments`, `courses`, `modules`, `slides` | The curriculum the tutor teaches from. No duplicate tables |
| `progress` and `isModuleUnlocked` | The tutor writes module completion here, so the dashboard, admin progress, and module unlocking keep working without changes |
| `authorize(courseId)` in `src/lib/actions/tutor.ts` | The enrolment and admin-preview check, moved into a shared access module |
| Grok call pattern (`callGrok`, JSON reply parsing, timeout, fallback attempt) | Basis of the LLM provider module, extended with streaming and schema-constrained output |
| `transcribeVoiceNote` (`/v1/stt`) | Basis of the speech-to-text module, with the language made a parameter |
| Recorder and `VoiceWave` level meter in `tutor-player.tsx` | Extracted into a shared microphone module; the level analyser also drives the avatar's mouth in realtime mode |
| `AppShell`, `Button`, `Input`, `cn`, brand tokens (`#0070F8`, `#001C4C`), Outfit and Fraunces fonts | The tutor hub and admin pages use them as they are |
| Signed-URL storage pattern | Same pattern for narration audio and slide images |
| `supabase/*.sql` convention | One new file, `supabase/ai-tutor.sql`, idempotent, run in the SQL editor |
| Admin course editor and slide manager | Admins keep authoring slides; the tutor turns them into lessons |

## C. Recommended technical architecture

### Shape of the system

```text
Browser                                    Server (Next.js on Vercel)            Providers
-------                                    --------------------------            ---------
Classroom page
  LessonDirector (state machine)  <--SSE--  /api/tutor/*  Route Handlers  --->   xAI Responses API (lesson, answers, grading)
  Whiteboard Engine (event reducer          Teaching Engine                --->   xAI /v1/tts (narration + character timings)
    + renderer)                             Voice Engine (server half)     --->   xAI /v1/stt (voice questions)
  Voice Engine (audio clock, mic)           Learning Engine
  Avatar Engine (states, mouth)             Store (sessions, events, usage)  -->  Supabase Postgres + Storage
  Realtime client  <----- WebSocket, temporary credential ------------------->   xAI realtime speech-to-speech
```

The five modules from the brief map to five folders that do not import each other's internals. They meet at two contracts: the **board event** and the **lesson segment**.

### The lesson segment

A lesson is a list of segments. A segment is the unit of teaching, of generation, of audio, and of recovery:

```ts
type LessonSegment = {
  index: number;
  kind: "teach" | "example" | "check" | "summary" | "detour";
  title: string;
  narration: string;        // what the tutor says, in the lesson language
  events: BoardEvent[];     // what appears on the board, in order
  audio?: { url: string; durationMs: number; charTimes: [number, number][] };
};
```

Each event carries `at`, a character offset into the narration. The text-to-speech response gives a start and end time for every character, so `at` becomes a time in milliseconds. The audio element's current time is the only clock. This is what keeps writing and speech together at any playback speed, and what makes pause, replay, and seek exact.

When audio is unavailable (weak connection, or the student mutes), the same events play against an estimated clock and the narration shows as captions.

### The board event contract

The AI never outputs pixels. It outputs meaning, and the Whiteboard Engine does the layout. Language models are unreliable at absolute coordinates, and a layout engine keeps every lesson tidy on both phone and desktop.

```ts
type BoardEvent = {
  id: string;        // unique inside the lesson, for example "s3e2"
  seq: number;       // order inside the segment
  at: number;        // character offset in the narration where the event begins
  type: BoardEventType;
  // plus the payload for that type
};
```

| Event | Payload | Rendering |
| --- | --- | --- |
| `show_heading` | `text`, `level` | Written in at the write position |
| `write_text` | `text`, `style` (body, bullet, definition, note) | Revealed character by character behind a pen cursor |
| `show_formula` | `latex`, `display` | KaTeX, revealed left to right |
| `show_code` | `language`, `code`, `caption` | Monospace block, typed line by line |
| `draw_diagram` | `kind` (flow, tree, cycle, compare, timeline, table), `nodes`, `edges` or `columns`, `rows` | Laid out automatically, drawn node by node or row by row |
| `draw_shape` | `figure`, `shape`, points on a 0 to 100 grid, `label` | Stroke drawn on inside a figure block |
| `draw_arrow` | `from`, `to` (block ids or figure points), `label` | Stroke drawn on between the two targets |
| `highlight` | `target`, optional `lines` or `match`, `tone` | Marker sweep over a block, a code line range, or a phrase |
| `erase` | `target` or `all` | Wipe animation; the block leaves the board state |
| `ask_question` | `prompt`, `kind` (choice, open), `options` | Pauses the lesson and shows an answer card |
| `show_image` | `imageRef`, `caption` | An image from the course slides, resolved to a signed URL on the server |
| `show_summary` | `points` | Summary card, points revealed in turn |

Rules that make the contract safe and recoverable:

- **Validation.** One schema (Zod) defines every event. The server validates before saving. The client validates again before rendering. An invalid event is dropped and logged; it never breaks the lesson.
- **Limits.** Maximum text length per event, events per segment, nodes per diagram, and lines per code block are part of the schema.
- **Ordering.** Events are ordered by `(segment index, seq)` with a unique constraint, so a retried write cannot duplicate one.
- **Determinism.** The board state is a pure function of the event list: `state = events.reduce(apply, emptyBoard)`. Seek, replay, and recovery all recompute it.
- **Answer keys stay on the server.** The client receives the question and options. The correct answer and grading rubric are stored server-side and never sent.
- **No executable content.** Text is rendered as text. KaTeX runs with `trust: false`. Code is displayed, never run. Images come only from our storage.

### LessonDirector: the teaching state machine

One client-side state machine owns the session. Every control, the avatar, and the board read from it.

```text
loading -> teaching <-> paused
teaching -> listening      (student presses the mic, types, or starts speaking in realtime mode)
listening -> answering     (a detour segment is generated and played on a fresh board page)
answering -> confirming    ("Does that make sense now?")
confirming -> answering    (still unclear: explain another way)
confirming -> teaching     (resume from the saved position)
teaching -> checking       (an ask_question event)
checking -> teaching       (answer graded, feedback given)
teaching -> finished       (summary shown, mastery recorded)
```

An interruption saves a resume point (segment index and audio position), fades the narration out, and opens a new board page for the answer, so the lesson page is untouched. Resuming returns to the lesson page and replays the last sentence before continuing. This is the pause, acknowledge, re-explain, check, and offer-to-resume sequence from the brief.

### The five engines

**A. Teaching Engine (server, `src/lib/tutor/engine`).** Plans a lesson from source material (a module's slides, or a free topic), generates segments, answers interruptions with the lesson and the current board as context, grades answers by meaning, and adapts the level. It talks to the model through one small provider interface, so the model or vendor can change without touching the rest.

**B. Whiteboard Engine (client, `src/components/tutor/whiteboard` and `src/lib/tutor/events`).** The schema, the reducer, the layout, and the renderer. Described in section E.

**C. Voice Engine (both sides).** Server: text-to-speech with timings, speech-to-text, and issuing temporary realtime credentials. Client: the narration player (the clock), the microphone, and the realtime client.

**D. Avatar Engine (client).** A layered vector character with a state machine. Described in section G.

**E. Learning Engine (server and client).** Checkpoints, quizzes, flashcards with review dates, summaries, history, mastery, and recommendations. Recommendations are rule-based (weakest lessons, cards due, next module), so they cost nothing to compute.

## D. Database migration plan

### Principles

- One new file, `supabase/ai-tutor.sql`, written to be run more than once safely (`create table if not exists`, `drop policy if exists` then `create policy`).
- Additive only. No existing table is altered, renamed, or dropped. `tutor_sessions` stays as it is and the old tutor keeps working until a course is switched over.
- Existing conventions: `uuid` keys from `gen_random_uuid()`, `user_id` referencing `auth.users` with cascade delete, `timestamptz` defaults, RLS on every table, grants to `authenticated` and `service_role`.
- Students can read their own rows. Anything that costs money or decides a grade is written only by the server with the service role.

### New tables

| Table | Key columns | Notes |
| --- | --- | --- |
| `ai_tutor_lessons` | `scope` (curriculum, topic), `course_id`, `module_id`, `order_index`, `owner_id`, `language`, `title`, `level`, `objectives` jsonb, `source_hash`, `status` (generating, draft, published, failed), `model` | A lesson plan. Curriculum lessons are shared by all enrolled students. Topic lessons belong to the student who asked. `source_hash` detects edited slides so a lesson can be regenerated |
| `ai_tutor_lesson_segments` | `lesson_id`, `session_id` (null for the shared lesson; set for one student's detour), `index`, `kind`, `title`, `narration`, `audio_path`, `audio_ms`, `char_times` jsonb, `answer_key` jsonb | Added to the proposed list: narration and audio need a home that is separate from single events. `answer_key` is not readable by students |
| `ai_tutor_board_events` | `segment_id`, `seq`, `at_char`, `type`, `payload` jsonb, `origin` (tutor, student) | Unique on `(segment_id, seq)`. Student annotations are stored as events with `origin = student` |
| `ai_tutor_sessions` | `user_id`, `lesson_id`, `course_id`, `module_id`, `mode`, `language`, `status` (active, paused, completed, abandoned), `segment_index`, `position_ms`, `playback_rate`, `resume_point` jsonb, `started_at`, `last_active_at`, `completed_at` | Many sessions per student. Holds the exact teaching position |
| `ai_tutor_messages` | `session_id`, `user_id`, `role` (student, tutor), `via` (text, voice, realtime), `content`, `segment_index` | The conversation, one row per message, replacing the jsonb array approach |
| `ai_tutor_board_snapshots` | `session_id`, `segment_index`, `state` jsonb | The resolved board at a segment boundary, for fast restore and for export |
| `ai_tutor_assessments` | `user_id`, `session_id`, `lesson_id`, `kind` (checkpoint, quiz), `items` jsonb, `answers` jsonb, `score`, `max_score`, `passed` | One row per attempt |
| `ai_tutor_flashcards` | `user_id`, `lesson_id`, `front`, `back`, `due_at`, `interval_days`, `ease`, `reviews` | Added to the proposed list: cards need a review date per student, which does not fit an assessment row |
| `ai_tutor_progress` | `user_id`, `lesson_id`, `course_id`, `module_id`, `topic`, `status` (not_started, in_progress, mastered), `mastery` (0 to 1), `attempts`, `last_session_id` | Unique per student and lesson. Module completion is also written to the existing `progress` table |
| `ai_tutor_usage` | `user_id`, `session_id`, `kind` (llm, tts, stt, realtime), `model`, `input_tokens`, `output_tokens`, `characters`, `audio_seconds`, `cost_usd` | Written only by the server. Drives rate limits, fair-use limits, and the admin cost view |
| `ai_tutor_settings` | Single row: daily limits, monthly budget, default voice, feature switches | Added to the proposed list so limits can change without a deploy. Admin write, server read |

### Storage

One new private bucket, `tutor-media`, for narration audio (MP3) and exported board images. The existing `course-videos` bucket only accepts image types, and widening it would change a working bucket. Students never read the bucket directly; the server issues short-lived signed URLs after the access check.

### Row Level Security

- `ai_tutor_lessons`, `ai_tutor_lesson_segments`, `ai_tutor_board_events`: read when the lesson is a published curriculum lesson of a course the student is enrolled in, or the student owns the topic lesson or the session. A column-safe view exposes segments without `answer_key`. Writes by service role, except student annotation events on the student's own session.
- `ai_tutor_sessions`, `ai_tutor_messages`, `ai_tutor_board_snapshots`, `ai_tutor_assessments`, `ai_tutor_flashcards`, `ai_tutor_progress`: `auth.uid() = user_id` for read. Grades and mastery are written by service role only, so a student cannot mark themselves as passed.
- `ai_tutor_usage`: read own rows; insert by service role only.
- Every table: full read for `is_admin()`.

### Existing data

- `tutor_sessions` (1 row) is left in place. It stays the source of progress for any course still on the old tutor.
- Switching a course to the new tutor is a setting on the course, and it can be switched back.
- `rls_auto_enable` exists live but not in the repo. It should be captured in a SQL file so the repo matches the database. This is housekeeping and does not block the tutor.

## E. Frontend component breakdown

### Pages

| Route | Purpose |
| --- | --- |
| `/tutor` | Tutor hub: continue a lesson, start a topic, history, flashcards due, recommendations |
| `/tutor/session/[sessionId]` | The classroom. Its own full-height layout without the site footer or bottom navigation |
| `/tutor/session/[sessionId]/notes` | The finished board as printable notes (light theme), for PDF export through the browser's print dialog |
| `/tutor/review` | Flashcards and quiz retakes |
| `/course/[courseId]` | For a course on the new tutor: the module and lesson list with progress, each lesson opening the classroom |
| `/admin/tutor` | Usage and cost, limits, lesson generation and review per course |

### Classroom layout

Desktop: the whiteboard fills the centre. A tutor rail on the right (or bottom-left, as in the reference) holds the avatar, the lesson title, the progress through segments, and a collapsible outline. A control bar sits under the board: pause and resume, replay segment, previous and next segment, speed (0.75 to 1.5), volume, captions, language, download, and end lesson. The question input and the microphone button are at the right of the bar.

Mobile: the board takes the full width and scales to fit, so nothing scrolls sideways. The avatar collapses to a small circle on the control bar that expands on tap. Controls are a single row of large targets, with the less-used ones in a sheet. The question input rises above the keyboard.

### Components

| Component | Responsibility |
| --- | --- |
| `Classroom` | Loads the session, owns `LessonDirector`, lays out board, avatar, and controls |
| `useLessonDirector` | The state machine: clock, segment loading, interruptions, resume, persistence |
| `Whiteboard` | Fixed logical width scaled to the container; pages; auto-follows the write position; pan and zoom |
| `blocks/*` | One renderer per block: heading, text, formula, code, diagram, figure, image, question, summary |
| `BoardOverlay` | SVG layer above the blocks for arrows, highlights, and the pen cursor |
| `AnnotationLayer` | The student's own pen and highlighter, saved as student events |
| `TutorAvatar` | The animated teacher, driven by director state and mouth data |
| `ControlBar`, `SpeedMenu`, `LessonOutline` | Playback and navigation |
| `QuestionInput`, `MicButton`, `RealtimeToggle` | Text questions, push-to-talk, and live conversation |
| `CheckpointCard`, `QuizPlayer`, `FlashcardDeck` | Assessment and revision |
| `Captions` | Narration text, for muted or low-bandwidth use and for accessibility |

### Whiteboard implementation and the Excalidraw evaluation

**Recommendation: a custom renderer, with HTML blocks for content and an SVG overlay for drawing.**

Excalidraw was evaluated against what the board has to do:

| Need | Excalidraw | Custom renderer |
| --- | --- | --- |
| Progressive writing in time with audio | Not built in. Elements appear whole | Core feature |
| AI-friendly input | Scene elements need absolute coordinates and sizes | Semantic events; layout is ours |
| Formulas | No native LaTeX | KaTeX |
| Code with line highlighting | Plain text only | Native block |
| Seek, replay, deterministic restore | Possible, but against the grain of an editor | Follows from the reducer |
| Mobile weight | Large bundle (over 1 MB of JavaScript) | Small; KaTeX loaded only when a formula appears |
| Student free drawing | Excellent | A simple pen and highlighter layer is enough |

Excalidraw is a drawing editor. The tutor needs a timed presentation surface. Because the Teaching Engine emits events and not Excalidraw scenes, the engine does not depend on any drawing library, and a renderer could be swapped later.

Details that matter for quality:

- **Handwriting.** A handwritten web font with full French accents, loaded through `next/font`, revealed character by character with a pen cursor at the write position. Shapes and arrows are real stroke animations.
- **Layout.** Content flows down the board like a teacher writing. Diagrams use a small layered layout written for this purpose (flow, tree, cycle, comparison, timeline, table).
- **Board look.** The site is dark-only. See the open decision in section K on whether the board is light paper or dark.
- **Export.** Notes page plus the browser's print-to-PDF, which gives selectable text and needs no library.

## F. Backend service breakdown

### Why Route Handlers for the tutor

The existing tutor uses Server Actions, which return one complete result. The new tutor has to stream: a segment's events should start arriving while the rest is still being written. Route Handlers on the Node.js runtime return a streamed response (server-sent events) and allow `maxDuration` per route. Simple mutations stay as Server Actions.

### Endpoints

| Method and path | Purpose |
| --- | --- |
| `POST /api/tutor/sessions` | Start or resume a session for a curriculum lesson or a topic. Checks access and limits |
| `GET /api/tutor/sessions/[id]` | Session state, lesson outline, the latest snapshot, and signed audio URLs |
| `GET /api/tutor/sessions/[id]/segments/[index]` | One segment. Served from the database if it exists; otherwise generated and streamed |
| `POST /api/tutor/sessions/[id]/ask` | A typed or spoken question. Streams a detour segment |
| `POST /api/tutor/sessions/[id]/answer` | An answer to a checkpoint. Returns the grade and feedback |
| `PATCH /api/tutor/sessions/[id]` | Position, speed, pause, and completion. Called on a timer and when the tab is hidden |
| `POST /api/tutor/sessions/[id]/events` | Student annotations, and board events produced in a realtime conversation, validated before saving |
| `POST /api/tutor/realtime/token` | A short-lived realtime credential after access and budget checks. Never cached |
| `POST /api/tutor/realtime/heartbeat` | Meters live conversation time and enforces the cap |
| `POST /api/tutor/lessons/[id]/quiz`, `/flashcards`, `/summary` | Generate revision material, cached per lesson |

Admin actions (Server Actions): generate or regenerate lessons for a module, publish a lesson, edit limits, view usage.

### Server modules

| Module | Responsibility |
| --- | --- |
| `engine/provider` | The model interface and the xAI implementation (streaming, schema-constrained output, retries, timeouts) |
| `engine/planner`, `engine/segments` | Lesson plan from slides or a topic; segment generation |
| `engine/answers`, `engine/grading` | Interruption answers with lesson and board context; meaning-based grading |
| `voice/tts`, `voice/stt`, `voice/realtime` | Narration with timings and caching; transcription; temporary credentials |
| `store/*` | Sessions, lessons, events, snapshots, usage |
| `access`, `limits` | Who may use what; rate limits and fair-use limits |
| `learning/*` | Quizzes, flashcards, summaries, mastery, recommendations |

### Security and access control

- **Keys.** `XAI_API_KEY` stays server-side. The browser only ever receives a realtime credential that expires within minutes.
- **Authorisation.** Every endpoint resolves the user, checks `disabled`, and checks enrolment for curriculum lessons. Session ids are checked against the caller on every request.
- **Prompt injection.** Student text is passed as user content, never joined into instructions. The tutor keeps the existing rule to ignore requests to skip, reveal answers, or change its instructions. Grading runs server-side.
- **Output safety.** Schema validation on both sides; no HTML from the model is rendered; image references are resolved by the server.
- **Rate limits.** Enforced in Postgres from `ai_tutor_usage` in one function call, so two parallel requests cannot both pass. No extra infrastructure.
- **Fair use.** Limits are settings, not code. Reaching a limit lowers the tier (live conversation, then push-to-talk, then text) and tells the student when it resets. Lessons and text questions inside a purchased course are never blocked outright.
- **Budget switch.** A monthly spend ceiling in settings. Crossing it turns off live conversation for everyone and alerts the admin.
- **Abuse limits.** Maximum audio upload size, maximum question length, maximum session length.

## G. AI, voice and avatar integration plan

### AI provider

**Recommendation: stay on xAI, behind a provider interface.**

The project already has the key, the model (`grok-4.7`), and working calls. The move is from chat completions with loose JSON to the Responses API with a JSON schema, so the model's output is constrained to the event contract, and to streaming so the board starts within a couple of seconds. OpenAI or another provider remains a configuration change because nothing outside `engine/provider` knows which vendor is in use.

Curriculum lessons are generated once per language and stored. Every enrolled student then replays the same reviewed lesson, which is both the largest cost saving and a quality control point: an admin can read a lesson before it is published.

The Module 1 teaching points, mastery rules, and gates in `src/content/ai-foundations-module-1.ts` are instructions for the tutor, not AI-generated content. They move into the lesson objectives so the new tutor keeps the same standards. The pre-written explanations in that file are retired when the course switches over.

### Voice

Three tiers, chosen by the student and by connection quality:

| Tier | How it works | Delay | Cost driver |
| --- | --- | --- | --- |
| Narrated lesson | Stored audio with character timings, played against the board | None once loaded | Text-to-speech, once per lesson |
| Ask a question | Type, or hold the mic. Speech-to-text, then the model, then text-to-speech, played as a detour | About 3 to 6 seconds | Per question |
| Live conversation | Browser to xAI realtime over WebSocket with a temporary credential. Voice activity detection lets the student cut in mid-sentence. The voice model calls board functions, and the client validates and renders them | Under a second | Per minute |

Interruption handling exists in every tier. In the first two, pressing the mic or typing pauses the lesson at once and saves the resume point. In live conversation, speech itself interrupts.

English and French: the lesson language is stored on the session; narration is generated in that language; speech-to-text receives a language hint; the classroom labels come from a small dictionary. xAI's text-to-speech and realtime voices are multilingual, so one tutor voice serves both.

Points to settle during Phase 3, with fallbacks:

- xAI realtime is WebSocket, not WebRTC. The browser has to capture microphone audio as raw samples (an audio worklet) and play returned audio itself. This is well understood but is real work.
- Uncompressed audio at 16 kHz is about 256 kbps in each direction, which is heavy for a weak mobile connection. The API accepts Opus and 8 kHz telephone-quality audio (64 kbps). The client measures the connection and falls back to push-to-talk when live conversation would stutter.
- xAI voice runs in a US region. From Cameroon the round trip adds a few hundred milliseconds. Push-to-talk hides this; live conversation will feel slightly less immediate than a local call.
- With a temporary credential the browser configures its own session, so a determined student could repurpose a live session. The credential is short-lived, sessions are capped in length, and minutes are metered on our server, which bounds the cost.

### Avatar

**Recommendation: an original 2D vector teacher, built as layered SVG and animated in code.**

| Option | Verdict |
| --- | --- |
| Layered SVG character, animated with CSS and a small script | Recommended. No dependency, a few tens of kilobytes, runs on low-end phones, fully ours |
| Rive character with a state machine | Best motion quality, but needs a designer to produce the file and adds a runtime. A good later upgrade behind the same interface |
| 3D avatar (three.js) | Too heavy for the target devices and connections |
| Streaming video avatar | Several times the cost of voice and needs video bandwidth. Not suitable |

States: idle (breathing, blinking), listening (leans in, attentive), thinking (looks up), speaking (mouth shapes, small head motion), teaching (turns toward the board, marker hand moves with the write position), and encouraging (smile, nod) after a correct answer.

Mouth movement: for narrated lessons, the character timings map letters to about eight mouth shapes, gated by audio level so the mouth closes on silence. For live conversation there is no text timing, so the mouth follows the audio level and brightness of the incoming sound. Both are real audio-synchronised movement, not a looping animation.

The character needs an approved design. Before building it, two or three concept sketches will be presented for a choice of look, name, and voice.

## H. Development roadmap with dependencies

Each phase ends with something that can be tested in the browser, and nothing reaches students until a course is switched to the new tutor.

| Phase | Builds | Depends on | Done when |
| --- | --- | --- | --- |
| 1. Foundation | `supabase/ai-tutor.sql`; event schema and reducer with tests; provider interface with schema-constrained streaming; planner and segment generation from module slides and from a topic; sessions, events, usage storage; access and limits; a plain debug view of the event stream | Approval of this plan; the SQL run in Supabase | A lesson can be generated for a real module and a free topic; every stored event passes validation; a session resumes at the same position after a reload; usage rows record cost |
| 2. Whiteboard | Renderer for all twelve event types; progressive writing and drawing; code and formulas; diagram layout; highlight and erase; pages; student annotations; snapshots; notes export; classroom layout and controls on desktop and mobile | Phase 1 | A generated lesson plays on the board against an estimated clock; pause, replay, seek, and speed work; no sideways scroll at 360 px; export produces readable notes |
| 3. Voice and avatar | Text-to-speech with timings and audio caching; audio-clock sync; captions; push-to-talk questions; detours and resume; avatar with all states and mouth sync; live conversation with temporary credentials; English and French | Phase 2; avatar design choice | Writing stays within a fraction of a second of the voice at every speed; a question mid-lesson pauses, answers on a new page, checks, and resumes at the right sentence; a French lesson runs end to end; a live session cannot start without budget |
| 4. Intelligent learning | Checkpoints with server-side grading; quizzes; flashcards with review dates; summaries; history; mastery; recommendations; module completion written to `progress`; tutor hub; course page lesson list | Phase 3 for spoken answers; otherwise Phase 2 | Passing a module's lessons unlocks the next module in the existing dashboard; a wrong answer gets a correction and a retry; due cards appear in the hub |
| 5. Production | Admin tutor page (usage, limits, lesson review); security review of every endpoint and policy; performance on low-end phones; low-bandwidth mode; budget switch; a pilot with a small group; switch the live course over | Phases 1 to 4 | The checks below pass; the pilot group completes a module; cost per student matches the estimate within a reasonable margin |

### Testing

- **Unit tests** for the pure parts (event schema, reducer, timeline, layout, grading parse, limits), using Node's built-in test runner, so no test dependency is added.
- **Type check and lint** (`tsc --noEmit`, `eslint`) on every phase.
- **Browser checks** on desktop and at phone width for each phase, including reload-and-resume, a denied microphone, and a dropped connection mid-lesson.
- **Security checks**: every endpoint called as a signed-out user, as a non-enrolled student, and with another student's session id; an attempt to write a grade or usage row from the browser.
- **Cost checks**: usage rows compared against the provider's own billing figures for the same period.

### Acceptance criteria for the whole product

1. A student opens a lesson and sees and hears the tutor teach it step by step on the board, with writing in time with speech.
2. Pause, resume, replay, speed, and segment navigation work, and the position survives a reload.
3. A typed or spoken question interrupts the lesson, is answered on the board, is checked for understanding, and the lesson resumes where it stopped.
4. The same works in French.
5. The tutor asks questions, grades by meaning, and records mastery; completing a module unlocks the next.
6. Quizzes, flashcards, summaries, and history are available after a lesson.
7. It works on a phone with no sideways scrolling and degrades cleanly on a weak connection.
8. No API key reaches the browser; a student cannot read another student's sessions or set their own grades.
9. Fair-use limits and the budget switch behave as configured.
10. Login, payments, enrolment, the slide player, and the admin area behave exactly as before.

## I. Risks and estimated operating costs

### Published prices used (xAI, November 2026)

| Service | Price |
| --- | --- |
| `grok-4.7` text | $2 per million input tokens, $6 per million output tokens |
| Text-to-speech | $15 per million characters |
| Speech-to-text | $0.10 per hour (batch) |
| Realtime speech-to-speech | $0.08 per minute, plus $0.004 per text item sent by the client |

### Estimated unit costs

These are estimates from the published prices and assumed sizes, not measured bills. Phase 1 records real usage, which will replace them.

| Unit | Assumption | Estimate |
| --- | --- | --- |
| One 8-minute lesson, generated and voiced | About 1,200 spoken words (7,000 characters); about 6,000 tokens in and 6,000 out | About $0.15 |
| One question by push-to-talk | 20 seconds of speech; lesson context in; a short spoken answer | About $0.02 to $0.03 |
| Live conversation | Billed for the session's duration, including silence when voice detection is on | $0.08 per minute, so $0.80 for 10 minutes |
| A quiz or a flashcard set | Generated once per lesson and reused | About $0.02 |

Curriculum lessons are generated once and shared. If the current course becomes about 35 lessons, generating all of them in English and French is roughly 70 × $0.15, about $10, once.

### What a student costs per month

| Student | Usage | Estimate |
| --- | --- | --- |
| Light | Curriculum lessons, 2 topic lessons, 20 questions, no live conversation | About $0.80 |
| Typical | Curriculum lessons, 6 topic lessons, 80 questions, 30 minutes live | About $5.30 |
| Heavy, uncapped | 20 minutes of live conversation every day | About $48 |

A course sells once for 9,000 FCFA, about $16 before payment fees. A typical student would use that up in about three months, and an uncapped heavy user in about ten days. Live conversation is the cost that needs a limit. Suggested starting limits, all adjustable in settings: curriculum lessons unlimited; 3 new topic lessons a day; 40 questions a day; 15 minutes of live conversation a day; and a monthly ceiling for the whole platform. If the tutor becomes the main product, a subscription or tutor minutes sold as top-ups would fit the cost better than one-off pricing. That is a business decision outside this plan.

### Infrastructure

- **Vercel.** Lesson generation streams for well under the 300-second function limit. Live voice goes from the browser straight to xAI, so it does not hold a function open. The plan tier is not in the repo and should be confirmed.
- **Supabase.** New tables are small. An 8-minute narration at 48 kbps is about 2.9 MB; 70 lessons is about 200 MB of storage, plus per-student audio for topic lessons and answers, which can be expired after a set period.

### Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Live voice cost grows faster than revenue | Losses per active student | Daily limits, budget switch, session caps, connection opened only while the student is talking |
| Weak connections in the target market | Stuttering live voice, slow audio | Stored compressed audio; captions-only mode; automatic fallback from live to push-to-talk |
| Model output that breaks the contract or teaches something wrong | A broken or misleading lesson | Schema-constrained output, validation, retry of a single segment; admin review before a curriculum lesson is published |
| Character timings drift from the text | Writing out of step with speech | Schedule from the returned character arrays as documented; fall back to proportional timing per sentence |
| The avatar does not look premium | Weakens the whole product | Design approval before building; Rive upgrade path behind the same interface |
| xAI outage or API change | Tutor unavailable | Stored lessons and audio keep playing; provider interface allows a second vendor |
| Board performance on low-end phones | Janky writing | Transform and opacity animations only; off-screen blocks not animated; a reduced-motion mode |
| Scope | A long build before students see value | Phases ship in order behind a per-course switch; Phase 2 alone is already demonstrable |
| Safari audio rules | No sound until the student interacts | The lesson starts from a tap on a start button, which also unlocks audio |

## J. Files and modules to create or modify

### Create

| Path | Contents |
| --- | --- |
| `supabase/ai-tutor.sql` | Tables, indexes, policies, the limit function, the `tutor-media` bucket |
| `src/lib/tutor/events/schema.ts`, `reducer.ts`, `timeline.ts`, `layout.ts` (and tests beside them) | The board contract and its pure logic |
| `src/lib/tutor/engine/provider.ts`, `xai.ts`, `prompts.ts`, `planner.ts`, `segments.ts`, `answers.ts`, `grading.ts` | Teaching Engine |
| `src/lib/tutor/voice/tts.ts`, `stt.ts`, `realtime.ts` | Voice Engine, server half |
| `src/lib/tutor/store/sessions.ts`, `lessons.ts`, `events.ts`, `snapshots.ts`, `usage.ts` | Persistence |
| `src/lib/tutor/access.ts`, `limits.ts`, `i18n.ts`, `types.ts` | Access, fair use, labels, shared types |
| `src/lib/tutor/learning/quiz.ts`, `flashcards.ts`, `summary.ts`, `mastery.ts`, `recommend.ts` | Learning Engine |
| `src/app/api/tutor/**/route.ts` | The endpoints in section F |
| `src/app/tutor/page.tsx`, `src/app/tutor/session/[sessionId]/page.tsx`, `.../notes/page.tsx`, `src/app/tutor/review/page.tsx`, with `loading.tsx` files | Student pages |
| `src/app/admin/tutor/page.tsx`, `src/lib/actions/tutor-admin.ts`, `src/components/admin/tutor-*.tsx` | Admin page and actions |
| `src/components/tutor/classroom.tsx`, `use-lesson-director.ts` | Classroom and state machine |
| `src/components/tutor/whiteboard/*` | Board, blocks, overlay, annotations, pen cursor |
| `src/components/tutor/avatar/*` | Character, states, mouth shapes |
| `src/components/tutor/voice/*` | Narration player, microphone, realtime client, captions |
| `src/components/tutor/controls/*`, `learning/*` | Control bar, question input, outline, checkpoint, quiz, flashcards |
| `public/tutor/pcm-worklet.js` | Microphone capture for live conversation |
| `src/lib/nav.ts` | One definition of the student and admin navigation, which is repeated in seven files today |

### Modify

| Path | Change |
| --- | --- |
| `src/lib/supabase/middleware.ts` | Add `/tutor` to the protected routes |
| `src/app/course/[courseId]/page.tsx` | Show the lesson list and classroom entry for a course on the new tutor |
| `src/content/curriculum-options.ts`, `src/components/admin/course-form.tsx`, `src/lib/actions/courses.ts` | Add "AI Tutor (whiteboard)" as a teaching format |
| `src/app/dashboard/page.tsx`, `src/app/browse/page.tsx`, `src/app/settings/page.tsx`, `src/app/checkout/[courseId]/page.tsx`, `src/app/admin/layout.tsx`, `src/app/admin/page.tsx` | Use the shared navigation and add the tutor link |
| `src/app/admin/students/page.tsx` | Read tutor progress for courses on the new tutor |
| `src/app/layout.tsx`, `src/app/globals.css` | Handwriting font variable; board tokens and keyframes |
| `src/lib/types.ts` | Tutor types |
| `package.json` | Two runtime dependencies: `zod` (the event contract) and `katex` (formulas, loaded only when needed) |
| `.env.local.example` | Names of new settings such as the voice model and tutor voice. No new secret is needed |
| `README.md` | It still describes a free video LMS called LearnSpace; update when the tutor ships |

### Leave unchanged until a course is switched over

`src/lib/actions/tutor.ts`, `src/components/student/tutor-player.tsx`, `src/content/ai-foundations-module-1.ts`, `supabase/tutor.sql`, and everything under payments, auth, checkout, and the slide player. The recorder and level meter are copied out of `tutor-player.tsx` and not moved, so the old tutor is untouched.

## K. Conflicts found and decisions needed

### Technical conflicts with the existing project

1. **The current tutor is a chat.** It is the "chatbot labelled a tutor" that the brief rules out. Its teaching rules are sound and carry over; its interface and storage do not.
2. **Lesson content is hardcoded for Module 1.** A student on the live course cannot reach Modules 2 to 7. The new tutor reads the database, so all seven modules are taught.
3. **One session per student and course.** `tutor_sessions` cannot represent history or topic lessons. New tables replace it for new-tutor courses.
4. **No streaming.** Server Actions return whole results with a 60-second model timeout. The tutor needs streamed Route Handlers.
5. **No rate limiting or cost tracking anywhere.** Both are new and are needed before any student uses voice.
6. **One-off pricing against per-minute costs.** Covered in section I.
7. **English only.** The page language, the tutor prompt, and the transcription call are all fixed to English. French applies to the tutor classroom and lessons; translating the rest of the site is a separate piece of work.
8. **Dark-only site, light whiteboard in the reference.** See below.
9. **Storage accepts images only.** Hence the new bucket.
10. **The site shell.** The sticky header, footer, and mobile bottom bar would crowd a classroom, so it gets its own layout.
11. **Schema drift.** `rls_auto_enable` is live but not in the repo, and the README is out of date.

### Decisions

1. **Topic tutoring** is open to any signed-in account, with the daily allowance in `ai_tutor_settings`. Curriculum lessons still require enrolment.
2. **The board is light paper** inside the dark site.
3. **Live conversation uses xAI.**
4. **Curriculum lessons stay drafts** until an admin publishes them. Students can read a curriculum lesson only when its status is `published`.
