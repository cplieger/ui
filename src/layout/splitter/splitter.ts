/**
 * splitter.ts — `enhanceSplitter()` makes a handle between two panes a
 * window splitter: a pointer drags it, the arrow keys, Home and End move it,
 * Enter can close and restore a pane, and the host hears the primary pane's
 * size on each move and once per finished gesture.
 * @module
 */

import { instances, until, whenAborted } from "../../core/lifetime/lifetime.js";
import { SLOP } from "../../core/press/slop.js";

export interface SplitterOptions {
  /** "vertical": a handle between side-by-side panes, moved along x with Left
   *  and Right. "horizontal": between stacked panes, moved along y with Up and
   *  Down. Written to aria-orientation. */
  readonly orientation: "vertical" | "horizontal";
  /** Where the primary pane is on screen: "before" is left or top, "after" is
   *  right or bottom. Moving the handle away from it grows it. */
  readonly primary: "before" | "after";
  /** The primary pane's size now, in CSS px. */
  readonly size: () => number;
  /** The length the primary pane's size is a share of, in CSS px: the two
   *  panes together along the handle's axis. The aria values are percentages
   *  of it, read with size() at each move and refresh; while it is not a
   *  positive number, as on a handle not laid out, no aria value is written. */
  readonly span: () => number;
  /** Its allowed range now, in CSS px; read at each gesture and each refresh. */
  readonly limits: () => { readonly min: number; readonly max: number };
  /** Each drag position (at most once per animation frame) and each key step:
   *  the size to show, clamped to the limits except past a collapse grace,
   *  where it is the size the pointer asks for, never under 0. */
  readonly onMove: (size: number) => void;
  /** Once per finished gesture: a release after a drag that travelled, the
   *  release of an arrow key (a held key commits once), Home, End, Enter's
   *  restore, or blur with a key step pending. */
  readonly onCommit: (size: number) => void;
  /** One arrow press, in CSS px. Default: the root font size (1rem). */
  readonly step?: number;
  /** The spoken value, written to aria-valuetext. Default: none. */
  readonly valueText?: (size: number) => string;
  /** A double-click on the handle. Default: none. */
  readonly onReset?: () => void;
  /** Lets a pane close: a drag released more than `grace` px past a pane's
   *  minimum, or Enter, calls onCollapse with that pane; returning false
   *  refuses the close. `restore` names what reopens a closed pane: "handle"
   *  keeps the handle beside it and Enter toggles, "host" means a close takes
   *  the handle out of the layout and the host reopens the pane, so Enter is
   *  left to the page. */
  readonly collapse?: {
    readonly restore: "handle" | "host";
    readonly grace: number;
    readonly onCollapse: (pane: "primary" | "secondary") => boolean;
  };
  /** Removes the listeners and ends a drag in progress. */
  readonly signal?: AbortSignal;
}

export interface Splitter {
  /** Re-reads size(), span() and limits() and writes the aria values that
   *  changed, for a host whose limits move with the window or whose size
   *  another control set. */
  refresh(): void;
  /** Ends a press, a drag and an arrow run not yet committed with no call
   *  back, then rewrites the aria values as refresh() does; the splitter stays
   *  live, that pointer's later moves and release are ignored, and after the
   *  abort it does nothing. */
  cancel(): void;
}

type Pane = "primary" | "secondary";

interface Limits {
  readonly min: number;
  readonly max: number;
}

interface Drag {
  readonly id: number;
  /** The pointer's coordinate along the axis at the press. */
  readonly from: number;
  readonly start: number;
  readonly lim: Limits;
  readonly gesture: AbortController;
  moving: boolean;
  /** The size the pointer asks for, unclamped. */
  raw: number;
  shown: number;
  frame: number;
  zone: Pane | null;
  /** Whether the drag has been past a grace. */
  dipped: boolean;
}

const PRESSED = "data-cp-pressed";
const DRAGGING = "data-cp-dragging";
const COLLAPSING = "data-cp-collapsing";
const WRITES = [
  "role",
  "aria-orientation",
  "tabindex",
  "aria-valuenow",
  "aria-valuemin",
  "aria-valuemax",
  "aria-valuetext",
] as const;
const record = instances();

const clamp = (n: number, { min, max }: Limits): number => Math.min(max, Math.max(min, n));

const named = (el: Element, name: string): boolean => (el.getAttribute(name) ?? "").trim() !== "";

