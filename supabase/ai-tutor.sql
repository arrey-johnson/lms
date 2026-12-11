-- AI Tutor tables, policies, and media bucket.
-- Run this in the Supabase SQL Editor. Safe to run more than once.
-- Does not alter courses, modules, slides, enrollments, progress, payments,
-- or the existing tutor_sessions table.

-- ---------------------------------------------------------------------------
-- Settings (one row). Admins change limits without a deploy.
-- ---------------------------------------------------------------------------

create table if not exists public.ai_tutor_settings (
  id integer primary key default 1 check (id = 1),
  topic_lessons_per_day integer not null default 3 check (topic_lessons_per_day >= 0),
  questions_per_day integer not null default 40 check (questions_per_day >= 0),
  live_minutes_per_day integer not null default 15 check (live_minutes_per_day >= 0),
  monthly_budget_usd numeric(10, 2) not null default 50 check (monthly_budget_usd >= 0),
  live_voice_enabled boolean not null default true,
  default_voice text not null default 'ara',
  updated_at timestamptz not null default now()
);

insert into public.ai_tutor_settings (id)
values (1)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Lessons. Curriculum lessons are shared. Topic lessons belong to one student.
-- ---------------------------------------------------------------------------

create table if not exists public.ai_tutor_lessons (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('curriculum', 'topic')),
  course_id uuid references public.courses(id) on delete cascade,
  module_id uuid references public.modules(id) on delete cascade,
  order_index integer,
  owner_id uuid references auth.users(id) on delete cascade,
  language text not null default 'en' check (language in ('en', 'fr')),
  title text not null,
  level text,
  objectives jsonb not null default '[]'::jsonb,
  source_hash text,
  topic text,
  status text not null default 'generating' check (status in ('generating', 'draft', 'published', 'failed')),
  model text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_tutor_lessons_scope_chk check (
    (
      scope = 'curriculum'
      and course_id is not null
      and module_id is not null
      and owner_id is null
    )
    or (
      scope = 'topic'
      and owner_id is not null
      and course_id is null
      and module_id is null
    )
  )
);

create unique index if not exists ai_tutor_lessons_curriculum_idx
  on public.ai_tutor_lessons (module_id, language)
  where scope = 'curriculum';

create index if not exists ai_tutor_lessons_owner_idx
  on public.ai_tutor_lessons (owner_id, created_at desc)
  where scope = 'topic';

-- ---------------------------------------------------------------------------
-- Sessions. Many per student. Holds the exact teaching position.
-- ---------------------------------------------------------------------------

