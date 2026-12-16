/**
 * roving-focus.ts — one Tab stop for a group of controls, such as a
 * toolbar or a list of chips: Tab enters the group at the item last used,
 * and the arrow keys, Home and End move among its items.
 * @module
 */

import { instances, until } from "../lifetime/lifetime.js";
import { isElement, isHTML } from "../realm/realm.js";
import { setAttr } from "../tree/tree.js";

export interface RovingFocusOptions {
  /** The items, matched inside the group at each key. Default: its
   *  buttons, links and `[role="option"]`s. */
  readonly items?: string;
  /** Which arrows move: left and right, up and down, or both. Default
   *  `"horizontal"`. */
  readonly orientation?: "horizontal" | "vertical" | "both";
  /** From the last item an arrow goes back to the first. Default true. */
  readonly wrap?: boolean;
  /** Removes the listeners and puts each item's tab order back as it was
   *  served. */
  readonly signal?: AbortSignal;
}

export interface RovingFocus {
  /** Moves focus to the next item (`1`) or the previous one (`-1`), by the
   *  group's `wrap`, as its arrows do. From a control in an item's row it
   *  moves from that row's item; from outside the group it focuses the
   *  item Tab would enter at. A page's `j` and `k` keys call this. */
  move(step: 1 | -1): void;
  /** The item Tab enters the group at, the one last used: a focus on a
   *  control in an item's row, such as its checkbox, makes it that row's
   *  item. A page's `x` key reads this. */
  current(): HTMLElement | undefined;
}

const DEFAULT_ITEMS = 'button, a[href], [role="option"]';
const record = instances();

/** The item `active` is, or the one item sharing its row: the nearest
 *  ancestor below `group` that holds exactly one item. */
function rowItem(
  group: HTMLElement,
  list: readonly HTMLElement[],
  active: Element | null,
): HTMLElement | undefined {
  if (active === null || !group.contains(active)) {
    return undefined;
  }
  for (let n: Element | null = active; n !== null && n !== group; n = n.parentElement) {
    const row = n;
    const inside = list.filter((i) => row.contains(i));
    if (inside.length > 0) {
      return inside.length === 1 ? inside[0] : undefined;
    }
  }
  return undefined;
}

/** Makes `group` one Tab stop over its items. A second call on the same
 *  group replaces the first. */
