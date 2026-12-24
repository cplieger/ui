/**
 * Each theme's header and page colour as sRGB hex, from an app's seeds file,
 * for the browser chrome a page's `theme-color` metas paint. The colours come
 * from contrast.ts, the maths ladders.css is drawn from.
 * @module
 */

import {
  type Colour,
  clamp,
  headerFailures,
  LADDER,
  ladderFailures,
  linearSrgb,
  SHELL,
  SURFACES,
  surfaceFailures,
} from "./contrast.js";

/** The seeds the shell colours depend on, resolved: the brand already
 *  follows the accent where the file says so or is silent. */
export interface Seeds {
  brandH: number;
  brandC: number;
  neutralH: number;
  neutralC: number;
}

/** Each theme's `--cp-shell-bg` and `--cp-surface-page`, as lower-case `#rrggbb`. */
interface ShellColours {
  light: { shell: string; page: string };
  dark: { shell: string; page: string };
}

/** A seeds file the static hex cannot follow; `message` starts with `file:line: `. */
export class SeedError extends Error {
  override readonly name = "SeedError";
  constructor(file: string, line: number, why: string) {
    super(`${file}:${String(line)}: ${why}`);
  }
}

// seeds.css's values; a node test pins the two together.
const ACCENT_H = 255;
const ACCENT_C = 0.13;

/** ui's default seeds, which an empty seeds file resolves to. */
export const DEFAULT_SEEDS: Readonly<Seeds> = {
  brandH: ACCENT_H,
  brandC: ACCENT_C,
  neutralH: 260,
  neutralC: 0.008,
};

const SEEDS = [
  "--cp-brand-h",
  "--cp-brand-c",
  "--cp-accent-h",
  "--cp-accent-c",
  "--cp-neutral-h",
  "--cp-neutral-c",
] as const;
type Seed = (typeof SEEDS)[number];
const isSeed = (name: string): name is Seed => (SEEDS as readonly string[]).includes(name);

const NUMBER = /^-?\d+(\.\d+)?$/;

interface Found {
  value: string;
  line: number;
}

/** Reads the seeds declared directly in the file's top-level `:root` rules.
 *  Throws SeedError for a seed anywhere else, a value other than a plain
 *  number (or, for a brand seed, the accent's `var()`), a negative chroma, a
 *  duplicate, or braces that do not balance. */
