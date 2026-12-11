"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Download, Globe, Mic, Pause, PenLine, Play, RotateCcw, Share2 } from "lucide-react";
import type { BoardEvent } from "@/lib/ai-tutor/events";
import { captionAt, charIndexAtTime, charIndexFor, CHARS_PER_SECOND } from "@/lib/ai-tutor/playback";
import { chooseTutorVoice } from "@/lib/ai-tutor/voice";
import { Teacher } from "@/components/tutor/teacher";
import { Whiteboard } from "@/components/tutor/whiteboard";

type Point = { x: number; y: number };

type Segment = {
  id: string;
  index: number;
  kind: string;
  grounding: "curriculum" | "general";
  title: string;
  narration: string;
  events: BoardEvent[];
  annotations: BoardEvent[];
};

type LessonView = {
  done: boolean;
  session: {
    id: string;
    language: "en" | "fr";
    resumePoint: { segmentIndex: number; positionMs: number } | null;
  };
  lesson: { title: string; objectives: { title: string; kind: string }[] };
  segments: Segment[];
  detours: Segment[];
};

const RATES = [0.75, 1, 1.25, 1.5];
const speechReady = new Map<string, { url: string; starts: number[] }>();
const speechJobs = new Map<string, Promise<void>>();

async function warmSpeech(text: string, lang: "en" | "fr") {
  const key = `${lang}:${text}`;
  if (speechReady.has(key)) return;
  const running = speechJobs.get(key);
  if (running) return running;
  const job = (async () => {
    const response = await fetch("/api/ai-tutor/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language: lang }),
    });
    if (!response.ok) return;
    const payload = (await response.json()) as { audioBase64?: string; contentType?: string; starts?: number[] };
    if (!payload.audioBase64) return;
    const binary = atob(payload.audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const url = URL.createObjectURL(new Blob([bytes], { type: payload.contentType || "audio/mpeg" }));
    speechReady.set(key, { url, starts: payload.starts ?? [] });
  })();
  speechJobs.set(key, job);
  return job;
}

async function postJson<T>(url: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as { error?: string } | T | null;
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload ? payload.error : undefined;
    return {
      ok: false,
      error: message || (response.status === 504 ? "The tutor took too long to write that section. Try again." : "The tutor could not continue."),
    };
  }
  return { ok: true, data: payload as T };
}

