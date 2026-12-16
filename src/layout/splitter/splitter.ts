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
import { isElement, isHTML, isShadowRoot, isText } from "../../core/realm/realm.js";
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
   *  of it, read at each write; while it is not a positive number, as on a
   *  handle not laid out, no aria value is written. */
  readonly span: () => number;
  /** Its allowed range now, in CSS px; read at each drag frame, the release,
   *  each key, each panel press and each refresh. */
  readonly limits: () => { readonly min: number; readonly max: number };
  /** Each drag position (at most once per animation frame, and the release's
   *  own when it differs) and each key or panel step: the size to show,
   *  clamped to the limits except past a collapse grace, where it is the size
   *  the pointer asks for, never under 0. */
  readonly onMove: (size: number) => void;
  /** Once per finished gesture: a release after a drag that travelled and
   *  was not reverted, the release of an arrow key (a held key commits once),
   *  Home, End, a restore, a step panel move, or blur with a key step
   *  pending. */
  readonly onCommit: (size: number) => void;
  /** The press size, when a drag that sent onMove is put back to it: a
   *  pointer cancel, cancel(), a release the window missed, a new press from
   *  the same pointer, a release after a trip past a grace, or a refused
   *  close. No onMove or onCommit is called for that revert. */
  readonly onRevert: (size: number) => void;
  /** One arrow press, in CSS px. Default: the root font size (1rem). */
  readonly step?: number;
  /** The spoken value, written to aria-valuetext. Default: none. */
  readonly valueText?: (size: number) => string;
  /** A double-click on the handle, or the step panel's Reset, which closes
   *  the panel. Default: none. */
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
   *  step panel, calling back only onRevert for a drag that sent onMove,
   *  then rewrites the aria values as refresh() does; the splitter stays
   *  live, that pointer's later moves and release and that key's repeats are
   *  ignored, and after the abort it does nothing. */
  cancel(): void;
}

type Pane = "primary" | "secondary";

