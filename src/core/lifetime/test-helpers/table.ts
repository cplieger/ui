/**
 * The lifecycle table: one row per lasting module, an enhance, install or
 * mount, run through the cases of the six rules `docs/principles.md`
 * "Nothing runs on import" sets. A module's row is its `<module>.lifecycle.test.ts`.
 * @module
 */

import { afterEach, describe, expect, it } from "vitest";

export interface LifecycleRow<C> {
  /** The module's name, as its `TypeError`s begin. */
  readonly module: string;
  /** What a second call on the same element does: `replace` ends the
   *  first, `shared` holds one install, on the first call's options,
   *  until every caller's signal aborts, and `refuse` leaves the first
   *  running alone. */
  readonly contract: "replace" | "shared" | "refuse";
  /** Puts the served markup in the page and returns what the other hooks
   *  need. */
  setup(): C;
  /** Calls the module under `signal`, with `hit` as the app callback one
   *  action calls. */
  enhance(c: C, signal: AbortSignal, hit: () => void): void;
  /** One action by the person, or a moment passing, settled. */
  act(c: C): Promise<void>;
  /** The action without its settling, so its work is still pending. Absent
   *  where an action leaves no work behind. Its work's promise, if it
   *  returns one, is awaited once the case has checked the abort. */
  start?(c: C): unknown;
  /** How many times one action takes effect. Default 1. */
  readonly calls?: number;
  /** For a module with no callback, how many times the actions since the
   *  last read took effect, as the page shows it. Default: the `hit`s. */
  effects?(c: C): number;
  /** The served markup without a hook the module needs, in the page. The
   *  module throws a `TypeError` before its first write. Absent where the
   *  markup has no hook to miss. */
  broken?(): C;
}

interface Attribute {
  readonly el: Element;
  readonly name: string;
  readonly value: string;
}

function served(): Attribute[] {
  return [...document.body.querySelectorAll("*")].flatMap((el) =>
    [...el.attributes].map(({ name, value }) => ({ el, name, value })),
  );
}

/** Two frames and a task, for work an action started to finish. */
async function settle(): Promise<void> {
  for (let i = 0; i < 2; i += 1) {
    await new Promise(requestAnimationFrame);
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
}

/** Runs `row` through the cases. */
export function lifecycle<C>(row: LifecycleRow<C>): void {
  const calls = row.calls ?? 1;
  const lives: AbortController[] = [];
  const life = (): AbortController => {
    const l = new AbortController();
    lives.push(l);
    return l;
  };
  // The hits of each call, in call order.
  let hits: number[] = [];
  let read = 0;
  const call = (c: C, signal: AbortSignal): number => {
    const at = hits.push(0) - 1;
    row.enhance(c, signal, () => {
      hits[at] = (hits[at] ?? 0) + 1;
    });
    return at;
  };
  const effects = (c: C): number => {
    if (row.effects !== undefined) {
      return row.effects(c);
    }
    const total = hits.reduce((a, b) => a + b, 0);
    const since = total - read;
    read = total;
    return since;
  };
  const own = row.effects === undefined;

  afterEach(() => {
    for (const l of lives.splice(0)) {
      l.abort();
    }
    hits = [];
    read = 0;
    document.body.replaceChildren();
  });

  describe(`${row.module}: lifecycle`, () => {
    it("installs nothing under a signal that has already aborted", async () => {
      const c = row.setup();
      const before = document.body.innerHTML;
      call(c, AbortSignal.abort());
      expect(document.body.innerHTML).toBe(before);
      await row.act(c);
      expect(effects(c)).toBe(0);
    });

    it(`follows its ${row.contract} contract on a second call`, async () => {
      const c = row.setup();
      const first = life();
      const second = life();
      const a = call(c, first.signal);
      // The first call's action has changed what the second call reads.
      await row.act(c);
      effects(c);
      const b = call(c, second.signal);
      const before = [...hits];
      await row.act(c);
      expect(effects(c)).toBe(calls);
      if (own) {
        const [kept, ended] = row.contract === "replace" ? [b, a] : [a, b];
        expect((hits[kept] ?? 0) - (before[kept] ?? 0)).toBe(calls);
        expect((hits[ended] ?? 0) - (before[ended] ?? 0)).toBe(0);
      }
      first.abort();
      await row.act(c);
      expect(effects(c)).toBe(row.contract === "refuse" ? 0 : calls);
      second.abort();
      await row.act(c);
      expect(effects(c)).toBe(0);
    });

    it("acts once when called again after an action and its abort, and the old call never", async () => {
      const c = row.setup();
      const first = life();
      const a = call(c, first.signal);
      await row.act(c);
      effects(c);
      first.abort();
      const b = call(c, life().signal);
      const before = hits[a];
      await row.act(c);
      expect(effects(c)).toBe(calls);
      if (own) {
        expect(hits[a]).toBe(before);
        expect(hits[b]).toBe(calls);
      }
    });

    it("keeps the served markup's attributes when it aborts", () => {
      const c = row.setup();
      const before = served();
      const l = life();
      call(c, l.signal);
      l.abort();
      const lost = before.flatMap(({ el, name, value }) =>
        el.isConnected && el.getAttribute(name) === value ? [] : [`${el.localName}[${name}]`],
      );
      expect(lost).toEqual([]);
    });

    it("writes nothing and calls back nothing for work that ends after its abort", async () => {
      const c = row.setup();
      const l = life();
      call(c, l.signal);
      await row.act(c);
      effects(c);
      l.abort();
      const writes: MutationRecord[] = [];
      const watch = new MutationObserver((records) => writes.push(...records));
      watch.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      await settle();
      writes.push(...watch.takeRecords());
      watch.disconnect();
      expect(writes.map((w) => `${w.type} ${w.attributeName ?? ""}`)).toEqual([]);
      expect(effects(c)).toBe(0);
    });

    const start = row.start;
    it.skipIf(start === undefined)(
      "writes nothing and calls back nothing when it aborts while work is pending",
      async () => {
        const c = row.setup();
        const l = life();
        call(c, l.signal);
        const pending = (start as (c: C) => unknown)(c);
        effects(c);
        l.abort();
        const writes: MutationRecord[] = [];
        const watch = new MutationObserver((records) => writes.push(...records));
        watch.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        await settle();
        writes.push(...watch.takeRecords());
        watch.disconnect();
        expect(writes.map((w) => `${w.type} ${w.attributeName ?? ""}`)).toEqual([]);
        expect(effects(c)).toBe(0);
        await pending;
      },
    );

    const broken = row.broken;
    it.skipIf(broken === undefined)(
      "throws a TypeError naming itself before its first write on broken markup",
      () => {
        const c = (broken as () => C)();
        const before = document.body.innerHTML;
        expect(() => call(c, life().signal)).toThrow(
          expect.objectContaining({
            name: "TypeError",
            message: expect.stringMatching(new RegExp(`^${row.module}: `)) as unknown,
          }) as Error,
        );
        expect(document.body.innerHTML).toBe(before);
      },
    );
  });
}
