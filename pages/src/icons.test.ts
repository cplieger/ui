import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DRAWN } from "./icons.js";

it("names every icon the stylesheets draw, and no other", () => {
  const css = ["../../src/foundations/icons/icons.css", "../css/pages.css"]
    .map((p) => readFileSync(new URL(p, import.meta.url), "utf8"))
    .join("");
  const drawn = new Set(
    [...css.matchAll(/\[data-cp-icon="([a-z0-9-]+)"\]\) \{\s*--cp-icon-image/g)].map((m) => m[1]),
  );
  expect(new Set<string>(DRAWN)).toEqual(drawn);
});
