/**
 * tabs.ts — `enhanceTabs()` runs a `.cp-tabs` strip. A tablist is the
 * WAI-ARIA tabs pattern: the selected tab is the one Tab stop, the arrows,
 * Home and End move along the tabs, and each tab shows its own panel. A nav
 * of links keeps the current link (`aria-current="page"`) the app sets.
 * Either way it stays in view under the pill from `@cplieger/ui/pill`.
 * @module
 */

import { reducedMotion, until, whenAborted } from "../../core/lifetime/lifetime.js";
import { apply, frameRead, type Write } from "../../core/measure/measure.js";
import { enhancePill } from "../../core/pill/pill.js";
import { enhanceRovingFocus } from "../../core/roving-focus/roving-focus.js";
import { safely } from "../../core/safely/safely.js";
import { byId, setAttr } from "../../core/tree/tree.js";
import { isElement, isNode, windowOf } from "../../core/realm/realm.js";

export interface TabsOptions {
  /** `"automatic"` selects the tab focus moves to, for panels already on
   *  the page. `"manual"` moves focus only, and Enter, Space or a press
   *  selects, for a panel that loads once chosen. Default `"automatic"`.
   *  A nav's links are followed, so it has no activation. */
  readonly activation?: "automatic" | "manual";
  /** Runs when a press or a key selects another tab, with that tab's panel
   *  (null when it has none), after the panel is shown. Never on a nav. */
  readonly onSelect?: (tab: HTMLElement, panel: HTMLElement | null) => void;
  /** Removes the listeners and the pill. */
  readonly signal?: AbortSignal;
}

export interface Tabs {
  /** The selected tab or current link, or null when the strip holds none. */
  readonly selected: HTMLElement | null;
  /** Selects `tab`, shows its panel and scrolls the strip to it without
   *  `onSelect`, as when Back restores the tab the URL names. On a nav it
   *  makes that link the one `aria-current="page"`, for a router that
   *  changes the view in place. A tab outside the strip is ignored. */
  select(tab: HTMLElement): void;
}

const TAB = ':scope > [role="tab"]';
const LINK = ":scope > a";

interface Declared {
  readonly styled: boolean;
  readonly was: string;
  readonly priority: string;
  /** The reveals of the strip whose temporary behaviour stands. */
  reveals: number;
}
// A strip's own scroll-behavior while the reveals' temporary ones stand.
const declared = new WeakMap<HTMLElement, Declared>();
// The number of each strip's latest selection or started reveal, from
// whichever enhancement of it: a reveal whose read came before it is moot.
const turns = new WeakMap<HTMLElement, number>();

const turnOn = (list: HTMLElement): number => {
  const turn = (turns.get(list) ?? 0) + 1;
  turns.set(list, turn);
  return turn;
};

/** Gives `list` a reveal's temporary scroll-behavior. It is important so a
 *  stylesheet's important one cannot override it. */
function declare(list: HTMLElement, behavior: string): void {
  let own = declared.get(list);
  if (own === undefined) {
    own = {
      styled: list.hasAttribute("style"),
      was: list.style.getPropertyValue("scroll-behavior"),
      priority: list.style.getPropertyPriority("scroll-behavior"),
      reveals: 0,
    };
    declared.set(list, own);
  }
  list.style.setProperty("scroll-behavior", behavior, "important");
  own.reveals += 1;
}

/** Ends a reveal's temporary scroll-behavior, and puts back `list`'s own
 *  once no other reveal's stands. */
function undeclare(list: HTMLElement): void {
  const own = declared.get(list);
  if (own === undefined) {
    return;
  }
  own.reveals -= 1;
  if (own.reveals > 0) {
    return;
  }
  declared.delete(list);
  if (own.was === "") {
    list.style.removeProperty("scroll-behavior");
  } else {
    list.style.setProperty("scroll-behavior", own.was, own.priority);
  }
  // Clearing the last declaration leaves style="" behind. Reading the
  // attribute writes the pending inline style first, so the removal stays.
  if (!own.styled && list.getAttribute("style") === "") {
    list.removeAttribute("style");
  }
}

