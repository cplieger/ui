import { describe, expect, it } from "vitest";

import { canSkip, stepsOf, type Standing } from "./plan.js";

const names = ["address", "sonarr", "radarr", "filters"];
const standing = (saved: readonly string[], missing: Standing["missing"] = []): Standing => ({
  sections: names.map((name) => ({ name, ...(saved.includes(name) && { saved: { at: "now" } }) })),
  missing,
});

describe("the steps", () => {
  it("are all that is not set yet right after the account", () => {
    expect(stepsOf(names, standing(["filters"], [["sonarr", "radarr"]]), true)).toEqual([
      "address",
      "sonarr",
      "radarr",
    ]);
  });

  it("are only what the app cannot do without on another day", () => {
    expect(stepsOf(names, standing([], [["sonarr", "radarr"]]), false)).toEqual([
      "sonarr",
      "radarr",
    ]);
    expect(stepsOf(names, standing([]), false)).toEqual([]);
  });

  it("have one again whose password a backup could not bring along", () => {
    const { sections } = standing(names);
    const after = {
      missing: [],
      sections: sections.map((one) => ({ ...one, secret_missing: one.name === "sonarr" })),
    };
    expect(stepsOf(names, after, true)).toEqual(["sonarr"]);
  });

  it("have one with calls of its own, which the list of sections does not know", () => {
    expect(stepsOf(["sites", ...names], standing(names), true)).toEqual(["sites"]);
  });
});

describe("a step", () => {
  const missing = [["sonarr", "radarr"], ["address"]];

  it("can be left out when nothing is missing there, or another one can still stand for it", () => {
    expect(canSkip("filters", [], standing([], missing))).toBe(true);
    expect(canSkip("sonarr", ["radarr", "filters"], standing([], missing))).toBe(true);
  });

  it("cannot be left out when it is the last that could do it", () => {
    expect(canSkip("radarr", ["filters"], standing([], missing))).toBe(false);
    expect(canSkip("address", ["filters"], standing([], [["address"]]))).toBe(false);
  });
});