create table if not exists public.ai_tutor_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid not null references public.ai_tutor_lessons(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  module_id uuid references public.modules(id) on delete set null,
  mode text not null default 'narrated' check (mode in ('narrated', 'ask', 'live')),
  language text not null default 'en' check (language in ('en', 'fr')),
  status text not null default 'active' check (status in ('active', 'paused', 'completed', 'abandoned')),
  segment_index integer not null default 0 check (segment_index >= 0),
  position_ms integer not null default 0 check (position_ms >= 0),
  playback_rate numeric(3, 2) not null default 1 check (playback_rate >= 0.5 and playback_rate <= 2),
  resume_point jsonb,
  started_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists ai_tutor_sessions_user_idx
  on public.ai_tutor_sessions (user_id, last_active_at desc);

create index if not exists ai_tutor_sessions_lesson_idx
  on public.ai_tutor_sessions (lesson_id);

-- ---------------------------------------------------------------------------
-- Segments. Shared lesson rows have a null session_id.
-- A detour belongs to one session. answer_key is not granted to students.
-- ---------------------------------------------------------------------------

create table if not exists public.ai_tutor_lesson_segments (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.ai_tutor_lessons(id) on delete cascade,
  session_id uuid,
  index integer not null check (index >= 0),
  kind text not null check (kind in ('teach', 'example', 'check', 'summary', 'detour')),
  grounding text not null default 'general' check (grounding in ('curriculum', 'general')),
  title text not null default '',
  narration text not null default '',
  audio_path text,
  audio_ms integer,
  char_times jsonb,
  answer_key jsonb,
  created_at timestamptz not null default now()
);

alter table public.ai_tutor_lesson_segments
  add column if not exists grounding text not null default 'general';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ai_tutor_segments_grounding_chk'
  ) then
    alter table public.ai_tutor_lesson_segments
      add constraint ai_tutor_segments_grounding_chk
      check (grounding in ('curriculum', 'general'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ai_tutor_segments_session_fk'
  ) then
    alter table public.ai_tutor_lesson_segments
      add constraint ai_tutor_segments_session_fk
      foreign key (session_id) references public.ai_tutor_sessions(id) on delete cascade;
  end if;
end $$;

create unique index if not exists ai_tutor_segments_shared_idx
  on public.ai_tutor_lesson_segments (lesson_id, index)
  where session_id is null;

create unique index if not exists ai_tutor_segments_session_idx
  on public.ai_tutor_lesson_segments (session_id, index)
  where session_id is not null;

create index if not exists ai_tutor_segments_lesson_idx
  on public.ai_tutor_lesson_segments (lesson_id, index);

-- ---------------------------------------------------------------------------
-- Board events. The board is the reduction of these rows, in order.
-- ---------------------------------------------------------------------------

create table if not exists public.ai_tutor_board_events (
  id uuid primary key default gen_random_uuid(),
  segment_id uuid not null references public.ai_tutor_lesson_segments(id) on delete cascade,
  seq integer not null check (seq >= 0),
  at_char integer not null default 0 check (at_char >= 0),
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  origin text not null default 'tutor' check (origin in ('tutor', 'student')),
  created_at timestamptz not null default now(),
  unique (segment_id, seq)
);

create index if not exists ai_tutor_board_events_segment_idx
  on public.ai_tutor_board_events (segment_id, seq);

-- ---------------------------------------------------------------------------
-- Conversation, snapshots, assessments, flashcards, progress, usage.
-- ---------------------------------------------------------------------------

create table if not exists public.ai_tutor_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.ai_tutor_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('student', 'tutor')),
  via text not null default 'text' check (via in ('text', 'voice', 'realtime')),
  content text not null,
  segment_index integer,
  created_at timestamptz not null default now()
);

create index if not exists ai_tutor_messages_session_idx
  on public.ai_tutor_messages (session_id, created_at);

create table if not exists public.ai_tutor_board_snapshots (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.ai_tutor_sessions(id) on delete cascade,
  segment_index integer not null check (segment_index >= 0),
  state jsonb not null,
  created_at timestamptz not null default now(),
  unique (session_id, segment_index)
);

create table if not exists public.ai_tutor_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.ai_tutor_sessions(id) on delete set null,
  lesson_id uuid references public.ai_tutor_lessons(id) on delete set null,
  kind text not null check (kind in ('checkpoint', 'quiz')),
  items jsonb not null default '[]'::jsonb,
  answer_key jsonb,
  answers jsonb not null default '[]'::jsonb,
  score numeric(6, 2),
  max_score numeric(6, 2),
  passed boolean,
  created_at timestamptz not null default now()
);

create index if not exists ai_tutor_assessments_user_idx
  on public.ai_tutor_assessments (user_id, created_at desc);

create table if not exists public.ai_tutor_flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid references public.ai_tutor_lessons(id) on delete cascade,
  front text not null,
  back text not null,
  due_at timestamptz not null default now(),
  interval_days integer not null default 0 check (interval_days >= 0),
  ease numeric(4, 2) not null default 2.5 check (ease > 0),
  reviews integer not null default 0 check (reviews >= 0),
  created_at timestamptz not null default now()
);

create index if not exists ai_tutor_flashcards_due_idx
  on public.ai_tutor_flashcards (user_id, due_at);

