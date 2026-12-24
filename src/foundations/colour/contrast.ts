/**
 * The colour system's lightness and chroma ladders and the contrast checks
 * every seed must pass. The system tests write ladders.css from them.
 * @module
 */

export type Theme = "light" | "dark";
export type Colour = [number, number, number];
export type Mode = "normal" | "more";
export type Shape = "neutral" | "accent";

// Lightness per step. Steps: 1 and 2 a tone's faintest tints, 3 its tint,
// 4 and 5 a grey fill, 6 its hover and the hairline, 7 border, 8 strong
// border and focus, 9 solid, 10 solid hover (derived from 9, so its value here
// is unused), 11 secondary text, 12 primary text. "more" serves
// prefers-contrast: more.
export const LADDER: Record<"normal" | "more", Record<"light" | "dark", readonly number[]>> = {
  normal: {
    light: [0.993, 0.975, 0.955, 0.932, 0.908, 0.88, 0.82, 0.6, 0.548, 0.515, 0.475, 0.25],
    dark: [0.185, 0.215, 0.25, 0.282, 0.315, 0.35, 0.42, 0.56, 0.64, 0.69, 0.79, 0.945],
  },
  more: {
    light: [0.993, 0.975, 0.955, 0.932, 0.908, 0.86, 0.7, 0.5, 0.43, 0.39, 0.38, 0.18],
    dark: [0.185, 0.215, 0.25, 0.282, 0.315, 0.42, 0.56, 0.7, 0.72, 0.76, 0.88, 0.965],
  },
};

export type Surface = "page" | "raised" | "sunken" | "overlay";

/** What a page is built of, as lightness and a factor of the neutral's
 *  chroma: the page, a surface that stands on it (a list, a panel, a field),
 *  a hollow in one (code), and what floats over all (a dialog). roles.css
 *  holds the same numbers. */
export const SURFACES: Record<Theme, Record<Surface, readonly [number, number]>> = {
  light: { page: [0.95, 0.8], raised: [0.998, 0.2], sunken: [0.93, 1], overlay: [0.998, 0.2] },
  dark: { page: [0.15, 1], raised: [0.225, 1], sunken: [0.115, 0.8], overlay: [0.27, 1] },
};

/** The step of a grey fill, such as a plain button's or a badge's. */
const FILL = 5;

// [what stands, what lies behind it, the least contrast]. White has nothing
// lighter to float on it, so in the light theme an overlay is told apart by
// its shadow and the backdrop; in the dark, a hollow on the page by its line.
const STANDS: readonly (readonly [Surface | "fill", Surface, number, Theme?])[] = [
  ["raised", "page", 1.14],
  ["sunken", "raised", 1.18],
  ["sunken", "page", 1.05, "light"],
  ["overlay", "raised", 1.13, "dark"],
  ["fill", "page", 1.1],
  ["fill", "raised", 1.25],
  ["fill", "overlay", 1.1],
];

// Chroma per step, as a factor of the family's seed chroma. Near-white and
// near-black hold little chroma inside sRGB, so the ends taper.
const CHROMA: Record<Shape, Record<Theme, readonly number[]>> = {
  neutral: {
    light: [0.35, 0.55, 0.75, 0.9, 1, 1, 1, 1, 1, 1, 1, 1],
    dark: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.6, 0.3],
  },
  accent: {
    light: [0.04, 0.08, 0.13, 0.18, 0.24, 0.3, 0.4, 0.7, 1, 1, 0.85, 0.35],
    dark: [0.1, 0.13, 0.17, 0.21, 0.26, 0.32, 0.42, 0.65, 1, 1, 0.55, 0.18],
  },
};

const MORE_TEXT_CHROMA = 0.4;

// A light solid takes white ink at any hue and chroma up to 0.15: 54.8% is
// where white overtakes black on a grey, and greens and teals, which are the
// brightest at a given lightness, dip by up to SOLID_DIP more, centred on
// SOLID_DIP_HUE. Fitted to contrast-color() over every hue.
export const SOLID_DIP = 0.024;
export const SOLID_DIP_HUE = 189;
export const SOLID_DIP_POWER = 4;

export function lightSolidL(hue: number): number {
  const w = Math.max(0, Math.cos(((hue - SOLID_DIP_HUE) * Math.PI) / 180)) ** SOLID_DIP_POWER;
  return (LADDER.normal.light[8] ?? 0) - SOLID_DIP * w;
}
export const SOLID_HOVER_MIX = 0.12;

