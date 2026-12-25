import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Channels between tabs and names in the browser's own stores, which are no classes.
const NAMES = new Set(["cp-lang", "cp-message", "cp-messages", "cp-person", "cp-service"]);

it("names only classes that a stylesheet draws", () => {
  const css = ["../../css/system.css", "../css/pages.css"]
    .map((p) => readFileSync(new URL(p, import.meta.url), "utf8"))
    .join("");
  const drawn = new Set(css.match(/(?<=\.)cp-[a-z0-9]+(?:-[a-z0-9]+)*/g));
  const here = new URL(".", import.meta.url);
  const wrong = readdirSync(here)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .flatMap((f) =>
      [
        ...readFileSync(new URL(f, here), "utf8").matchAll(
          /(?<![-\w$#])cp-[a-z0-9]+(?:-[a-z0-9]+)*(?![-\w$])/g,
        ),
      ].map((m) => [f, m[0]] as const),
    )
    .filter(([, name]) => !drawn.has(name) && !NAMES.has(name))
    .map(([f, name]) => `${f}: ${name}`);
  expect(wrong).toEqual([]);
});