create table if not exists public.ai_tutor_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid not null references public.ai_tutor_lessons(id) on delete cascade,
  course_id uuid references public.courses(id) on delete cascade,
  module_id uuid references public.modules(id) on delete cascade,
  topic text,
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'mastered')),
  mastery numeric(4, 3) not null default 0 check (mastery >= 0 and mastery <= 1),
  attempts integer not null default 0 check (attempts >= 0),
  last_session_id uuid references public.ai_tutor_sessions(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (user_id, lesson_id)
);

create index if not exists ai_tutor_progress_user_idx
  on public.ai_tutor_progress (user_id);

create table if not exists public.ai_tutor_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.ai_tutor_sessions(id) on delete set null,
  kind text not null check (kind in ('llm', 'tts', 'stt', 'realtime')),
  model text,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  characters integer not null default 0 check (characters >= 0),
  audio_seconds numeric(10, 2) not null default 0 check (audio_seconds >= 0),
  cost_usd numeric(12, 6) not null default 0 check (cost_usd >= 0),
  created_at timestamptz not null default now()
);

create index if not exists ai_tutor_usage_user_idx
  on public.ai_tutor_usage (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.ai_tutor_settings enable row level security;
alter table public.ai_tutor_lessons enable row level security;
alter table public.ai_tutor_sessions enable row level security;
alter table public.ai_tutor_lesson_segments enable row level security;
alter table public.ai_tutor_board_events enable row level security;
alter table public.ai_tutor_messages enable row level security;
alter table public.ai_tutor_board_snapshots enable row level security;
alter table public.ai_tutor_assessments enable row level security;
alter table public.ai_tutor_flashcards enable row level security;
alter table public.ai_tutor_progress enable row level security;
alter table public.ai_tutor_usage enable row level security;

drop policy if exists "Admins manage tutor settings" on public.ai_tutor_settings;
create policy "Admins manage tutor settings"
  on public.ai_tutor_settings for all
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Read visible tutor lessons" on public.ai_tutor_lessons;
create policy "Read visible tutor lessons"
  on public.ai_tutor_lessons for select
  using (
    public.is_admin()
    or (
      scope = 'curriculum'
      and status = 'published'
      and public.is_enrolled(course_id)
    )
    or (scope = 'topic' and owner_id = auth.uid())
  );

drop policy if exists "Learners read own tutor sessions" on public.ai_tutor_sessions;
create policy "Learners read own tutor sessions"
  on public.ai_tutor_sessions for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Read visible tutor segments" on public.ai_tutor_lesson_segments;
create policy "Read visible tutor segments"
  on public.ai_tutor_lesson_segments for select
  using (
    public.is_admin()
    or exists (
      select 1
      from public.ai_tutor_sessions s
      where s.id = session_id
        and s.user_id = auth.uid()
    )
    or (
      session_id is null
      and exists (
        select 1
        from public.ai_tutor_lessons l
        where l.id = lesson_id
          and (
            (
              l.scope = 'curriculum'
              and l.status = 'published'
              and public.is_enrolled(l.course_id)
            )
            or (l.scope = 'topic' and l.owner_id = auth.uid())
          )
      )
    )
  );

drop policy if exists "Read visible board events" on public.ai_tutor_board_events;
create policy "Read visible board events"
  on public.ai_tutor_board_events for select
  using (
    public.is_admin()
    or exists (
      select 1
      from public.ai_tutor_lesson_segments seg
      where seg.id = segment_id
        and (
          exists (
            select 1
            from public.ai_tutor_sessions s
            where s.id = seg.session_id
              and s.user_id = auth.uid()
          )
          or (
            seg.session_id is null
            and exists (
              select 1
              from public.ai_tutor_lessons l
              where l.id = seg.lesson_id
                and (
                  (
                    l.scope = 'curriculum'
                    and l.status = 'published'
                    and public.is_enrolled(l.course_id)
                  )
                  or (l.scope = 'topic' and l.owner_id = auth.uid())
                )
            )
          )
        )
    )
  );

drop policy if exists "Learners annotate own session boards" on public.ai_tutor_board_events;
create policy "Learners annotate own session boards"
  on public.ai_tutor_board_events for insert
  with check (
    origin = 'student'
    and exists (
      select 1
      from public.ai_tutor_lesson_segments seg
      join public.ai_tutor_sessions s on s.id = seg.session_id
      where seg.id = segment_id
        and s.user_id = auth.uid()
    )
  );

drop policy if exists "Learners read own tutor messages" on public.ai_tutor_messages;
create policy "Learners read own tutor messages"
  on public.ai_tutor_messages for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Learners read own board snapshots" on public.ai_tutor_board_snapshots;
create policy "Learners read own board snapshots"
  on public.ai_tutor_board_snapshots for select
  using (
    public.is_admin()
    or exists (
      select 1
      from public.ai_tutor_sessions s
      where s.id = session_id
        and s.user_id = auth.uid()
    )
  );

drop policy if exists "Learners read own tutor assessments" on public.ai_tutor_assessments;
create policy "Learners read own tutor assessments"
  on public.ai_tutor_assessments for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Learners read own flashcards" on public.ai_tutor_flashcards;
create policy "Learners read own flashcards"
  on public.ai_tutor_flashcards for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Learners review own flashcards" on public.ai_tutor_flashcards;
create policy "Learners review own flashcards"
  on public.ai_tutor_flashcards for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Learners read own tutor progress" on public.ai_tutor_progress;
create policy "Learners read own tutor progress"
  on public.ai_tutor_progress for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Learners read own tutor usage" on public.ai_tutor_usage;
create policy "Learners read own tutor usage"
  on public.ai_tutor_usage for select
  using (auth.uid() = user_id or public.is_admin());

-- Grades, usage, lessons, and answer keys are written with the service role.
grant select, update on public.ai_tutor_settings to authenticated;

grant select on public.ai_tutor_lessons to authenticated;
grant select on public.ai_tutor_sessions to authenticated;

revoke all on public.ai_tutor_lesson_segments from authenticated;
grant select (
  id,
  lesson_id,
  session_id,
  index,
  kind,
  title,
  narration,
  audio_path,
  audio_ms,
  char_times,
  created_at
) on public.ai_tutor_lesson_segments to authenticated;

grant select, insert on public.ai_tutor_board_events to authenticated;
grant select on public.ai_tutor_messages to authenticated;
grant select on public.ai_tutor_board_snapshots to authenticated;

revoke all on public.ai_tutor_assessments from authenticated;
grant select (
  id,
  user_id,
  session_id,
  lesson_id,
  kind,
  items,
  answers,
  score,
  max_score,
  passed,
  created_at
) on public.ai_tutor_assessments to authenticated;

grant select, update on public.ai_tutor_flashcards to authenticated;
grant select on public.ai_tutor_progress to authenticated;
grant select on public.ai_tutor_usage to authenticated;

grant all on public.ai_tutor_settings to service_role;
grant all on public.ai_tutor_lessons to service_role;
grant all on public.ai_tutor_sessions to service_role;
grant all on public.ai_tutor_lesson_segments to service_role;
grant all on public.ai_tutor_board_events to service_role;
grant all on public.ai_tutor_messages to service_role;
grant all on public.ai_tutor_board_snapshots to service_role;
grant all on public.ai_tutor_assessments to service_role;
grant all on public.ai_tutor_flashcards to service_role;
grant all on public.ai_tutor_progress to service_role;
grant all on public.ai_tutor_usage to service_role;

-- ---------------------------------------------------------------------------
-- Private media for narration audio and exported board images.
-- The server writes objects and hands out short-lived signed URLs.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tutor-media',
  'tutor-media',
  false,
  10485760,
  array['audio/mpeg', 'audio/mp3', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
