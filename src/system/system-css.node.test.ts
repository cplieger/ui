import { readFile, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

import postcss, { type Rule } from "postcss";
import * as prettier from "prettier";
import { beforeAll, describe, expect, it } from "vitest";

import {
  type Colour,
  factor,
  failures,
  inGamut,
  inkIsWhite,
  LADDER,
  isPale,
  lightSolidL,
  linearSrgb,
  luminance,
  type Mode,
  PALE_CHROMA,
  ratio,
  type Shape,
  SOLID_DIP,
  SOLID_DIP_HUE,
  SOLID_DIP_POWER,
  SOLID_HOVER_MIX,
  steps,
  type Theme,
  clamp,
} from "../foundations/colour/contrast.js";

// The chroma every hue may take, in docs/design-colour.md's words.
const ENVELOPE = { accent: 0.09, neutral: 0.015 } as const;

const ROOT = resolve(import.meta.dirname, "../..");
const CSS = join(ROOT, "css", "system.css");
// The colour block lives in its own element file; css/system.css is built
// from every element file in src/system/manifest.txt.
const COLOUR = join(ROOT, "src", "foundations", "colour", "ladders.css");
const MANIFEST = join(ROOT, "src", "system", "manifest.txt");
const HEADER = join(ROOT, "src", "system", "header.css");
const DESIGN = join(ROOT, "docs", "design-colour.md");
const FONTS = join(ROOT, "fonts");
const require = createRequire(import.meta.url);
// Literal specifiers, so knip sees the two devDependencies in use.
const FAMILIES = [
  ["hanken-grotesk", require.resolve("@fontsource-variable/hanken-grotesk/package.json")],
  [
    "atkinson-hyperlegible-mono",
    require.resolve("@fontsource-variable/atkinson-hyperlegible-mono/package.json"),
  ],
] as const;
const SUBSETS = ["latin", "latin-ext"] as const;
const SYNC = process.env["npm_lifecycle_event"] === "system:sync";
const START = "/* colour:start */";
const END = "/* colour:end */";

// [custom-property prefix, hue seed, chroma seed, shape]
const ROOT_FAMILIES: readonly (readonly [string, string, string, Shape])[] = [
  ["cp-neutral", "--cp-neutral-h", "--cp-neutral-c", "neutral"],
  ["cp-accent", "--cp-accent-h", "--cp-accent-c", "accent"],
  ["cp-danger", "--cp-danger-h", "--cp-danger-c", "accent"],
  ["cp-warning", "--cp-warning-h", "--cp-warning-c", "accent"],
  ["cp-success", "--cp-success-h", "--cp-success-c", "accent"],
];
const TONE = ["cp-tone", "--cp-tone-h", "--cp-tone-c", "accent"] as const;

// A percentage as prettier prints it: one decimal at most, no trailing zero.
const pct = (v: number) => `${String(Number((v * 100).toFixed(1)))}%`;

function stepExpr(shape: Shape, i: number, theme: Theme, mode: Mode, h: string, c: string) {
  const dips = i === 8 && shape === "accent" && theme === "light" && mode === "normal";
  const l = dips
    ? `calc(${pct(LADDER[shape][mode][theme][i] ?? 0)} - ${pct(SOLID_DIP)} * pow(max(0, cos((var(${h}) - ${String(SOLID_DIP_HUE)}) * 1deg)), ${String(SOLID_DIP_POWER)}))`
    : pct(LADDER[shape][mode][theme][i] ?? 0);
  const chroma =
    shape === "accent" && isPale(theme, i) ? `min(var(${c}), ${String(PALE_CHROMA)})` : `var(${c})`;
  return `oklch(${l} calc(${chroma} * ${String(factor(shape, theme, mode, i))}) var(${h}))`;
}

function ladder(family: readonly [string, string, string, Shape], mode: Mode): string[] {
  const [p, h, c, shape] = family;
  const out: string[] = [];
  for (let i = 0; i < 12; i++) {
    if (i === 9) {
      // Hover on a solid moves away from its ink, so its contrast rises.
      out.push(
        `--${p}-10: color-mix(in oklab, var(--${p}-fill), contrast-color(contrast-color(var(--${p}-fill))) var(--cp-solid-hover-mix));`,
      );
      continue;
    }
    const light = stepExpr(shape, i, "light", mode, h, c);
    const dark = stepExpr(shape, i, "dark", mode, h, c);
    out.push(`--${p}-${String(i + 1)}: light-dark(${light}, ${dark});`);
  }
  // The ground under words: the light theme's solid in both.
  const fill =
    mode === "normal" && shape === "accent"
      ? stepExpr(shape, 8, "light", mode, h, c)
      : `var(--${p}-9)`;
  out.push(`--${p}-fill: ${fill};`, `--${p}-on: contrast-color(var(--${p}-fill));`);
  return out;
}

const brand = (mode: Mode): string => `--cp-brand-l: ${pct(LADDER.accent[mode].light[8] ?? 0)};`;

// Harmony colours, the accent's split complement tuned after the method of
// pro-color-harmonies (docs/design-colour.md states the rules). A partner
// sits at step 9's lightness before its white-ink dip, with its own ink,
// unless its hue needs more to look clean; it leaves the sickly yellow-greens; and it
// carries more chroma than the accent, so an orange is vivid, not brown,
// under a cap that keeps it in sRGB. The gamut test checks the fitted caps.
const HARMONY = {
  // the lightness the partners and their gamut caps were fitted at: step 9's
  // before the white-ink dip, which the partners do not follow
  l9: { light: 0.56, dark: 0.64 },
  turns: [150, 210],
  chroma: 1.2,
  // lightness floor: base + amp * max(0, cos(h - peak))^power, which only
  // the yellows and ambers rise above step 9
  floor: { base: 0.5, amp: 0.32, peak: 95, power: 4 },
  // the yellow-green band and where its two halves move to
  band: { from: 100, to: 135, split: 117.5, low: 90, high: 142 },
  // the lighter accent sits this far above step 9
  lighter: 0.14,
  // Under prefers-contrast: more, a light partner whose floor passes `split`
  // rises to `high` for black ink and any other sits at the more ladder's
  // step 9; a dark partner sits at the higher of its floor and step 9. So no
  // ink falls under 7:1. `chroma` keeps those lightnesses inside sRGB.
  more: { split: 0.62, high: 0.8, chroma: 0.8 },
  // chroma cap: a - b * max(0, cos(h - centre))^power
  cap: {
    light: { partner: [0.166, 0.066, 200, 3], lighter: [0.154, 0.034, 200, 8] },
    dark: { partner: [0.166, 0.056, 200, 4], lighter: [0.131, 0.02, 265, 8] },
  },
} as const;

type Cap = readonly [number, number, number, number];

const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);

// The accent's hue turned, then moved out of the yellow-greens to the band's edges.
function turned(hue: number, turn: number): number {
  const { band } = HARMONY;
  const h = (((hue + turn) % 360) + 360) % 360;
  if (h > band.from && h < band.split) {
    return band.low;
  }
  return h >= band.split && h < band.to ? band.high : h;
}

/** The harmony colours as OKLCH triples, the reference the CSS computes. */
function harmony(hue: number, chroma: number, theme: Theme, mode: Mode = "normal"): Colour[] {
  const l9 = HARMONY.l9[theme];
  const { floor, more } = HARMONY;
  const moreL9 = LADDER.accent.more[theme][8] ?? 0;
  const capOf = ([a, b, centre, power]: Cap, h: number) =>
    a - b * Math.max(0, cos(h - centre)) ** power;
  const partner = (turn: number): Colour => {
    const h = turned(hue, turn);
    const lift = floor.base + floor.amp * Math.max(0, cos(h - floor.peak)) ** floor.power;
    const c = Math.min(chroma * HARMONY.chroma, capOf(HARMONY.cap[theme].partner, h));
    if (mode === "normal") {
      return [Math.max(l9, lift), c, h];
    }
    if (theme === "dark") {
      return [Math.max(moreL9, lift), c * more.chroma, h];
    }
    return [lift > more.split ? Math.max(lift, more.high) : moreL9, c * more.chroma, h];
  };
  // The lead is the accent's own step 9, white-ink dip included.
  const lead =
    mode === "more"
      ? moreL9
      : theme === "light"
        ? lightSolidL(hue)
        : (LADDER.accent.normal.dark[8] ?? 0);
  return [
    [lead, chroma, hue],
    ...HARMONY.turns.map(partner),
    [l9 + HARMONY.lighter, Math.min(chroma, capOf(HARMONY.cap[theme].lighter, hue)), hue],
  ];
}

const num = (v: number) => String(Number(v.toFixed(4)));

// The models' comparisons as CSS steps: 1 where `x > 0`, and where `x >= 0`, else 0.
const above = (x: string) => `max(0, sign(${x}))`;
const atLeast = (x: string) => `(1 - max(0, sign(-1 * (${x}))))`;

// A partner's hue as CSS: the turn wrapped into 0 to 360, then the band's
// two halves moved to their edges.
function partnerHueCss(turn: number): string {
  const { band } = HARMONY;
  const raw = `mod(calc(var(--cp-accent-h) + ${String(turn)}), 360)`;
  const step = (x: string, closed = false) => (closed ? atLeast(x) : above(x));
  const lowHalf = `${step(`${raw} - ${num(band.from)}`)} * ${step(`${num(band.split)} - ${raw}`)}`;
  const highHalf = `${step(`${raw} - ${num(band.split)}`, true)} * ${step(`${num(band.to)} - ${raw}`)}`;
  return `calc(${raw} + ${lowHalf} * (${num(band.low)} - ${raw}) + ${highHalf} * (${num(band.high)} - ${raw}))`;
}

