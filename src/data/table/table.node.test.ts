import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("the table's columns", () => {
  it("writes the hug for its five column kinds once", async () => {
    const css = (
      await readFile(resolve(import.meta.dirname, "../../../css/system.css"), "utf8")
    ).replaceAll(/\/\*[\s\S]*?\*\//g, "");
    const rules = [...css.matchAll(/^([^{}\n][^{}]*)\{[^}]*inline-size: 1%/gm)].map((m) =>
      (m[1] ?? "").replaceAll(/\s+/g, " ").replaceAll("( ", "(").replaceAll(" )", ")").trim(),
    );
    expect(rules).toEqual([
      '.cp-table :is([data-col="num"], [data-col="select"], [data-col="actions"], [data-col="expand"], [data-bar])',
    ]);
  });
});
