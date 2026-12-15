/**
 * scroll-region.ts — `enhanceScrollRegion()` makes a box that scrolls its
 * content, such as the flush panel round a wide table, a named region and
 * a stop for the keyboard only while the content overflows it.
 * @module
 * @internal
 */

import { measure } from "../measure/measure.js";
import { setAttr } from "../tree/tree.js";

export interface ScrollRegionOptions {
  /** The region's name, when the scroller has no `aria-labelledby` or
   *  `aria-label` of its own. Default: the name of `namedBy`. */
  readonly label?: string;
  /** The element whose `aria-labelledby` or `aria-label` names the region,
   *  followed as it changes. Default: the scroller's first element child,
   *  such as the table a panel holds. */
  readonly namedBy?: Element | null;
  /** Stops the watch and gives back the attributes the page wrote. */
  readonly signal?: AbortSignal;
}

const STOP = ["tabindex", "role", "aria-labelledby", "aria-label"] as const;
const NAMES = ["aria-labelledby", "aria-label"] as const;
type Stop = (typeof STOP)[number];

interface Observers {
  readonly ResizeObserver?: typeof ResizeObserver;
  readonly MutationObserver?: typeof MutationObserver;
}

/**
 * While `scroller`'s content overflows it, it carries `tabindex="0"`,
 * `role="region"` and a name, so its arrow keys scroll it (Safari makes no
 * scroller a stop by itself). They start on; once the content fits and focus
 * has left, the page's own attributes come back, and a value the page writes
 * later is never rewound. With no `ResizeObserver` the call does nothing;
 * the watch lasts until `signal` aborts, across the box's removal and return.
 */
export function enhanceScrollRegion(
  scroller: HTMLElement,
  options: ScrollRegionOptions = {},
): void {
  const { label, signal } = options;
  const view = scroller.ownerDocument.defaultView as Observers | null;
  const RO = view?.ResizeObserver;
  const MO = view?.MutationObserver;
  if (signal?.aborted === true || RO === undefined || MO === undefined) {
    return;
  }
  const namedBy = options.namedBy === undefined ? scroller.firstElementChild : options.namedBy;
  const own = new Map<Stop, string | null>(STOP.map((name) => [name, scroller.getAttribute(name)]));
  // The values this call wrote in place of the page's; any other is the page's.
  const wrote = new Map<Stop, string | null>();
  const adopt = (): void => {
    for (const name of STOP) {
      const now = scroller.getAttribute(name);
      if (!wrote.has(name) || wrote.get(name) !== now) {
        own.set(name, now);
        wrote.delete(name);
      }
    }
  };
  const put = (name: Stop, value: string | null | undefined, mine: boolean): void => {
    setAttr(scroller, name, value ?? null);
    if (mine) {
      wrote.set(name, value ?? null);
    } else {
      wrote.delete(name);
    }
  };
  const restore = (): void => {
    adopt();
    for (const [name, value] of own) {
      put(name, value, false);
    }
  };
  const on = (): void => {
    adopt();
    put("tabindex", "0", true);
    put("role", "region", true);
    const named = NAMES.some((name) => own.get(name) !== null);
    for (const name of NAMES) {
      if (named) {
        put(name, own.get(name), false);
      } else if (label !== undefined) {
        put(name, name === "aria-label" ? label : null, true);
      } else {
        put(name, namedBy?.getAttribute(name), true);
      }
    }
  };
  let held = false;
  let stopped = false;
  const apply = (over: boolean): void => {
    if (over) {
      on();
    } else if (scroller === scroller.ownerDocument.activeElement) {
      // A window losing focus fires focusout with the box still active, so
      // the check runs again at once and holds on until focus really moves.
      if (!held) {
        held = true;
        scroller.addEventListener(
          "focusout",
          () => {
            held = false;
            read()?.();
          },
          { once: true, ...(signal === undefined ? {} : { signal }) },
        );
      }
    } else {
      restore();
    }
  };
  const read = (): (() => void) | undefined => {
    if (stopped || !scroller.isConnected) {
      return undefined;
    }
    const over =
      scroller.scrollWidth > scroller.clientWidth || scroller.scrollHeight > scroller.clientHeight;
    return () => {
      apply(over);
    };
  };
  // An observer's callback reading here would follow another region's writes.
  const sync = (): void => {
    measure(scroller, read);
  };
  on();
  const resized = new RO(sync);
  resized.observe(scroller);
  // observe() resets a watched target's last size and so reports it again.
  // https://drafts.csswg.org/resize-observer/#dom-resizeobserver-observe
  const watched = new Set<Element>();
  const watchChildren = (): void => {
    for (const child of watched) {
      if (child.parentElement !== scroller) {
        resized.unobserve(child);
        watched.delete(child);
      }
    }
    for (const child of scroller.children) {
      if (!watched.has(child)) {
        resized.observe(child);
        watched.add(child);
      }
    }
  };
  watchChildren();
  // A text or a row added inside the content moves its overflow, not the box.
  const changed = new MO(() => {
    watchChildren();
    sync();
  });
  changed.observe(scroller, { childList: true, characterData: true, subtree: true });
  if (namedBy !== null) {
    changed.observe(namedBy, { attributeFilter: [...NAMES] });
  }
  signal?.addEventListener(
    "abort",
    () => {
      stopped = true;
      resized.disconnect();
      changed.disconnect();
      restore();
    },
    { once: true },
  );
}
