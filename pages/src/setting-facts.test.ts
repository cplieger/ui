import { describe, expect, it } from "vitest";

import type { Page } from "./run.js";
import { settingFacts, type Told } from "./setting-fields.js";
import { speech } from "./speech.js";
import { english } from "./words.en.js";

const said = speech(
  { ...english, "set.a.every": "Every", "set.a.sites": "Sites", "Lang.de": "German" },
  "en",
);
const page = {
  lang: "en",
  said,
  say: said.say,
  word: said.word,
  app: {
    api: {
      SHAPES: {
        A: {
          f: { every: { k: "integer" }, langs: { i: { r: "Lang" } }, kind: { r: "Lang", n: 1 } },
        },
      },
    },
  },
} as unknown as Page;
const facts = (told: readonly Told[], value: Record<string, unknown>): unknown =>
  settingFacts(page, { set: "a", told, shape: { r: "A" }, value });

describe("a section's settings in words", () => {
  it("names each field and says what it holds", () => {
    expect(
      facts(
        [
          { path: "every", kind: "minutes" },
          { path: "langs", kind: "choices" },
          { path: "kind", kind: "choice" },
          { path: "on", kind: "switch" },
        ],
        { every: 90, langs: ["de", "xx"], kind: null, on: true },
      ),
    ).toEqual([
      ["Every", "90 minutes"],
      ["langs", "German, xx"],
      ["kind", "None"],
      ["on", "yes"],
    ]);
  });

  it("names the entries of a list, and never shows a secret", () => {
    const told: readonly Told[] = [
      { path: "sites", kind: "list" },
      { path: "sites[].id", kind: "text" },
      { path: "sites[].url", kind: "address" },
      { path: "sites[].key", kind: "secret" },
      { path: "door", kind: "object" },
      { path: "door.key", kind: "secret" },
    ];
    const value = {
      sites: [{ id: "7", url: "https://a.example", key: { set: true } }, { id: "8" }],
      door: { key: { set: true, value: "never" } },
    };
    expect(facts(told, value)).toEqual([
      ["Sites", "https://a.example, New"],
      ["door", "key: Saved; a secret is never shown"],
    ]);
    expect(facts(told, { sites: [], door: {} })).toEqual([
      ["Sites", "None"],
      ["door", "key: None"],
    ]);
  });
});