function capCss([a, b, centre, power]: Cap, h: string): string {
  return `calc(${num(a)} - ${num(b)} * pow(max(0, cos((${h} - ${String(centre)}) * 1deg)), ${String(power)}))`;
}

function partnerCss(theme: Theme, h: string): string {
  const { floor } = HARMONY;
  const l9 = HARMONY.l9[theme];
  const l = `max(${num(l9)}, calc(${num(floor.base)} + ${num(floor.amp)} * pow(max(0, cos((${h} - ${String(floor.peak)}) * 1deg)), ${String(floor.power)})))`;
  const c = `min(calc(var(--cp-accent-c) * ${num(HARMONY.chroma)}), ${capCss(HARMONY.cap[theme].partner, h)})`;
  return `oklch(${l} ${c} ${h})`;
}

// The partner under prefers-contrast: more, as `harmony` computes it.
function partnerMoreCss(theme: Theme, h: string): string {
  const { floor, more } = HARMONY;
  const l9 = LADDER.accent.more[theme][8] ?? 0;
  const lift = `calc(${num(floor.base)} + ${num(floor.amp)} * pow(max(0, cos((${h} - ${String(floor.peak)}) * 1deg)), ${String(floor.power)}))`;
  const l =
    theme === "dark"
      ? `max(${num(l9)}, ${lift})`
      : `calc(${num(l9)} + ${above(`${lift} - ${num(more.split)}`)} * (max(${lift}, ${num(more.high)}) - ${num(l9)}))`;
  const c = `calc(min(calc(var(--cp-accent-c) * ${num(HARMONY.chroma)}), ${capCss(HARMONY.cap[theme].partner, h)}) * ${num(more.chroma)})`;
  return `oklch(${l} ${c} ${h})`;
}

function lighterCss(theme: Theme): string {
  const l9 = HARMONY.l9[theme];
  const c = `min(var(--cp-accent-c), ${capCss(HARMONY.cap[theme].lighter, "var(--cp-accent-h)")})`;
  return `oklch(${pct(l9 + HARMONY.lighter)} ${c} var(--cp-accent-h))`;
}

function harmonyBlock(): string {
  const hueProps = HARMONY.turns.map((_, i) => `--cp-harmony-${String(i + 2)}-h`);
  const registered = hueProps
    .map((p) => `@property ${p} { syntax: "<number>"; inherits: true; initial-value: 0; }`)
    .join("\n\n");
  const decls = [
    ...HARMONY.turns.map((t, i) => `${hueProps[i] ?? ""}: ${partnerHueCss(t)};`),
    `--cp-harmony-1: var(--cp-accent-9);`,
    ...hueProps.map(
      (p, i) =>
        `--cp-harmony-${String(i + 2)}: light-dark(${partnerCss("light", `var(${p})`)}, ${partnerCss("dark", `var(${p})`)});`,
    ),
    `--cp-harmony-4: light-dark(${lighterCss("light")}, ${lighterCss("dark")});`,
    ...[1, 2, 3, 4].map(
      (n) => `--cp-harmony-${String(n)}-on: contrast-color(var(--cp-harmony-${String(n)}));`,
    ),
  ];
  const more = hueProps.map(
    (p, i) =>
      `--cp-harmony-${String(i + 2)}: light-dark(${partnerMoreCss("light", `var(${p})`)}, ${partnerMoreCss("dark", `var(${p})`)});`,
  );
  return `${registered}\n\n:root { ${decls.join(" ")} }\n\n@media (prefers-contrast: more) { :root { ${more.join(" ")} } }`;
}

// Series slots: nine colours turned from the accent as the harmony partners
// are, slots 2 and 3 being harmony 2 and 3's hues. Odd slots are bright and
// even slots deep, a fixed step apart, so neighbours differ in lightness under
// every colour-vision deficiency. A light bright slot sits as light as 3:1 on
// every surface allows at its hue, fitted by two harmonics and kept under it;
// the dark levels hold 3:1 at every hue as they are. Chroma is the accent's
// times k, kept within [min, max], under a gamut cap fitted per level.
const SERIES = {
  turns: [0, 150, 210, 30, 60, 90, 120, 240, 270],
  // light bright: a + r1 * cos(h - p1) + r2 * cos(2 * (h - p2)); deep is step below
  light: { a: 0.615, r1: 0.019, p1: -7, r2: 0.0023, p2: 80, step: 0.18 },
  dark: { bright: 0.8, deep: 0.6 },
  chroma: { k: 1.3, min: 0.13, max: 0.2 },
  // a - b1 * max(0, cos(h - c1))^p1 - b2 * max(0, cos(h - c2))^p2
  cap: {
    light: {
      bright: [0.175, 0.038, 91, 5, 0.073, 199, 3],
      deep: [0.15, 0.034, 91, 7, 0.07, 199, 3],
    },
    dark: {
      bright: [0.169, 0.07, 255, 1, 0.059, 24, 4],
      deep: [0.169, 0.034, 89, 7, 0.06, 199, 3],
    },
  },
} as const;

type Level = "bright" | "deep";
type SeriesCap = readonly [number, number, number, number, number, number, number];

const levelOf = (slot: number): Level => (slot % 2 === 1 ? "bright" : "deep");

function lightnessOf(theme: Theme, level: Level, h: number): number {
  if (theme === "dark") {
    return SERIES.dark[level];
  }
  const { a, r1, p1, r2, p2, step } = SERIES.light;
  const bright = a + r1 * cos(h - p1) + r2 * cos(2 * (h - p2));
  return level === "bright" ? bright : bright - step;
}

/** The series slots as OKLCH triples, slot 1 first, the reference the CSS computes. */
function series(hue: number, chroma: number, theme: Theme): Colour[] {
  return SERIES.turns.map((turn, i) => {
    const level = levelOf(i + 1);
    // Slot 1 keeps the accent's own hue, which is the app's to choose.
    const h = i === 0 ? hue : turned(hue, turn);
    const [a, b1, c1, p1, b2, c2, p2]: SeriesCap = SERIES.cap[theme][level];
    const cap = a - b1 * Math.max(0, cos(h - c1)) ** p1 - b2 * Math.max(0, cos(h - c2)) ** p2;
    const want = Math.min(Math.max(chroma * SERIES.chroma.k, SERIES.chroma.min), SERIES.chroma.max);
    return [lightnessOf(theme, level, h), Math.min(want, cap), h];
  });
}

// An angle offset as CSS: `- 7` or `+ 7`, never `- -7`.
const offset = (deg: number) => (deg < 0 ? `+ ${String(-deg)}` : `- ${String(deg)}`);

function seriesCss(theme: Theme, slot: number): string {
  const level = levelOf(slot);
  const h = `var(--cp-series-${String(slot)}-h)`;
  const [a, b1, c1, p1, b2, c2, p2]: SeriesCap = SERIES.cap[theme][level];
  const trough = (b: number, centre: number, power: number) =>
    `${num(b)} * pow(max(0, cos((${h} - ${String(centre)}) * 1deg)), ${String(power)})`;
  const cap = `calc(${num(a)} - ${trough(b1, c1, p1)} - ${trough(b2, c2, p2)})`;
  const want = `clamp(${num(SERIES.chroma.min)}, calc(var(--cp-accent-c) * ${num(SERIES.chroma.k)}), ${num(SERIES.chroma.max)})`;
  let l: string;
  if (theme === "dark") {
    l = pct(SERIES.dark[level]);
  } else {
    const { a: la, r1, p1: q1, r2, p2: q2, step } = SERIES.light;
    const base = level === "bright" ? la : la - step;
    l = `calc(${num(base)} + ${num(r1)} * cos((${h} ${offset(q1)}) * 1deg) + ${num(r2)} * cos((2 * (${h} ${offset(q2)})) * 1deg))`;
  }
  return `oklch(${l} min(${want}, ${cap}) ${h})`;
}

function seriesBlock(): string {
  const slots = SERIES.turns.map((_, i) => i + 1);
  const registered = slots
    .map(
      (n) =>
        `@property --cp-series-${String(n)}-h { syntax: "<number>"; inherits: true; initial-value: 0; }`,
    )
    .join("\n\n");
  const hue = (n: number, turn: number) => {
    if (n === 1) {
      return "var(--cp-accent-h)";
    }
    const k = HARMONY.turns.indexOf(turn as (typeof HARMONY.turns)[number]);
    return k < 0 ? partnerHueCss(turn) : `var(--cp-harmony-${String(k + 2)}-h)`;
  };
  const decls = SERIES.turns.flatMap((turn, i) => {
    const n = String(i + 1);
    return [
      `--cp-series-${n}-h: ${hue(i + 1, turn)};`,
      `--cp-series-${n}: light-dark(${seriesCss("light", i + 1)}, ${seriesCss("dark", i + 1)});`,
    ];
  });
  // A slot is a tone: its tint and text steps take the slot's hue at the chroma
  // every hue may take, and its solid is the slot itself.
  const tones = slots.map(
    (n) =>
      `[data-series="${String(n)}"] { --cp-tone-h: var(--cp-series-${String(n)}-h); --cp-tone-c: ${num(ENVELOPE.accent)}; --cp-tone-9: var(--cp-series-${String(n)}); }`,
  );
  return `${registered}\n\n:root { ${decls.join(" ")} }\n\n${tones.join("\n")}`;
}

