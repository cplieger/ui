/**
 * ticks.ts — the items of a list a person has chosen, and the bar that acts on
 * all of them. A tick stands for what would be sent when it was set: it goes
 * when that has changed, and stays while its row is only out of view.
 * @module
 */

import { withAsyncFeedback } from "@cplieger/reactive/dom";

import { h, type Described } from "../../core/draw/draw.js";
import { whenAborted } from "../../core/lifetime/lifetime.js";

/** An act on several items at once. */
export interface ManyAct<T> {
  readonly name: string;
  readonly label: string;
  /** Does it for `items`, or for every item of the set when `every` is on. */
  readonly run: (items: readonly T[], every: boolean) => Promise<void> | undefined;
  readonly danger?: boolean;
  /** Why it cannot be done with an item. The bar says so and leaves it out. */
  readonly closed?: (item: T) => string | undefined;
  /** What would be sent for an item, as a text. When it changes, the item is
   *  no longer chosen. Default: nothing that could change. */
  readonly sends?: (item: T) => string;
  /** Can do it for the whole set by its search terms, past what is shown. */
  readonly every?: boolean;
}

export interface TickWords {
  readonly count: (n: number, outOfView: number) => string;
  readonly every: (total: number) => string;
  readonly all: (n: number) => string;
  readonly one: (name: string) => string;
  readonly clear: string;
  readonly cleared: string;
  readonly act: (label: string, n: number) => string;
  readonly cannot: (n: number, reasons: readonly string[]) => string;
  readonly changed: (n: number) => string;
}

export const TICK_WORDS: TickWords = {
  count: (n, out) =>
    out === 0 ? `${String(n)} selected` : `${String(n)} selected, ${String(out)} not in view`,
  every: (n) => `Select all ${n.toLocaleString()}`,
  all: (n) => `Select all ${String(n)} shown`,
  one: (name) => `Select ${name}`,
  clear: "Clear",
  cleared: "Selection cleared",
  act: (label, n) => `${label} ${String(n)}`,
  cannot: (n, reasons) => `${String(n)} cannot: ${reasons.join(" ")}`,
  changed: (n) =>
    n === 1
      ? "1 row has changed and is no longer selected"
      : `${String(n)} rows have changed and are no longer selected`,
};

export interface TicksEnv<T> {
  /** The items in the page, by id, in their order. */
  readonly items: () => ReadonlyMap<string, T>;
  /** How many the whole set has. */
  readonly total: () => number;
  /** Draws the boxes and the bar anew. */
  readonly changed: () => void;
  readonly say: (words: string) => void;
}

export interface Ticks<T> {
  /** An item's box. */
  box(id: string, item: T, name: string): Described;
  /** The box over all shown. */
  head(): Described;
  /** The bar, or nothing while nothing is chosen. */
  bar(): Described | null;
  /** Takes what is true of the items now. */
  news(): void;
  /** Whether anything is chosen. */
  any(): boolean;
  clear(): void;
}

