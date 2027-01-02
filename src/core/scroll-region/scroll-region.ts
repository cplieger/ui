/**
 * scroll-region.ts — `enhanceScrollRegion()` makes a box that scrolls its
 * content, such as the flush panel round a wide table, a named region and
 * a stop for the keyboard only while the content overflows it.
 * @module
 * @internal
 */

import { apply, frameRead, type Write } from "../measure/measure.js";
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
 * has left, the page's own attributes come back, but for a name on a `div`,
 * `pre`, `code` or `span` without a role, which waits for the region. A value
 * the page writes later is never rewound. With no `ResizeObserver` the call does nothing;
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
  /** At rest the box is no region. A name on a box that says no role of its
   *  own is one no reader has to say, so it waits until the box is one. */
  const off = (): void => {
    adopt();
    const mute = own.get("role") === null && scroller.matches("div, pre, code, span");
    for (const [name, value] of own) {
      const held = mute && value !== null && NAMES.some((n) => n === name);
      put(name, held ? null : value, held);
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
  const follow = (over: boolean): void => {
    if (over) {
      on();
    } else if (scroller !== scroller.ownerDocument.activeElement) {
      off();
    }
  };
  const read = (): Write | undefined => {
    if (!scroller.isConnected) {
      return undefined;
    }
    const over =
      scroller.scrollWidth > scroller.clientWidth || scroller.scrollHeight > scroller.clientHeight;
    return () => {
      follow(over);
    };
  };
  const check = frameRead(scroller, read);
  const sync = (): void => {
    check.queue();
  };
  // The box keeps its stop while it has focus, and its own focusout checks
  // at once. A window losing focus fires focusout with the box still active,
  // so the check holds on until focus really moves.
  scroller.addEventListener(
    "focusout",
    (e) => {
      if (e.target === scroller) {
        check.cancel();
        apply(read());
      }
    },
    signal === undefined ? {} : { signal },
  );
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
  // A text or a row added inside the content can change its overflow without
  // resizing the box or any child it watches.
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
      check.cancel();
      resized.disconnect();
      changed.disconnect();
      restore();
    },
    { once: true },
  );
}