// Sequential and diverging scales: nine ordered steps each, for a fill that
// encodes a value; docs/design-colour.md states the rules. Step 1 is the
// lowest value and the nearest the surface in both themes. Hue follows
// lightness rank (1 the lightest step), turned toward a yellow when light and
// a blue when dark, which hold their colour there. The tests below hold the
// thresholds the rules were fitted to.
const SCALE = {
  // step 1's lightness, then step 9's, in equal steps
  sequential: { light: [0.835, 0.265], dark: [0.435, 0.95] },
  turn: { max: 30, light: HARMONY.floor.peak, dark: 265 },
  // The slots' factor and floor, under a ceiling that keeps dark neighbours 0.05
  // apart under protanopia.
  chroma: { k: SERIES.chroma.k, min: SERIES.chroma.min, max: 0.15 },
  // above knee, chroma tapers linearly to top of itself at ceil: a vivid
  // light cyan reads as white to a protanope
  taper: { knee: 0.75, ceil: 0.94, top: 0.4 },
  // the arms' lightness outward from the middle; dark arms start 16 points
  // out, since a protanope's red darkens onto the grey
  diverging: {
    middle: { light: 0.845, dark: 0.38 },
    arm: { light: [0.735, 0.63, 0.525, 0.42], dark: [0.54, 0.63, 0.72, 0.81] },
  },
  // Gamut cap, Ottosson's cusp triangle
  // (https://bottosson.github.io/posts/gamutclipping/): the cusp's lightness
  // and chroma are five-harmonic Fourier series of the hue, fitted to sRGB's
  // most chromatic colour at every whole degree, coefficients in the order
  // 1, cos h, sin h, cos 2h, sin 2h, and so on. low and high are the largest
  // factors keeping lightness 25% to 97% inside sRGB at every hue.
  cusp: {
    l: [
      0.7427, -0.1278, 0.1233, 0.0365, -0.0114, 0.0153, -0.0628, -0.0126, -0.0047, -0.0171, -0.0001,
    ],
    c: [
      0.2243, 0.0468, -0.0233, -0.0002, -0.0506, 0.0043, 0.0221, -0.0041, 0.0043, 0.0028, -0.0082,
    ],
    low: 0.88,
    high: 0.89,
    power: 1.2,
  },
} as const;

const wrapHue = (h: number) => ((h % 360) + 360) % 360;

// The signed shortest turn from one hue to another; exactly opposite is +180.
function shortTurn(from: number, to: number): number {
  const d = wrapHue(to - from);
  return d > 180 ? d - 360 : d;
}

function rankHue(accent: number, rank: number): number {
  const { max, light, dark } = SCALE.turn;
  const toLight = Math.max(-max, Math.min(max, shortTurn(accent, light)));
  const toDark = Math.max(-max, Math.min(max, shortTurn(accent, dark)));
  return wrapHue(accent + toDark + ((toLight - toDark) * (9 - rank)) / 8);
}

// The diverging scale's other arm. No fixed turn works at every hue (180
// degrees puts a cyan opposite a pink a deuteranope sees as one), so blue
// faces warm accents, orange cool ones, and greens and magentas a mirror.
function oppositeHue(accent: number): number {
  const a = wrapHue(accent);
  if (a >= 355 || a < 120) {
    return 245;
  }
  return a >= 170 && a < 308 ? 55 : 475 - a;
}

function cuspOf(h: number): [number, number] {
  const series = (k: readonly number[]) =>
    k.reduce((sum, v, i) => {
      const n = Math.ceil(i / 2);
      return sum + (i === 0 ? v : v * (i % 2 === 1 ? cos(n * h) : cos(n * h - 90)));
    }, 0);
  return [series(SCALE.cusp.l), series(SCALE.cusp.c)];
}

function scaleColour(l: number, h: number, accentChroma: number): Colour {
  const { k, min, max } = SCALE.chroma;
  const { knee, ceil, top } = SCALE.taper;
  const taper = l <= knee ? 1 : 1 - ((1 - top) * (l - knee)) / (ceil - knee);
  const [lc, cc] = cuspOf(h);
  const { low, high, power } = SCALE.cusp;
  const cap = Math.max(0, Math.min((low * cc * l) / lc, high * cc * ((1 - l) / (1 - lc)) ** power));
  return [l, Math.min(Math.min(Math.max(accentChroma * k, min), max) * taper, cap), h];
}

// A step's lightness as the CSS writes it, so the reference and the CSS agree.
function sequentialL(theme: Theme, i: number): number {
  const [a, b] = SCALE.sequential[theme];
  return Number((a + ((b - a) * i) / 8).toFixed(4));
}

// Light step k has rank k, dark step k rank 10 - k.
const rankOf = (theme: Theme, i: number) => (theme === "light" ? i + 1 : 9 - i);

/** The sequential steps as OKLCH triples, step 1 first, the reference the CSS computes. */
function sequential(hue: number, chroma: number, theme: Theme): Colour[] {
  return Array.from({ length: 9 }, (_, i) =>
    scaleColour(sequentialL(theme, i), rankHue(hue, rankOf(theme, i)), chroma),
  );
}

/** The diverging steps, step 1 the far end of the opposite arm, on a neutral seed. */
function diverging(
  hue: number,
  chroma: number,
  theme: Theme,
  neutralHue: number,
  neutralChroma: number,
  opposite = oppositeHue(hue),
): Colour[] {
  const arm = SCALE.diverging.arm[theme];
  const middle: Colour = [SCALE.diverging.middle[theme], neutralChroma, neutralHue];
  return [
    ...arm.map((l) => scaleColour(l, opposite, chroma)).reverse(),
    middle,
    ...arm.map((l) => scaleColour(l, hue, chroma)),
  ];
}

// A signed term of a sum as CSS: ` + 0.1 * x` or ` - 0.1 * x`.
const term = (k: number, x: string) => ` ${k < 0 ? "-" : "+"} ${num(Math.abs(k))} * ${x}`;

function cuspCss(k: readonly number[], h: string): string {
  const terms = k.slice(1).map((v, i) => {
    const n = Math.floor(i / 2) + 1;
    return term(v, `${i % 2 === 0 ? "cos" : "sin"}(${h} * ${String(n)}deg)`);
  });
  return `calc(${num(k[0] ?? 0)}${terms.join("")})`;
}

// One step's colour as CSS, its hue and cusp read from the registered numbers.
function scaleCss(l: number, h: string, cusp: string): string {
  const { k, min, max } = SCALE.chroma;
  const { knee, ceil, top } = SCALE.taper;
  const { low, high, power } = SCALE.cusp;
  const [lc, cc] = [`var(${cusp}-lc)`, `var(${cusp}-cc)`];
  const want = `clamp(${num(min)}, calc(var(--cp-accent-c) * ${num(k)}), ${num(max)})`;
  const tapered =
    l <= knee ? want : `${want} * (1 - ${num(1 - top)} * ${num(l - knee)} / ${num(ceil - knee)})`;
  const cap = `max(0, min(${num(low)} * ${cc} * ${num(l)} / ${lc}, ${num(high)} * ${cc} * pow(${num(1 - l)} / (1 - ${lc}), ${num(power)})))`;
  return `oklch(${num(l * 100)}% min(calc(${tapered}), ${cap}) ${h})`;
}

// The shortest turn from the accent toward a hue, capped, as CSS. mod() with
// a positive divisor lands in 0 to 360; the step subtracts 360 above 180.
function turnCss(to: number): string {
  const d = `mod(${String(to)} - var(--cp-accent-h), 360)`;
  const max = String(SCALE.turn.max);
  return `clamp(-${max}, ${d} - 360 * ${above(`${d} - 180`)}, ${max})`;
}

// The four pieces of oppositeHue as CSS, each a window of the accent's hue.
function oppositeHueCss(): string {
  const a = "mod(var(--cp-accent-h), 360)";
  const from = (edge: number) => atLeast(`${a} - ${String(edge)}`);
  const below = (edge: number) => above(`${String(edge)} - ${a}`);
  const mirror = `(${from(120)} * ${below(170)} + ${from(308)} * ${below(355)})`;
  return `calc(245 + ${mirror} * (230 - ${a}) - ${from(170)} * ${below(308)} * 190)`;
}

function scaleBlock(): string {
  const ranks = Array.from({ length: 9 }, (_, i) => i + 1);
  const cusps = [
    ...ranks.map((r) => `--cp-scale-${String(r)}`),
    "--cp-scale-accent",
    "--cp-scale-opposite",
  ];
  const props = [
    "--cp-scale-to-light",
    "--cp-scale-to-dark",
    ...ranks.map((r) => `--cp-scale-${String(r)}-h`),
    "--cp-scale-opposite-h",
    ...cusps.flatMap((c) => [`${c}-lc`, `${c}-cc`]),
  ];
  const registered = props
    .map((p) => `@property ${p} { syntax: "<number>"; inherits: true; initial-value: 0; }`)
    .join("\n\n");
  const hueOf = (c: string) => (c === "--cp-scale-accent" ? "var(--cp-accent-h)" : `var(${c}-h)`);
  const decls = [
    `--cp-scale-to-light: ${turnCss(SCALE.turn.light)};`,
    `--cp-scale-to-dark: ${turnCss(SCALE.turn.dark)};`,
    ...ranks.map(
      (r) =>
        `--cp-scale-${String(r)}-h: mod(calc(var(--cp-accent-h) + var(--cp-scale-to-dark) + (var(--cp-scale-to-light) - var(--cp-scale-to-dark)) * ${num((9 - r) / 8)}), 360);`,
    ),
    `--cp-scale-opposite-h: ${oppositeHueCss()};`,
    ...cusps.flatMap((c) => [
      `${c}-lc: ${cuspCss(SCALE.cusp.l, hueOf(c))};`,
      `${c}-cc: ${cuspCss(SCALE.cusp.c, hueOf(c))};`,
    ]),
    ...ranks.map((n) => {
      const step = (theme: Theme) => {
        const cusp = `--cp-scale-${String(rankOf(theme, n - 1))}`;
        return scaleCss(sequentialL(theme, n - 1), `var(${cusp}-h)`, cusp);
      };
      return `--cp-sequential-${String(n)}: light-dark(${step("light")}, ${step("dark")});`;
    }),
    ...ranks.map((n) => {
      const step = (theme: Theme) => {
        if (n === 5) {
          return `oklch(${pct(SCALE.diverging.middle[theme])} var(--cp-neutral-c) var(--cp-neutral-h))`;
        }
        const arm = SCALE.diverging.arm[theme];
        const l = arm[Math.abs(n - 5) - 1] ?? 0;
        return n > 5
          ? scaleCss(l, "var(--cp-accent-h)", "--cp-scale-accent")
          : scaleCss(l, "var(--cp-scale-opposite-h)", "--cp-scale-opposite");
      };
      return `--cp-diverging-${String(n)}: light-dark(${step("light")}, ${step("dark")});`;
    }),
  ];
  return `${registered}\n\n:root { ${decls.join(" ")} }`;
}

