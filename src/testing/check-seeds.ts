import {
  brandFailures,
  ladderFailures,
  failures,
  type Shape,
} from "../foundations/colour/contrast.js";
import { blocks, declarations, mask, NUMBER, selects } from "./check-css.js";
import type { Finding } from "./finding.js";
import { SEED_DEFAULTS } from "./lists.gen.js";

const LADDERS: readonly (readonly [string, Shape])[] = [
  ["neutral", "neutral"],
  ["accent", "accent"],
  ["danger", "accent"],
  ["warning", "accent"],
  ["success", "accent"],
];

/** Reports, as `seed` findings, every colour an app's seeds draw outside
 *  sRGB or under its contrast floor, in both themes and both contrast modes:
 *  each family's twelve steps, its brand's where it sets one, and each tone of
 *  its own. A seed that is no
 *  bare number is `checkCSS`'s finding, and ui's default stands for it. */
export function checkSeeds(css: string): readonly Finding[] {
  const root = new Map<string, number>();
  const tones = new Map<string, Map<string, number>>();
  const { text, code } = mask(css);
  for (const { prelude, body } of blocks(text, code)) {
    const tone = selects(prelude, "data-tone");
    const target =
      prelude === ":root"
        ? root
        : tone === undefined
          ? undefined
          : (tones.get(tone) ?? tones.set(tone, new Map()).get(tone));
    for (const [name, value] of (body === undefined ? undefined : declarations(body)) ?? []) {
      if (target !== undefined && NUMBER.test(value)) {
        target.set(name, Number(value));
      }
    }
  }
  const seed = (name: string): number => root.get(name) ?? SEED_DEFAULTS.get(name) ?? 0;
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
  if (root.has("--cp-brand-h") || root.has("--cp-brand-c")) {
    const h = root.get("--cp-brand-h") ?? seed("--cp-accent-h");
    const c = root.get("--cp-brand-c") ?? seed("--cp-accent-c");
    report("--cp-brand-h, --cp-brand-c", brandFailures(h, c));
  }
  for (const [tone, set] of tones) {
    const h = set.get("--cp-tone-h") ?? seed("--cp-accent-h");
    const c = set.get("--cp-tone-c") ?? seed("--cp-accent-c");
    report(`[data-tone="${tone}"]`, ladderFailures("accent", h, c));
  }
  return out;
}
