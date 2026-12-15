/**
 * splitter.ts — `enhanceSplitter()` makes a handle between two panes a
 * window splitter: a pointer drags it, the arrow keys, Home and End move it,
 * Enter can close and restore a pane, a click opens a panel of step buttons,
 * and the host hears the primary pane's size on each move and once per
 * finished gesture.
 * @module
 */

import { instances, until, whenAborted } from "../../core/lifetime/lifetime.js";
import { SLOP } from "../../core/press/slop.js";
import { setAttr } from "../../core/tree/tree.js";
import { glyph } from "../../foundations/icons/glyph.js";
import type { IconName } from "../../foundations/icons/icons.js";
import { showPopoverAt } from "../../overlays/anchor/anchor.js";

/** A side of the handle on screen. */
export type SplitterSide = "left" | "right" | "top" | "bottom";

/** The step panel's button names; each one not given keeps its default. */
export interface SplitterWords {
  /** A step button's name. Default "Move divider left" and so on. */
  readonly move?: (toward: SplitterSide) => string;
  /** A close button's name. Default "Close left pane" and so on. */
  readonly close?: (pane: SplitterSide) => string;
  /** The restore button's name. Default "Restore left pane" and so on. */
  readonly restore?: (pane: SplitterSide) => string;
  /** The reset button's name. Default "Reset divider". */
  readonly reset?: string;
}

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
  /** Its allowed range now, in CSS px; read at each press, each drag frame,
   *  the release, each key and each refresh. */
  readonly limits: () => { readonly min: number; readonly max: number };
  /** Each drag position (at most once per animation frame) and each key step:
   *  the size to show, clamped to the limits except past a collapse grace,
   *  where it is the size the pointer asks for, never under 0. */
  readonly onMove: (size: number) => void;
  /** Once per finished gesture: a release after a drag that travelled and
   *  was not reverted, the release of an arrow key (a held key commits once),
   *  Home, End, Enter's restore, a step panel press, or blur with a key step
   *  pending. */
  readonly onCommit: (size: number) => void;
  /** The press size, when a drag that travelled is put back to it: a pointer
   *  cancel, cancel(), a release the window missed, a new press from the same
   *  pointer, a release after a dip past a grace, or a refused close. No
   *  onMove or onCommit is called for that revert. */
  readonly onRevert: (size: number) => void;
  /** One arrow press, in CSS px. Default: the root font size (1rem). */
  readonly step?: number;
  /** The spoken value, written to aria-valuetext. Default: none. */
  readonly valueText?: (size: number) => string;
  /** A double-click on the handle, or the step panel's Reset. Default: none. */
  readonly onReset?: () => void;
  /** Lets a pane close: a drag released more than `grace` px past a pane's
   *  minimum, Enter, or the step panel's Close calls onCollapse with that
   *  pane; returning false refuses the close. `restore` names what reopens a
   *  closed pane: "handle" keeps the handle beside it, Enter toggles and the
   *  panel offers Restore; "host" means a close takes the handle out of the
   *  layout and the host reopens the pane, so Enter is left to the page. */
  readonly collapse?: {
    readonly restore: "handle" | "host";
    readonly grace: number;
    readonly onCollapse: (pane: "primary" | "secondary") => boolean;
  };
  /** The step panel's button names, as a host's language words them. */
  readonly words?: SplitterWords;
  /** Removes the listeners and the step panel, and ends a drag in progress. */
  readonly signal?: AbortSignal;
}

export interface Splitter {
  /** Re-reads size(), span() and limits() and writes the aria values that
   *  changed, for a host whose limits move with the window or whose size
   *  another control set; a drag under way is clamped at its next frame. */
  refresh(): void;
  /** Ends a press, a drag and an arrow run not yet committed and closes the
   *  step panel, calling back only onRevert for a drag that travelled, then
   *  rewrites the aria values as refresh() does; the splitter stays live,
   *  that pointer's later moves and release are ignored, and after the abort
   *  it does nothing. */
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
  /** The limits as last read, at the press and then at each frame. */
  lim: Limits;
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

const MOVE: Readonly<Record<SplitterSide, IconName>> = {
  left: "arrow-left",
  right: "arrow-right",
  top: "arrow-up",
  bottom: "arrow-down",
};
/** A close points the way the divider goes, a restore the way it comes back. */
const TOWARD: Readonly<Record<SplitterSide, IconName>> = {
  left: "chevron-left",
  right: "chevron-right",
  top: "chevron-up",
  bottom: "chevron-down",
};
/** The default step words, which say up and down for top and bottom. */
const WAY: Readonly<Record<SplitterSide, string>> = {
  left: "left",
  right: "right",
  top: "up",
  bottom: "down",
};
/** How far under the release point the step panel opens, so a double-click's
 *  second press lands on the handle, not on the panel. */
const CLEAR = 8;
const ACROSS: Readonly<Record<SplitterSide, SplitterSide>> = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
};