function check(handle: HTMLElement, o: SplitterOptions): Window {
  const fail = (what: string): never => {
    throw new TypeError(`splitter: ${what}`);
  };
  if (!named(handle, "aria-label") && !named(handle, "aria-labelledby")) {
    fail("the handle needs aria-label or aria-labelledby, named after the primary pane");
  }
  if (!named(handle, "aria-controls")) {
    fail("the handle needs aria-controls naming the primary pane");
  }
  if (!["vertical", "horizontal"].includes(o.orientation)) {
    fail(`orientation is "vertical" or "horizontal", not ${o.orientation}`);
  }
  if (!["before", "after"].includes(o.primary)) {
    fail(`primary is "before" or "after", not ${o.primary}`);
  }
  if (typeof o.span !== "function") {
    fail(`span is a function, not ${typeof o.span}`);
  }
  if (o.step !== undefined && !(Number.isFinite(o.step) && o.step > 0)) {
    fail(`step is a positive number of px, not ${String(o.step)}`);
  }
  const restore = o.collapse?.restore;
  if (o.collapse !== undefined && restore !== "handle" && restore !== "host") {
    fail(`collapse.restore is "handle" or "host", not ${String(restore)}`);
  }
  const grace = o.collapse?.grace;
  if (grace !== undefined && !(Number.isFinite(grace) && grace >= 0)) {
    fail(`collapse.grace is 0 or more px, not ${String(grace)}`);
  }
  return handle.ownerDocument.defaultView ?? fail("the handle's document has no window");
}

/**
 * Makes `handle`, labelled and with `aria-controls` naming the primary pane, a
 * focusable `role="separator"` carrying that pane's size and range.
 * `data-cp-pressed` marks a press from the press to its release or cancel,
 * `data-cp-dragging` the same press from 8px of travel;
 * `data-cp-collapsing` names the pane a release would close. The host sizes
 * and stores the pane in `onMove` and `onCommit`. Throws a `TypeError` before
 * any write on unusable markup or options; a second call replaces the first.
 */
