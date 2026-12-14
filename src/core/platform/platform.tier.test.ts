import { afterEach, describe, expect, it } from "vitest";

import { TIER } from "../test-helpers/tier.js";
import { pointerTier } from "./platform.js";

afterEach(() => {
  delete document.documentElement.dataset["pointer"];
});

describe(`pointerTier under a ${TIER} pointer`, () => {
  it("follows the primary pointer where the root states no tier", () => {
    expect(pointerTier(document)).toBe(TIER);
  });

  it.each(["coarse", "fine"] as const)("reads data-pointer=%s on the root first", (stated) => {
    document.documentElement.dataset["pointer"] = stated;
    expect(pointerTier(document)).toBe(stated);
  });

  it("follows the primary pointer for a value the stylesheet ignores", () => {
    document.documentElement.dataset["pointer"] = "touch";
    expect(pointerTier(document)).toBe(TIER);
  });
});