/** One of the step panel's buttons; `key` is the same for the same button. */
interface Part {
  readonly key: string;
  readonly name: string;
  readonly icon: IconName;
  readonly act: () => void;
  /** A step button's way along the axis. */
  readonly dir?: -1 | 1;
}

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
  if (typeof o.onRevert !== "function") {
    fail(`onRevert is a function, not ${typeof o.onRevert}`);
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
 * focusable `role="separator"` with that pane's size and range, marked
 * `data-cp-pressed` while pressed, `data-cp-dragging` from 8px of travel and
 * `data-cp-collapsing` with the pane a release would close; a click opens a
 * step panel that takes no focus. Throws a `TypeError` before any write on
 * unusable markup or options; a second call replaces the first.
 */
export function enhanceSplitter(handle: HTMLElement, options: SplitterOptions): Splitter {
  const win = check(handle, options);
  const {
    orientation,
    primary,
    size,
    span,
    limits,
    onMove,
    onCommit,
    onRevert,
    valueText,
    collapse,
  } = options;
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
  const doc = handle.ownerDocument;
  const words = options.words ?? {};
  const [start, end]: readonly [SplitterSide, SplitterSide] = vertical
    ? ["left", "right"]
    : ["top", "bottom"];
  let panel: HTMLElement | null = null;
  const buttons = new Map<string, HTMLButtonElement>();
  // Where a press released before any travel let go, for its click.
  let tap: { readonly x: number; readonly y: number } | null = null;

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
    sync(n, lim);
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
      const lim = limits();
      const n = size();
      write(n, lim);
      sync(n, lim);
      if (drag?.moving === true) {
        ask(drag);
      }
    }
  };
  const shut = (pane: Pane, from: number): boolean => {
    if (collapse?.onCollapse(pane) !== true) {
      return false;
    }
    restore = from;
    hide();
    refresh();
    return true;
  };
  // Under the minimum the primary pane is closed, over the maximum the
  // secondary one is.
  const closedOf = (n: number, lim: Limits): Pane | null =>
    n < lim.min ? "primary" : n > lim.max ? "secondary" : null;
  const reopen = (now: number, lim: Limits): void => {
    const to = clamp(restore ?? (now < lim.min ? lim.min : lim.max), lim);
    show(to, lim);
    commit(to);
  };
  const reset = (): void => {
    if (options.onReset !== undefined) {
      restore = null;
      options.onReset();
      refresh();
    }
  };
  const stepPx = (): number =>
    options.step ?? parseFloat(win.getComputedStyle(doc.documentElement).fontSize);
  const stepped = (now: number, lim: Limits, dir: number): number =>
    clamp(now + grows * dir * stepPx(), lim);
  const nudge = (dir: -1 | 1): void => {
    commitRun();
    const lim = limits();
    const now = size();
    const to = stepped(now, lim, dir);
    if (to !== now) {
      show(to, lim);
      commit(to);
    }
  };

  const before = primary === "before";
  const paneAt = (side: SplitterSide): Pane =>
    (side === start) === before ? "primary" : "secondary";
  const sideOf = (pane: Pane): SplitterSide => ((pane === "primary") === before ? start : end);
  const parts = (n: number, lim: Limits): Part[] => {
    const move = words.move ?? ((side: SplitterSide) => `Move divider ${WAY[side]}`);
    const list: Part[] = [
      {
        key: start,
        name: move(start),
        icon: MOVE[start],
        act: () => {
          nudge(-1);
        },
        dir: -1,
      },
      {
        key: end,
        name: move(end),
        icon: MOVE[end],
        act: () => {
          nudge(1);
        },
        dir: 1,
      },
    ];
    const closed = closedOf(n, lim);
    if (collapse !== undefined && closed === null) {
      const close = words.close ?? ((side: SplitterSide) => `Close ${side} pane`);
      for (const side of [start, end]) {
        list.push({
          key: `close ${side}`,
          name: close(side),
          icon: TOWARD[side],
          act: () => {
            commitRun();
            shut(paneAt(side), size());
          },
        });
      }
    }
    if (collapse?.restore === "handle" && closed !== null) {
      const side = sideOf(closed);
      const name = words.restore ?? ((pane: SplitterSide) => `Restore ${pane} pane`);
      list.push({
        key: `restore ${side}`,
        name: name(side),
        icon: TOWARD[ACROSS[side]],
        act: () => {
          commitRun();
          hide();
          reopen(size(), limits());
        },
      });
    }
    if (options.onReset !== undefined) {
      list.push({
        key: "reset",
        name: words.reset ?? "Reset divider",
        icon: "rotate-ccw",
        act: () => {
          hide();
          reset();
        },
      });
    }
    return list;
  };
  const make = (p: Part): HTMLButtonElement => {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "cp-button";
    b.dataset["variant"] = "quiet";
    b.setAttribute("aria-label", p.name);
    b.setAttribute("data-cp-tip", p.name);
    b.append(glyph(p.icon, undefined, doc));
    b.addEventListener("click", p.act, listen);
    return b;
  };
  const fill = (box: HTMLElement, n: number, lim: Limits): void => {
    const list = parts(n, lim);
    const want = list.map((p) => {
      const b = buttons.get(p.key) ?? make(p);
      buttons.set(p.key, b);
      if (p.dir !== undefined) {
        setAttr(b, "aria-disabled", stepped(n, lim, p.dir) === n ? "true" : null);
      }
      return b;
    });
    // Only a change of set moves the buttons, so a focused one keeps focus.
    if (want.length !== box.children.length || want.some((b, i) => box.children[i] !== b)) {
      box.replaceChildren(...want);
    }
  };
  function sync(n: number, lim: Limits): void {
    if (panel?.matches(":popover-open") === true) {
      fill(panel, n, lim);
    }
  }
  function hide(): void {
    if (panel?.matches(":popover-open") === true) {
      panel.hidePopover();
    }
  }
  const open = (at: { readonly x: number; readonly y: number }): void => {
    const box = panel ?? doc.createElement("div");
    if (panel === null) {
      panel = box;
      box.setAttribute("popover", "auto");
      box.className = "cp-popover cp-splitter-panel";
      box.setAttribute("role", "group");
      box.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Escape" && !e.defaultPrevented) {
            // Focus moves before the close, so neither the platform nor the
            // popup's hold gives it back to what had it at the opening.
            e.preventDefault();
            handle.focus({ preventScroll: true });
            hide();
          }
        },
        listen,
      );
    }
    const by = named(handle, "aria-labelledby");
    setAttr(box, "aria-labelledby", by ? handle.getAttribute("aria-labelledby") : null);
    setAttr(box, "aria-label", by ? null : (handle.getAttribute("aria-label") ?? ""));
    if (!box.isConnected) {
      doc.body.append(box);
    }
    fill(box, size(), limits());
    showPopoverAt(box, at.x, at.y + CLEAR);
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
    d.lim = limits();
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
  function ask(d: Drag): void {
    if (d.frame === 0) {
      d.frame = win.requestAnimationFrame(() => {
        paint(d);
      });
    }
  }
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

  const revert = (d: Drag): void => {
    const lim = limits();
    write(d.start, lim);
    onRevert(d.start);
    sync(d.start, lim);
  };
  const abandon = (d: Drag): void => {
    stop();
    if (d.moving) {
      revert(d);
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
    ask(d);
  };
  const release = (e: PointerEvent): void => {
    const d = drag;
    if (d?.id !== e.pointerId) {
      return;
    }
    win.cancelAnimationFrame(d.frame);
    if (d.moving) {
      paint(d);
    }
    stop();
    if (!d.moving) {
      tap = { x: e.clientX, y: e.clientY };
      return;
    }
    if (d.zone !== null && shut(d.zone, d.start)) {
      return;
    }
    // A drag past a grace was a close: released inside the range, or refused,
    // it is reverted. Held past a limit inside the grace, it commits that
    // limit.
    const held = d.raw < d.lim.min || d.raw > d.lim.max;
    if (d.zone !== null || (d.dipped && !held)) {
      revert(d);
    } else {
      commit(d.shown);
    }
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
      tap = null;
      if (e.button !== 0 || !e.isPrimary) {
        return;
      }
      hide();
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
        const to = stepped(now, lim, dir);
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
        if (closedOf(now, lim) === null) {
          shut("primary", now);
        } else {
          reopen(now, lim);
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
    "click",
    (e) => {
      const at = tap;
      tap = null;
      // The second click of a double-click opens nothing.
      if (at !== null && e.detail < 2) {
        open(at);
      }
    },
    listen,
  );
  handle.addEventListener("dblclick", reset, listen);

  whenAborted(ends, () => {
    stop();
    run = null;
    hide();
    panel?.remove();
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
        if (drag !== null) {
          abandon(drag);
        }
        run = null;
        tap = null;
        hide();
        refresh();
      }
    },
  };
}
