import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const HERE = import.meta.dirname;

// answer.ts reads Retry-After, an HTTP-date (RFC 9110 section 10.2.3), not a wire instant.
const HTTP_DATE = "answer.ts";

describe("the account screens' instants", () => {
  it("are read through parseInstant, never through Date.parse or new Date(text)", async () => {
    const files = (await readdir(HERE)).filter(
      (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "instant.ts" && f !== HTTP_DATE,
    );
    const found: string[] = [];
    for (const f of files) {
      const lines = (await readFile(join(HERE, f), "utf8")).split("\n");
      lines.forEach((line, i) => {
        if (/Date\.parse\(|new Date\((?!\)|parseInstant\()/.test(line)) {
          found.push(`${f}:${String(i + 1)}: ${line.trim()}`);
        }
      });
    }
    expect(found).toEqual([]);
  });
});