export function Classroom({
  courseId,
  courseTitle,
  modules = [],
}: {
  courseId?: string;
  courseTitle?: string;
  modules?: { id: string; title: string }[];
}) {
  const [view, setView] = useState<LessonView | null>(null);
  const [moduleId, setModuleId] = useState(modules[0]?.id ?? "");
  const [language, setLanguage] = useState<"en" | "fr">("en");
  const [topic, setTopic] = useState("");
  const [question, setQuestion] = useState("");
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState(true);
  const [rate, setRate] = useState(1);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [detour, setDetour] = useState<Segment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [playToken, setPlayToken] = useState(0);
  const [speechState, setSpeechState] = useState<"silent" | "loading" | "live" | "browser">("silent");
  const [spokenIndex, setSpokenIndex] = useState<number | null>(null);
  const finishing = useRef(false);
  const elapsedRef = useRef(0);
  const finishRef = useRef<() => void>(() => {});
  const holdBoard = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingRef = useRef(false);
  const spokenRef = useRef(0);
  const ahead = useRef<Promise<{ ok: true; data: LessonView } | { ok: false; error: string }> | null>(null);
  const aheadMarker = useRef<string | null>(null);

  function setClock(ms: number) {
    elapsedRef.current = ms;
    setElapsed(ms);
  }

  const page = detour ?? view?.segments[view.segments.length - 1] ?? null;
  const followVoice = voice && (speechState === "live" || speechState === "loading");
  const charIndex = followVoice ? (spokenIndex ?? 0) : page ? charIndexFor(elapsed, rate, page.narration.length) : 0;
  const caption = page ? captionAt(page.narration, charIndex) : "";

  useEffect(() => {
    if (!courseId) return;
    let cancelled = false;
    (async () => {
      const response = await fetch("/api/ai-tutor/progress");
      if (!response.ok || cancelled) return;
      const payload = (await response.json()) as { progress?: { courseId: string | null; lastSessionId: string | null }[] };
      const row = payload.progress?.find((item) => item.courseId === courseId && item.lastSessionId);
      if (!row?.lastSessionId || cancelled) return;
      const session = await fetch(`/api/ai-tutor/sessions/${row.lastSessionId}`);
      if (!session.ok || cancelled) return;
      const next = (await session.json()) as LessonView;
      setView(next);
      setLanguage(next.session.language);
      setPlaying(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  const narration = page?.narration ?? "";
  const pageId = page?.id;
  const lessonLanguage = view?.session.language ?? language;
  const sectionCount = view?.segments.length ?? 0;
  const plannedCount = view?.lesson.objectives.length ?? 0;
  const sessionId = view?.session.id;

  useEffect(() => {
    if (!sessionId || detour || plannedCount <= sectionCount) return;
    const marker = `${sessionId}:${sectionCount}`;
    if (aheadMarker.current === marker) return;
    aheadMarker.current = marker;
    const pending = postJson<LessonView>("/api/ai-tutor/teach", { sessionId });
    ahead.current = pending;
    void pending.then((result) => {
      if (!result.ok || result.data.segments.length <= sectionCount) return;
      const upcoming = result.data.segments[result.data.segments.length - 1];
      if (!upcoming?.narration) return;
      void warmSpeech(upcoming.narration, result.data.session.language);
    });
  }, [sessionId, sectionCount, plannedCount, detour]);

  useEffect(() => {
    if (!pageId || !voice) {
      holdBoard.current = false;
      audioRef.current?.pause();
      return;
    }
    const narrationText = narration;
    const speechKey = `${lessonLanguage}:${narrationText}`;
    const controller = new AbortController();
    let audio: HTMLAudioElement | null = null;
    holdBoard.current = true;
    spokenRef.current = 0;

    function wire(url: string, starts: number[]) {
      const element = new Audio(url);
      audio = element;
      audioRef.current = element;
      element.playbackRate = Math.min(1.5, Math.max(0.75, rate));
      element.ontimeupdate = () => {
        const index = starts.length > 0 ? charIndexAtTime(starts, element.currentTime) : Math.floor((element.currentTime / (element.duration || 1)) * narrationText.length);
        const next = Math.min(narrationText.length, index);
        spokenRef.current = next;
        setSpokenIndex(next);
      };
      element.onended = () => {
        spokenRef.current = narrationText.length;
        setSpokenIndex(narrationText.length);
        setPlaying(false);
        if (!finishing.current) {
          finishing.current = true;
          finishRef.current();
        }
      };
    }

    void (async () => {
      await Promise.resolve();
      if (controller.signal.aborted) return;
      const readyNow = speechReady.get(speechKey);
      if (!readyNow) {
        setSpeechState("loading");
        setSpokenIndex(0);
      }
      try {
        if (!readyNow) await warmSpeech(narrationText, lessonLanguage);
        if (controller.signal.aborted) return;
        const warmed = speechReady.get(speechKey);
        if (!warmed) throw new Error("speech");
        wire(warmed.url, warmed.starts);
        holdBoard.current = false;
        setSpokenIndex(0);
        setSpeechState("live");
        const playingAudio = audioRef.current;
        if (playingRef.current && playingAudio) await playingAudio.play();
      } catch {
        if (controller.signal.aborted) return;
        holdBoard.current = false;
        setSpokenIndex(null);
        setSpeechState("browser");
      }
    })();

    return () => {
      controller.abort();
      audio?.pause();
      if (audioRef.current === audio) audioRef.current = null;
      const index = spokenRef.current;
      elapsedRef.current = (index / (CHARS_PER_SECOND * Math.max(0.5, rate))) * 1000;
      setElapsed(elapsedRef.current);
    };
    // A speed change should not download the lesson again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, narration, voice, playToken, lessonLanguage]);

  useEffect(() => {
    playingRef.current = playing;
    const audio = audioRef.current;
    if (!audio || speechState !== "live") return;
    audio.playbackRate = Math.min(1.5, Math.max(0.75, rate));
    if (playing && voice) {
      void audio.play().catch(() => {
        holdBoard.current = false;
        setSpokenIndex(null);
        setSpeechState("browser");
      });
    } else {
      audio.pause();
    }
  }, [playing, voice, rate, speechState]);

  useEffect(() => {
    if (!playing || !pageId) return;
    if (voice && (holdBoard.current || speechState === "loading" || speechState === "live")) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      const delta = now - last;
      last = now;
      elapsedRef.current += delta;
      const index = charIndexFor(elapsedRef.current, rate, narration.length);
      setElapsed(elapsedRef.current);
      if (narration.length > 0 && index >= narration.length) {
        setPlaying(false);
        if (!finishing.current) {
          finishing.current = true;
          finishRef.current();
        }
        return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, pageId, narration, rate, playToken, speechState, voice]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    if (!playing || !voice || !pageId || speechState !== "browser") return;
    const lessonLang = lessonLanguage;
    const utter = new SpeechSynthesisUtterance(narration.slice(charIndexFor(elapsedRef.current, rate, narration.length)));
    const picked = chooseTutorVoice(
      window.speechSynthesis.getVoices().map((item) => ({ name: item.name, lang: item.lang })),
      lessonLang,
    );
    const match = picked ? window.speechSynthesis.getVoices().find((item) => item.name === picked.name && item.lang === picked.lang) : undefined;
    if (match) utter.voice = match;
    utter.lang = match?.lang ?? (lessonLang === "fr" ? "fr-FR" : "en-US");
    utter.rate = rate;
    window.speechSynthesis.speak(utter);
    return () => window.speechSynthesis.cancel();
  }, [playing, voice, pageId, narration, speechState, playToken, rate, lessonLanguage]);

  async function finishPage() {
    if (!view || !page) return;
    if (detour) return;
    const planned = view.lesson.objectives.length;
    if (planned > view.segments.length) {
      const result = await (ahead.current ?? postJson<LessonView>("/api/ai-tutor/teach", { sessionId: view.session.id }));
      ahead.current = null;
      if (!result.ok) {
        aheadMarker.current = null;
        setError(result.error);
        return;
      }
      const grown = result.data.segments.length > view.segments.length;
      setView(result.data);
      if (grown) {
        setClock(0);
        setPlayToken((value) => value + 1);
        setPlaying(true);
      }
      return;
    }
    await fetch("/api/ai-tutor/board-snapshots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: view.session.id, segmentIndex: page.index }),
    });
  }

  useEffect(() => {
    finishRef.current = () => {
      void finishPage().finally(() => {
        finishing.current = false;
      });
    };
  });

  async function start() {
    setError(null);
    setBusy(true);
    const named = topic.trim();
    const body = named.length >= 3 ? { topic: named, language } : { courseId, moduleId, language };
    const result = await postJson<LessonView>("/api/ai-tutor/sessions", body);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setView(result.data);
    setDetour(null);
    setClock(0);
    setPlayToken((value) => value + 1);
    setPlaying(true);
  }

  async function ask() {
    const content = question.trim();
    if (!view || content.length < 2) return;
    setQuestion("");
    setPlaying(false);
    setBusy(true);
    const result = await postJson<LessonView>("/api/ai-tutor/ask", {
      sessionId: view.session.id,
      content,
      via: "text",
      positionMs: Math.round((charIndex / CHARS_PER_SECOND) * 1000),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      setPlaying(true);
      return;
    }
    const latest = result.data.detours[result.data.detours.length - 1] ?? null;
    setView(result.data);
    setDetour(latest);
    setClock(0);
    setPlayToken((value) => value + 1);
    setPlaying(true);
  }

  function resumeLesson() {
    const positionMs = view?.session.resumePoint?.positionMs ?? 0;
    setDetour(null);
    setClock(positionMs / rate);
    setPlayToken((value) => value + 1);
    setPlaying(true);
  }

  function replay() {
    setClock(0);
    setPlayToken((value) => value + 1);
    setPlaying(true);
  }

  async function saveStroke(points: Point[]) {
    if (!view || !page) return;
    const result = await postJson<{ annotation: BoardEvent }>("/api/ai-tutor/annotations", {
      sessionId: view.session.id,
      segmentId: page.id,
      points,
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const annotation = result.data.annotation;
    setView((current) => {
      if (!current) return current;
      const add = (segment: Segment) =>
        segment.id === page.id ? { ...segment, annotations: [...segment.annotations, annotation] } : segment;
      return { ...current, segments: current.segments.map(add), detours: current.detours.map(add) };
    });
    setDetour((current) => (current && current.id === page.id ? { ...current, annotations: [...current.annotations, annotation] } : current));
  }

  function listen() {
    const Speech = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Speech) {
      setError("This browser cannot hear the microphone. Type the question instead.");
      return;
    }
    const recognition = new Speech();
    recognition.lang = (view?.session.language ?? language) === "fr" ? "fr-FR" : "en-US";
    recognition.onresult = (event) => {
      const text = event.results[0]?.item(0)?.transcript ?? "";
      setQuestion(text);
    };
    recognition.start();
  }

  function chooseLesson(id: string) {
    setModuleId(id);
    if (!page || id === moduleId) return;
    audioRef.current?.pause();
    setView(null);
    setDetour(null);
    setPlaying(false);
    setError(null);
    setClock(0);
  }

  const started = Boolean(page);
  const lessonRows = modules.reduce<Array<{ id: string; name: string; level: string; index: number }>>((rows, module, index) => {
    const [level, ...rest] = module.title.split(": ");
    const name = rest.length > 0 ? rest.join(": ") : module.title;
    const levelLabel = rest.length > 0 ? level : "";
    rows.push({ id: module.id, name, level: levelLabel, index });
    return rows;
  }, []);

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-[#f7f5f0] print:block">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[#f7f5f0]">
      <div className="tutor-chrome absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 px-4 pt-4">
        <Link href="/" className="inline-flex shrink-0 items-center" aria-label="Promptstack Classroom">
          <Image
            src="/brand/logo-primary.png"
            alt=""
            width={148}
            height={39}
            className="h-8 w-auto max-h-8"
            style={{ height: 32, width: "auto" }}
            priority
          />
        </Link>
        <div className="flex items-center gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => setSpeedOpen((open) => !open)}
            className="h-10 rounded-full bg-white px-3 text-sm font-medium shadow-sm"
          >
            {rate.toFixed(2).replace(/0$/, "").replace(/\.00$/, ".0")}×
          </button>
          {speedOpen ? (
            <div className="absolute right-0 mt-2 w-24 overflow-hidden rounded-2xl bg-white py-1 shadow-lg">
              {RATES.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="block w-full px-3 py-2 text-left text-sm hover:bg-[#f7f5f0]"
                  onClick={() => {
                    setRate(value);
                    setSpeedOpen(false);
                  }}
                >
                  {value.toFixed(1)}×
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            if (!started) setLanguage((value) => (value === "en" ? "fr" : "en"));
          }}
          className="grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm"
          aria-label={lessonLanguage === "fr" ? "French" : "English"}
        >
          <Globe className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => navigator.clipboard?.writeText(window.location.href)}
          className="grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm"
          aria-label="Copy link"
        >
          <Share2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm"
          aria-label="Download notes"
        >
          <Download className="h-4 w-4" />
        </button>
        <Link href="/dashboard" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-3 text-sm font-medium shadow-sm">
          <span className="h-2.5 w-2.5 rounded-full bg-[#e11d48]" />
          End lesson
        </Link>
        </div>
      </div>

      {started && page ? (
        <Whiteboard
          events={page.events}
          charIndex={charIndex}
          annotations={page.annotations}
          drawing={drawing}
          onStroke={(points) => void saveStroke(points)}
        />
      ) : (
        <div
          className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-24 text-center"
          style={{
            backgroundColor: "#f7f5f0",
            backgroundImage: "radial-gradient(#ddd6c8 1.1px, transparent 1.1px)",
            backgroundSize: "22px 22px",
          }}
        >
          <p className="font-[family-name:var(--font-hand)] text-4xl text-[#241f1a] sm:text-5xl">
            {courseTitle ?? "What should we learn?"}
          </p>
          <p className="mt-4 max-w-md text-sm text-[#6b645b]">
            {modules.length > 0 ? "Choose a lesson on the right, then press Start." : "Name a topic, then press Start."}
          </p>
          {error ? <p className="mt-6 max-w-md text-sm text-[#9f1239]">{error}</p> : null}
          {busy ? <p className="mt-6 text-sm text-[#6b645b]">Preparing the lesson…</p> : null}
        </div>
      )}

      {page?.grounding === "general" && started ? (
        <p className="tutor-chrome pointer-events-none absolute left-6 top-16 text-xs uppercase tracking-wide text-[#8a8175]">General explanation</p>
      ) : null}
      {error && started ? <p className="tutor-chrome absolute left-1/2 top-16 -translate-x-1/2 rounded-full bg-white px-3 py-1 text-sm text-[#9f1239] shadow-sm">{error}</p> : null}

      <div className="tutor-chrome absolute inset-x-0 bottom-0 z-30 flex items-center gap-2 px-3 pb-4 sm:px-5">
        <Teacher speaking={Boolean(started && playing && voice && (speechState === "live" || speechState === "browser"))} />
        {started ? (
          <>
            <button type="button" onClick={() => setPlaying((value) => !value)} className="grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm" aria-label={playing ? "Pause" : "Play"}>
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <button type="button" onClick={replay} className="grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm" aria-label="Replay">
              <RotateCcw className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setVoice((value) => !value)} className="grid h-10 w-10 place-items-center rounded-full bg-white text-xs shadow-sm" aria-label={voice ? "Mute voice" : "Play voice"}>
              {voice ? "On" : "Off"}
            </button>
            <p className="hidden min-w-0 flex-1 truncate text-sm text-[#5c564e] sm:block">
              {(voice && speechState === "loading") || busy ? "One moment…" : caption}
            </p>
          </>
        ) : (
          <p className="min-w-0 flex-1 truncate text-sm text-[#5c564e]">{busy ? "Preparing the lesson…" : "She explains it on the board."}</p>
        )}
        {started ? (
          <button type="button" onClick={() => setDrawing((value) => !value)} className={`grid h-10 w-10 place-items-center rounded-full shadow-sm ${drawing ? "bg-[#241f1a] text-white" : "bg-white"}`} aria-label="Pen">
            <PenLine className="h-4 w-4" />
          </button>
        ) : null}
        {detour ? (
          <button type="button" onClick={resumeLesson} className="h-11 rounded-full bg-[#241f1a] px-4 text-sm text-white">
            Back to the lesson
          </button>
        ) : (
          <form
            className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-white px-3 shadow-sm sm:max-w-md sm:flex-none"
            onSubmit={(event) => {
              event.preventDefault();
              if (started) void ask();
              else void start();
            }}
          >
            <input
              value={started ? question : topic}
              onChange={(event) => (started ? setQuestion(event.target.value) : setTopic(event.target.value))}
              placeholder={started ? "Type your question" : courseId ? "Or name a topic" : "Type a topic"}
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
              disabled={busy}
            />
            <button type="button" onClick={listen} className="grid h-9 w-9 place-items-center rounded-full bg-[#e11d48] text-white" aria-label="Speak">
              <Mic className="h-4 w-4" />
            </button>
          </form>
        )}
        {!started ? (
          <button
            type="button"
            onClick={() => void start()}
            disabled={busy || (topic.trim().length < 3 && (!courseId || !moduleId))}
            className="h-11 rounded-full bg-[#241f1a] px-4 text-sm text-white disabled:opacity-40"
          >
            Start
          </button>
        ) : null}
      </div>
      </div>
      {modules.length > 0 ? (
        <aside className="tutor-chrome flex h-full w-[min(22rem,38vw)] shrink-0 flex-col border-l border-[#e6e1d6] bg-[#f7f5f0]">
          <div className="border-b border-[#e6e1d6] px-4 py-4">
            <p className="text-xs font-medium uppercase tracking-wide text-[#8a8175]">Lessons</p>
            <p className="mt-1 truncate text-sm font-semibold text-[#241f1a]">{courseTitle}</p>
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-3" aria-label="Lessons">
            <ol className="space-y-1">
              {lessonRows.map((lesson, index) => {
                const showLevel = lesson.level && lesson.level !== lessonRows[index - 1]?.level;
                const selected = lesson.id === moduleId;
                return (
                  <li key={lesson.id}>
                    {showLevel ? (
                      <p className={`px-2 pb-1 text-xs font-medium uppercase tracking-wide text-[#8a8175] ${index === 0 ? "" : "pt-4"}`}>
                        {lesson.level}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => chooseLesson(lesson.id)}
                      className={`flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left text-sm ${selected ? "bg-white font-medium text-[#241f1a] shadow-sm" : "text-[#5c564e] hover:bg-white/70"}`}
                    >
                      <span className="mt-0.5 w-5 shrink-0 text-xs text-[#8a8175]">{lesson.index + 1}</span>
                      <span>{lesson.name}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        </aside>
      ) : null}
      <style>{`@media print { .tutor-chrome { display: none !important; } }`}</style>
    </div>
  );
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

type SpeechRecognitionConstructor = new () => {
  lang: string;
  start: () => void;
  onresult: ((event: { results: ArrayLike<{ item: (index: number) => { transcript: string } }> }) => void) | null;
};