export function enhanceSplitter(handle: HTMLElement, options: SplitterOptions): Splitter {
  const win = check(handle, options);
  const { orientation, primary, size, span, limits, onMove, onCommit, valueText, collapse } =
    options;
  const ends = record.replace(handle, options.signal);
  if (ends === null) {
    return { refresh: () => undefined, cancel: () => undefined };
  }
  const served = WRITES.map((name) => [name, handle.getAttribute(name)] as const);
  const listen = until(ends);
  const vertical = orientation === "vertical";
  const grows = primary === "before" ? 1 : -1;
  const arrows: Readonly<Record<string, number>> = vertical
    ? { ArrowLeft: -1, ArrowRight: 1 }
    : { ArrowUp: -1, ArrowDown: 1 };
  let drag: Drag | null = null;
  // The size of an arrow run not yet committed.
  let run: number | null = null;
  // The size from before a close this element made, for Enter to restore.
  let restore: number | null = null;

  // A same-value write still queues a mutation record, and in Blink a tabindex
  // one on the focused element forces any pending style update
  // (`Element::AttributeChanged`,
  // https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/dom/element.cc).
  const put = (name: string, value: string): void => {
    if (handle.getAttribute(name) !== value) {
      handle.setAttribute(name, value);
    }
  };
  // A closable pane's range is 0 to 100, a closed pane on either side, and a
  // size past the range widens it, so aria-valuenow never falls outside the
  // range a screen reader announces.
  const write = (n: number, lim: Limits): void => {
    const whole = span();
    if (!(Number.isFinite(whole) && whole > 0)) {
      return;
    }
    const share = (px: number): number => Math.round((px / whole) * 1000) / 10;
    const now = share(n);
    const [low, high] = collapse === undefined ? [share(lim.min), share(lim.max)] : [0, 100];
    put("aria-valuenow", String(now));
    put("aria-valuemin", String(Math.min(low, now)));
    put("aria-valuemax", String(Math.max(high, now)));
    if (valueText !== undefined) {
      put("aria-valuetext", valueText(n));
    }
  };
  const show = (n: number, lim: Limits): void => {
    write(n, lim);
    onMove(n);
  };
  const commit = (n: number): void => {
    restore = null;
    onCommit(n);
  };
  const commitRun = (): void => {
    if (run !== null) {
      const n = run;
      run = null;
      commit(n);
    }
  };
  const refresh = (): void => {
    if (!ends.aborted) {
      write(size(), limits());
    }
  };

  put("role", "separator");
  put("aria-orientation", orientation);
  put("tabindex", "0");
  write(size(), limits());

  const place = (d: Drag): number => {
    const { min, max } = d.lim;
    const grace = collapse?.grace ?? Number.POSITIVE_INFINITY;
    d.zone = d.raw < min - grace ? "primary" : d.raw > max + grace ? "secondary" : null;
    d.dipped ||= d.zone !== null;
    if (d.zone === "primary") {
      return Math.max(0, d.raw);
    }
    return d.zone === "secondary" ? d.raw : clamp(d.raw, d.lim);
  };
  const paint = (d: Drag): void => {
    d.frame = 0;
    const n = place(d);
    if (d.zone === null) {
      handle.removeAttribute(COLLAPSING);
    } else {
      put(COLLAPSING, d.zone);
    }
    if (n !== d.shown) {
      d.shown = n;
      show(n, d.lim);
    }
  };
  const stop = (): void => {
    const d = drag;
    if (d !== null) {
      drag = null;
      win.cancelAnimationFrame(d.frame);
      d.gesture.abort();
      handle.removeAttribute(PRESSED);
      handle.removeAttribute(DRAGGING);
      handle.removeAttribute(COLLAPSING);
      if (handle.hasPointerCapture(d.id)) {
        handle.releasePointerCapture(d.id);
      }
    }
  };

  const abandon = (d: Drag): void => {
    stop();
    if (d.shown !== d.start) {
      show(d.start, d.lim);
    }
  };

  const move = (e: PointerEvent): void => {
    const d = drag;
    if (d?.id !== e.pointerId) {
      return;
    }
    // No button down: the release went where the window got no pointerup.
    if (e.buttons === 0) {
      abandon(d);
      return;
    }
    const travel = (vertical ? e.clientX : e.clientY) - d.from;
    if (!d.moving) {
      if (Math.abs(travel) < SLOP) {
        return;
      }
      d.moving = true;
      put(DRAGGING, "");
    }
    d.raw = d.start + grows * travel;
    if (d.frame === 0) {
      d.frame = win.requestAnimationFrame(() => {
        paint(d);
      });
    }
  };
  const release = (e: PointerEvent): void => {
    const d = drag;
    if (d?.id !== e.pointerId) {
      return;
    }
    if (d.frame !== 0) {
      win.cancelAnimationFrame(d.frame);
      paint(d);
    }
    stop();
    if (!d.moving) {
      return;
    }
    if (d.zone !== null && collapse?.onCollapse(d.zone) === true) {
      restore = d.start;
      refresh();
      return;
    }
    // A drag past a grace was a close: released inside the range, or refused,
    // it keeps the start size. Held past a limit inside the grace, it keeps
    // that limit.
    const held = d.raw < d.lim.min || d.raw > d.lim.max;
    const keep = d.zone === null && (!d.dipped || held) ? d.shown : d.start;
    if (keep !== d.shown) {
      show(keep, d.lim);
    }
    commit(keep);
  };
  const lost = (e: PointerEvent): void => {
    const d = drag;
    if (d?.id === e.pointerId) {
      abandon(d);
    }
  };

  handle.addEventListener(
    "pointerdown",
    (e) => {
      if (drag !== null) {
        if (drag.id !== e.pointerId) {
          return;
        }
        // A new press from the dragging pointer: its release never reached the window.
        abandon(drag);
      }
      if (e.button !== 0 || !e.isPrimary) {
        return;
      }
      // No text selection and no focus move under the dragging pointer.
      e.preventDefault();
      commitRun();
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the browser no longer tracks throws; the window
        // listeners below still follow it.
      }
      const start = size();
      const d: Drag = {
        id: e.pointerId,
        from: vertical ? e.clientX : e.clientY,
        start,
        lim: limits(),
        gesture: new AbortController(),
        moving: false,
        raw: start,
        shown: start,
        frame: 0,
        zone: null,
        dipped: false,
      };
      drag = d;
      handle.setAttribute(PRESSED, "");
      const gesture = { passive: true, signal: d.gesture.signal };
      win.addEventListener("pointermove", move, gesture);
      win.addEventListener("pointerup", release, gesture);
      win.addEventListener("pointercancel", lost, gesture);
    },
    listen,
  );

  handle.addEventListener(
    "keydown",
    (e) => {
      if (drag !== null || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
        return;
      }
      const lim = limits();
      const now = run ?? size();
      const dir = Object.hasOwn(arrows, e.key) ? arrows[e.key] : undefined;
      if (dir !== undefined) {
        e.preventDefault();
        const step =
          options.step ??
          parseFloat(win.getComputedStyle(handle.ownerDocument.documentElement).fontSize);
        const to = clamp(now + grows * dir * step, lim);
        if (to !== now) {
          run = to;
          show(to, lim);
        }
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const to = e.key === "Home" ? lim.min : lim.max;
        const pending = run !== null;
        run = null;
        if (to !== now) {
          show(to, lim);
        }
        if (to !== now || pending) {
          commit(to);
        }
      } else if (e.key === "Enter" && collapse?.restore === "handle") {
        // An auto-repeat is still claimed, so a page's own Enter does not
        // fire partway through the press, but toggles nothing.
        e.preventDefault();
        if (e.repeat) {
          return;
        }
        commitRun();
        // Under the minimum the primary pane is closed, over the maximum the
        // secondary one is.
        if (now < lim.min || now > lim.max) {
          const to = clamp(restore ?? (now < lim.min ? lim.min : lim.max), lim);
          show(to, lim);
          commit(to);
        } else if (collapse.onCollapse("primary")) {
          restore = now;
          refresh();
        }
      }
    },
    listen,
  );
  handle.addEventListener(
    "keyup",
    (e) => {
      if (Object.hasOwn(arrows, e.key)) {
        commitRun();
      }
    },
    listen,
  );
  handle.addEventListener("blur", commitRun, listen);
  handle.addEventListener(
    "dblclick",
    () => {
      if (options.onReset !== undefined) {
        restore = null;
        options.onReset();
        refresh();
      }
    },
    listen,
  );

  whenAborted(ends, () => {
    stop();
    run = null;
    for (const [name, value] of served) {
      if (value === null) {
        handle.removeAttribute(name);
      } else {
        put(name, value);
      }
    }
  });
  return {
    refresh,
    cancel: () => {
      if (!ends.aborted) {
        stop();
        run = null;
        refresh();
      }
    },
  };
}
