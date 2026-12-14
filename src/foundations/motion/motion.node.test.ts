import { readFile } from "node:fs/promises";
import { join } from "node:path";

import postcss, { type AtRule, type Rule } from "postcss";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DUR, EASE, timing } from "./motion.js";

const css = postcss.parse(await readFile(join(import.meta.dirname, "motion.css"), "utf8"));

/** The `--cp-dur-*` and `--cp-ease-*` declarations of the `:root` rule
 *  `inReduce` picks, the plain one or the reduced-motion one. */
function tokens(inReduce: boolean): Map<string, string> {
  const out = new Map<string, string>();
  css.walkRules(":root", (rule: Rule) => {
    const parent = rule.parent as AtRule | undefined;
    const reduce = parent?.type === "atrule" && parent.params.includes("reduce");
    if (reduce !== inReduce) {
      return;
    }
    rule.walkDecls(/^--cp-(dur|ease)-/, (d) => {
      out.set(d.prop, d.value.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")"));
    });
  });
  return out;
}

const ms = (value: string): number =>
  value.endsWith("ms") ? Number.parseFloat(value) : Number.parseFloat(value) * 1000;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("motion", () => {
  it("holds every duration and curve motion.css sets", () => {
    const set = tokens(false);
    const durs = [...set].filter(([k]) => k.startsWith("--cp-dur-"));
    const eases = [...set].filter(([k]) => k.startsWith("--cp-ease-"));
    expect(Object.fromEntries(durs.map(([k, v]) => [k.slice(9), ms(v)]))).toEqual(DUR);
    expect(Object.fromEntries(eases.map(([k, v]) => [k.slice(10), v]))).toEqual(EASE);
  });

  it("swaps under reduced motion what motion.css swaps, and nothing else", () => {
    const swaps = tokens(true);
    const name = (v: string) => /^var\(--cp-(?:dur|ease)-(\w+)\)$/.exec(v)?.[1];
    for (const reduce of [false, true]) {
      vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce") }));
      for (const dur of Object.keys(DUR) as (keyof typeof DUR)[]) {
        const to = reduce ? name(swaps.get(`--cp-dur-${dur}`) ?? "") : undefined;
        expect(timing(dur, "out").duration).toBe(DUR[(to ?? dur) as keyof typeof DUR]);
      }
      for (const ease of Object.keys(EASE) as (keyof typeof EASE)[]) {
        const to = reduce ? name(swaps.get(`--cp-ease-${ease}`) ?? "") : undefined;
        expect(timing("short", ease).easing).toBe(EASE[(to ?? ease) as keyof typeof EASE]);
      }
    }
  });
});