/**
 * `list` is a `role="tablist"` whose `role="tab"` children name their
 * panels by `aria-controls`, or a `<nav>` of links. In a tablist the tab
 * marked `aria-selected="true"` starts selected, else the first, and every
 * other tab's panel is hidden. A nav keeps its current link, or none.
 */
export function enhanceTabs(list: HTMLElement, options: TabsOptions = {}): Tabs {
  const { onSelect, signal } = options;
  const manual = options.activation === "manual";
  const links = list.getAttribute("role") !== "tablist";
  const item = links ? LINK : TAB;
  const listen = until(signal);
  const tabs = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>(item)];
  const tabOf = (t: EventTarget | null): HTMLElement | null => {
    const tab = isElement(t) ? t.closest<HTMLElement>(links ? "a" : '[role="tab"]') : null;
    return tab?.parentElement === list ? tab : null;
  };
  const panelOf = (tab: HTMLElement): HTMLElement | null => {
    const id = tab.getAttribute("aria-controls");
    return id === null ? null : byId(list, id);
  };
  const selected = (): HTMLElement | null =>
    tabs().find((t) =>
      links
        ? t.getAttribute("aria-current") === "page"
        : t.getAttribute("aria-selected") === "true",
    ) ?? null;

  const show = (tab: HTMLElement): void => {
    for (const t of tabs()) {
      const on = t === tab;
      if (links) {
        setAttr(t, "aria-current", on ? "page" : null);
        continue;
      }
      setAttr(t, "aria-selected", String(on));
      setAttr(t, "tabindex", on ? "0" : "-1");
      const panel = panelOf(t);
      if (panel !== null) {
        setAttr(panel, "hidden", on ? null : "");
      }
    }
  };
  // Only the strip scrolls, never the page (as scrollIntoView would), so a
  // tab Back restores in a strip off screen leaves the page where it was.
  // Only a press or a key glides, since nothing animates on load (design.md
  // "Motion"). A tab wider than the strip shows its reading start. The tab
  // stops at the strip's padding, as at rest, so the pill's corner keeps the
  // same inset on both edges and nests in the strip's.
  const aim = (glide: boolean): Write | undefined => {
    const since = turns.get(list);
    const tab = selected();
    // A strip with no box (in a closed dialog or a hidden panel) measures 0
    // at both edges; the observer reveals once it has a width.
    if (tab === null || list.clientWidth === 0) {
      return undefined;
    }
    const pad = getComputedStyle(list);
    const port = list.getBoundingClientRect();
    const edge = port.left + list.clientLeft;
    const left = edge + parseFloat(pad.paddingLeft);
    const right = edge + list.clientWidth - parseFloat(pad.paddingRight);
    const box = tab.getBoundingClientRect();
    const past = box.right - right;
    const before = box.left - left;
    let dx: number;
    if (list.matches(":dir(rtl)")) {
      dx = past > 0 ? past : Math.min(0, Math.max(before, past));
    } else {
      dx = before < 0 ? before : Math.max(0, Math.min(past, before));
    }
    // Writing even a zero delta would stop a scroll the strip is running.
    if (dx === 0) {
      return undefined;
    }
    // Firefox never runs a smooth scroll of a strip off screen, so that one jumps.
    const seen = port.bottom > 0 && port.top < windowOf(list).innerHeight;
    const to = list.scrollLeft + dx;
    const behavior = glide && seen && !reducedMotion() ? "smooth" : "auto";
    const doc = list.ownerDocument;
    // In stages, so every strip's temporary behaviour is set before any
    // strip scrolls, and the strip's own comes back after every scroll.
    return () => {
      if (turns.get(list) !== since) {
        return undefined;
      }
      const mine = turnOn(list);
      declare(list, behavior);
      // A selection or an abort since makes the scroll moot, and so can a
      // reaction to setting the behaviour again. A strip moved to another
      // document since is measured again there.
      const live = (): boolean =>
        turns.get(list) === mine && signal?.aborted !== true && list.isConnected;
      return () => {
        safely(
          () => {
            // Another reveal of the strip since may have set its own behaviour.
            if (live() && list.style.getPropertyValue("scroll-behavior") !== behavior) {
              list.style.setProperty("scroll-behavior", behavior, "important");
            }
            if (!live()) {
              return;
            }
            if (list.ownerDocument !== doc) {
              revealing.queue();
              return;
            }
            // The scrollLeft setter, never scrollBy() or scrollTo(): in WebKit those
            // cancel the page's pending scroll to a focused element and the setter
            // does not (Element::scrollTo and setScrollLeft in
            // https://github.com/WebKit/WebKit/blob/a9c38fef44566a736c188f0cbeabd8203a1b0879/Source/WebCore/dom/Element.cpp).
            list.scrollLeft = to;
          },
          () => undefined,
        );
        return () => {
          undeclare(list);
        };
      };
    };
  };
  const revealing = frameRead(list, () => aim(false));
  // A reveal at once, which may start a glide, makes a resize's reveal in
  // the shared frame moot.
  const reveal = (glide: boolean): void => {
    revealing.cancel();
    turnOn(list);
    apply(aim(glide));
  };
  const pick = (tab: HTMLElement, glide: boolean): void => {
    show(tab);
    reveal(glide);
  };
  const choose = (tab: HTMLElement): void => {
    if (tab === selected()) {
      return;
    }
    pick(tab, true);
    onSelect?.(tab, panelOf(tab));
  };

  const first = links ? undefined : (selected() ?? tabs()[0]);
  if (first !== undefined) {
    show(first);
  }
  // The strip's first box, at the start or once it is first shown, and
  // every resize after it, reveal the selected tab. Its tabs are observed
  // too: a strip held to its width keeps its size while a tab grows, as
  // when its font arrives.
  const sized = new ResizeObserver(() => {
    revealing.queue();
  });
  sized.observe(list);
  for (const t of tabs()) {
    sized.observe(t);
  }
  // A router that moves aria-current itself, as after a press, gets the
  // gliding reveal a press gets.
  const current = new MutationObserver(() => {
    reveal(true);
  });
  if (links) {
    current.observe(list, { subtree: true, attributeFilter: ["aria-current"] });
  }
  whenAborted(signal, () => {
    revealing.cancel();
    sized.disconnect();
    current.disconnect();
  });
  enhancePill(list, signal === undefined ? {} : { signal });
  const api: Tabs = {
    get selected() {
      return selected();
    },
    select(tab) {
      if (tabOf(tab) === tab) {
        pick(tab, false);
      }
    },
  };
  // Each link is its own Tab stop and its press is followed.
  if (links) {
    return api;
  }
  enhanceRovingFocus(list, { items: TAB, ...(signal === undefined ? {} : { signal }) });

  list.addEventListener(
    "click",
    (e) => {
      const tab = tabOf(e.target);
      if (tab !== null) {
        choose(tab);
      }
    },
    listen,
  );
  if (!manual) {
    list.addEventListener(
      "focusin",
      (e) => {
        const tab = tabOf(e.target);
        if (tab !== null) {
          choose(tab);
        }
      },
      listen,
    );
  }
  // Focus that comes back to the list lands on the selected tab, not on the
  // one last arrowed to (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/).
  list.addEventListener(
    "focusout",
    (e) => {
      const to = e.relatedTarget;
      const tab = selected();
      if (tab !== null && !(isNode(to) && list.contains(to))) {
        for (const t of tabs()) {
          setAttr(t, "tabindex", t === tab ? "0" : "-1");
        }
      }
    },
    listen,
  );

  return api;
}
