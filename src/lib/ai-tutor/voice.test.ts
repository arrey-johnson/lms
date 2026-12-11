import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chooseTutorVoice } from "./voice";

describe("chooseTutorVoice", () => {
  it("picks a female African English voice ahead of a male voice", () => {
    const voice = chooseTutorVoice(
      [
        { name: "Microsoft David Desktop", lang: "en-US" },
        { name: "Microsoft Zira Desktop", lang: "en-US" },
        { name: "Microsoft Ezinne", lang: "en-NG" },
      ],
      "en",
    );
    assert.equal(voice?.lang, "en-NG");
  });

  it("keeps French on a female French voice", () => {
    const voice = chooseTutorVoice(
      [
        { name: "Microsoft Ezinne", lang: "en-NG" },
        { name: "Microsoft Hortense Desktop", lang: "fr-FR" },
        { name: "Microsoft David Desktop", lang: "en-US" },
      ],
      "fr",
    );
    assert.equal(voice?.lang, "fr-FR");
  });
});