export function ticksOf<T>(
  acts: readonly ManyAct<T>[],
  words: TickWords,
  env: TicksEnv<T>,
): Ticks<T> {
  const chosen = new Map<string, { readonly item: T; readonly sends: string }>();
  let every = false;
  const sends = (item: T): string => JSON.stringify(acts.map((act) => act.sends?.(item) ?? ""));
  const count = (): number => (every ? env.total() : chosen.size);
  const outOfView = (): number => {
    const items = env.items();
    return every ? 0 : [...chosen.keys()].filter((id) => !items.has(id)).length;
  };
  const tell = (): void => {
    env.changed();
    env.say(count() === 0 ? words.cleared : words.count(count(), outOfView()));
  };
  const set = (id: string, item: T, on: boolean): void => {
    if (on) {
      chosen.set(id, { item, sends: sends(item) });
    } else {
      chosen.delete(id);
    }
  };
  const checked = (event: Event): boolean => (event.currentTarget as HTMLInputElement).checked;
  const clear = (): void => {
    if (chosen.size > 0) {
      chosen.clear();
      every = false;
      tell();
    }
  };

  const input = (
    name: string,
    state: { readonly checked: boolean; readonly indeterminate?: boolean },
    change: (on: boolean) => void,
  ): Described =>
    h(
      "label",
      { key: "select", "data-part": "select" },
      h("input", {
        class: "cp-checkbox",
        type: "checkbox",
        "aria-label": name,
        ...state,
        on: {
          change: (event) => {
            every = false;
            change(checked(event));
            tell();
          },
        },
      }),
    );

  const button = (act: ManyAct<T>): Described => {
    const items = [...chosen.values()].map(({ item }) => item);
    const open = items.filter((item) => act.closed?.(item) === undefined);
    const n = every ? env.total() : open.length;
    const off = n === 0 || (every && act.every !== true);
    return h(
      "button",
      {
        key: `act ${act.name}`,
        class: "cp-button",
        type: "button",
        "data-size": "sm",
        "data-variant": act.danger === true ? "danger" : "primary",
        "aria-disabled": off ? "true" : undefined,
        on: {
          click: (event) => {
            if (!off) {
              withAsyncFeedback(event.currentTarget as HTMLButtonElement, async () => {
                await act.run(open, every);
                clear();
              }).catch(reportError);
            }
          },
        },
      },
      words.act(act.label, n),
    );
  };

  /** Controls under the bar scroll clear of it (table.css). It wraps on a
   *  narrow page, so its height is measured. */
  const height = (bar: Element, signal: AbortSignal): void => {
    const holder = bar.parentElement;
    const sized = new ResizeObserver(([entry]) => {
      const px = entry?.borderBoxSize[0]?.blockSize ?? 0;
      holder?.style.setProperty("--cp-batch-h", `calc(${String(px)}px + var(--cp-space-1))`);
    });
    sized.observe(bar);
    whenAborted(signal, () => {
      sized.disconnect();
      holder?.style.removeProperty("--cp-batch-h");
    });
  };

  return {
    box: (id, item, name) =>
      input(words.one(name), { checked: every || chosen.has(id) }, (on) => {
        set(id, item, on);
      }),
    head: () => {
      const items = [...env.items()];
      const on = items.filter(([id]) => chosen.has(id)).length;
      return input(
        words.all(items.length),
        {
          checked: items.length > 0 && on === items.length,
          indeterminate: on > 0 && on < items.length,
        },
        (all) => {
          for (const [id, item] of items) {
            set(id, item, all);
          }
        },
      );
    },
    bar: () => {
      if (chosen.size === 0) {
        return null;
      }
      const items = env.items();
      const total = env.total();
      const whole = !every && total > items.size && [...items.keys()].every((id) => chosen.has(id));
      const reasons = acts.flatMap((act) =>
        [...chosen.values()].flatMap(({ item }) => act.closed?.(item) ?? []),
      );
      return h(
        "section",
        {
          key: "bar",
          class: "cp-batchbar",
          "aria-label": words.count(count(), outOfView()),
          use: height,
        },
        h("span", { class: "cp-batch-count" }, words.count(count(), outOfView())),
        !every &&
          reasons.length > 0 &&
          h("small", null, words.cannot(reasons.length, [...new Set(reasons)])),
        whole &&
          acts.some((act) => act.every === true) &&
          h(
            "button",
            {
              key: "every",
              class: "cp-button",
              type: "button",
              "data-variant": "quiet",
              "data-size": "sm",
              on: {
                click: () => {
                  every = true;
                  tell();
                },
              },
            },
            words.every(total),
          ),
        h(
          "button",
          {
            key: "clear",
            class: "cp-button",
            type: "button",
            "data-size": "sm",
            on: { click: clear },
          },
          words.clear,
        ),
        acts.map(button),
      );
    },
    news: () => {
      const items = env.items();
      let changed = 0;
      for (const [id, was] of chosen) {
        const item = items.get(id);
        if (item === undefined) {
          continue;
        }
        if (sends(item) === was.sends) {
          chosen.set(id, { item, sends: was.sends });
        } else {
          chosen.delete(id);
          changed += 1;
        }
      }
      if (changed > 0) {
        every = false;
        env.say(words.changed(changed));
      }
    },
    any: () => chosen.size > 0,
    clear,
  };
}