interface Limits {
  readonly min: number;
  readonly max: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** One pointer gesture, from an accepted press to its end. */
interface Gesture {
  readonly id: number;
  /** The pointer's coordinate along the axis at the press. */
  readonly from: number;
  /** The size at the press. */
  readonly start: number;
  readonly listeners: AbortController;
  phase: "pressed" | "dragging" | "releasing";
  /** The size the pointer asks for, unclamped. */
  raw: number;
  /** The extremes of `raw` that no frame has checked against a grace yet,
   *  so a trip past one and back between two frames still counts. */
  low: number;
  high: number;
  /** Whether a frame or the release saw the drag past a grace. */
  dipped: boolean;
  zone: Pane | null;
  /** The last size sent through onMove; null while none was. */
  published: number | null;
  frame: number;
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
  PRESSED,
  DRAGGING,
  COLLAPSING,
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
/** How far under the release point the step panel's box starts, so a
 *  double-click's second press lands on the handle, not on the panel. */
const CLEAR = 8;
const ACROSS: Readonly<Record<SplitterSide, SplitterSide>> = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
};

interface Held {
  readonly key: string;
  readonly live: () => boolean;
}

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
 * step panel that takes no focus. Every host callback may call back into the
 * splitter: what was under way stops when it no longer owns the handle, the
 * press or the key. Throws a `TypeError` before any write on unusable markup
 * or options; a second call replaces the first.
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
    onReset,
  } = options;
  const ends = record.replace(handle, options.signal);
  if (ends === null) {
    return { refresh: () => undefined, cancel: () => undefined };
  }
  // A call, not a read, so a check after a host callback is not narrowed away.
  const gone = (): boolean => ends.aborted;
  const served = WRITES.map((name) => [name, handle.getAttribute(name)] as const);
  const doc = handle.ownerDocument;
  const listen = until(ends);
  const vertical = orientation === "vertical";
  const grows = primary === "before" ? 1 : -1;
  const arrows: Readonly<Record<string, -1 | 1>> = vertical
    ? { ArrowLeft: -1, ArrowRight: 1 }
    : { ArrowUp: -1, ArrowDown: 1 };
  const words = options.words ?? {};
  const [start, end]: readonly [SplitterSide, SplitterSide] = vertical
    ? ["left", "right"]
    : ["top", "bottom"];
  let drag: Gesture | null = null;
  // An arrow run's size not yet committed, and the keypress whose repeats extend it.
  let run: number | null = null;
  let held: Held | null = null;
  // The pane a close here shut and the size before it, kept while the size
  // stays at or past that pane's edge, so a close to an inclusive limit is
  // still a closed pane.
  let closed: { readonly pane: Pane; readonly from: number } | null = null;
  let panel: HTMLElement | null = null;
  const buttons = new Map<string, HTMLButtonElement>();
  // Where a press released before any travel let go, for its click.
  let tap: Point | null = null;
  // Where the panel opened, for its placement when its buttons change.
  let at: Point | null = null;
  let turn = 0;
  let reading = false;
  let asked = 0;

  /** Starts an action; it holds while no later action, cancel() or the abort came. */
  const take = (): (() => boolean) => {
    turn += 1;
    const mine = turn;
    return () => mine === turn && !gone();
  };
  const owns = (g: Gesture): boolean => drag === g && !gone();
  // A refresh a host getter asks for runs `get` once more after it, not
  // inside it, so the newest values are the ones used; then, outside a
  // refresh's own read, the refresh itself, for what `get` no longer owns.
  const read = <T>(get: () => T, own = false): T => {
    if (reading) {
      return get();
    }
    reading = true;
    const seen = asked;
    let value: T;
    try {
      value = get();
      if (asked !== seen && !gone()) {
        value = get();
      }
    } finally {
      reading = false;
    }
    if (asked !== seen && !own) {
      refresh();
    }
    return value;
  };

  // The range is 0 to 100 with collapse, else the limits; the size is
  // clamped into it, so aria-valuenow never falls outside what is announced.
  const write = (n: number, lim: Limits, still: () => boolean = () => !gone()): void => {
    read(() => {
      const whole = span();
      const usable = Number.isFinite(n) && lim.min <= lim.max && whole > 0 && whole < Infinity;
      if (!still() || !usable) {
        return;
      }
      const text = valueText?.(n);
      if (!still()) {
        return;
      }
      const share = (px: number): number => Math.round((px / whole) * 1000) / 10;
      const [low, high] = collapse === undefined ? [share(lim.min), share(lim.max)] : [0, 100];
      setAttr(handle, "aria-valuenow", String(Math.min(high, Math.max(low, share(n)))));
      setAttr(handle, "aria-valuemin", String(low));
      setAttr(handle, "aria-valuemax", String(high));
      if (text !== undefined) {
        setAttr(handle, "aria-valuetext", text);
      }
    });
  };
  const atEdge = (pane: Pane, n: number, lim: Limits): boolean =>
    pane === "primary" ? n <= lim.min : n >= lim.max;
  const shutAt = (n: number, lim: Limits): Pane | null =>
    closed !== null && atEdge(closed.pane, n, lim)
      ? closed.pane
      : n < lim.min
        ? "primary"
        : n > lim.max
          ? "secondary"
          : null;
  const stepPx = (): number =>
    options.step ?? parseFloat(win.getComputedStyle(doc.documentElement).fontSize);
  // From a closed pane only the step that opens it moves, to the limit first
  // when past it; enablement and activation both read this one rule.
  const stepTo = (n: number, lim: Limits, dir: -1 | 1): number => {
    const way = grows * dir;
    const pane = shutAt(n, lim);
    if (pane !== null && (pane === "primary") !== way > 0) {
      return n;
    }
    if (pane !== null && clamp(n, lim) !== n) {
      return clamp(n, lim);
    }
    return clamp(n + way * stepPx(), lim);
  };

  const commit = (n: number): void => {
    closed = null;
    onCommit(n);
  };
  const commitRun = (): void => {
    if (run !== null) {
      const n = run;
      run = null;
      held = null;
      commit(n);
      // The commit may have opened a closed pane the open panel still offers.
      if (panel?.matches(":popover-open") === true) {
        refresh();
      }
    }
  };
  // Whether `still` holds once the host has heard `n`.
  const preview = (n: number, lim: Limits, still: () => boolean): boolean => {
    write(n, lim, still);
    if (!still()) {
      return false;
    }
    onMove(n);
    if (!still()) {
      return false;
    }
    sync(n, lim);
    return still();
  };
  const settle = (to: number, now: number, lim: Limits, still: () => boolean): void => {
    if (to !== now && !preview(to, lim, still)) {
      return;
    }
    commit(to);
    if (still()) {
      sync(to, lim);
    }
  };
  const refresh = (): void => {
    if (gone()) {
      return;
    }
    if (reading) {
      asked += 1;
      return;
    }
    read(() => {
      const lim = limits();
      if (gone()) {
        return;
      }
      const n = size();
      if (gone()) {
        return;
      }
      // A preview under way keeps the closed pane, which its revert may need.
      if (drag === null && run === null && closed !== null && !atEdge(closed.pane, n, lim)) {
        closed = null;
      }
      write(n, lim);
      sync(n, lim);
    }, true);
    if (drag?.phase === "dragging") {
      ask(drag);
    }
  };
  // Focus inside the panel goes to the handle before the panel closes or a
  // close is asked for, so a host that moves focus at a close finds it there
  // and the platform gives it back to nothing else.
  const home = (): Element | null => {
    const f = doc.activeElement;
    if (panel === null || f === null || !panel.contains(f)) {
      return null;
    }
    handle.focus({ preventScroll: true });
    return f;
  };
  /** Asks the host to close `pane`, `from` the size before it, while `still`
   *  holds after focus moves; whether it did. A refusal writes nothing, so a
   *  drag's revert finds the closed pane it started from. */
  const shut = (pane: Pane, from: number, still: () => boolean): boolean => {
    const was = home();
    if (!still()) {
      return false;
    }
    const ok = collapse?.onCollapse(pane) === true;
    if (gone()) {
      return false;
    }
    if (ok) {
      closed = { pane, from };
      hide();
      refresh();
    } else if (isHTML(was) && was.isConnected && handle.matches(":focus")) {
      was.focus({ preventScroll: true });
    }
    return ok;
  };
  const request = (pane: Pane, now: number, still: () => boolean): void => {
    if (!shut(pane, now, still) && still()) {
      refresh();
    }
  };
  const reopen = (pane: Pane, now: number, lim: Limits, still: () => boolean): void => {
    const to = closed?.pane === pane ? closed.from : pane === "primary" ? lim.min : lim.max;
    settle(clamp(to, lim), now, lim, still);
  };
  const reset = (): void => {
    if (onReset !== undefined) {
      const still = take();
      hide();
      if (!still()) {
        return;
      }
      closed = null;
      onReset();
      if (still()) {
        refresh();
      }
    }
  };
  /** A key or panel action on the size and limits after an arrow run ends. */
  const act = (then: (now: number, lim: Limits, still: () => boolean) => void): void => {
    const still = take();
    commitRun();
    if (!still()) {
      return;
    }
    const got = read(() => {
      const lim = limits();
      return still() ? { lim, now: size() } : null;
    });
    if (got !== null && still()) {
      then(got.now, got.lim, still);
    }
  };
  const nudge = (dir: -1 | 1): void => {
    act((now, lim, still) => {
      const to = stepTo(now, lim, dir);
      if (to !== now) {
        settle(to, now, lim, still);
      }
    });
  };

  const before = primary === "before";
  const paneAt = (side: SplitterSide): Pane =>
    (side === start) === before ? "primary" : "secondary";
  const sideOf = (pane: Pane): SplitterSide => ((pane === "primary") === before ? start : end);
  const parts = (n: number, lim: Limits): Part[] => {
    const move = words.move ?? ((side: SplitterSide) => `Move divider ${WAY[side]}`);
    const list: Part[] = [start, end].map((side) => {
      const dir = side === start ? -1 : 1;
      return {
        key: side,
        name: move(side),
        icon: MOVE[side],
        act: () => {
          nudge(dir);
        },
        dir,
      };
    });
    const pane = shutAt(n, lim);
    if (collapse !== undefined && pane === null) {
      const close = words.close ?? ((side: SplitterSide) => `Close ${side} pane`);
      for (const side of [start, end]) {
        list.push({
          key: `close ${side}`,
          name: close(side),
          icon: TOWARD[side],
          act: () => {
            act((now, _lim, still) => {
              request(paneAt(side), now, still);
            });
          },
        });
      }
    }
    if (collapse?.restore === "handle" && pane !== null) {
      const side = sideOf(pane);
      const name = words.restore ?? ((p: SplitterSide) => `Restore ${p} pane`);
      list.push({
        key: `restore ${side}`,
        name: name(side),
        icon: TOWARD[ACROSS[side]],
        act: () => {
          act((now, lim2, still) => {
            const shutNow = shutAt(now, lim2);
            if (shutNow !== null) {
              reopen(shutNow, now, lim2, still);
            }
          });
        },
      });
    }
    if (onReset !== undefined) {
      list.push({
        key: "reset",
        name: words.reset ?? "Reset divider",
        icon: "rotate-ccw",
        act: reset,
      });
    }
    return list;
  };
  const make = (p: Part): HTMLButtonElement => {
    const b = doc.createElement("button");
    setAttr(b, "type", "button");
    setAttr(b, "class", "cp-button");
    setAttr(b, "data-variant", "quiet");
    b.append(glyph(p.icon, undefined, doc));
    b.addEventListener("click", p.act, listen);
    return b;
  };
  /** Whether the buttons changed. */
  const fill = (box: HTMLElement, list: readonly Part[], n: number, lim: Limits): boolean => {
    const keys = new Set(list.map((p) => p.key));
    let lost = false;
    let changed = false;
    for (const [key, b] of buttons) {
      if (!keys.has(key)) {
        lost ||= b.contains(doc.activeElement);
        b.remove();
        buttons.delete(key);
        changed = true;
      }
    }
    list.forEach((p, i) => {
      const b = buttons.get(p.key) ?? make(p);
      buttons.set(p.key, b);
      setAttr(b, "aria-label", p.name);
      setAttr(b, "data-cp-tip", p.name);
      if (p.dir !== undefined) {
        setAttr(b, "aria-disabled", stepTo(n, lim, p.dir) === n ? "true" : null);
      }
      // Only a new button is inserted, so a kept one, maybe focused, never leaves.
      const next = box.children[i] ?? null;
      if (next !== b) {
        box.insertBefore(b, next);
        changed = true;
      }
    });
    if (lost) {
      const steps = [buttons.get(start), buttons.get(end)];
      (steps.find((b) => b?.getAttribute("aria-disabled") !== "true") ?? steps[0])?.focus({
        preventScroll: true,
      });
    }
    return changed;
  };
  // A panel whose buttons changed is placed again, so it stays in view.
  function sync(n: number, lim: Limits): void {
    const box = panel;
    if (box?.matches(":popover-open") === true) {
      const list = read(() => parts(n, lim));
      if (!gone() && box.matches(":popover-open") && fill(box, list, n, lim) && at !== null) {
        showPopoverAt(box, at.x, at.y + CLEAR);
      }
    }
  }
  function hide(): void {
    if (panel?.matches(":popover-open") === true) {
      panel.hidePopover();
    }
  }
  const makePanel = (): HTMLElement => {
    const box = doc.createElement("div");
    setAttr(box, "popover", "auto");
    setAttr(box, "class", "cp-popover cp-splitter-panel");
    setAttr(box, "role", "group");
    box.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          hide();
        }
      },
      listen,
    );
    box.addEventListener(
      "beforetoggle",
      (e) => {
        if (e.newState === "closed") {
          home();
        }
      },
      listen,
    );
    return box;
  };
  // The panel is in the document's body: a handle in that tree lends it its
  // own references, one in a shadow root its accessible name, since an id
  // there names nothing in the body (accname 1.2, steps 2B and 2C).
  const label = (box: HTMLElement): void => {
    const root = handle.getRootNode();
    if (!isShadowRoot(root)) {
      setAttr(box, "aria-labelledby", handle.getAttribute("aria-labelledby"));
      setAttr(box, "aria-label", handle.getAttribute("aria-label"));
      return;
    }
    const refs = (handle.getAttribute("aria-labelledby") ?? "").split(/\s+/).flatMap((id) => {
      const el = id === "" ? null : root.getElementById(id);
      return el === null ? [] : [el];
    });
    // Name from content (accname 1.2, steps 2C to 2G): a node's own
    // aria-label, an image's alt, else its children's names, hidden ones left out.
    const text = (node: Node, top: boolean): string => {
      if (isText(node)) {
        return node.data;
      }
      if (!isElement(node) || (!top && node.getAttribute("aria-hidden") === "true")) {
        return "";
      }
      const own = node.getAttribute("aria-label")?.trim() ?? "";
      if (own !== "") {
        return own;
      }
      if (node.localName === "img") {
        return node.getAttribute("alt") ?? "";
      }
      return [...node.childNodes].map((c) => text(c, false)).join("");
    };
    const name = refs.map((el) => text(el, true)).join(" ");
    setAttr(box, "aria-labelledby", null);
    setAttr(
      box,
      "aria-label",
      (refs.length > 0 ? name : (handle.getAttribute("aria-label") ?? ""))
        .replace(/\s+/g, " ")
        .trim(),
    );
  };
  const open = (point: Point): void => {
    const still = take();
    const got = read(() => {
      const lim = limits();
      if (!still()) {
        return null;
      }
      const n = size();
      return still() ? { lim, n, list: parts(n, lim) } : null;
    });
    if (got === null || !still()) {
      return;
    }
    const { lim, n, list } = got;
    const box = panel ?? makePanel();
    panel = box;
    label(box);
    if (!box.isConnected) {
      doc.body.append(box);
    }
    fill(box, list, n, lim);
    at = point;
    showPopoverAt(box, point.x, point.y + CLEAR);
  };

  const along = (e: PointerEvent): number => (vertical ? e.clientX : e.clientY);
  const sample = (g: Gesture, e: PointerEvent): void => {
    g.raw = g.start + grows * (along(e) - g.from);
    g.low = Math.min(g.low, g.raw);
    g.high = Math.max(g.high, g.raw);
  };
  /** Checks the unchecked samples against `lim` once, then gives the zone and the size to show. */
  const place = (g: Gesture, lim: Limits): number => {
    const grace = collapse?.grace ?? Number.POSITIVE_INFINITY;
    g.dipped ||= g.low < lim.min - grace || g.high > lim.max + grace;
    g.low = Number.POSITIVE_INFINITY;
    g.high = Number.NEGATIVE_INFINITY;
    g.zone = g.raw < lim.min - grace ? "primary" : g.raw > lim.max + grace ? "secondary" : null;
    // A zone a resize brought under a still pointer was shown, so it is a dip too.
    g.dipped ||= g.zone !== null;
    if (g.zone === "primary") {
      return Math.max(0, g.raw);
    }
    return g.zone === "secondary" ? g.raw : clamp(g.raw, lim);
  };
  const paint = (g: Gesture): void => {
    g.frame = 0;
    if (!owns(g)) {
      return;
    }
    const lim = read(limits);
    if (!owns(g)) {
      return;
    }
    const n = place(g, lim);
    setAttr(handle, COLLAPSING, g.zone);
    write(n, lim, () => owns(g));
    if (owns(g) && n !== g.published) {
      g.published = n;
      onMove(n);
    }
  };
  function ask(g: Gesture): void {
    if (g.frame === 0) {
      g.frame = win.requestAnimationFrame(() => {
        paint(g);
      });
    }
  }
  const finish = (g: Gesture): void => {
    drag = null;
    win.cancelAnimationFrame(g.frame);
    g.listeners.abort();
    setAttr(handle, PRESSED, null);
    setAttr(handle, DRAGGING, null);
    setAttr(handle, COLLAPSING, null);
    if (handle.hasPointerCapture(g.id)) {
      handle.releasePointerCapture(g.id);
    }
  };
  // The aria values are read after onRevert, from the geometry it restored.
  const revert = (g: Gesture): void => {
    if (g.published !== null) {
      onRevert(g.start);
    }
    refresh();
  };
  const abandon = (g: Gesture): void => {
    finish(g);
    revert(g);
  };

  const follow = (e: PointerEvent): void => {
    const g = drag;
    if (g?.id !== e.pointerId || g.phase === "releasing") {
      return;
    }
    // No button down: the release went where the window got no pointerup.
    if (e.buttons === 0) {
      abandon(g);
      return;
    }
    if (g.phase === "pressed") {
      if (Math.abs(along(e) - g.from) < SLOP) {
        return;
      }
      g.phase = "dragging";
      setAttr(handle, DRAGGING, "");
    }
    sample(g, e);
    ask(g);
  };
  const letGo = (e: PointerEvent): void => {
    const g = drag;
    if (g?.id !== e.pointerId || g.phase === "releasing") {
      return;
    }
    if (g.phase === "pressed" && Math.abs(along(e) - g.from) < SLOP) {
      finish(g);
      tap = { x: e.clientX, y: e.clientY };
      return;
    }
    // The outcome is decided before anything is published, and from here a
    // refresh a callback asks for schedules no frame.
    g.phase = "releasing";
    win.cancelAnimationFrame(g.frame);
    sample(g, e);
    const lim = read(limits);
    if (!owns(g)) {
      return;
    }
    const n = place(g, lim);
    const pane = g.zone;
    if (pane !== null) {
      finish(g);
      if (!shut(pane, g.start, () => !gone()) && !gone()) {
        revert(g);
      }
      return;
    }
    // A drag past a grace was a close: released inside the range it is
    // reverted, held past a limit inside the grace it commits that limit.
    if (g.dipped && n === g.raw) {
      abandon(g);
      return;
    }
    write(n, lim, () => owns(g));
    if (owns(g) && n !== g.published) {
      g.published = n;
      onMove(n);
    }
    if (owns(g)) {
      finish(g);
      commit(n);
    }
  };
  const lost = (e: PointerEvent): void => {
    const g = drag;
    if (g?.id === e.pointerId) {
      abandon(g);
    }
  };

  whenAborted(ends, () => {
    if (drag !== null) {
      finish(drag);
    }
    run = null;
    held = null;
    tap = null;
    home();
    hide();
    panel?.remove();
    for (const [name, value] of served) {
      setAttr(handle, name, value);
    }
  });
  setAttr(handle, "role", "separator");
  setAttr(handle, "aria-orientation", orientation);
  setAttr(handle, "tabindex", "0");
  refresh();

  handle.addEventListener(
    "pointerdown",
    (e) => {
      const old = drag;
      if (old !== null && old.id !== e.pointerId) {
        return;
      }
      tap = null;
      // Claimed before the old press's onRevert, so a cancel() there ends this press too.
      const still = take();
      if (old !== null) {
        // A new press from the dragging pointer: its release never reached the window.
        abandon(old);
      }
      if (e.button !== 0 || !e.isPrimary || !still()) {
        return;
      }
      // No text selection and no focus move under the dragging pointer.
      e.preventDefault();
      hide();
      commitRun();
      if (!still()) {
        return;
      }
      const from = read(size);
      if (!still()) {
        return;
      }
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the browser no longer tracks throws; the window
        // listeners below still follow it.
      }
      if (!still()) {
        return;
      }
      const g: Gesture = {
        id: e.pointerId,
        from: along(e),
        start: from,
        listeners: new AbortController(),
        phase: "pressed",
        raw: from,
        low: Number.POSITIVE_INFINITY,
        high: Number.NEGATIVE_INFINITY,
        dipped: false,
        zone: null,
        published: null,
        frame: 0,
      };
      drag = g;
      setAttr(handle, PRESSED, "");
      const gesture = { passive: true, signal: g.listeners.signal };
      win.addEventListener("pointermove", follow, gesture);
      win.addEventListener("pointerup", letGo, gesture);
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
      const dir = Object.hasOwn(arrows, e.key) ? arrows[e.key] : undefined;
      if (dir !== undefined) {
        e.preventDefault();
        // A repeat extends only its own press, which cancel(), a blur or its
        // keyup ends.
        if (!e.repeat) {
          const mine = take();
          const fresh: Held = { key: e.key, live: () => mine() && held === fresh };
          held = fresh;
        }
        const press = held;
        if (press?.key !== e.key || !press.live()) {
          return;
        }
        const lim = read(limits);
        if (!press.live()) {
          return;
        }
        const now = run ?? read(size);
        const to = stepTo(now, lim, dir);
        if (!press.live() || to === now) {
          return;
        }
        write(to, lim, press.live);
        if (!press.live()) {
          return;
        }
        // Pending from here, so a blur inside onMove commits it.
        run = to;
        onMove(to);
        if (press.live()) {
          sync(to, lim);
        }
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const still = take();
        const pending = run !== null;
        const lim = read(limits);
        if (!still()) {
          return;
        }
        const now = run ?? read(size);
        if (!still()) {
          return;
        }
        run = null;
        held = null;
        const to = e.key === "Home" ? lim.min : lim.max;
        if (to !== now || pending) {
          settle(to, now, lim, still);
        }
      } else if (e.key === "Enter" && collapse?.restore === "handle") {
        // An auto-repeat is still claimed, so a page's own Enter does not
        // fire partway through the press, but toggles nothing.
        e.preventDefault();
        if (!e.repeat) {
          act((now, lim, still) => {
            const pane = shutAt(now, lim);
            if (pane === null) {
              request("primary", now, still);
            } else {
              reopen(pane, now, lim, still);
            }
          });
        }
      }
    },
    listen,
  );
  const letKey = (): void => {
    held = null;
    commitRun();
  };
  handle.addEventListener(
    "keyup",
    (e) => {
      if (held?.key === e.key) {
        letKey();
      }
    },
    listen,
  );
  handle.addEventListener("blur", letKey, listen);
  handle.addEventListener(
    "click",
    () => {
      const at = tap;
      tap = null;
      if (at !== null) {
        open(at);
      }
    },
    listen,
  );
  handle.addEventListener("dblclick", reset, listen);

  return {
    refresh,
    cancel: () => {
      if (gone()) {
        return;
      }
      turn += 1;
      run = null;
      held = null;
      tap = null;
      hide();
      if (drag !== null) {
        abandon(drag);
      } else {
        refresh();
      }
    },
  };
}