function colourBlock(): string {
  const rules = (mode: Mode): string =>
    `:root { ${mode === "normal" ? `--cp-solid-hover-mix: ${String(SOLID_HOVER_MIX * 100)}%;` : ""} ${brand(mode)} ${ROOT_FAMILIES.flatMap((f) => ladder(f, mode)).join(" ")} }
     :root, [data-tone], [data-series] { ${ladder(TONE, mode).join(" ")} }`;
  return `${START}\n/* Written by npm run system:sync from src/system/system-css.node.test.ts. */\n${rules("normal")}\n\n@media (prefers-contrast: more) { ${rules("more")} }\n\n${harmonyBlock()}\n\n${seriesBlock()}\n\n${scaleBlock()}\n${END}`;
}

function markers(current: string): [number, number] {
  const a = current.indexOf(START);
  const b = current.indexOf(END);
  if (a < 0 || b < a) {
    throw new Error(
      `src/foundations/colour/ladders.css: the ${START} and ${END} markers are missing`,
    );
  }
  return [a, b + END.length];
}

// The file with the generated block spliced in and formatted, for the sync.
async function synced(current: string): Promise<string> {
  const [a, b] = markers(current);
  const spliced = current.slice(0, a) + colourBlock() + current.slice(b);
  const options = (await prettier.resolveConfig(COLOUR)) ?? {};
  return prettier.format(spliced, { ...options, filepath: COLOUR });
}

// Whitespace prettier may add or remove, so the check needs no formatter.
const squash = (css: string) =>
  css
    .replace(/\s+/g, " ")
    .replace(/\s*([(),;{}])\s*/g, "$1")
    .trim();

