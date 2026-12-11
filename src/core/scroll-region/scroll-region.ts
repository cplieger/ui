/**
 * scroll-region.ts — `enhanceScrollRegion()` makes a box that scrolls its
 * content, such as the flush panel round a wide table, a named region and
 * a stop for the keyboard only while the content overflows it.
 * @module
 * @internal
 */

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
 * While `scroller`'s content overflows it, in either axis, it carries
 * `tabindex="0"`, `role="region"` and a name, so the arrow keys scroll it
 * in every browser (Safari makes no scroller a stop by itself). Content
 * that fits gives back the attributes the page wrote, once focus leaves
 * the scroller, so a box that comes to fit never drops focus to the page.
 * They start on, so a page can focus a box it is still inserting. A value
 * the page writes later becomes its own and is never rewound. With no
 * `ResizeObserver`, as outside a browser, the call does nothing. The watch
 * ends once the box leaves the document.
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
    if (value === null || value === undefined) {
      scroller.removeAttribute(name);
    } else {
      scroller.setAttribute(name, value);
    }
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
  let placed = false;
  let stopWatching = (): void => undefined;
  const sync = (): void => {
    if (!scroller.isConnected) {
      // A removed box ends the watch; one not yet inserted waits for it.
      if (placed) {
        stopWatching();
      }
      return;
    }
    placed = true;
    const over =
      scroller.scrollWidth > scroller.clientWidth || scroller.scrollHeight > scroller.clientHeight;
    if (over) {
      on();
    } else if (scroller === scroller.ownerDocument.activeElement) {
      // A window losing focus fires focusout with the box still active, so
      // sync runs again and holds on until focus really moves.
      if (!held) {
        held = true;
        scroller.addEventListener(
          "focusout",
          () => {
            held = false;
            sync();
          },
          { once: true, ...(signal === undefined ? {} : { signal }) },
        );
      }
    } else {
      restore();
    }
  };
  on();
  const resized = new RO(sync);
  const watchChildren = (): void => {
    resized.observe(scroller);
    for (const child of scroller.children) {
      resized.observe(child);
    }
  };
  watchChildren();
  // A text or a row added inside the content moves its overflow without
  // resizing the box; one read a frame keeps a stream of them from forcing
  // a layout each.
  let frame = 0;
  const changed = new MO(() => {
    watchChildren();
    if (frame === 0) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        sync();
      });
    }
  });
  changed.observe(scroller, { childList: true, characterData: true, subtree: true });
  if (namedBy !== null) {
    changed.observe(namedBy, { attributeFilter: [...NAMES] });
  }
  stopWatching = (): void => {
    resized.disconnect();
    changed.disconnect();
    cancelAnimationFrame(frame);
  };
  signal?.addEventListener(
    "abort",
    () => {
      stopWatching();
      restore();
    },
    { once: true },
  );
}
