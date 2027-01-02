import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { brandFailures, ladderFailures } from "./contrast.js";
import {
  DEFAULT_SEEDS,
  envelopeFailures,
  parseSeeds,
  SeedError,
  type Seeds,
  shellColours,
} from "./shell-colours.js";
import { main } from "./shell-colours.cli.js";

// ui's default seeds' colours, the values webbundle's ThemeColor takes for an
// app that sets none of its own.
const GOLDEN = {
  light: { shell: "#f9f6f5", page: "#f0ece9" },
  dark: { shell: "#1a1513", page: "#110d0b" },
};

function refusal(css: string): SeedError {
  try {
    parseSeeds(css, "web/src/seeds.css");
  } catch (e) {
    if (e instanceof SeedError) {
      return e;
    }
    throw e;
  }
  throw new Error("parseSeeds accepted the file");
}

describe("shellColours", () => {
  it("gives ui's default seeds the golden hex", () => {
    expect(shellColours(DEFAULT_SEEDS)).toEqual(GOLDEN);
  });

  it("writes each colour as lower-case #rrggbb", () => {
    const cool: Seeds = { ...DEFAULT_SEEDS, neutralH: 260, neutralC: 0.015 };
    const out = shellColours(cool);
    for (const theme of [out.light, out.dark]) {
      expect(theme.shell).toMatch(/^#[0-9a-f]{6}$/);
      expect(theme.page).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(out.light.shell).not.toBe(GOLDEN.light.shell);
    expect(out.dark.page).not.toBe(GOLDEN.dark.page);
    expect(shellColours({ ...DEFAULT_SEEDS, brandH: 29 })).toEqual(GOLDEN);
  });
});

describe("parseSeeds", () => {
  it("reads seeds.css as ui's defaults", async () => {
    const css = await readFile(join(import.meta.dirname, "seeds.css"), "utf8");
    expect(parseSeeds(css, "seeds.css")).toEqual(DEFAULT_SEEDS);
    expect(DEFAULT_SEEDS).toEqual({ brandH: 255, brandC: 0.17, neutralH: 45, neutralC: 0.012 });
  });

  it("reads the seeds of a top-level :root rule", () => {
    const css =
      ":root {\n  --cp-brand-h: 29;\n  --cp-brand-c: 0.15;\n  --cp-neutral-h: 90;\n  --cp-neutral-c: 0.003\n}\n";
    expect(parseSeeds(css, "a.css")).toEqual({
      brandH: 29,
      brandC: 0.15,
      neutralH: 90,
      neutralC: 0.003,
    });
  });

  it("gives an empty file the defaults", () => {
    expect(parseSeeds("", "a.css")).toEqual(DEFAULT_SEEDS);
  });

  it("resolves the brand to the accent, declared or not", () => {
    expect(parseSeeds(":root { --cp-accent-h: 140; --cp-accent-c: 0.1 }", "a.css")).toEqual({
      ...DEFAULT_SEEDS,
      brandH: 140,
      brandC: 0.1,
    });
    expect(
      parseSeeds(
        ":root { --cp-accent-h: 140; --cp-brand-h: var(--cp-accent-h); --cp-brand-c: 0.09 }",
        "a.css",
      ),
    ).toEqual({ ...DEFAULT_SEEDS, brandH: 140, brandC: 0.09 });
  });

  it("ignores comments, even ones holding braces or a seed", () => {
    const css =
      "/* :root { --cp-brand-h: 1 } } { */\n:root {\n  /* --cp-brand-h: 2; */\n  --cp-brand-h: 29; /* } */\n}\n";
    expect(parseSeeds(css, "a.css")).toEqual({ ...DEFAULT_SEEDS, brandH: 29 });
  });

  it("ignores a brace or semicolon in a string or parentheses", () => {
    const css =
      ':root { --x: "}"; --y: \';{\'; --z: url(data:a;b); --cp-brand-h: 29 }\n.a::after { content: "{" }';
    expect(parseSeeds(css, "a.css")).toEqual({ ...DEFAULT_SEEDS, brandH: 29 });
  });

  it("ignores what is no seed, under any selector", () => {
    const css =
      ':root { --cp-danger-h: 10; --cp-tone-h: var(--cp-accent-h) }\n[data-tone="neutral"] { --cp-tone-h: var(--cp-neutral-h); --cp-tone-c: calc(var(--cp-neutral-c) * 2) }\n@media (width < 40rem) { .a { color: red } }\n';
    expect(parseSeeds(css, "a.css")).toEqual(DEFAULT_SEEDS);
  });

  // Each refusal names the file and the line the declaration starts on.
  it.each([
    ["a seed under .cp", ":root {}\n.cp {\n  --cp-brand-h: 29;\n}", 3, ".cp"],
    [
      "a seed under :root and another selector",
      ":root, .cp {\n  --cp-brand-h: 29;\n}",
      2,
      ":root, .cp",
    ],
    [
      "inside @media",
      "@media (prefers-color-scheme: dark) {\n  :root {\n    --cp-brand-h: 29;\n  }\n}",
      3,
      "@media",
    ],
    ["inside @layer", "@layer app {\n  :root { --cp-neutral-c: 0.01 }\n}", 2, "@layer"],
    [
      "inside @supports",
      "@supports (color: oklch(0 0 0)) {\n:root {\n--cp-accent-c: 0.1\n}\n}",
      3,
      "@supports",
    ],
    [
      "inside @container",
      "@container (width > 1px) {\n  :root { --cp-accent-h: 9 }\n}",
      2,
      "@container",
    ],
    ["nested in :root", ":root {\n  .a {\n    --cp-brand-h: 29;\n  }\n}", 3, ".a"],
    ["outside any rule", "\n--cp-brand-h: 29;", 2, "outside"],
    ["a calc() value", ":root {\n  --cp-brand-c: calc(0.1 * 2);\n}", 2, "calc(0.1 * 2)"],
    ["a unit", ":root {\n  --cp-accent-h: 255deg;\n}", 2, "255deg"],
    ["an empty value", ":root {\n  --cp-accent-h: ;\n}", 2, "--cp-accent-h"],
    ["!important", ":root {\n  --cp-accent-h: 255 !important;\n}", 2, "!important"],
    ["a negative chroma", ":root {\n  --cp-neutral-c: -0.01;\n}", 2, "-0.01"],
    [
      "a duplicate",
      ":root {\n  --cp-brand-h: 29;\n}\n:root {\n  --cp-brand-h: 30;\n}",
      5,
      "line 2",
    ],
    [
      "brand as var(--cp-neutral-h)",
      ":root {\n  --cp-brand-h: var(--cp-neutral-h);\n}",
      2,
      "var(--cp-neutral-h)",
    ],
    [
      "brand hue as the accent's chroma",
      ":root {\n  --cp-brand-h: var(--cp-accent-c);\n}",
      2,
      "var(--cp-accent-c)",
    ],
    ["the accent as a var()", ":root {\n  --cp-accent-h: var(--x);\n}", 2, "var(--x)"],
    ["an unclosed block", ":root {\n  --cp-brand-h: 29;\n", 1, "unclosed"],
    ["a stray }", ":root { }\n}\n", 2, "}"],
  ])("refuses %s", (_, css, line, words) => {
    const e = refusal(css);
    const at = `web/src/seeds.css:${String(line)}: `;
    expect(e.message.slice(0, at.length)).toBe(at);
    expect(e.message).toContain(words);
  });

  it("counts lines through comments and strings that span them", () => {
    const e = refusal('/* one\n two */\n.a { content: "x\\\ny" }\n.cp {\n  --cp-brand-h: 29;\n}');
    expect(e.message).toMatch(/^web\/src\/seeds\.css:6: /);
  });
});

describe("envelopeFailures", () => {
  it("passes ui's defaults", () => {
    expect(envelopeFailures(DEFAULT_SEEDS)).toEqual([]);
  });

  it("refuses a brand chroma of 0.4 in brandFailures' words", () => {
    const words = brandFailures(255, 0.4).map((w) => `brand ${w}`);
    expect(words.length).toBeGreaterThan(0);
    expect(envelopeFailures({ ...DEFAULT_SEEDS, brandC: 0.4 })).toEqual(words);
  });

  it("refuses a neutral chroma outside the ladder's envelope in ladderFailures' words", () => {
    const words = ladderFailures("neutral", DEFAULT_SEEDS.neutralH, 0.3);
    expect(words.length).toBeGreaterThan(0);
    expect(envelopeFailures({ ...DEFAULT_SEEDS, neutralC: 0.3 })).toEqual(
      words.map((w) => `neutral ${w}`),
    );
  });
});

// The file an app commits: two-space indented, one line a theme, a final newline.
const WRITTEN =
  '{\n  "light": { "shell": "#f9f6f5", "page": "#f0ece9" },\n  "dark": { "shell": "#1a1513", "page": "#110d0b" }\n}\n';
const stale = (file: string) => `${file} is stale: run npm run system:sync\n`;
const MiB = 1024 * 1024;

describe("cp-shell-colours", () => {
  let dir = "";
  let seeds = "";
  let out = "";
  let err = "";
  const io = {
    stderr: {
      write: (s: string) => {
        err += s;
        return true;
      },
    },
  };
  const run = (...argv: string[]) => main(argv, io);
  // A failure is reported, never thrown: no stack reaches the terminal.
  const noStack = () => {
    expect(err).not.toMatch(/\n\s+at /);
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "cp-shell-colours-"));
    seeds = join(dir, "seeds.css");
    out = join(dir, "theme-color.gen.json");
    err = "";
    await writeFile(seeds, "");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("writes the golden file for ui's default seeds and exits 0", async () => {
    expect(await run(seeds, out)).toBe(0);
    expect(await readFile(out, "utf8")).toBe(WRITTEN);
    expect(err).toBe("");
  });

  it("writes the app's seeds' colours", async () => {
    await writeFile(seeds, ":root {\n  --cp-neutral-h: 260;\n  --cp-neutral-c: 0.015;\n}\n");
    expect(await run(seeds, out)).toBe(0);
    const want = shellColours({ ...DEFAULT_SEEDS, neutralH: 260, neutralC: 0.015 });
    expect(JSON.parse(await readFile(out, "utf8"))).toEqual(want);
  });

  it("replaces the file through a renamed temporary file, leaving none behind", async () => {
    await writeFile(out, "old");
    expect(await run(seeds, out)).toBe(0);
    expect(await readFile(out, "utf8")).toBe(WRITTEN);
    expect((await readdir(dir)).toSorted()).toEqual(["seeds.css", "theme-color.gen.json"]);
  });

  it("--check exits 0 on the current file and writes nothing", async () => {
    await writeFile(out, WRITTEN);
    expect(await run("--check", seeds, out)).toBe(0);
    expect(err).toBe("");
    expect((await readdir(dir)).toSorted()).toEqual(["seeds.css", "theme-color.gen.json"]);
  });

  it("--check exits 1 on a missing file and writes none", async () => {
    expect(await run("--check", seeds, out)).toBe(1);
    expect(err).toBe(stale(out));
    expect(await readdir(dir)).toEqual(["seeds.css"]);
  });

  it.each([
    ["an edited file", WRITTEN.replace("#f9f6f5", "#f9f6f6")],
    ["a file without its final newline", WRITTEN.trimEnd()],
    ["a file the seeds no longer give", WRITTEN.replace("#f9f6f5", "#c0392b")],
  ])("--check exits 1 on %s and leaves it", async (_, text) => {
    await writeFile(out, text);
    expect(await run("--check", seeds, out)).toBe(1);
    expect(err).toBe(stale(out));
    expect(await readFile(out, "utf8")).toBe(text);
  });

  it("--check exits 1 when the seeds changed since the file was written", async () => {
    expect(await run(seeds, out)).toBe(0);
    await writeFile(seeds, ":root { --cp-neutral-h: 140 }");
    expect(await run("--check", seeds, out)).toBe(1);
  });

  it.each([
    [[]],
    [["a.css"]],
    [["a.css", "b.json", "c"]],
    [["--check", "a.css"]],
    [["--force", "a.css", "b.json"]],
    [["a.css", "--check", "b.json"]],
  ])("exits 2 with the usage on %j", async (argv) => {
    expect(await run(...argv)).toBe(2);
    expect(err).toBe("usage: cp-shell-colours [--check] <seeds.css> <out.json>\n");
  });

  it.each([[[]], [["--check"]]])(
    "exits 2 naming a seeds file it cannot read, with %j",
    async (flags) => {
      await rm(seeds);
      expect(await run(...flags, seeds, out)).toBe(2);
      expect(err).toContain(`cannot read ${seeds}`);
      noStack();
      expect(await readdir(dir)).toEqual([]);
    },
  );

  it("reads a seeds file of 1 MiB and refuses one a byte longer", async () => {
    await writeFile(seeds, `:root { --cp-brand-h: 29 }${" ".repeat(MiB - 26)}`);
    expect(await run(seeds, out)).toBe(0);
    await writeFile(seeds, " ".repeat(MiB + 1));
    expect(await run(seeds, out)).toBe(2);
    expect(err).toBe(`${seeds} is over 1 MiB\n`);
    noStack();
  });

  it("exits 2 with the file, the line and the declaration of a seed it refuses", async () => {
    await writeFile(out, WRITTEN);
    await writeFile(seeds, ":root {}\n.cp {\n  --cp-brand-h: 29;\n}\n");
    expect(await run(seeds, out)).toBe(2);
    expect(err).toMatch(new RegExp(`^${seeds}:3: --cp-brand-h: 29 is under \\.cp`));
    noStack();
    expect(await readFile(out, "utf8")).toBe(WRITTEN);
    expect(await run("--check", seeds, out)).toBe(2);
  });

  it("exits 2 with the envelope's words and writes nothing for a brand chroma of 0.4", async () => {
    await writeFile(seeds, ":root { --cp-brand-c: 0.4 }");
    expect(await run(seeds, out)).toBe(2);
    const words = envelopeFailures({ ...DEFAULT_SEEDS, brandC: 0.4 });
    expect(err).toBe(
      `${seeds}: the seeds draw colours outside ui's envelope:\n${words.map((w) => `  ${w}\n`).join("")}`,
    );
    noStack();
    expect(await readdir(dir)).toEqual(["seeds.css"]);
  });

  it("exits 2 naming a file it cannot write", async () => {
    const into = join(dir, "missing", "theme-color.gen.json");
    expect(await run(seeds, into)).toBe(2);
    expect(err).toContain(`cannot write ${into}`);
    noStack();
  });

  it("exits 2 naming a file --check cannot read", async () => {
    await mkdir(out);
    expect(await run("--check", seeds, out)).toBe(2);
    expect(err).toContain(`cannot read ${out}`);
    noStack();
  });
});
