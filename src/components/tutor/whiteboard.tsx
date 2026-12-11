"use client";

import { useRef, useState, type PointerEvent } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import type { BoardEvent } from "@/lib/ai-tutor/events";
import { reduceBoard, type BoardBlock } from "@/lib/ai-tutor/board";
import { frameAt, revealText } from "@/lib/ai-tutor/playback";

type Point = { x: number; y: number };

function Formula({ latex, display }: { latex: string; display: boolean }) {
  const html = katex.renderToString(latex, {
    throwOnError: false,
    displayMode: display,
    trust: false,
  });
  return <span className={display ? "my-2 block overflow-x-auto" : ""} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Pencil() {
  return (
    <svg viewBox="0 0 24 24" className="ml-0.5 inline-block h-6 w-6 -translate-y-1 align-middle text-[#2c2a26]" aria-hidden>
      <path
        fill="currentColor"
        d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"
      />
    </svg>
  );
}

const INK: Record<string, string> = {
  ink: "#241f1a",
  blue: "#1d4ed8",
  green: "#1f7a4d",
  red: "#c2410c",
  amber: "#b45309",
};

const CHALK = ["blue", "green", "amber", "red"] as const;

function inkOf(color: unknown, fallback = "ink") {
  return INK[String(color ?? "")] ?? INK[fallback] ?? INK.ink;
}

function chalkOf(color: unknown, index = 0) {
  if (typeof color === "string" && color !== "ink" && INK[color]) return INK[color];
  return INK[CHALK[index % CHALK.length]];
}

function highlightClass(tone?: BoardBlock["highlight"]) {
  if (tone === "warn") return "rounded-lg bg-[#fde2e1] px-1";
  if (tone === "good") return "rounded-lg bg-[#d9f5d0] px-1";
  if (tone === "mark") return "rounded-lg bg-[#ffe56a] px-1";
  return "";
}

function BlockView({ block }: { block: BoardBlock }) {
  const mark = highlightClass(block.highlight);
  if (block.type === "heading") {
    const level = block.payload.level === 1 ? "text-4xl" : block.payload.level === 3 ? "text-2xl" : "text-3xl";
    return (
      <h2 className={`font-[family-name:var(--font-hand)] font-semibold leading-tight underline decoration-[#1f7a4d] decoration-4 underline-offset-4 ${level} ${mark}`} style={{ color: inkOf(block.payload.color) }}>
        {String(block.payload.text ?? "")}
      </h2>
    );
  }
  if (block.type === "text") {
    const style = block.payload.style;
    const color = block.payload.color ? inkOf(block.payload.color) : style === "definition" ? INK.green : style === "note" ? INK.blue : INK.ink;
    return (
      <p className={`max-w-2xl text-lg leading-relaxed ${style === "definition" ? "border-l-4 border-[#1f7a4d] pl-3 font-medium" : ""} ${mark}`} style={{ color }}>
        {style === "bullet" ? <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-[#b45309]" /> : null}
        {String(block.payload.text ?? "")}
      </p>
    );
  }
  if (block.type === "formula") {
    return (
      <div className={mark}>
        <Formula latex={String(block.payload.latex ?? "")} display={block.payload.display !== false} />
      </div>
    );
  }
  if (block.type === "code") {
    return (
      <figure className="max-w-2xl overflow-hidden rounded-2xl bg-[#1c2430] text-[#e8eef7]">
        <pre className="overflow-x-auto px-4 py-3 font-mono text-sm leading-6">
          <code>{String(block.payload.code ?? "")}</code>
        </pre>
        {block.payload.caption ? <figcaption className="px-4 pb-3 text-xs text-[#b7c3d4]">{String(block.payload.caption)}</figcaption> : null}
      </figure>
    );
  }
  if (block.type === "diagram") return <Diagram payload={block.payload} progress={1} />;
  if (block.type === "shape") {
    return (
      <Shape
        points={(block.payload.points as Point[]) ?? []}
        label={block.payload.label ? String(block.payload.label) : undefined}
        shape={String(block.payload.shape ?? "line")}
        color={inkOf(block.payload.color, "blue")}
        progress={1}
      />
    );
  }
  if (block.type === "image") {
    return (
      <figure className="max-w-md overflow-hidden rounded-2xl border border-[#e6e1d6] bg-white">
        {block.payload.url ? (
          <div className="h-40 w-full bg-cover bg-center" style={{ backgroundImage: `url(${JSON.stringify(String(block.payload.url))})` }} />
        ) : null}
        {block.payload.caption ? <figcaption className="px-3 py-2 text-sm text-[#6b645b]">{String(block.payload.caption)}</figcaption> : null}
      </figure>
    );
  }
  if (block.type === "summary") {
    const points = Array.isArray(block.payload.points) ? block.payload.points.map(String) : [];
    return (
      <ul className="max-w-xl space-y-2 rounded-2xl border border-[#e6e1d6] bg-white/80 px-4 py-3">
        {points.map((point) => (
          <li key={point} className="text-[#2c2a26]">{point}</li>
        ))}
      </ul>
    );
  }
  return null;
}

function Diagram({ payload, progress }: { payload: Record<string, unknown>; progress: number }) {
  if (payload.kind === "table") {
    const columns = Array.isArray(payload.columns) ? payload.columns.map(String) : [];
    const rows = Array.isArray(payload.rows) ? (payload.rows as unknown[]).map((row) => (Array.isArray(row) ? row.map(String) : [])) : [];
    const visible = Math.max(0, Math.ceil(rows.length * progress));
    const header = chalkOf(payload.color, 1);
    return (
      <div className="max-w-2xl overflow-hidden rounded-2xl border-2 bg-white shadow-sm" style={{ borderColor: header }}>
        {payload.title ? <p className="px-4 pt-3 font-[family-name:var(--font-hand)] text-2xl text-[#241f1a]">{String(payload.title)}</p> : null}
        <table className="w-full border-collapse text-left">
          <thead>
            <tr style={{ backgroundColor: header, color: "#fff" }}>
              {columns.map((column) => (
                <th key={column} className="px-4 py-3 text-sm font-semibold">{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, visible).map((row, index) => (
              <tr key={index} className="border-t border-[#eeeae2]" style={{ backgroundColor: index % 2 === 1 ? "#f7f5f0" : "#fff" }}>
                {columns.map((column, cell) => (
                  <td key={column} className="px-4 py-3 align-top" style={{ color: cell === 0 ? header : INK.ink }}>
                    {row[cell] ?? ""}
                    {index === visible - 1 && cell === columns.length - 1 && progress < 1 ? <Pencil /> : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const nodes = Array.isArray(payload.nodes) ? (payload.nodes as { id: string; label: string; color?: string }[]) : [];
  const edges = Array.isArray(payload.edges) ? (payload.edges as { from: string; to: string; label?: string }[]) : [];
  const visible = Math.max(1, Math.ceil(nodes.length * progress));
  const across = payload.kind === "tree" || payload.kind === "cycle";
  const boxW = 132;
  const boxH = 52;
  const gap = 56;
  const width = across ? 280 : Math.max(280, nodes.length * boxW + Math.max(0, nodes.length - 1) * gap);
  const height = across ? Math.max(120, nodes.length * boxH + Math.max(0, nodes.length - 1) * gap) : 120;
  const shown = new Set(nodes.slice(0, visible).map((node) => node.id));

  return (
    <div className="max-w-2xl">
      {payload.title ? <p className="mb-2 font-[family-name:var(--font-hand)] text-2xl text-[#241f1a]">{String(payload.title)}</p> : null}
      <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full">
        {edges.map((edge) => {
          if (!shown.has(edge.from) || !shown.has(edge.to)) return null;
          const from = nodes.findIndex((node) => node.id === edge.from);
          const to = nodes.findIndex((node) => node.id === edge.to);
          const start = nodeCenter(from, across, boxW, boxH, gap);
          const end = nodeCenter(to, across, boxW, boxH, gap);
          const color = chalkOf(nodes[from]?.color, from);
          return (
            <g key={`${edge.from}-${edge.to}`}>
              <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke={color} strokeWidth="3" strokeLinecap="round" />
              {edge.label ? <text x={(start.x + end.x) / 2} y={(start.y + end.y) / 2 - 8} textAnchor="middle" fontSize="13" fill={color}>{edge.label}</text> : null}
            </g>
          );
        })}
        {nodes.slice(0, visible).map((node, index) => {
          const center = nodeCenter(index, across, boxW, boxH, gap);
          const color = chalkOf(node.color ?? payload.color, index);
          return (
            <g key={node.id}>
              <rect x={center.x - boxW / 2} y={center.y - boxH / 2} width={boxW} height={boxH} rx="16" fill="#fff" stroke={color} strokeWidth="3" />
              <text x={center.x} y={center.y + 5} textAnchor="middle" fontSize="16" fill={color}>{node.label.slice(0, 22)}</text>
            </g>
          );
        })}
      </svg>
      {progress < 1 ? <Pencil /> : null}
    </div>
  );
}

function nodeCenter(index: number, across: boolean, boxW: number, boxH: number, gap: number) {
  if (across) return { x: 140, y: boxH / 2 + index * (boxH + gap) };
  return { x: boxW / 2 + index * (boxW + gap), y: 60 };
}

function Shape({ points, label, shape, color, progress }: { points: Point[]; label?: string; shape: string; color: string; progress: number }) {
  if (points.length < 2) return null;
  const start = points[0];
  const end = points[points.length - 1];
  const drawn = points.slice(0, Math.max(2, Math.ceil(points.length * progress)));
  return (
    <svg viewBox="0 0 100 70" className="h-48 w-full max-w-lg">
      {shape === "ellipse" ? (
        <ellipse cx={(start.x + end.x) / 2} cy={(start.y + end.y) / 2 * 0.7} rx={Math.max(8, Math.abs(end.x - start.x) / 2)} ry={Math.max(6, Math.abs(end.y - start.y) / 3)} fill={color} fillOpacity="0.14" stroke={color} strokeWidth="1.4" pathLength={100} strokeDasharray={100} strokeDashoffset={100 * (1 - progress)} />
      ) : shape === "rect" ? (
        <rect x={Math.min(start.x, end.x)} y={Math.min(start.y, end.y) * 0.7} width={Math.max(12, Math.abs(end.x - start.x))} height={Math.max(10, Math.abs(end.y - start.y) * 0.7)} fill={color} fillOpacity="0.14" stroke={color} strokeWidth="1.4" rx="3" pathLength={100} strokeDasharray={100} strokeDashoffset={100 * (1 - progress)} />
      ) : (
        <polyline points={drawn.map((point) => `${point.x},${point.y * 0.7}`).join(" ")} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {label ? <text x={start.x + 2} y={Math.max(8, start.y * 0.7 - 2)} fontSize="5" fill={color}>{label}</text> : null}
    </svg>
  );
}

function SketchArrow({ label, color }: { label?: string; color: string }) {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 88 32" className="h-8 w-24">
        <path d="M6 18 C 24 6, 52 28, 74 14" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" />
        <path d="M66 8 L76 14 L64 20" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label ? <span className="font-[family-name:var(--font-hand)] text-xl" style={{ color }}>{label}</span> : null}
    </div>
  );
}

function ActiveEvent({ event, progress }: { event: BoardEvent; progress: number }) {
  if (event.type === "show_heading") {
    return (
      <h2 className="font-[family-name:var(--font-hand)] text-4xl font-semibold underline decoration-[#1f7a4d] decoration-4 underline-offset-4" style={{ color: inkOf(event.color) }}>
        {revealText(event.text, progress)}
        <Pencil />
      </h2>
    );
  }
  if (event.type === "write_text") {
    return (
      <p className="max-w-2xl text-lg leading-relaxed" style={{ color: inkOf(event.color, event.style === "definition" ? "green" : event.style === "note" ? "blue" : "ink") }}>
        {revealText(event.text, progress)}
        <Pencil />
      </p>
    );
  }
  if (event.type === "show_formula") {
    return (
      <div>
        <Formula latex={revealText(event.latex, progress) || "\\;"} display={event.display} />
        <Pencil />
      </div>
    );
  }
  if (event.type === "show_code") {
    return (
      <pre className="max-w-2xl overflow-x-auto rounded-2xl bg-[#1c2430] px-4 py-3 font-mono text-sm leading-6 text-[#e8eef7]">
        <code>{revealText(event.code, progress)}</code>
        <Pencil />
      </pre>
    );
  }
  if (event.type === "show_summary") {
    const count = Math.max(1, Math.ceil(event.points.length * progress));
    return (
      <ul className="max-w-xl space-y-2 rounded-2xl border border-[#e6e1d6] bg-white/80 px-4 py-3">
        {event.points.slice(0, count).map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    );
  }
  if (event.type === "draw_diagram") return <Diagram payload={event as unknown as Record<string, unknown>} progress={progress} />;
  if (event.type === "draw_shape") return <Shape points={event.points} label={event.label} shape={event.shape} color={inkOf(event.color, "blue")} progress={progress} />;
  if (event.type === "ask_question") {
    return (
      <div className="max-w-xl rounded-2xl border border-[#e6e1d6] bg-white px-4 py-3">
        <p className="text-lg text-[#241f1a]">{event.prompt}</p>
        {event.options.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {event.options.map((option) => (
              <li key={option} className="rounded-xl bg-[#f7f5f0] px-3 py-2">{option}</li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }
  return null;
}

export function Whiteboard({
  events,
  charIndex,
  annotations,
  drawing,
  onStroke,
}: {
  events: BoardEvent[];
  charIndex: number;
  annotations: BoardEvent[];
  drawing: boolean;
  onStroke?: (points: Point[]) => void;
}) {
  const frame = frameAt(events, charIndex);
  const board = reduceBoard(frame.committed);
  const surface = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Point[]>([]);
  const inkDraft = drawing ? draft : [];

  function locate(event: PointerEvent<HTMLDivElement>): Point {
    const rect = surface.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100)),
      y: Math.min(100, Math.max(0, ((event.clientY - rect.top) / rect.height) * 100)),
    };
  }

  const ink = [
    ...annotations.filter((event): event is Extract<BoardEvent, { type: "draw_shape" }> => event.type === "draw_shape"),
  ];

  return (
    <div
      ref={surface}
      className="relative min-h-0 flex-1 overflow-y-auto px-6 py-16 sm:px-12"
      style={{
        backgroundColor: "#f7f5f0",
        backgroundImage: "radial-gradient(#ddd6c8 1.1px, transparent 1.1px)",
        backgroundSize: "22px 22px",
        cursor: drawing ? "crosshair" : undefined,
        touchAction: drawing ? "none" : undefined,
      }}
      onPointerDown={(event) => {
        if (!drawing) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDraft([locate(event)]);
      }}
      onPointerMove={(event) => {
        if (!drawing || draft.length === 0) return;
        setDraft((points) => [...points, locate(event)].slice(-80));
      }}
      onPointerUp={() => {
        if (draft.length > 1) onStroke?.(draft);
        setDraft([]);
      }}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-5 pb-28">
        {board.blocks.map((block) => (
          <div key={block.id} className="flex flex-col gap-2">
            <BlockView block={block} />
            {board.arrows
              .filter((arrow) => arrow.from === block.id)
              .map((arrow) => (
                <SketchArrow key={arrow.id} label={arrow.label} color={inkOf(arrow.color, "blue")} />
              ))}
          </div>
        ))}
        {board.question ? (
          <div className="max-w-xl rounded-2xl border border-[#e6e1d6] bg-white px-4 py-3">
            <p className="text-lg">{board.question.prompt}</p>
          </div>
        ) : null}
        {frame.active ? <ActiveEvent event={frame.active} progress={frame.progress} /> : null}
      </div>
      <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="none">
        {ink.map((stroke) => (
          <polyline key={stroke.id} points={stroke.points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#2c5aa0" strokeWidth="0.6" strokeLinecap="round" />
        ))}
        {inkDraft.length > 1 ? (
          <polyline points={inkDraft.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#2c5aa0" strokeWidth="0.6" strokeLinecap="round" />
        ) : null}
      </svg>
    </div>
  );
}
