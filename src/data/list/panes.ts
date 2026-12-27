/**
 * panes.ts — what is open in the rows of a list. Each open row has an element
 * of its own that the app fills once. It lives until the row is closed or its
 * item goes, also while the row is out of view or the list changes its form,
 * so what a person typed in it stays.
 * @module
 */

import { safely } from "../../core/safely/safely.js";

/** What a row holds that opens in it. */
export interface Unfold<T> {
  /** Fills `host`, which stands in the page, for `item`. `signal` aborts when
   *  the row closes. A function it returns gets the item whenever it is news. */
  readonly open: (
    host: HTMLElement,
    item: T,
    signal: AbortSignal,
  ) => ((item: T) => void) | undefined;
  /** Whether an item has anything to open. Default: each has. */
  readonly has?: (item: T) => boolean;
}

interface Pane<T> {
  readonly el: HTMLElement;
  readonly ends: AbortController;
  item: T;
  /** Not there until it has been filled. */
  news?: ((item: T) => void) | undefined;
  filled: boolean;
}

export interface Panes<T> {
  has(item: T): boolean;
  isOpen(id: string): boolean;
  toggle(id: string, item: T): void;
  /** Puts what is open in `id`'s row into `slot`. */
  put(id: string, slot: Element): void;
  /** Takes the items of now: one that has gone, or has nothing to open any
   *  more, ends. */
  news(items: ReadonlyMap<string, T>): void;
  /** Fills what has come to stand in the page. */
  fill(): void;
  end(): void;
}

export function panesOf<T>(unfold: Unfold<T>, broken: string): Panes<T> {
  const open = new Map<string, Pane<T>>();
  const has = (item: T): boolean => unfold.has?.(item) ?? true;
  const close = (id: string): void => {
    open.get(id)?.ends.abort();
    open.delete(id);
  };
  return {
    has,
    isOpen: (id) => open.has(id),
    toggle: (id, item) => {
      if (open.has(id)) {
        close(id);
      } else {
        const el = document.createElement("div");
        open.set(id, { el, ends: new AbortController(), item, filled: false });
      }
    },
    put: (id, slot) => {
      const el = open.get(id)?.el;
      if (el !== undefined && el.parentElement !== slot) {
        slot.append(el);
      }
    },
    news: (items) => {
      for (const [id, pane] of open) {
        const item = items.get(id);
        if (item === undefined || !has(item)) {
          close(id);
        } else if (item !== pane.item) {
          pane.item = item;
          safely(
            () => pane.news?.(item),
            () => undefined,
          );
        }
      }
    },
    fill: () => {
      for (const pane of open.values()) {
        if (!pane.filled && pane.el.isConnected) {
          pane.filled = true;
          pane.news = safely(
            () => unfold.open(pane.el, pane.item, pane.ends.signal),
            () => {
              pane.el.textContent = broken;
              return undefined;
            },
          );
        }
      }
    },
    end: () => {
      for (const id of [...open.keys()]) {
        close(id);
      }
    },
  };
}