// The header: the brand at step 9's light lightness in the light theme; in
// the dark theme a deep tone of the brand under a near-white tint of it.
// L is lightness, K a factor of the brand seed's chroma.
export const SHELL: Record<Mode, { darkL: number; darkK: number; inkL: number; inkK: number }> = {
  normal: { darkL: 0.34, darkK: 0.7, inkL: 0.96, inkK: 0.15 },
  more: { darkL: 0.3, darkK: 0.7, inkL: 0.985, inkK: 0.06 },
};

export function factor(shape: Shape, theme: Theme, mode: Mode, i: number): number {
  const k = CHROMA[shape][theme][i] ?? 0;
  return Number((mode === "more" && i >= 10 ? k * MORE_TEXT_CHROMA : k).toFixed(4));
}

// steps() runs tens of thousands of times in the envelope and scale checks,
// so each shape, theme and mode's twelve factors are rounded once.
const factors = new Map<string, readonly number[]>();
function factorsOf(shape: Shape, theme: Theme, mode: Mode): readonly number[] {
  const key = `${shape} ${theme} ${mode}`;
  let f = factors.get(key);
  if (f === undefined) {
    f = Array.from({ length: 12 }, (_, i) => factor(shape, theme, mode, i));
    factors.set(key, f);
  }
  return f;
}

