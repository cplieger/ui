import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { mergePins } from "./pins.js";

type Keys = readonly (string | undefined)[];

const k = (...names: (string | undefined)[]): Keys => names;

describe("mergePins", () => {
  it("puts an omitted pin after the latest of its predecessors still drawn", () => {
    const last = k("a", "b", "c", "d");
    expect(mergePins(last, k("d", "a", "e"), new Set(["c"]))).toEqual(k("d", "a", "c", "e"));
    expect(mergePins(last, k("d", "a", "e"), new Set(["b", "c"]))).toEqual(
      k("d", "a", "b", "c", "e"),
    );
    expect(mergePins(last, k("c", "e"), new Set(["b", "d"]))).toEqual(k("c", "b", "d", "e"));
    expect(mergePins(last, k("c", "b"), new Set(["b", "d"]))).toEqual(k("c", "b", "d"));
    expect(mergePins(k("a", "P1", "b", "P2"), k("b", "P1"), new Set(["P1", "P2"]))).toEqual(
      k("b", "P1", "P2"),
    );
  });

  it("keeps a pin with no predecessor left at its last index, clamped", () => {
    expect(mergePins(k(undefined, "a", "p", "b"), k("x"), new Set(["p"]))).toEqual(k("x", "p"));
    expect(mergePins(k("a", "b", "p"), k("x", "y", "z", "w"), new Set(["p"]))).toEqual(
      k("x", "y", "p", "z", "w"),
    );
  });

  it("leaves the app's keys alone when no pin is omitted", () => {
    expect(mergePins(k("a", "b"), k("b", undefined, "a"), new Set(["a"]))).toEqual(
      k("b", undefined, "a"),
    );
  });

  // A last merged order with holes, pins drawn from its keys, and new keys:
  // some of the last kept, reordered, with new keys and holes.
  const cases = fc
    .uniqueArray(fc.constantFrom(...Array.from({ length: 12 }, (_, i) => `k${String(i)}`)), {
      maxLength: 12,
    })
    .chain((names) =>
      fc.record({
        last: fc
          .array(fc.boolean(), { minLength: names.length, maxLength: names.length })
          .map((holes) => names.map((n, i) => (holes[i] === true && i % 3 === 0 ? undefined : n))),
        pins: fc.subarray(names),
        next: fc
          .shuffledSubarray([...names, "n0", "n1", "n2"])
          .chain((keys) =>
            fc
              .array(fc.boolean(), { minLength: keys.length, maxLength: keys.length })
              .map((holes) =>
                keys.flatMap((key, i) => (holes[i] === true ? [undefined, key] : [key])),
              ),
          ),
      }),
    );

  it("keeps every invariant", async () => {
    await fc.assert(
      fc.property(cases, ({ last, pins: pinList, next }) => {
        const pins = new Set(pinList.filter((p) => last.includes(p)));
        const out = mergePins(last, next, pins);
        const keys = out.filter((x): x is string => x !== undefined);
        const omitted = new Set([...pins].filter((p) => !next.includes(p)));
        // 1. every pin once, no key twice
        expect(new Set(keys).size).toBe(keys.length);
        for (const p of pins) {
          expect(keys).toContain(p);
        }
        // 2. without the omitted pins, the app's keys in the app's order
        expect(out.filter((x) => x === undefined || !omitted.has(x))).toEqual(next);
        for (const p of omitted) {
          const before = last
            .slice(0, last.indexOf(p))
            .filter((x): x is string => x !== undefined && out.includes(x));
          const at = out.indexOf(p);
          if (before.length > 0) {
            // 3. after every predecessor still drawn, directly after the latest
            const latest = Math.max(...before.map((x) => out.indexOf(x)));
            expect(at).toBeGreaterThan(latest);
            const between = out.slice(latest + 1, at);
            expect(between.every((x) => x !== undefined && omitted.has(x))).toBe(true);
          } else {
            // 4. its last index, clamped; only omitted pins placed before it shift it
            const lead = out.slice(0, at).filter((x) => x === undefined || !omitted.has(x));
            expect(lead.length).toBeLessThanOrEqual(last.indexOf(p));
          }
        }
      }),
    );
  });
});