export function parseSeeds(css: string, file: string): Seeds {
  const fail = (line: number, why: string): never => {
    throw new SeedError(file, line, why);
  };
  const found = new Map<Seed, Found>();
  const blocks: { prelude: string; line: number }[] = [];

  const declaration = (text: string, line: number): void => {
    const colon = text.indexOf(":");
    const name = (colon === -1 ? text : text.slice(0, colon)).trim();
    if (!isSeed(name)) {
      return;
    }
    const where = blocks.map((b) => b.prelude);
    if (where.length === 0) {
      fail(line, `${text} is outside any rule`);
    }
    if (where.length !== 1 || where[0] !== ":root") {
      fail(
        line,
        `${text} is under ${where.join(" > ")}; a seed counts only in a top-level :root rule`,
      );
    }
    const value = colon === -1 ? "" : text.slice(colon + 1).trim();
    const ref =
      name === "--cp-brand-h"
        ? "var(--cp-accent-h)"
        : name === "--cp-brand-c"
          ? "var(--cp-accent-c)"
          : null;
    if (!NUMBER.test(value) && value !== ref) {
      fail(line, `${name}: ${value} is not a plain number${ref === null ? "" : ` or ${ref}`}`);
    }
    // oklch() clamps a negative chroma to 0, which the hex would not.
    if (name.endsWith("-c") && value.startsWith("-")) {
      fail(line, `${name}: ${value} is negative; a chroma is at least 0`);
    }
    const first = found.get(name);
    if (first !== undefined) {
      fail(line, `${name} is declared again; line ${String(first.line)} declares it first`);
    }
    found.set(name, { value, line });
  };

  // One pass that drops comments and keeps strings and parentheses whole,
  // counting every newline so each error names the line it is on.
  let text = "";
  let start = 0;
  let line = 1;
  let parens = 0;
  const flush = (): void => {
    if (start !== 0) {
      declaration(text.trim(), start);
    }
    text = "";
    start = 0;
  };
  for (let i = 0; i < css.length; i++) {
    const ch = css.charAt(i);
    if (ch === "/" && css.charAt(i + 1) === "*") {
      const end = css.indexOf("*/", i + 2);
      const stop = end === -1 ? css.length : end + 2;
      line += newlines(css.slice(i, stop));
      i = stop - 1;
      text += " ";
      continue;
    }
    if (start === 0 && ch.trim() !== "") {
      start = line;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length && css.charAt(j) !== ch && css.charAt(j) !== "\n") {
        j += css.charAt(j) === "\\" ? 2 : 1;
      }
      const quoted = css.slice(i, Math.min(j + 1, css.length));
      line += newlines(quoted);
      text += quoted;
      i = j;
      continue;
    }
    if (ch === "(") {
      parens++;
    } else if (ch === ")" && parens > 0) {
      parens--;
    } else if (parens === 0 && ch === "{") {
      blocks.push({ prelude: text.trim().replace(/\s+/g, " "), line: start === 0 ? line : start });
      text = "";
      start = 0;
      continue;
    } else if (parens === 0 && ch === "}") {
      flush();
      if (blocks.pop() === undefined) {
        fail(line, "a } closes no block");
      }
      continue;
    } else if (parens === 0 && ch === ";") {
      flush();
      continue;
    }
    if (ch === "\n") {
      line++;
    }
    text += ch;
  }
  flush();
  const open = blocks.at(-1);
  if (open !== undefined) {
    fail(open.line, `${open.prelude} { is unclosed`);
  }

  const number = (name: Seed, fallback: number): number => {
    const f = found.get(name);
    return f === undefined || !NUMBER.test(f.value) ? fallback : Number(f.value);
  };
  const accentH = number("--cp-accent-h", ACCENT_H);
  const accentC = number("--cp-accent-c", ACCENT_C);
  return {
    brandH: number("--cp-brand-h", accentH),
    brandC: number("--cp-brand-c", accentC),
    neutralH: number("--cp-neutral-h", DEFAULT_SEEDS.neutralH),
    neutralC: number("--cp-neutral-c", DEFAULT_SEEDS.neutralC),
  };
}

function newlines(s: string): number {
  return s.split("\n").length - 1;
}

/** What leaves sRGB or under its contrast floor in the header and the neutral
 *  ladder the seeds draw, in contrast.ts's words, each ladder line led by
 *  "neutral"; empty when the seeds are inside the envelope the hex is exact
 *  for. */
export function envelopeFailures(seeds: Seeds): string[] {
  return [
    ...headerFailures(seeds.brandH, seeds.brandC),
    ...ladderFailures("neutral", seeds.neutralH, seeds.neutralC).map((f) => `neutral ${f}`),
    ...surfaceFailures(seeds.neutralH, seeds.neutralC).map((f) => `neutral ${f}`),
  ];
}

/** Each theme's `--cp-shell-bg` and `--cp-surface-page`, as lower-case `#rrggbb`.
 *  Exact only for seeds `envelopeFailures` passes, which the caller checks first. */
export function shellColours(seeds: Seeds): ShellColours {
  const { brandH, brandC, neutralH, neutralC } = seeds;
  const page = (theme: "light" | "dark"): string => {
    const [l, k] = SURFACES[theme].page;
    return hex([l, neutralC * k, neutralH]);
  };
  return {
    light: { shell: hex([LADDER.normal.light[8] ?? 0, brandC, brandH]), page: page("light") },
    dark: {
      shell: hex([SHELL.normal.darkL, brandC * SHELL.normal.darkK, brandH]),
      page: page("dark"),
    },
  };
}

// The sRGB transfer function, then 8 bits a channel; shellColours owns why
// the clamp is exact.
function hex([l, c, h]: Colour): string {
  const channels = linearSrgb(l, c, h).map((v) => {
    const encoded = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.round(clamp(encoded) * 255)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${channels.join("")}`;
}