// Linear sRGB to OKLab (Björn Ottosson's matrices), for distances between colours.
function oklab([r = 0, g = 0, b = 0]: readonly number[]): Colour {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const deltaE = (a: Colour, b: Colour) =>
  Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

// Three just-noticeable differences: CSS Color 4 puts one at 0.02 in OKLab
// (https://www.w3.org/TR/css-color-4/#gamut-mapping).
const APART = 0.06;

type Matrix = readonly [number, number, number, number, number, number, number, number, number];
const apply = (m: Matrix, [r = 0, g = 0, b = 0]: readonly number[]): number[] => [
  m[0] * r + m[1] * g + m[2] * b,
  m[3] * r + m[4] * g + m[5] * b,
  m[6] * r + m[7] * g + m[8] * b,
];

// Dichromat vision on linear sRGB, with libDaltonLens's public-domain matrices
// and its choice of model: Viénot 1999 for protanopia and deuteranopia,
// Brettel 1997 for tritanopia, whose two half-planes split at a normal
// (https://github.com/DaltonLens/libDaltonLens/blob/master/libDaltonLens.c).
const TRITAN = {
  normal: [0.03901, -0.02788, -0.01113],
  a: [1.01277, 0.13548, -0.14826, -0.01243, 0.86812, 0.14431, 0.07589, 0.805, 0.11911],
  b: [0.93678, 0.18979, -0.12657, 0.06154, 0.81526, 0.1232, -0.37562, 1.12767, 0.24796],
} as const;
const VISIONS = {
  protanopia: (c: readonly number[]) =>
    apply([0.11238, 0.88762, 0, 0.11238, 0.88762, 0, 0.00401, -0.00401, 1], c),
  deuteranopia: (c: readonly number[]) =>
    apply([0.29275, 0.70725, 0, 0.29275, 0.70725, 0, -0.02234, 0.02234, 1], c),
  tritanopia: (c: readonly number[]) => {
    const [r = 0, g = 0, b = 0] = c;
    const [nr, ng, nb] = TRITAN.normal;
    return apply(r * nr + g * ng + b * nb >= 0 ? TRITAN.a : TRITAN.b, c);
  },
} as const;

// Each surface of a theme: a list, the menu, what stands beside a list, the
// page, what opens, and the sunken one, which is roles.css's own.
function surfaceColours(theme: Theme, hue: number, chroma: number): Colour[] {
  const st = steps("neutral", theme, "normal", hue, chroma, LADDER);
  return theme === "light"
    ? [...st.slice(0, 4), [0.93, chroma * 0.6, hue]]
    : [...st.slice(0, 5), [0.14, chroma * 0.7, hue]];
}

function surfacesOf(theme: Theme, hue: number, chroma: number): number[] {
  return surfaceColours(theme, hue, chroma).map((c) => luminance(linearSrgb(...c)));
}

/**
 * What keeps fonts/ from being the pinned Fontsource release of exactly the
 * two families and subsets, licences included. Under `npm run system:sync`
 * it copies them instead.
 */
async function fontDrift(sync: boolean): Promise<string[]> {
  const problems: string[] = [];
  const want = new Map<string, Buffer>();
  for (const [family, manifest] of FAMILIES) {
    const pkg = dirname(manifest);
    for (const subset of SUBSETS) {
      want.set(
        `${family}-${subset}.woff2`,
        await readFile(join(pkg, "files", `${family}-${subset}-wght-normal.woff2`)),
      );
    }
    want.set(`LICENSE-${family}`, await readFile(join(pkg, "LICENSE")));
  }
  for (const [file, bytes] of want) {
    const have = await readFile(join(FONTS, file)).catch(() => null);
    if (have?.equals(bytes) === true) {
      continue;
    }
    if (sync) {
      await writeFile(join(FONTS, file), bytes);
    } else {
      problems.push(`${file}: ${have === null ? "missing" : "differs from the pinned Fontsource"}`);
    }
  }
  for (const file of await readdir(FONTS)) {
    if (!want.has(file)) {
      problems.push(`${file}: not a file of the pinned families`);
    }
  }
  return problems;
}

// The highest chroma, in steps of 0.005, at which every hue given keeps every
// step in sRGB and every pair over its floor: the lowest of their own limits,
// found without climbing any hue past it.
function limit(shape: Shape, hues: readonly number[]): number {
  let c = 0;
  for (;;) {
    const next = Number((c + 0.005).toFixed(3));
    if (c >= 0.4 || hues.some((h) => failures(shape, h, next).length > 0)) {
      return c;
    }
    c = next;
  }
}

// docs/design-colour.md's envelope table: each row is the lowest limit of every
// whole degree from its hue up to the next row's, so a row holds for all of them.
function envelopeTable(): string {
  const rows = ["| Hues | Accent or tone | Neutral |", "| --- | --- | --- |"];
  for (let hue = 0; hue < 360; hue += 15) {
    const window = Array.from({ length: 15 }, (_, i) => hue + i);
    const low = (shape: Shape) => limit(shape, window).toFixed(3);
    rows.push(`| ${String(hue)} to ${String(hue + 14)} | ${low("accent")} | ${low("neutral")} |`);
  }
  return `<!-- envelope:start -->\n${rows.join("\n")}\n<!-- envelope:end -->`;
}

const SEEDS = join(ROOT, "src", "foundations", "colour", "seeds.css");
const SWATCHES = join(ROOT, "docs", "images", "colour-scales.svg");

async function seed(name: string): Promise<number> {
  const m = new RegExp(`${name}:\\s*([\\d.]+);`).exec(await readFile(SEEDS, "utf8"));
  if (m?.[1] === undefined) {
    throw new Error(`src/foundations/colour/seeds.css sets no ${name}`);
  }
  return Number(m[1]);
}

function hex(c: Colour): string {
  const channel = (v: number) => {
    const x = clamp(v);
    const s = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
    return Math.round(s * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${linearSrgb(...c)
    .map(channel)
    .join("")}`;
}

// docs/design-colour.md's swatches: the default seeds' two scales, each
// theme on its own page surface, as sRGB hex so any image viewer shows them.
async function scalesSvg(): Promise<string> {
  const aH = await seed("--cp-accent-h");
  const aC = await seed("--cp-accent-c");
  const nH = await seed("--cp-neutral-h");
  const nC = await seed("--cp-neutral-c");
  const box = { w: 36, h: 28, gap: 2, pad: 16, label: 88, panel: 136 };
  const width = box.pad * 2 + box.label + 9 * box.w + 8 * box.gap;
  const left = (i: number) => box.pad + box.label + i * (box.w + box.gap);
  const text = (x: number, y: number, fill: string, s: string, anchor = "start") =>
    `<text x="${String(x)}" y="${String(y)}" fill="${fill}" text-anchor="${anchor}">${s}</text>`;
  const panel = (theme: Theme, top: number) => {
    const ladder = steps("neutral", theme, "normal", nH, nC, LADDER);
    const ink = hex(ladder[11] as Colour);
    const row = (y: number, name: string, colours: readonly Colour[]) => [
      text(box.pad, y + 19, ink, name),
      ...colours.map(
        (c, i) =>
          `<rect x="${String(left(i))}" y="${String(y)}" width="${String(box.w)}" height="${String(box.h)}" fill="${hex(c)}"/>`,
      ),
    ];
    return [
      `<rect x="0" y="${String(top)}" width="${String(width)}" height="${String(box.panel)}" fill="${hex(ladder[0] as Colour)}"/>`,
      text(box.pad, top + 29, ink, theme === "light" ? "Light theme" : "Dark theme"),
      ...Array.from({ length: 9 }, (_, i) =>
        text(left(i) + box.w / 2, top + 50, hex(ladder[10] as Colour), String(i + 1), "middle"),
      ),
      ...row(top + 58, "Sequential", sequential(aH, aC, theme)),
      ...row(top + 94, "Diverging", diverging(aH, aC, theme, nH, nC)),
    ];
  };
  const height = box.panel * 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}" role="img" font-family="system-ui, sans-serif" font-size="13">`,
    `<title>The sequential and diverging scales of the default accent, steps 1 to 9, in the light and dark themes</title>`,
    ...panel("light", 0),
    ...panel("dark", box.panel),
    "</svg>",
    "",
  ].join("\n");
}

// The element files src/system/manifest.txt lists, in its order.
async function manifest(): Promise<string[]> {
  return (await readFile(MANIFEST, "utf8"))
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
}

// css/system.css: the header, then every element file in the manifest's order.
async function built(): Promise<string> {
  const parts = await Promise.all(
    (await manifest()).map((f) => readFile(join(ROOT, "src", f), "utf8")),
  );
  return [await readFile(HEADER, "utf8"), ...parts].join("\n");
}

// The cp- class names in a module's source. A cp- word right before "-${"
// is an id prefix, and --cp- and data-cp- are a property and an attribute.
function cpClasses(source: string): string[] {
  return source.match(/(?<![-\w$])cp-[a-z0-9]+(?:-[a-z0-9]+)*(?![-\w$])/g) ?? [];
}

// The default neutral seed and twelve hues at the chroma every neutral may take.
const NEUTRALS: readonly (readonly [number, number])[] = [
  [45, 0.012],
  ...Array.from({ length: 12 }, (_, i) => [i * 30, ENVELOPE.neutral] as const),
];

// OKLab distances and contrasts the scales hold. A heatmap's steps need no
// 3:1 between them: WCAG 1.4.11 exempts gradients that represent a
// measurement (https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
const SCALE_FLOOR = {
  neighbours: 0.05,
  // steps 1, 3, 5, 7 and 9 are the five-class set
  twoApart: 0.1,
  step1: { full: 0.1, simulated: 0.04 },
  arms: APART,
  middle: APART,
  far: 4.5,
} as const;

const SCALE_CHECKS = [
  "gamut",
  "neighbours",
  "twoApart",
  "step1",
  "divNeighbours",
  "arms",
  "middle",
  "rising",
  "far",
] as const;
type ScaleCheck = (typeof SCALE_CHECKS)[number];

const SEEN: readonly (readonly [string, (c: readonly number[]) => readonly number[]])[] = [
  ["full", (c) => c],
  ...Object.entries(VISIONS),
];
const seenAs = (simulate: (c: readonly number[]) => readonly number[], c: Colour) =>
  oklab(simulate(linearSrgb(...c).map(clamp)));

// [scale, step, the step before it]: every step away from the page, then the
// diverging arms outward from the middle.
const OUTWARD: readonly (readonly ["sequential" | "diverging", number, number])[] = [
  ...[2, 3, 4, 5, 6, 7, 8, 9].map((k) => ["sequential", k, k - 1] as const),
  ...[6, 7, 8, 9].map((k) => ["diverging", k, k - 1] as const),
  ...[4, 3, 2, 1].map((k) => ["diverging", k, k + 1] as const),
];

// Every scale check over every accent hue by the degree, five accent chromas,
// both themes and every neutral's surfaces. Only the diverging middle and the
// surfaces depend on the neutral, so each colour is simulated once and the
// neutral loop only measures distances; a check builds its message only when
// it fails, since the loops run millions of checks.
function scaleFailures(): Record<ScaleCheck, string[]> {
  const r = Object.fromEntries(SCALE_CHECKS.map((k) => [k, [] as string[]])) as Record<
    ScaleCheck,
    string[]
  >;
  const miss = (k: ScaleCheck, d: number, floor: number, at: string) => {
    r[k].push(`${at} is ${d.toFixed(3)}, needs ${String(floor)}`);
  };
  const yOf = (c: Colour) => luminance(linearSrgb(...c));
  for (const theme of ["light", "dark"] as const) {
    const neutrals = NEUTRALS.map(([nh, nc]) => {
      const surfaces = surfaceColours(theme, nh, nc);
      const middle: Colour = [SCALE.diverging.middle[theme], nc, nh];
      const name = `neutral ${String(nh)} ${String(nc)}`;
      if (!inGamut(linearSrgb(...middle))) {
        r.gamut.push(`${theme} ${name} diverging 5 is outside sRGB`);
      }
      const seen = SEEN.map(([vision, simulate]) => {
        const looks = {
          surfaces: surfaces.map((c) => seenAs(simulate, c)),
          middle: seenAs(simulate, middle),
        };
        for (const surface of looks.surfaces) {
          const d = deltaE(looks.middle, surface);
          if (d < SCALE_FLOOR.middle) {
            miss("middle", d, SCALE_FLOOR.middle, `${theme} ${name} ${vision} diverging 5`);
          }
        }
        return looks;
      });
      return { name, ys: surfaces.map(yOf), yMiddle: yOf(middle), seen };
    });
    for (let hue = 0; hue < 360; hue++) {
      for (const chroma of [0, 0.02, 0.09, 0.137, 0.2]) {
        const at = `${theme} hue ${String(hue)} chroma ${String(chroma)}`;
        // the arms do not depend on the neutral; step 5 is each neutral's, below
        const sRgb = sequential(hue, chroma, theme).map((c) => linearSrgb(...c));
        const dRgb = diverging(hue, chroma, theme, 0, 0).map((c) => linearSrgb(...c));
        sRgb.forEach((v, i) => {
          if (!inGamut(v)) {
            r.gamut.push(`${at} sequential ${String(i + 1)} is outside sRGB`);
          }
        });
        dRgb.forEach((v, i) => {
          if (i !== 4 && !inGamut(v)) {
            r.gamut.push(`${at} diverging ${String(i + 1)} is outside sRGB`);
          }
        });
        const sClamped = sRgb.map((v) => v.map(clamp));
        const dClamped = dRgb.map((v) => v.map(clamp));
        const ps = SEEN.map(([, simulate]) => sClamped.map((v) => oklab(simulate(v))));
        const qs = SEEN.map(([, simulate]) => dClamped.map((v) => oklab(simulate(v))));
        SEEN.forEach(([vision], v) => {
          const p = ps[v] ?? [];
          for (let i = 0; i + 1 < p.length; i++) {
            const d = deltaE(p[i] as Colour, p[i + 1] as Colour);
            if (d < SCALE_FLOOR.neighbours) {
              miss(
                "neighbours",
                d,
                SCALE_FLOOR.neighbours,
                `${at} ${vision} steps ${String(i + 1)}, ${String(i + 2)}`,
              );
            }
          }
          for (let i = 0; i + 2 < p.length; i++) {
            const d = deltaE(p[i] as Colour, p[i + 2] as Colour);
            if (d < SCALE_FLOOR.twoApart) {
              miss(
                "twoApart",
                d,
                SCALE_FLOOR.twoApart,
                `${at} ${vision} steps ${String(i + 1)}, ${String(i + 3)}`,
              );
            }
          }
          const q = qs[v] ?? [];
          for (let k = 1; k <= 4; k++) {
            const d = deltaE(q[4 - k] as Colour, q[4 + k] as Colour);
            if (d < SCALE_FLOOR.arms) {
              miss(
                "arms",
                d,
                SCALE_FLOOR.arms,
                `${at} ${vision} diverging ${String(5 - k)}, ${String(5 + k)}`,
              );
            }
          }
          for (const i of [0, 1, 2, 5, 6, 7]) {
            const d = deltaE(q[i] as Colour, q[i + 1] as Colour);
            if (d < SCALE_FLOOR.neighbours) {
              miss(
                "divNeighbours",
                d,
                SCALE_FLOOR.neighbours,
                `${at} ${vision} diverging ${String(i + 1)}, ${String(i + 2)}`,
              );
            }
          }
        });
        const ysS = sRgb.map((v) => luminance(v));
        const ysD = dRgb.map((v) => luminance(v));
        const far = [
          [ysS[8] ?? 0, "sequential 9"],
          [ysD[0] ?? 0, "diverging 1"],
          [ysD[8] ?? 0, "diverging 9"],
        ] as const;
        for (const n of neutrals) {
          SEEN.forEach(([vision], v) => {
            const step1 = ps[v]?.[0] as Colour;
            const q = qs[v] ?? [];
            const seen = n.seen[v];
            if (seen === undefined) {
              return;
            }
            const floor = vision === "full" ? SCALE_FLOOR.step1.full : SCALE_FLOOR.step1.simulated;
            for (const surface of seen.surfaces) {
              const d = deltaE(step1, surface);
              if (d < floor) {
                miss("step1", d, floor, `${at} on ${n.name} ${vision} sequential 1`);
              }
            }
            const below = deltaE(q[3] as Colour, seen.middle);
            if (below < SCALE_FLOOR.neighbours) {
              miss(
                "divNeighbours",
                below,
                SCALE_FLOOR.neighbours,
                `${at} on ${n.name} ${vision} diverging 4, 5`,
              );
            }
            const above = deltaE(seen.middle, q[5] as Colour);
            if (above < SCALE_FLOOR.neighbours) {
              miss(
                "divNeighbours",
                above,
                SCALE_FLOOR.neighbours,
                `${at} on ${n.name} ${vision} diverging 5, 6`,
              );
            }
          });
          const page = n.ys[0] ?? 0;
          const cs = ysS.map((y) => ratio(y, page));
          const cd = ysD.map((y, i) => ratio(i === 4 ? n.yMiddle : y, page));
          for (const [scale, step, before] of OUTWARD) {
            const c = scale === "sequential" ? cs : cd;
            if ((c[step - 1] ?? 0) <= (c[before - 1] ?? 0)) {
              r.rising.push(
                `${at} on ${n.name} ${scale} ${String(step)} has less contrast with the page than the step before`,
              );
            }
          }
          for (const y of n.ys) {
            for (const [yc, name] of far) {
              const c = ratio(yc, y);
              if (c < SCALE_FLOOR.far) {
                miss("far", c, SCALE_FLOOR.far, `${at} on ${n.name} ${name}`);
              }
            }
          }
        }
      }
    }
  }
  return r;
}

describe("css/system.css", () => {
  // The two sweeps take most of this file's time; computing them once, before
  // any test's timeout starts, keeps a loaded host from timing a test out.
  let scales: Record<ScaleCheck, string[]>;
  let envelope: string;
  beforeAll(() => {
    scales = scaleFailures();
    envelope = envelopeTable();
  });

  it("carries the colour block the ladder writes", async () => {
    const current = await readFile(COLOUR, "utf8");
    if (SYNC) {
      await writeFile(COLOUR, await synced(current));
    }
    const now = await readFile(COLOUR, "utf8");
    const [a, b] = markers(now);
    expect(squash(now.slice(a, b)), "run npm run system:sync").toBe(squash(colourBlock()));
  });

  // WCAG 3 2.3.2.4: the operating system draws every pointer, at the person's size.
  it("sets cursor only to a keyword, never an image or none", async () => {
    const css = await readFile(CSS, "utf8");
    expect(css.match(/cursor\s*:\s*(?:[^;}]*url\(|none\b)[^;}]*/g) ?? []).toEqual([]);
  });

  it("paints the harmony fill of an avatar and a cover in one rule per colour", async () => {
    const css = await readFile(CSS, "utf8");
    for (const n of ["1", "2", "3", "4"]) {
      const inks = css.match(new RegExp(`[^-]color:\\s*var\\(--cp-harmony-${n}-on\\)`, "g"));
      expect(inks?.length, `--cp-harmony-${n}-on`).toBe(1);
    }
  });

  it("hides a closed popover of controls in one rule, the panel's", async () => {
    const css = await readFile(CSS, "utf8");
    expect(css.match(/\.cp-popover[^{},]*:not\(:popover-open\)\s*\{/g)).toEqual([
      '.cp-popover[data-variant="panel"]:not(:popover-open) {',
    ]);
  });

  it("hides every visually hidden word in one box, written once for each tier", async () => {
    const root = postcss.parse(await readFile(CSS, "utf8"));
    const boxes: { at: string; selectors: string[]; decls: string[] }[] = [];
    root.walkRules((rule) => {
      if (
        !rule.some((n) => n.type === "decl" && n.prop === "clip-path" && n.value === "inset(50%)")
      ) {
        return;
      }
      const media =
        rule.parent?.type === "atrule" ? (rule.parent as { params: string }).params : "";
      const decls = rule.nodes.flatMap((n) => (n.type === "decl" ? [`${n.prop}: ${n.value}`] : []));
      boxes.push({ at: media, selectors: rule.selectors, decls: decls.sort() });
    });
    expect(boxes.map(({ at, selectors }) => [at, selectors])).toEqual([
      ["", [".cp-visually-hidden"]],
      ["(width < 60rem)", [".cp-nav-label"]],
      [
        "(width < 40rem)",
        [
          ".cp-hidden-narrow",
          '.cp-header-status > :not([data-part="detail"])',
          '.cp-header-status[data-link="lost"] > [data-part="detail"]',
        ],
      ],
    ]);
    for (const box of boxes) {
      expect(box.decls).toEqual(boxes[0]?.decls);
    }
  });

  // A cover's glyph fills a share of its box, so only covers size theirs by hand.
  it("sizes every glyph the stylesheet draws or sizes by an icon tier", async () => {
    const tier = /^(?:1em|var\(--cp-icon-(?:sm|ui|lg|hero)\))$/;
    const capped = /^min\((1em|var\(--cp-icon-(?:sm|ui|lg|hero)\)), var\(--cp-mark-max, \1\)\)$/;
    const named =
      /^var\(--cp-(?:state-glyph-size|disclosure-chevron|info-size|icon-size, var\(--cp-icon-ui\))\)$/;
    const sizes = new Set(["--cp-state-glyph-size", "--cp-disclosure-chevron", "--cp-info-size"]);
    const root = postcss.parse(await readFile(CSS, "utf8"));
    const off: string[] = [];
    root.walkRules((rule) => {
      if (rule.selector.includes(".cp-cover")) {
        return;
      }
      const glyph = rule.some(
        (n) =>
          n.type === "decl" && /^mask(?:-image)?$/.test(n.prop) && n.value.includes("icons/svg/"),
      );
      rule.walkDecls((d) => {
        const box = glyph && (d.prop === "inline-size" || d.prop === "block-size");
        if (!box && d.prop !== "--cp-icon-size" && !sizes.has(d.prop)) {
          return;
        }
        if (!tier.test(d.value) && !capped.test(d.value) && !named.test(d.value)) {
          off.push(`${rule.selector} { ${d.prop}: ${d.value} }`);
        }
      });
    });
    expect(off).toEqual([]);
  });

  it("draws every bar that measures at the bar height and corner, on the one bar track", async () => {
    const root = postcss.parse(await readFile(CSS, "utf8"));
    const decls = new Map<string, string>();
    root.walkRules((rule) => {
      if (rule.parent?.type === "root") {
        rule.walkDecls((d) => {
          decls.set(`${rule.selector} { ${d.prop}`, d.value);
        });
      }
    });
    const read = (selector: string, prop: string) => decls.get(`${selector} { ${prop}`);
    const H = "var(--cp-bar-h)";
    const R = "var(--cp-radius-bar)";
    expect(read(":root", "--cp-bar-h")).toBe("0.5rem");
    expect(read(":root", "--cp-radius-bar")).toBe("3px");
    for (const [selector, prop, value] of [
      [".cp-meter meter", "block-size", H],
      [".cp-meter meter", "border-radius", R],
      [".cp-meter meter", "background", "var(--cp-fill)"],
      ['.cp-table [data-bar] > [data-part="bar"]', "block-size", H],
      ['.cp-table [data-bar] > [data-part="bar"] > span', "border-radius", R],
      [".cp-progress > progress", "block-size", H],
      [":where(.cp) :where(progress)", "block-size", H],
      [":where(.cp) :where(progress)", "border-radius", R],
      [":where(.cp) :where(progress)", "background", "var(--cp-fill)"],
      [":where(.cp) :where(progress)::-webkit-progress-bar", "background", "none"],
      [".cp-track > li", "--cp-track-todo", "var(--cp-fill)"],
      [".cp-track > li::before", "block-size", H],
      [".cp-track > li::before", "border-radius", R],
      [".cp-track > li > progress", "block-size", H],
      [".cp-track > li > progress", "border-radius", R],
      [".cp-share-bar", "border-radius", R],
      [".cp-share-bar:empty", "background", "var(--cp-fill)"],
      ['.cp-list-row[data-skeleton] > .cp-skeleton[data-part="under"]', "block-size", H],
    ] as const) {
      expect(read(selector, prop), `${selector} { ${prop} }`).toBe(value);
    }
    // A value inside a track is square, the track clipping it.
    for (const pseudo of ["::-webkit-progress-value", "::-moz-progress-bar"]) {
      expect(read(`:where(.cp) :where(progress)${pseudo}`, "border-radius")).toBeUndefined();
    }
    expect(decls.has(".cp-track > li { --cp-track-way")).toBe(false);
  });

  it("outlines every in-flow surface in panel.css's one rule, with no fill of its own", async () => {
    const css = await readFile(CSS, "utf8");
    const SURFACES = [
      ".cp-panel",
      ".cp-figure",
      ".cp-accordion",
      ".cp-list-detail > .cp-detail",
      ".cp-table-scroll",
      ".cp-list-scroll",
      ".cp-list",
    ];
    const drawn: string[][] = [];
    const own: string[] = [];
    postcss.parse(css).walkRules((rule) => {
      if (rule.parent?.type !== "root") {
        return;
      }
      const props = rule.nodes.flatMap((n) => (n.type === "decl" ? [n.prop] : []));
      if (props.includes("border") && props.includes("border-radius")) {
        if (rule.selectors.some((s) => SURFACES.includes(s))) {
          drawn.push(rule.selectors);
        }
      }
      for (const s of rule.selectors.filter((x) => SURFACES.includes(x))) {
        // A figure paints the surface it stands on, which also clears the fill
        // a browser gives a button.
        rule.walkDecls(/^(?:border(?:-radius)?|background)$/, (d) => {
          if (d.parent === rule && d.value !== "var(--cp-surface)") {
            own.push(`${s} { ${d.prop} }`);
          }
        });
      }
    });
    expect(drawn).toEqual([SURFACES]);
    // The one rule's own two declarations, and nothing else on a bare surface.
    expect(own.sort()).toEqual(
      SURFACES.flatMap((s) => [`${s} { border }`, `${s} { border-radius }`]).sort(),
    );
    expect(css).not.toContain("--cp-chart-surface");
    expect(css.match(/@property --cp-surface \{/g)).toHaveLength(1);
  });

  it("presses every control in one scale rule and draws one wash from the control's own ink", async () => {
    const css = await readFile(CSS, "utf8");
    const scales: string[] = [];
    postcss.parse(css).walkDecls("transform", (d) => {
      if (d.value === "scale(var(--cp-press-scale))") {
        scales.push((d.parent as Rule).selector);
      }
    });
    // A group scales as one, its parts not at all.
    expect(scales.filter((s) => !s.includes(".cp-group"))).toHaveLength(1);
    expect(css.match(/--cp-wash-(?:hover|active):[^;]*/g)).toEqual([
      "--cp-wash-hover: color-mix(in oklch, currentcolor 10%, transparent)",
      "--cp-wash-active: color-mix(in oklch, currentcolor 16%, transparent)",
    ]);
    expect(css).not.toContain("--cp-fill-active");
  });

  it("is built from the element files the manifest lists, in its order", async () => {
    if (SYNC) {
      await writeFile(CSS, await built());
    }
    expect(
      await readFile(CSS, "utf8"),
      "css/system.css is built: edit the element files src/system/manifest.txt lists, then run npm run system:sync",
    ).toBe(await built());
  });

  it("lists every element file once, and no file the tree lacks", async () => {
    const listed = await manifest();
    const onDisk: string[] = [];
    const walk = async (dir: string, rel: string): Promise<void> => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          await walk(join(dir, e.name), r);
        } else if (e.name.endsWith(".css") && r !== "system/header.css") {
          onDisk.push(r);
        }
      }
    };
    await walk(join(ROOT, "src"), "");
    expect(new Set(listed).size, "a file listed twice").toBe(listed.length);
    expect(listed.toSorted()).toEqual(onDisk.toSorted());
  });

  // The one cp- name in each of these files that is no class: a storage key,
  // the toast's click message type, or the command's name.
  const NOT_CLASSES = new Map([
    ["src/core/theme/theme.ts", "cp-theme"],
    ["src/core/worker/protocol.ts", "cp-toast-click"],
    ["src/feedback/notifications-next-click/notifications-next-click.ts", "cp-notifications-asked"],
    ["src/feedback/toast/grant.ts", "cp-notifications-wanted"],
    ["src/foundations/colour/shell-colours.cli.ts", "cp-shell-colours"],
    ["src/screens/backups/alone.ts", "cp-backups-alone"],
    ["src/screens/backups/page.ts", "cp-backups-seen"],
    ["src/screens/backups/state.ts", "cp-backups-wish"],
    ["src/screens/setup/bring.ts", "cp-setup-wish"],
    ["src/screens/setup/chosen.ts", "cp-setup-settings"],
  ]);

  // An app may allow only the classes this stylesheet draws, so a module that
  // writes or looks up any other cp- class breaks that app. A hook a script
  // finds an element by is a data-cp-* attribute.
  it("draws every cp- class a module's source names", async () => {
    const drawn = new Set(
      (await readFile(CSS, "utf8")).match(/(?<=\.)cp-[a-z0-9]+(?:-[a-z0-9]+)*/g),
    );
    const missing: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== "test-helpers") {
            await walk(path);
          }
        } else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")) {
          for (const name of cpClasses(await readFile(path, "utf8"))) {
            if (!drawn.has(name) && NOT_CLASSES.get(path.slice(ROOT.length + 1)) !== name) {
              missing.push(`${path.slice(ROOT.length + 1)}: ${name}`);
            }
          }
        }
      }
    };
    await walk(join(ROOT, "src"));
    expect(
      missing,
      "draw the class in its element's CSS, or make the hook a data-cp-* attribute",
    ).toEqual([]);
  });

  it("swaps a button's drawing marked on in active.css alone", async () => {
    const owners: string[] = [];
    for (const f of await manifest()) {
      if (f === "buttons/button/active.css") {
        continue;
      }
      postcss.parse(await readFile(join(ROOT, "src", f), "utf8")).walkDecls("display", (d) => {
        if (d.parent?.type === "rule" && (d.parent as Rule).selector.includes('"on"]')) {
          owners.push(`${f}: ${(d.parent as Rule).selector}`);
        }
      });
    }
    expect(owners, "a button that turns on shows its drawing by the rule in active.css").toEqual(
      [],
    );
  });

  it("counts a written or looked-up cp- class, and no id prefix, property or attribute", () => {
    expect(cpClasses('d.className = "cp-dialog cp-detail-dialog"; q(".cp-live-regions");')).toEqual(
      ["cp-dialog", "cp-detail-dialog", "cp-live-regions"],
    );
    expect(
      cpClasses('t.id = `cp-ask-${n}`; s.setProperty("--cp-at", v); a["data-cp-state"];'),
    ).toEqual([]);
  });

  it("documents the envelope the ladder gives", async () => {
    const table = envelope;
    const block = /<!-- envelope:start -->[\s\S]*<!-- envelope:end -->/;
    if (SYNC) {
      await writeFile(DESIGN, (await readFile(DESIGN, "utf8")).replace(block, table));
    }
    expect(block.exec(await readFile(DESIGN, "utf8"))?.[0], "run npm run system:sync").toBe(table);
  });

  it("draws the default seeds' scales for docs/design-colour.md", async () => {
    const svg = await scalesSvg();
    if (SYNC) {
      await writeFile(SWATCHES, svg);
    }
    expect(await readFile(SWATCHES, "utf8"), "run npm run system:sync").toBe(svg);
  });

  it("keeps every hue in gamut and every pair over its floor at the chroma every hue may take", () => {
    const report: string[] = [];
    for (let hue = 0; hue < 360; hue += 5) {
      for (const shape of ["accent", "neutral"] as const) {
        for (const f of failures(shape, hue, ENVELOPE[shape])) {
          report.push(`${shape} hue ${String(hue)}: ${f}`);
        }
      }
    }
    expect(report).toEqual([]);
  });

  it("inks every light solid white, at every hue and at chromas up to 0.15", () => {
    const black: string[] = [];
    for (let hue = 0; hue < 360; hue++) {
      for (const chroma of [0, 0.015, 0.03, 0.06, 0.09, 0.12, 0.15]) {
        const solid = steps("accent", "light", "normal", hue, chroma, LADDER)[8] as Colour;
        if (!inkIsWhite(solid)) {
          black.push(`${String(hue)} at ${String(chroma)}`);
        }
      }
    }
    expect(black).toEqual([]);
  });

  it("passes with its own default seeds", () => {
    expect(failures("neutral", 45, 0.012)).toEqual([]);
    for (const [h, c] of [
      [255, 0.17],
      [25, 0.17],
      [70, 0.12],
      [158, 0.12],
    ] as const) {
      expect(failures("accent", h, c)).toEqual([]);
    }
  });

  it("finds a hue whose chroma leaves sRGB and a pair that falls under its floor", () => {
    expect(failures("accent", 195, 0.2).some((f) => f.includes("outside sRGB"))).toBe(true);
    const faint = structuredClone(LADDER) as Record<Shape, Record<Mode, Record<Theme, number[]>>>;
    // An achromatic oklch colour's luminance is L cubed: (1 + 0.05) / (0.7³ + 0.05).
    faint.neutral.normal.light[10] = 0.7;
    expect(failures("neutral", 0, 0, faint)).toContain(
      "light normal 11 on 1 is 2.67:1, needs 4.5:1",
    );
  });

  it("keeps every harmony colour inside sRGB, its ink over 4.5:1, or 7:1 with more contrast, and its hue out of the yellow-greens", () => {
    const report: string[] = [];
    for (let hue = 0; hue < 360; hue++) {
      for (const chroma of [0.02, 0.09, 0.137, 0.2]) {
        for (const [theme, mode] of [
          ["light", "normal"],
          ["dark", "normal"],
          ["light", "more"],
          ["dark", "more"],
        ] as const) {
          const floor = mode === "more" ? 7 : 4.5;
          harmony(hue, chroma, theme, mode).forEach((colour, i) => {
            const at = `${theme} ${mode} hue ${String(hue)} chroma ${String(chroma)} harmony ${String(i + 1)}`;
            // 1 is the accent's step 9, which the ladder checks at its own seeds.
            if (i > 0 && !inGamut(linearSrgb(...colour))) {
              report.push(`${at} is outside sRGB`);
            }
            const y = luminance(linearSrgb(...colour));
            if (i > 0 && Math.max(ratio(1, y), ratio(0, y)) < floor) {
              report.push(`${at} has no ink at ${String(floor)}:1`);
            }
            // 4 is the accent's own hue, which is the app's to choose.
            if (
              (i === 1 || i === 2) &&
              colour[2] > HARMONY.band.from &&
              colour[2] < HARMONY.band.to
            ) {
              report.push(`${at} sits in the yellow-greens at hue ${colour[2].toFixed(1)}`);
            }
          });
        }
      }
    }
    expect(report).toEqual([]);
  });

  it("keeps every series slot inside sRGB and at 3:1 on every surface of its theme", () => {
    const report: string[] = [];
    for (const theme of ["light", "dark"] as const) {
      const surfaces = NEUTRALS.flatMap(([h, c]) => surfacesOf(theme, h, c));
      for (let hue = 0; hue < 360; hue++) {
        for (const chroma of [0, 0.02, 0.09, 0.137, 0.2]) {
          series(hue, chroma, theme).forEach((colour, i) => {
            const at = `${theme} hue ${String(hue)} chroma ${String(chroma)} slot ${String(i + 1)}`;
            const rgb = linearSrgb(...colour);
            if (!inGamut(rgb)) {
              report.push(`${at} is outside sRGB`);
            }
            const worst = Math.min(...surfaces.map((s) => ratio(luminance(rgb), s)));
            if (worst < 3) {
              report.push(`${at} is ${worst.toFixed(2)}:1 on a surface`);
            }
          });
        }
      }
    }
    expect(report).toEqual([]);
  });

  it("keeps the series overflow colour, the muted ink, at 3:1 on every surface of its theme", async () => {
    const roles = await readFile(join(ROOT, "src", "foundations", "colour", "roles.css"), "utf8");
    expect(roles).toContain("--cp-series-overflow: var(--cp-ink-muted);");
    expect(roles).toContain("--cp-ink-muted: var(--cp-neutral-11);");
    const report: string[] = [];
    for (const theme of ["light", "dark"] as const) {
      for (const [h, c] of NEUTRALS) {
        const muted = steps("neutral", theme, "normal", h, c, LADDER)[10] as Colour;
        const y = luminance(linearSrgb(...muted));
        const worst = Math.min(...surfacesOf(theme, h, c).map((s) => ratio(y, s)));
        if (worst < 3) {
          report.push(`${theme} neutral ${String(h)} ${String(c)} is ${worst.toFixed(2)}:1`);
        }
      }
    }
    expect(report).toEqual([]);
  });

  it("keeps neighbouring series slots apart under protanopia, deuteranopia and tritanopia", () => {
    const report: string[] = [];
    for (const theme of ["light", "dark"] as const) {
      for (let hue = 0; hue < 360; hue++) {
        for (const chroma of [0, 0.09, 0.137, 0.2]) {
          const rgb = series(hue, chroma, theme).map((c) => linearSrgb(...c).map(clamp));
          for (const [vision, simulate] of Object.entries(VISIONS)) {
            const seen = rgb.map((c) => oklab(simulate(c)));
            seen.forEach((c, i) => {
              const next = seen[i + 1];
              const d = next === undefined ? Infinity : deltaE(c, next);
              if (d < APART) {
                report.push(
                  `${theme} hue ${String(hue)} chroma ${String(chroma)} ${vision}: slots ${String(i + 1)} and ${String(i + 2)} are ${d.toFixed(3)} apart`,
                );
              }
            });
          }
        }
      }
    }
    expect(report).toEqual([]);
  });

  it("keeps any two series slots apart in full colour vision", () => {
    const report: string[] = [];
    for (const theme of ["light", "dark"] as const) {
      for (let hue = 0; hue < 360; hue++) {
        for (const chroma of [0, 0.09, 0.137, 0.2]) {
          const seen = series(hue, chroma, theme).map((c) => oklab(linearSrgb(...c).map(clamp)));
          seen.forEach((a, i) => {
            seen.slice(i + 1).forEach((b, j) => {
              if (deltaE(a, b) < APART) {
                report.push(
                  `${theme} hue ${String(hue)} chroma ${String(chroma)}: slots ${String(i + 1)} and ${String(i + j + 2)}`,
                );
              }
            });
          });
        }
      }
    }
    expect(report).toEqual([]);
  });

  it("finds the pair each simulated vision confuses and full colour vision tells apart", () => {
    const confused: Record<keyof typeof VISIONS, readonly [Colour, Colour]> = {
      protanopia: [
        [0.6, 0.1, 10],
        [0.5, 0.1, 190],
      ],
      deuteranopia: [
        [0.6, 0.15, 30],
        [0.6, 0.15, 142],
      ],
      tritanopia: [
        [0.5, 0.1, 80],
        [0.5, 0.1, 340],
      ],
    };
    for (const [vision, [a, b]] of Object.entries(confused)) {
      const [x, y] = [a, b].map((c) => linearSrgb(...c).map(clamp));
      const simulate = VISIONS[vision as keyof typeof VISIONS];
      expect(deltaE(oklab(x ?? []), oklab(y ?? [])), vision).toBeGreaterThan(2 * APART);
      expect(deltaE(oklab(simulate(x ?? [])), oklab(simulate(y ?? []))), vision).toBeLessThan(
        APART,
      );
    }
  });

  it("keeps an orange partner at the accent's lightness but vivid, and lifts a yellow one", () => {
    const [lead, orange, yellow] = harmony(255, 0.137, "light");
    // At 56% and the accent's own chroma, hue 45 reads brown.
    expect(orange?.[0]).toBe(HARMONY.l9.light);
    expect(lead?.[0]).toBeCloseTo(0.548 - 0.024 * Math.cos((66 * Math.PI) / 180) ** 4, 5);
    expect(orange?.[1]).toBeCloseTo(0.137 * HARMONY.chroma, 5);
    expect(yellow?.[2]).toBe(HARMONY.band.low);
    const { base, amp, peak, power } = HARMONY.floor;
    expect(yellow?.[0]).toBeCloseTo(base + amp * cos(HARMONY.band.low - peak) ** power, 5);
    expect(yellow?.[0]).toBeGreaterThan(0.8);
  });

  const scaleTests: readonly (readonly [ScaleCheck, string])[] = [
    ["gamut", "keeps every sequential and diverging step inside sRGB"],
    ["neighbours", "keeps neighbouring sequential steps 0.05 apart in every vision"],
    ["twoApart", "keeps sequential steps two apart 0.10 apart in every vision"],
    ["step1", "keeps sequential step 1 off every surface, 0.10 in full colour and 0.04 simulated"],
    ["divNeighbours", "keeps neighbouring diverging steps 0.05 apart in every vision"],
    ["arms", "keeps the two diverging arms apart at each distance from the middle in every vision"],
    ["middle", "keeps the diverging middle off every surface in every vision"],
    ["rising", "raises contrast with the page at every step away from it"],
    ["far", "holds each scale's far steps at 4.5:1 on every surface"],
  ];
  for (const [check, name] of scaleTests) {
    it(name, () => {
      expect(scales[check].slice(0, 20)).toEqual([]);
    });
  }

  it("turns the default blue from a sky blue to a deep blue, and a red from amber to crimson", () => {
    expect([1, 5, 9].map((r) => rankHue(255, r))).toEqual([225, 245, 265]);
    expect([1, 9].map((r) => rankHue(27, r))).toEqual([57, 357]);
    // the dark theme's step 1 is its darkest, so it takes the darkest rank's hue
    expect(sequential(255, 0.137, "dark")[0]?.[2]).toBe(265);
    expect(sequential(255, 0.137, "light")[0]?.[2]).toBe(225);
  });

  it("faces each accent with its piece's opposite hue on both sides of every edge", () => {
    const edges = [119, 120, 169, 170, 307, 308, 354, 355].map(oppositeHue);
    expect(edges).toEqual([245, 355, 306, 55, 55, 167, 121, 245]);
  });

  it("finds the cyan and pink a deuteranope confuses, which a fixed 180-degree turn would pair", () => {
    const arms = (opposite: number) => {
      const q = diverging(176, 0.137, "light", 260, 0.008, opposite).map((c) =>
        seenAs(VISIONS.deuteranopia, c),
      );
      return Math.min(...[1, 2, 3, 4].map((k) => deltaE(q[4 - k] as Colour, q[4 + k] as Colour)));
    };
    expect(arms(356)).toBeLessThan(SCALE_FLOOR.arms);
    expect(arms(oppositeHue(176))).toBeGreaterThanOrEqual(SCALE_FLOOR.arms);
  });

  it("ships fonts byte-identical to the pinned Fontsource release", async () => {
    expect(await fontDrift(SYNC)).toEqual([]);
  });

  it("ships the stylesheet and its fonts on npm and JSR", async () => {
    const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as {
      files: string[];
      exports: Record<string, string>;
    };
    expect(pkg.exports["./css/system"]).toBe("./css/system.css");
    expect(pkg.exports["./fonts/*"]).toBe("./fonts/*");
    expect(pkg.files).toContain("fonts/");
    const jsr = JSON.parse(await readFile(join(ROOT, "jsr.json"), "utf8")) as {
      publish: { include: string[] };
    };
    expect(jsr.publish.include).toEqual(
      expect.arrayContaining(["fonts/*.woff2", "fonts/LICENSE-*"]),
    );
    const css = await readFile(CSS, "utf8");
    for (const [, file] of css.matchAll(/url\("\.\.\/fonts\/([^"]+)"\)/g)) {
      await expect(readFile(join(ROOT, "fonts", file ?? ""))).resolves.toBeInstanceOf(Buffer);
    }
    expect(await readFile(join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8")).toContain(
      "fonts/LICENSE-hanken-grotesk",
    );
  });
});
