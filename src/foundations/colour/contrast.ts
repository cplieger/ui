/**
 * The colour system's lightness and chroma ladders and the contrast checks
 * every seed must pass. The system tests write ladders.css from them.
 * @module
 */

export type Theme = "light" | "dark";
export type Colour = [number, number, number];
export type Mode = "normal" | "more";
export type Shape = "neutral" | "accent";

// Lightness per step. The greys: 1 to 4 are the surfaces, from a list's white to
// the page (light) and from the page up (dark), 5 what opens in the dark theme, 7
// border, 8 a control's edge, 9 and 10 solid, 11 second text, 12 text. A colour: 3
// a tint, 4 what is chosen, 5 to 7 its edges, 8 strong edge, 9 solid, 10 solid
// hover (derived from 9, so its value here is unused), 11 words, 12 words on a
// tint. "more" serves prefers-contrast: more.
type Steps = Record<Mode, Record<Theme, readonly number[]>>;
export const LADDER: Record<Shape, Steps> = {
  neutral: {
    normal: {
      light: [1, 0.975, 0.968, 0.945, 0.915, 0.88, 0.82, 0.62, 0.548, 0.515, 0.47, 0.24],
      dark: [0.165, 0.2, 0.225, 0.27, 0.3, 0.35, 0.42, 0.58, 0.64, 0.69, 0.78, 0.96],
    },
    more: {
      light: [1, 0.975, 0.968, 0.945, 0.915, 0.86, 0.7, 0.24, 0.43, 0.39, 0.24, 0.16],
      dark: [0.165, 0.2, 0.225, 0.27, 0.3, 0.42, 0.56, 0.9, 0.72, 0.76, 0.94, 0.985],
    },
  },
  accent: {
    normal: {
      light: [0.993, 0.975, 0.94, 0.89, 0.87, 0.84, 0.78, 0.61, 0.548, 0.515, 0.465, 0.25],
      dark: [0.185, 0.215, 0.26, 0.34, 0.37, 0.4, 0.46, 0.56, 0.64, 0.69, 0.79, 0.945],
    },
    more: {
      light: [0.993, 0.975, 0.94, 0.89, 0.87, 0.82, 0.68, 0.5, 0.43, 0.39, 0.36, 0.18],
      dark: [0.185, 0.215, 0.26, 0.34, 0.37, 0.43, 0.58, 0.7, 0.72, 0.76, 0.88, 0.965],
    },
  },
};

// Chroma per step, as a factor of the family's seed chroma. Near-white and
// near-black hold little chroma inside sRGB, so the ends taper.
const CHROMA: Record<Shape, Record<Theme, readonly number[]>> = {
  neutral: {
    light: [0, 0.33, 0.42, 0.5, 0.6, 0.7, 0.8, 1, 1, 1, 1.17, 1.25],
    dark: [0.67, 0.75, 0.83, 0.92, 1, 1, 1, 1, 1, 1, 1, 0.5],
  },
  accent: {
    light: [0.04, 0.08, 0.2, 0.35, 0.38, 0.42, 0.5, 0.7, 1, 1, 0.85, 0.35],
    dark: [0.1, 0.13, 0.3, 0.48, 0.48, 0.48, 0.5, 0.65, 0.9, 0.9, 0.55, 0.18],
  },
};

/** The pale and the deep steps take no more of a seed's chroma than this, so a
 *  strong accent keeps them inside sRGB, and its solid goes as far as it can. */
export const PALE_CHROMA = 0.145;
export const isPale = (theme: Theme, i: number): boolean => i < 7 || (theme === "dark" && i === 11);

// With more contrast words lose most of their colour, and a solid some, which
// keeps its deeper and its paler lightness inside sRGB.
const MORE_TEXT_CHROMA = 0.4;
const MORE_SOLID_CHROMA = 0.8;

// A light solid takes white ink at any hue and chroma up to 0.15: 54.8% is where white
// overtakes black on a grey, and greens and teals, which are the brightest at a
// given lightness, dip by up to SOLID_DIP more, centred on SOLID_DIP_HUE. Fitted
// to contrast-color() over every hue.
export const SOLID_DIP = 0.024;
export const SOLID_DIP_HUE = 189;
export const SOLID_DIP_POWER = 4;

export function lightSolidL(hue: number): number {
  const w = Math.max(0, Math.cos(((hue - SOLID_DIP_HUE) * Math.PI) / 180)) ** SOLID_DIP_POWER;
  return (LADDER.accent.normal.light[8] ?? 0) - SOLID_DIP * w;
}
export const SOLID_HOVER_MIX = 0.12;

export function factor(shape: Shape, theme: Theme, mode: Mode, i: number): number {
  const k = CHROMA[shape][theme][i] ?? 0;
  const more = i >= 10 ? MORE_TEXT_CHROMA : i >= 8 ? MORE_SOLID_CHROMA : 1;
  return Number((mode === "more" ? k * more : k).toFixed(4));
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

type Ladder = typeof LADDER;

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
      i === 8 && shape === "accent" && theme === "light" && mode === "normal" && lad === LADDER
        ? lightSolidL(hue)
        : (lad[shape][mode][theme][i] ?? 0);
    out.push([l, (isPale(theme, i) ? Math.min(chroma, PALE_CHROMA) : chroma) * (k[i] ?? 0), hue]);
  }
  // Step 10: the fill mixed in oklab toward white or black, away from its ink.
  const solid = fillOf(shape, theme, mode, out, hue, chroma);
  const [l, c, h] = solid;
  const target = inkIsWhite(solid) ? 0 : 1;
  out[9] = [l * (1 - SOLID_HOVER_MIX) + target * SOLID_HOVER_MIX, c * (1 - SOLID_HOVER_MIX), h];
  return out;
}

