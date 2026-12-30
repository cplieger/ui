/**
 * ticks.ts — the items of a list a person has chosen, and the bar that acts on
 * all of them. A tick stands for what would be sent when it was set: it goes
 * when that has changed, and stays while its row is only out of view.
 * @module
 */

import { h, type Described } from "../../core/draw/draw.js";
import { whenAborted } from "../../core/lifetime/lifetime.js";
import { safely } from "../../core/safely/safely.js";
import { announce } from "../../feedback/announce/announce.js";
import type { Busy } from "./acts.js";
import type { TickWords } from "./words.js";

/** An act on several items at once. */
export interface ManyAct<T> {
  readonly name: string;
  readonly label: string;
  /** Does it for `items`, or for every item of the set when `every` is on.
   *  With `false` nothing was done, and they stay chosen. */
  readonly run: (items: readonly T[], every: boolean) => Promise<unknown> | undefined;
  readonly danger?: boolean;
  /** Why it cannot be done with an item. The bar says so and leaves it out.
   *  Empty where there is no more to say. */
  readonly closed?: (item: T) => string | undefined;
  /** What would be sent for an item, as a text. When it changes, the item is
   *  no longer chosen. Default: nothing that could change. */
  readonly sends?: (item: T) => string;
  /** Can do it for the whole set by its search terms, past what is shown. */
  readonly every?: boolean;
}

export interface TicksEnv<T> {
  /** The items in the page, by id, in their order. */
  readonly items: () => ReadonlyMap<string, T>;
  /** How many the whole set has. */
  readonly total: () => number;
  /** Draws the boxes and the bar anew. */
  readonly changed: () => void;
  /** Says how much is chosen. */
  readonly state: (words: string) => void;
  /** Why an act cannot be done with an item the app has no answer for. */
  readonly unclear: string;
  readonly busy: Busy;
  /** Runs an act on the rows of these ids. Whether it was done. */
  readonly acting: (ids: readonly string[], work: () => Promise<unknown>) => Promise<boolean>;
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
  /** Another set is asked for: the whole of the last one is chosen no more. */
  another(): void;
  /** Whether anything is chosen. */
  any(): boolean;
  /** The one a person chose last. */
  last(): string | undefined;
  clear(): void;
}

export function ticksOf<T>(
  acts: readonly ManyAct<T>[],
  words: TickWords,
  env: TicksEnv<T>,
): Ticks<T> {
  /** Each is an object of its own, so what was chosen anew is known. */
  const chosen = new Map<string, { item: T; readonly sends: string; open: boolean }>();
  /** The acts at work. */
  const running = new Set<string>();
  /** The whole set is chosen. Another object each time, so an act that ends
   *  knows whether it is still the one it was done for. */
  let every: object | undefined;
  let last: string | undefined;
  // One item the app has no answer for must not take the bar away.
  const sends = (item: T): string =>
    safely(
      () => JSON.stringify(acts.map((act) => act.sends?.(item) ?? "")),
      () => "",
    );
  const closed = (act: ManyAct<T>, item: T): string | undefined =>
    safely(
      () => act.closed?.(item),
      () => env.unclear,
    );
  /** Whether any act can be done with it. */
  const isOpen = (item: T): boolean => acts.some((act) => closed(act, item) === undefined);
  const count = (): number => (every ? env.total() : chosen.size);
  const outOfView = (): number => {
    const items = env.items();
    return every ? 0 : [...chosen.keys()].filter((id) => !items.has(id)).length;
  };
  const tell = (): void => {
    env.changed();
    env.state(count() === 0 ? words.cleared : words.count(count(), outOfView()));
  };
  const set = (id: string, item: T, on: boolean): void => {
    last = id;
    if (on) {
      chosen.set(id, { item, sends: sends(item), open: isOpen(item) });
    } else {
      chosen.delete(id);
    }
  };
  const checked = (event: Event): boolean => (event.currentTarget as HTMLInputElement).checked;
  const clear = (): void => {
    if (chosen.size > 0) {
      chosen.clear();
      every = undefined;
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
            every = undefined;
            change(checked(event));
            tell();
          },
        },
      }),
    );

  const button = (act: ManyAct<T>): Described => {
    const items = [...chosen.values()].map(({ item }) => item);
    const open = items.filter((item) => closed(act, item) === undefined);
    const n = every ? env.total() : open.length;
    const off = n === 0 || running.has(act.name) || (every !== undefined && act.every !== true);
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
            if (off) {
              return;
            }
            const whole = every;
            const sent = [...chosen].filter(
              ([, { item }]) => every !== undefined || closed(act, item) === undefined,
            );
            running.add(act.name);
            env.changed();
            env.busy(event.currentTarget as HTMLButtonElement, async () => {
              let isDone: boolean;
              try {
                isDone = await env.acting(
                  sent.map(([id]) => id),
                  async () => act.run(open, every !== undefined),
                );
              } finally {
                running.delete(act.name);
                env.changed();
              }
              if (!isDone) {
                return false;
              }
              // What was chosen meanwhile stays.
              for (const [id, one] of sent) {
                if (chosen.get(id) === one) {
                  chosen.delete(id);
                }
              }
              if (every === whole) {
                every = undefined;
              }
              tell();
              return true;
            });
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
      input(words.one(name), { checked: every !== undefined || chosen.has(id) }, (on) => {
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
      const reasons = [...chosen.values()].map(({ item }) =>
        acts.flatMap((act) => closed(act, item) ?? []),
      );
      const cannot = reasons.filter((some) => some.length > 0);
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
          cannot.length > 0 &&
          h(
            "small",
            null,
            words.cannot(cannot.length, [...new Set(cannot.flat())].filter(Boolean)),
          ),
        whole &&
          acts.some((act) => act.every === true) &&
          h(
            "button",
            {
              key: "every",
              "data-part": "every",
              class: "cp-button",
              type: "button",
              "data-variant": "quiet",
              "data-size": "sm",
              on: {
                click: () => {
                  // The whole set, and nothing of another one. Each is chosen
                  // anew, so an act still at work leaves them.
                  const here = env.items();
                  for (const [id, one] of [...chosen]) {
                    chosen.delete(id);
                    if (here.has(id)) {
                      chosen.set(id, { ...one });
                    }
                  }
                  every = {};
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
            "data-part": "clear",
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
        const open = isOpen(item);
        if (sends(item) === was.sends && (open || !was.open)) {
          was.item = item;
          was.open = open;
        } else {
          chosen.delete(id);
          changed += 1;
        }
      }
      if (changed > 0) {
        every = undefined;
        announce(words.changed(changed));
      }
      if (every) {
        // Further rows of the whole set are chosen too, as they are now.
        for (const [id, item] of items) {
          if (!chosen.has(id)) {
            set(id, item, true);
          }
        }
      }
    },
    another: () => {
      if (every) {
        every = undefined;
        tell();
      }
    },
    any: () => chosen.size > 0,
    last: () => last,
    clear,
  };
}
