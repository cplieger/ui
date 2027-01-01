import { describe, expect, it } from "vitest";

import { safeHref } from "./href.js";

describe("safeHref", () => {
  it.each([
    ["#row-3", "#row-3"],
    ["/releases/3?tab=log#end", "/releases/3?tab=log#end"],
    ["?item=3", "?item=3"],
    [" https://example.org/run/3 ", "https://example.org/run/3"],
    ["//example.org/run/3", "https://example.org/run/3"],
  ])("keeps %j as %j", (raw, kept) => {
    expect(safeHref(raw)).toBe(kept);
  });

  it.each([
    undefined,
    "",
    "javascript:alert(1)",
    " JavaScript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,hi",
    "https://example.org@evil.example/",
    "/\\evil.example",
  ])("refuses %j", (raw) => {
    expect(safeHref(raw)).toBeUndefined();
  });
});
