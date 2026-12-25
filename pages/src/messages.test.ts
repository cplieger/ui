import { expect, it } from "vitest";
import { presetFor, presetsOf } from "./messages.js";

type Level = "urgent" | "important" | "ordinary";
const kind = (level: Level, more: { off?: boolean; always?: boolean } = {}) => ({
  level,
  off: false,
  always: false,
  ...more,
});

it("offers the quietest first, and no way to hear nothing", () => {
  const [urgent, important, ordinary] = [kind("urgent"), kind("important"), kind("ordinary")];
  expect(presetsOf([ordinary, important, urgent])).toEqual(["urgent", "important", "all"]);
  expect(presetsOf([ordinary, important])).toEqual(["important", "all"]);
  expect(presetsOf([urgent])).toEqual(["urgent"]);
  // What nobody can switch off, or only comes to who wants it, makes no preset.
  expect(presetsOf([ordinary, kind("urgent", { always: true })])).toEqual(["all"]);
  expect(presetsOf([ordinary, kind("important", { off: true })])).toEqual(["all"]);
  expect(presetsOf([kind("urgent", { off: true }), kind("important", { always: true })])).toEqual(
    [],
  );
});

it("shows the preset that does what was chosen", () => {
  expect(presetFor("all", ["urgent", "important"])).toBe("important");
  expect(presetFor("important", ["urgent", "all"])).toBe("urgent");
  expect(presetFor("urgent", ["all"])).toBe("own");
  expect(presetFor("own", ["urgent", "all"])).toBe("own");
});