// OKLCH to linear sRGB (Björn Ottosson's OKLab matrices).
export function linearSrgb(l: number, c: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

// A browser clips a colour just outside sRGB; 2% of a linear channel is
// below what a reader can see and leaves the contrast maths valid.
export const inGamut = (rgb: readonly number[]) => rgb.every((v) => v >= -0.02 && v <= 1.02);
export const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
export const luminance = ([r, g, b]: readonly number[]) =>
  0.2126 * clamp(r ?? 0) + 0.7152 * clamp(g ?? 0) + 0.0722 * clamp(b ?? 0);
export const ratio = (y1: number, y2: number) =>
  (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05);

type Ladder = Record<Mode, Record<Theme, readonly number[]>>;

export function steps(
  shape: Shape,
  theme: Theme,
  mode: Mode,
  hue: number,
  chroma: number,
  lad: Ladder,
): Colour[] {
  const out: Colour[] = [];
  const k = factorsOf(shape, theme, mode);
  for (let i = 0; i < 12; i++) {
    const l =
      i === 8 && theme === "light" && mode === "normal" && lad === LADDER
        ? lightSolidL(hue)
        : (lad[mode][theme][i] ?? 0);
    out.push([l, chroma * (k[i] ?? 0), hue]);
  }
  // Step 10: step 9 mixed in oklab toward white or black, away from its ink.
  const [l, c, h] = out[8] ?? [0, 0, 0];
  const target = inkIsWhite(out[8] ?? [0, 0, 0]) ? 0 : 1;
  out[9] = [l * (1 - SOLID_HOVER_MIX) + target * SOLID_HOVER_MIX, c * (1 - SOLID_HOVER_MIX), h];
  return out;
}

// contrast-color(): white or black, whichever contrasts more.
export function inkIsWhite(solid: Colour): boolean {
  const y = luminance(linearSrgb(...solid));
  return ratio(1, y) >= ratio(0, y);
}

// [foreground step or "on", background step, floor]; text 4.5, boundaries 3.
const PAIRS: readonly (readonly [number | "on", number, number])[] = [
  [12, 1, 7],
  [12, 2, 7],
  [12, 3, 7],
  [12, 4, 4.5],
  [12, 5, 4.5],
  // a control's label on its pressed wash, which lands about on this step
  [12, 6, 4.5],
  ...[1, 2, 3, 4, 5].map((b) => [11, b, 4.5] as const),
  ...[1, 2, 3].map((b) => [8, b, 3] as const),
  ["on", 9, 4.5],
  ["on", 10, 4.5],
  [9, 1, 3],
];

/** What leaves sRGB or under its contrast floor in the header drawn from a
 *  brand seed: the solid brand under its contrast-color ink in the light
 *  theme, a deep tone under a near-white tint of it in the dark. */
export function headerFailures(hue: number, chroma: number): string[] {
  const out: string[] = [];
  for (const mode of ["normal", "more"] as const) {
    const need = mode === "normal" ? 4.5 : 7;
    const solid = linearSrgb(LADDER[mode].light[8] ?? 0, chroma, hue);
    const y = luminance(solid);
    const light = Math.max(ratio(1, y), ratio(0, y));
    if (!inGamut(solid)) {
      out.push(`light ${mode} header is outside sRGB`);
    }
    if (light < need) {
      out.push(`light ${mode} header ink is ${light.toFixed(2)}:1, needs ${String(need)}:1`);
    }
    const { darkL, darkK, inkL, inkK } = SHELL[mode];
    const bg = linearSrgb(darkL, chroma * darkK, hue);
    const ink = linearSrgb(inkL, chroma * inkK, hue);
    if (!inGamut(bg) || !inGamut(ink)) {
      out.push(`dark ${mode} header is outside sRGB`);
    }
    const r = ratio(luminance(ink), luminance(bg));
    if (r < need) {
      out.push(`dark ${mode} header ink is ${r.toFixed(2)}:1, needs ${String(need)}:1`);
    }
  }
  return out;
}

/** What leaves sRGB or under its contrast floor in the twelve steps a hue
 *  and chroma seed draw, in both themes and both contrast modes. */
export function ladderFailures(
  shape: Shape,
  hue: number,
  chroma: number,
  lad: Ladder = LADDER,
): string[] {
  const out: string[] = [];
  for (const theme of ["light", "dark"] as const) {
    for (const mode of ["normal", "more"] as const) {
      const st = steps(shape, theme, mode, hue, chroma, lad);
      const rgb = st.map((s) => linearSrgb(...s));
      rgb.forEach((v, i) => {
        if (!inGamut(v)) {
          out.push(`${theme} ${mode} step ${String(i + 1)} is outside sRGB`);
        }
      });
      for (const [fg, bg, floor] of PAIRS) {
        const need = mode === "more" ? (floor >= 4.5 ? 7 : 4.5) : floor;
        const fy =
          fg === "on" ? (inkIsWhite(st[8] ?? [0, 0, 0]) ? 1 : 0) : luminance(rgb[fg - 1] ?? []);
        const r = ratio(fy, luminance(rgb[bg - 1] ?? []));
        if (r + 1e-9 < need) {
          out.push(
            `${theme} ${mode} ${String(fg)} on ${String(bg)} is ${r.toFixed(2)}:1, needs ${String(need)}:1`,
          );
        }
      }
    }
  }
  return out;
}

/** What a neutral seed's surfaces leave under their floors: how far each
 *  stands out from what lies behind it, the text on it, and the edge of a
 *  control on it. */
export function surfaceFailures(hue: number, chroma: number): string[] {
  const out: string[] = [];
  for (const theme of ["light", "dark"] as const) {
    for (const mode of ["normal", "more"] as const) {
      const y = (c: Colour): number => luminance(linearSrgb(...c));
      const step = steps("neutral", theme, mode, hue, chroma, LADDER).map(y);
      const at = (s: Surface | "fill"): number => {
        if (s === "fill") {
          return step[FILL - 1] ?? 0;
        }
        const [l, k] = SURFACES[theme][s];
        return y([l, chroma * k, hue]);
      };
      const need = (what: string, r: number, floor: number): void => {
        if (r + 1e-9 < floor) {
          out.push(`${theme} ${mode} ${what} is ${r.toFixed(2)}:1, needs ${String(floor)}:1`);
        }
      };
      for (const [s, behind, floor, only] of STANDS) {
        if (only === undefined || only === theme) {
          need(`${s} on ${behind}`, ratio(at(s), at(behind)), floor);
        }
      }
      for (const s of ["page", "raised", "sunken", "overlay"] as const) {
        need(`text on ${s}`, ratio(step[11] ?? 0, at(s)), 7);
        need(`secondary text on ${s}`, ratio(step[10] ?? 0, at(s)), mode === "more" ? 7 : 4.5);
        need(`a control's edge on ${s}`, ratio(step[7] ?? 0, at(s)), mode === "more" ? 4.5 : 3);
      }
    }
  }
  return out;
}

/** Every failure of a seed with ui's defaults around it: a neutral seed also
 *  draws data-tone="neutral" at twice its chroma, and an accent seed is also
 *  the brand's, which draws the header. */
export function failures(
  shape: Shape,
  hue: number,
  chroma: number,
  lad: Ladder = LADDER,
): string[] {
  return shape === "neutral"
    ? [
        ...ladderFailures("neutral", hue, chroma, lad),
        ...surfaceFailures(hue, chroma),
        ...ladderFailures("accent", hue, chroma * 2, lad).map((f) => `neutral tone: ${f}`),
      ]
    : [...headerFailures(hue, chroma), ...ladderFailures("accent", hue, chroma, lad)];
}
