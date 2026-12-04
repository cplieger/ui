import {
  headerFailures,
  ladderFailures,
  failures,
  type Shape,
} from "../foundations/colour/contrast.js";
import { blocks, declarations, mask, NUMBER } from "./check-css.js";
import type { Finding } from "./finding.js";

// ui's own seeds, as src/foundations/colour/seeds.css sets them.
const DEFAULTS: Readonly<Record<string, number>> = {
  "--cp-neutral-h": 260,
  "--cp-neutral-c": 0.008,
  "--cp-accent-h": 255,
  "--cp-accent-c": 0.13,
  "--cp-danger-h": 27,
  "--cp-danger-c": 0.15,
  "--cp-warning-h": 75,
  "--cp-warning-c": 0.12,
  "--cp-success-h": 150,
  "--cp-success-c": 0.12,
};

const LADDERS: readonly (readonly [string, Shape])[] = [
  ["neutral", "neutral"],
  ["accent", "accent"],
  ["danger", "accent"],
  ["warning", "accent"],
  ["success", "accent"],
];

/** Reports, as `seed` findings, every colour an app's seeds draw outside
 *  sRGB or under its contrast floor, in both themes and both contrast modes:
 *  each family's twelve steps, the header its brand draws (the accent's,
 *  unless the app sets a brand), and each tone of its own. A seed that is no
 *  bare number is `checkCSS`'s finding, and ui's default stands for it. */
export function checkSeeds(css: string): readonly Finding[] {
  const root = new Map<string, number>();
  const tones = new Map<string, Map<string, number>>();
  const { text, code } = mask(css);
  for (const { prelude, body } of blocks(text, code)) {
    const target =
      prelude === ":root"
        ? root
        : /^\[data-tone=(["']?)[\w-]+\1\]$/.test(prelude)
          ? (tones.get(prelude) ?? tones.set(prelude, new Map()).get(prelude))
          : undefined;
    for (const [name, value] of (body === undefined ? undefined : declarations(body)) ?? []) {
      if (target !== undefined && NUMBER.test(value)) {
        target.set(name, Number(value));
      }
    }
  }
  const seed = (name: string): number => root.get(name) ?? DEFAULTS[name] ?? 0;
  const out: Finding[] = [];
  const report = (where: string, found: readonly string[]) => {
    for (const detail of found) {
      out.push({ rule: "seed", where, detail });
    }
  };
  for (const [family, shape] of LADDERS) {
    const [h, c] = [`--cp-${family}-h`, `--cp-${family}-c`];
    const found =
      shape === "neutral"
        ? failures("neutral", seed(h), seed(c))
        : ladderFailures(shape, seed(h), seed(c));
    report(`${h}, ${c}`, found);
  }
  const brandH = root.get("--cp-brand-h") ?? seed("--cp-accent-h");
  const brandC = root.get("--cp-brand-c") ?? seed("--cp-accent-c");
  report("--cp-brand-h, --cp-brand-c", headerFailures(brandH, brandC));
  for (const [prelude, set] of tones) {
    const h = set.get("--cp-tone-h") ?? seed("--cp-accent-h");
    const c = set.get("--cp-tone-c") ?? seed("--cp-accent-c");
    report(prelude.replace(/\s+/g, " "), ladderFailures("accent", h, c));
  }
  return out;
}
