import type { BoardEvent } from "./events";

export type HighlightTone = "mark" | "warn" | "good";

export type BoardBlock = {
  id: string;
  type: "heading" | "text" | "formula" | "code" | "shape" | "diagram" | "image" | "summary";
  highlight?: HighlightTone;
  payload: Record<string, unknown>;
};

export type BoardArrow = {
  id: string;
  from: string;
  to: string;
  label?: string;
  color?: string;
};

export type BoardQuestion = {
  id: string;
  prompt: string;
  kind: "choice" | "open";
  options: string[];
};

export type BoardState = {
  blocks: BoardBlock[];
  arrows: BoardArrow[];
  question: BoardQuestion | null;
};

export function emptyBoard(): BoardState {
  return { blocks: [], arrows: [], question: null };
}

function withoutTarget(state: BoardState, target: string): BoardState {
  return {
    blocks: state.blocks.filter((block) => block.id !== target),
    arrows: state.arrows.filter((arrow) => arrow.id !== target && arrow.from !== target && arrow.to !== target),
    question: state.question?.id === target ? null : state.question,
  };
}

function blockFrom(event: BoardEvent): BoardBlock | null {
  switch (event.type) {
    case "show_heading":
      return { id: event.id, type: "heading", payload: { text: event.text, level: event.level, ...(event.color ? { color: event.color } : {}) } };
    case "write_text":
      return { id: event.id, type: "text", payload: { text: event.text, style: event.style, ...(event.color ? { color: event.color } : {}) } };
    case "show_formula":
      return { id: event.id, type: "formula", payload: { latex: event.latex, display: event.display } };
    case "show_code":
      return {
        id: event.id,
        type: "code",
        payload: { language: event.language, code: event.code, ...(event.caption ? { caption: event.caption } : {}) },
      };
    case "draw_shape":
      return {
        id: event.id,
        type: "shape",
        payload: { shape: event.shape, points: event.points, ...(event.label ? { label: event.label } : {}), ...(event.color ? { color: event.color } : {}) },
      };
    case "draw_diagram":
      return {
        id: event.id,
        type: "diagram",
        payload: {
          kind: event.kind,
          ...(event.title ? { title: event.title } : {}),
          ...(event.columns ? { columns: event.columns } : {}),
          ...(event.rows ? { rows: event.rows } : {}),
          ...(event.nodes ? { nodes: event.nodes } : {}),
          ...(event.edges ? { edges: event.edges } : {}),
          ...(event.color ? { color: event.color } : {}),
        },
      };
    case "show_image":
      return {
        id: event.id,
        type: "image",
        payload: { imageRef: event.imageRef, ...(event.caption ? { caption: event.caption } : {}) },
      };
    case "show_summary":
      return { id: event.id, type: "summary", payload: { points: event.points } };
    default:
      return null;
  }
}

export function applyEvent(state: BoardState, event: BoardEvent): BoardState {
  if (event.type === "erase" && event.all) return emptyBoard();
  if (event.type === "erase" && event.target) return withoutTarget(state, event.target);
  if (event.type === "highlight") {
    return {
      ...state,
      blocks: state.blocks.map((block) => (block.id === event.target ? { ...block, highlight: event.tone } : block)),
    };
  }
  if (event.type === "draw_arrow") {
    const known = new Set(state.blocks.map((block) => block.id));
    if (!known.has(event.from) || !known.has(event.to)) return state;
    return {
      ...state,
      arrows: [...state.arrows, { id: event.id, from: event.from, to: event.to, ...(event.label ? { label: event.label } : {}), ...(event.color ? { color: event.color } : {}) }],
    };
  }
  if (event.type === "ask_question") {
    return {
      ...state,
      question: { id: event.id, prompt: event.prompt, kind: event.kind, options: event.options },
    };
  }
  const block = blockFrom(event);
  if (!block) return state;
  return { ...state, blocks: [...state.blocks, block] };
}

export function reduceBoard(events: readonly BoardEvent[]): BoardState {
  return events.reduce(applyEvent, emptyBoard());
}