export function enhanceRovingFocus(
  group: HTMLElement,
  options: RovingFocusOptions = {},
): RovingFocus {
  const signal = record.replace(group, options.signal);
  if (signal === null) {
    return { move: () => undefined, current: () => undefined };
  }
  const selector = options.items ?? DEFAULT_ITEMS;
  const orientation = options.orientation ?? "horizontal";
  const wrap = options.wrap ?? true;
  const items = (): HTMLElement[] =>
    [...group.querySelectorAll<HTMLElement>(selector)].filter(
      (i) => i.closest("[hidden], [inert]") === null && !i.matches(":disabled"),
    );
  const listen = until(signal);
  // The tab order each item came with, put back on abort.
  const served = new Map<HTMLElement, string>();
  const keep = (i: HTMLElement): void => {
    const at = i.getAttribute("tabindex");
    if (at !== null && !served.has(i)) {
      served.set(i, at);
    }
  };
  for (const i of group.querySelectorAll<HTMLElement>(selector)) {
    keep(i);
  }

  /** One item takes Tab: the one given, else the one that had it, else the first. */
  const settle = (current?: HTMLElement): void => {
    const list = items();
    const keep = current ?? list.find((i) => i.tabIndex === 0) ?? list[0];
    for (const i of group.querySelectorAll<HTMLElement>(selector)) {
      setAttr(i, "tabindex", i === keep ? "0" : "-1");
    }
  };
  settle();

  const current = (): HTMLElement | undefined => items().find((i) => i.tabIndex === 0);
  const go = (to: HTMLElement | undefined): void => {
    if (to !== undefined) {
      settle(to);
      to.focus();
    }
  };
  const step = (list: readonly HTMLElement[], at: number, by: 1 | -1): number => {
    const to = at + by;
    if (to >= 0 && to < list.length) {
      return to;
    }
    return wrap ? (to + list.length) % list.length : at;
  };

  // An item added later, such as a list's next page or a live row, would be
  // a Tab stop of its own, and one put back after it left with the stop
  // would be a second; one that leaves, or is hidden, with the stop hands it on.
  const added = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!isHTML(node)) {
          continue;
        }
        for (const i of [node, ...node.querySelectorAll<HTMLElement>(selector)]) {
          if (!i.matches(selector)) {
            continue;
          }
          if (i.hasAttribute("tabindex")) {
            keep(i);
          } else {
            i.tabIndex = -1;
          }
        }
      }
    }
    const stops = items().filter((i) => i.tabIndex === 0);
    if (stops.length !== 1) {
      settle(stops.find((i) => i === group.ownerDocument.activeElement) ?? stops[0]);
    }
  });
  added.observe(group, {
    childList: true,
    subtree: true,
    attributeFilter: ["hidden", "inert", "disabled"],
  });

  const back = new Set(
    orientation === "vertical"
      ? ["ArrowUp"]
      : orientation === "both"
        ? ["ArrowLeft", "ArrowUp"]
        : ["ArrowLeft"],
  );
  const forth = new Set(
    orientation === "vertical"
      ? ["ArrowDown"]
      : orientation === "both"
        ? ["ArrowRight", "ArrowDown"]
        : ["ArrowRight"],
  );

  group.addEventListener(
    "keydown",
    (e) => {
      // A key with a modifier is the browser's or the page's, such as
      // Alt+Left for Back.
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
        return;
      }
      const list = items();
      const at = list.indexOf(e.target as HTMLElement);
      if (at < 0) {
        return;
      }
      // In a right-to-left group the inline arrows run the other way.
      const rtl = getComputedStyle(group).direction === "rtl";
      let key = e.key;
      if (rtl && (key === "ArrowLeft" || key === "ArrowRight")) {
        key = key === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
      }
      let next: number;
      if (forth.has(key)) {
        next = step(list, at, 1);
      } else if (back.has(key)) {
        next = step(list, at, -1);
      } else if (key === "Home") {
        next = 0;
      } else if (key === "End") {
        next = list.length - 1;
      } else {
        return;
      }
      // An arrow with nowhere to go scrolls the page as it would without
      // the group; Home and End always name an item, even the focused one.
      if (next === at && key !== "Home" && key !== "End") {
        return;
      }
      e.preventDefault();
      go(list[next]);
    },
    listen,
  );
  // A press or a focus on an item, or on a control in its row, makes that
  // item the one Tab returns to, so `current()` names the row the person is
  // on. A press is heard as a click too, since macOS Safari focuses no
  // pressed checkbox or link; a press that moved no focus then focuses the
  // row's item, so `move()` steps from the row. The capture reading runs
  // before the row's own handlers, so focus one of them moved is left there,
  // and a move to another row's item settles there, not on the pressed row.
  const reach = (e: Event): HTMLElement | undefined => {
    const at = rowItem(group, items(), isElement(e.target) ? e.target : null);
    if (at !== undefined) {
      settle(at);
    }
    return at;
  };
  group.addEventListener("focusin", reach, listen);
  let pressed: Element | null = null;
  group.addEventListener(
    "click",
    () => {
      pressed = group.ownerDocument.activeElement;
    },
    until(signal, true),
  );
  group.addEventListener(
    "click",
    (e) => {
      const active = group.ownerDocument.activeElement;
      if (active !== pressed && rowItem(group, items(), active) !== undefined) {
        return;
      }
      const at = reach(e);
      // The press, not the focus, decides any scroll: a group that moves to
      // its pressed item, as a tab strip glides, would be jumped there first.
      if (at !== undefined && active === pressed && rowItem(group, items(), active) !== at) {
        at.focus({ preventScroll: true });
      }
    },
    listen,
  );
  signal.addEventListener(
    "abort",
    () => {
      added.disconnect();
      for (const i of group.querySelectorAll<HTMLElement>(selector)) {
        const at = served.get(i);
        if (at === undefined) {
          i.removeAttribute("tabindex");
        } else {
          i.setAttribute("tabindex", at);
        }
      }
    },
    { once: true },
  );
  return {
    move: (by) => {
      if (signal.aborted) {
        return;
      }
      const list = items();
      const from = rowItem(group, list, group.ownerDocument.activeElement);
      const at = from === undefined ? -1 : list.indexOf(from);
      go(at < 0 ? (current() ?? list[0]) : list[step(list, at, by)]);
    },
    current,
  };
}
