import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("the cut line", () => {
  it("is one selector in list-row.ts and text.css", async () => {
    const ts = await readFile(resolve(import.meta.dirname, "list-row.ts"), "utf8");
    const css = await readFile(resolve(import.meta.dirname, "../text/text.css"), "utf8");
    const cut = /^const CUT = "([^"]+)";$/m.exec(ts)?.[1];
    expect(cut).toBeDefined();
    const keyed = [
      ...css.matchAll(
        /^:is\(([^)]*)\)(?=:not\(\[data-cp-stretch-line\]\)|\[data-cp-stretch-line\])/gm,
      ),
    ];
    expect(keyed.map((m) => m[1])).toEqual([cut, cut]);
  });
});
