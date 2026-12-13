import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BoardEvent } from "./events";
import { captionAt, charIndexAtTime, charIndexFor, frameAt, revealText } from "./playback";

const events: BoardEvent[] = [
  { id: "h1", seq: 0, at: 0, type: "show_heading", text: "Customer", level: 1 },
  { id: "t1", seq: 1, at: 20, type: "write_text", text: "The person who needs the result", style: "body" },
];

describe("playback", () => {
  it("moves the pencil through the narration at the chosen speed", () => {
    assert.equal(charIndexFor(0, 1, 40), 0);
    assert.equal(charIndexFor(1000, 1, 40), 13);
    assert.equal(charIndexFor(1000, 2, 40), 26);
    assert.equal(charIndexFor(10_000, 1, 8), 8);
  });

  it("writes the heading before the next line", () => {
    const early = frameAt(events, 4);
    assert.equal(early.active?.id, "h1");
    assert.equal(early.committed.length, 0);
    assert.equal(revealText("Customer", early.progress).length > 0, true);

    const later = frameAt(events, 20);
    assert.equal(later.committed.some((event) => event.id === "h1"), true);
    assert.equal(later.active?.id, "t1");
  });

  it("finishes a line while the teacher is still speaking, instead of stretching it to the next mark", () => {
    const slow: BoardEvent[] = [
      { id: "t1", seq: 0, at: 0, type: "write_text", text: "Aicha cannot pay her supplier today.", style: "body" },
      { id: "d1", seq: 1, at: 900, type: "draw_diagram", kind: "flow", nodes: [{ id: "n1", label: "Need" }, { id: "n2", label: "Cash" }] },
    ];
    const caughtUp = frameAt(slow, 40);
    assert.equal(caughtUp.active, null);
    assert.equal(caughtUp.committed.some((event) => event.id === "t1"), true);
  });

  it("follows the spoken clock instead of a guessed speed", () => {
    assert.equal(charIndexAtTime([0, 0.2, 0.45], 0), 1);
    assert.equal(charIndexAtTime([0, 0.2, 0.45], 0.3), 2);
    assert.equal(charIndexAtTime([0, 0.2, 0.45], 0.5), 3);
  });

  it("shows the sentence being spoken", () => {
    const narration = "A customer needs the result. Here is an example.";
    assert.equal(captionAt(narration, 4), "A customer needs the result.");
    assert.equal(captionAt(narration, 32), "Here is an example.");
  });
});