/** The ground under words, such as a primary button's: in both themes the light
 *  theme's solid under white ink, and with more contrast each theme's step 9. */
export function fillOf(
  shape: Shape,
  theme: Theme,
  mode: Mode,
  st: readonly Colour[],
  hue: number,
  chroma: number,
): Colour {
  return mode === "more" || theme === "light" || shape === "neutral"
    ? (st[8] ?? [0, 0, 0])
    : [lightSolidL(hue), chroma, hue];
}

// contrast-color(): white or black, whichever contrasts more.
export function inkIsWhite(solid: Colour): boolean {
  const y = luminance(linearSrgb(...solid));
  return ratio(1, y) >= ratio(0, y);
}

// [foreground step or "on", background step, floor]; text 4.5, boundaries 3.
const PAIRS: readonly (readonly [number | "on", number | "fill", number])[] = [
  [12, 1, 7],
  [12, 2, 7],
  [12, 3, 7],
  [12, 4, 4.5],
  [12, 5, 4.5],
  // a control's label on its pressed wash, which lands about on this step
  [12, 6, 4.5],
  ...[1, 2, 3, 4, 5].map((b) => [11, b, 4.5] as const),
  ...[1, 2, 3].map((b) => [8, b, 3] as const),
  ["on", "fill", 4.5],
  ["on", 10, 4.5],
  [9, 1, 3],
];

// What a colour stands on: the greys of the default seeds, 1 to 4, and 5 in the
// dark theme, which is what opens there. [step of the colour, floor]
const ON_GREY: readonly (readonly [number, number])[] = [
  [9, 3],
  [11, 4.5],
];
export const DEFAULT_NEUTRAL = { hue: 45, chroma: 0.012 };

/** What leaves sRGB or under its contrast floor in the mark, the one thing a
 *  brand seed draws: its ground, and white or black on it. */
export function brandFailures(hue: number, chroma: number): string[] {
  const out: string[] = [];
  for (const mode of ["normal", "more"] as const) {
    const ground = linearSrgb(LADDER.accent[mode].light[8] ?? 0, chroma, hue);
    const y = luminance(ground);
    const r = Math.max(ratio(1, y), ratio(0, y));
    const need = mode === "normal" ? 4.5 : 7;
    if (!inGamut(ground)) {
      out.push(`${mode} mark is outside sRGB`);
    }
    if (r < need) {
      out.push(`${mode} mark's ink is ${r.toFixed(2)}:1, needs ${String(need)}:1`);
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
      const solid = fillOf(shape, theme, mode, st, hue, chroma);
      [...rgb, linearSrgb(...solid)].forEach((v, i) => {
        if (!inGamut(v)) {
          out.push(`${theme} ${mode} step ${String(i + 1)} is outside sRGB`);
        }
      });
      for (const [fg, bg, floor] of PAIRS) {
        const need = mode === "more" ? (floor >= 4.5 ? 7 : 4.5) : floor;
        const fy = fg === "on" ? (inkIsWhite(solid) ? 1 : 0) : luminance(rgb[fg - 1] ?? []);
        const r = ratio(
          fy,
          bg === "fill" ? luminance(linearSrgb(...solid)) : luminance(rgb[bg - 1] ?? []),
        );
        if (r + 1e-9 < need) {
          out.push(
            `${theme} ${mode} ${String(fg)} on ${String(bg)} is ${r.toFixed(2)}:1, needs ${String(need)}:1`,
          );
        }
      }
      if (shape === "accent") {
        const { hue: h, chroma: c } = DEFAULT_NEUTRAL;
        const greys = steps("neutral", theme, mode, h, c, LADDER).slice(
          0,
          theme === "dark" ? 5 : 4,
        );
        for (const [fg, floor] of ON_GREY) {
          const need = mode === "more" ? (floor >= 4.5 ? 7 : 4.5) : floor;
          const r = Math.min(
            ...greys.map((g) => ratio(luminance(rgb[fg - 1] ?? []), luminance(linearSrgb(...g)))),
          );
          if (r + 1e-9 < need) {
            out.push(
              `${theme} ${mode} ${String(fg)} on a grey is ${r.toFixed(2)}:1, needs ${String(need)}:1`,
            );
          }
        }
      }
    }
  }
  return out;
}

/** Every failure of a seed with ui's defaults around it: a neutral seed also
 *  draws data-tone="neutral" at twice its chroma. */
export function failures(
  shape: Shape,
  hue: number,
  chroma: number,
  lad: Ladder = LADDER,
): string[] {
  return shape === "neutral"
    ? [
        ...ladderFailures("neutral", hue, chroma, lad),
        ...ladderFailures("accent", hue, chroma * 2, lad).map((f) => `neutral tone: ${f}`),
      ]
    : ladderFailures("accent", hue, chroma, lad);
}
