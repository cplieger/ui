import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("the auto grid", () => {
  it("writes its column template once, for .cp-grid and the list grid alike", async () => {
    const css = await readFile(resolve(import.meta.dirname, "../../../css/system.css"), "utf8");
    const rules = [...css.matchAll(/^([^{}\n][^{}]*)\{[^}]*repeat\(auto-fill/gm)].map((m) =>
      (m[1] ?? "").trim(),
    );
    expect(rules).toEqual([':where(.cp-grid, .cp-list[data-layout="grid"])']);
  });
});
