/**
 * explore.ts — a chart's selection on the page: the keys, focus, the
 * pointer and touch, the selection's drawing, the legend row's reading of
 * it, and what each key says through announce.
 * @module
 */

import { announce } from "../../feedback/announce/announce.js";
import { anchorTip, installTipsFor } from "../../overlays/tooltip/tooltip.js";

import { drawSelection, writeLegend } from "./draw.js";
import type { Layout } from "./layout.js";
import type { Model } from "./model.js";
import { overall } from "./readout.js";
import {
  initial,
  isKey,
  navigator,
  rekey,
  selectionReading,
  spoken,
  tipWords,
  xOf,
  type Navigator,
  type Selection,
} from "./select.js";
import type { Words } from "./words.js";
import { isNode } from "../../core/realm/realm.js";

/** A touch that moves this far is a drag, not a tap, in px: along x on a
 *  chart a drag explores, in any direction on one that only taps select. */
const DRAG = 8;

export interface Explorer {
  /** `model` was drawn as `lay`, its legend row framed with no selection. */
  drawn(model: Model, lay: Layout): void;
  /** `model` replaces the data: the selection stays where its x still is. */
  data(model: Model): void;
  /** Clears the selection; the next focus or arrow brings it back. */
  clear(): void;
  /** Drops the selection and what it would come back as. */
  reset(): void;
  /** Another panel's selection at this panel's same position, or none:
   *  drawn as synced while this panel holds no selection of its own. */
  echo(sel: Selection | undefined): void;
  /** What the next focus or arrow brings back: another panel's position. */
  carry(sel: Selection | undefined): void;
}

/** A panel of small multiples: the figure, not the panel, reads the
 *  selection in the legend row and syncs it into the other panels. */
interface PanelLink {
  /** The panel's name, which starts each place its keys say. */
  readonly name: () => string;
  /** The panel's selection changed to `sel`, or cleared. */
  readonly follow: (sel: Selection | undefined) => void;
}

interface Touch {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  dragging: boolean;
  /** Moved past DRAG on a chart that only taps select, so its lift selects nothing. */
  moved: boolean;
}

/**
 * Follows the keys, focus and pointers on `plot` until `signal` aborts,
 * drawing the selection into `svg` and reading it in `legend`, or, in a
 * `panel`, telling the panel's figure.
 */
export function explore(
  plot: HTMLElement,
  svg: SVGSVGElement,
  legend: HTMLElement,
  words: Words,
  signal: AbortSignal,
  panel?: PanelLink,
): Explorer {
  let model: Model | undefined;
  let lay: Layout | undefined;
  let nav: Navigator | undefined;
  let sel: Selection | undefined;
  // What focus or the next arrow brings back after a clear.
  let memory: Selection | undefined;
  // The post x Up and Down aim for in the next row.
  let lastX: number | undefined;
  let touch: Touch | undefined;
  // A pointer that just lifted, whose leave the browser sends at once.
  let lifted: number | undefined;
  let pressed = false;
  let echoed: Selection | undefined;

  const paint = (): boolean => {
    if (model === undefined || lay === undefined || nav === undefined) {
      return false;
    }
    drawSelection(svg, model, lay, sel ?? echoed, nav, sel === undefined);
    return true;
  };

  // Over the chosen segment, where the tip reading it is placed.
  let anchor: HTMLElement | undefined;
  let tipped = "";
  // The words last tipped and the segment's own box in the plot: a move within it
  // asks for nothing, so a tip Escape hid stays hidden there, also where the
  // legend's new words moved the plot by a fraction of a pixel.
  let asked = "";
  const tipOn = (): void => {
    const box = sel === undefined ? undefined : nav?.segment(sel);
    tipped =
      sel === undefined || box === undefined || model === undefined
        ? ""
        : tipWords(model, sel, words, panel?.name());
    if (tipped === "" || box === undefined || lay === undefined) {
      if (anchor !== undefined) {
        anchorTip(anchor, "");
      }
      asked = "";
      return;
    }
    if (anchor === undefined) {
      installTipsFor(plot, { signal });
      anchor = document.createElement("span");
      anchor.dataset["part"] = "anchor";
      anchor.setAttribute("aria-hidden", "true");
    }
    const at = svg.getBoundingClientRect();
    const host = plot.getBoundingClientRect();
    const left = at.left - host.left - plot.clientLeft + (lay.clip === true ? 0 : lay.left);
    const top = at.top - host.top - plot.clientTop + lay.top;
    anchor.style.left = `${String(left + box.left)}px`;
    anchor.style.top = `${String(top + box.top)}px`;
    anchor.style.inlineSize = `${String(box.right - box.left)}px`;
    anchor.style.blockSize = `${String(box.bottom - box.top)}px`;
    if (anchor.parentElement !== plot) {
      plot.append(anchor);
    }
    const ask = `${[box.left, box.top, box.right, box.bottom].join()}\n${tipped}`;
    if (ask !== asked) {
      asked = ask;
      anchorTip(anchor, tipped);
    }
  };

  const show = (): void => {
    if (!paint() || model === undefined) {
      return;
    }
    tipOn();
    if (panel !== undefined) {
      panel.follow(sel);
      return;
    }
    const reading = sel === undefined ? overall(model, words) : selectionReading(model, sel, words);
    if (reading !== undefined) {
      writeLegend(legend, reading);
    }
  };

  const select = (next: Selection): void => {
    sel = next;
    memory = next;
    if (model !== undefined) {
      lastX = xOf(model, next) ?? lastX;
    }
    show();
  };

  const clear = (): void => {
    if (sel !== undefined) {
      sel = undefined;
      show();
    }
  };

  const say = (s: Selection, part: boolean): void => {
    if (model !== undefined) {
      announce(spoken(model, s, words, part, panel?.name()), "polite", { from: plot });
    }
  };

  // `y` holds a drag on a cell chart to the row it began on; `tap` clears a
  // segment's tip when it lands on that segment again.
  const pointAt = (e: PointerEvent, y = e.clientY, tap = false): void => {
    if (lay === undefined || nav === undefined) {
      return;
    }
    const box = svg.getBoundingClientRect();
    // A clipped panel's SVG starts at its plot's edge.
    const left = lay.clip === true ? 0 : lay.left;
    const next = nav.pick(e.clientX - box.left - left, y - box.top - lay.top);
    const again =
      tap &&
      model !== undefined &&
      next !== undefined &&
      tipped !== "" &&
      tipWords(model, next, words, panel?.name()) === tipped;
    if (next === undefined || again) {
      clear();
    } else {
      select(next);
    }
  };

  const on = <K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (e: HTMLElementEventMap[K]) => void,
  ): void => {
    plot.addEventListener(type, listener, { signal });
  };

  on("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      return;
    }
    if (e.key === "Escape") {
      if (sel !== undefined) {
        e.preventDefault();
        clear();
      }
      return;
    }
    if (!isKey(e.key) || model === undefined || nav === undefined) {
      return;
    }
    if (!nav.pages && (e.key === "PageUp" || e.key === "PageDown")) {
      return;
    }
    e.preventDefault();
    if (sel === undefined) {
      const back = memory ?? initial(model);
      if (back !== undefined) {
        select(back);
        say(back, false);
      }
      return;
    }
    const next = nav.move(sel, e.key, lastX);
    if (next !== undefined) {
      select(next);
      // The keys that choose a part say it alone: Left and Right across a
      // bar, point or box row, Up and Down through a stack or the lines.
      const across = e.key === "ArrowLeft" || e.key === "ArrowRight";
      const band = next.kind === "bar" || next.kind === "point" || next.kind === "box";
      say(next, band ? across : e.key === "ArrowUp" || e.key === "ArrowDown");
    }
  });

  on("focus", () => {
    const fromPointer = pressed;
    pressed = false;
    if (sel !== undefined || model === undefined) {
      return;
    }
    const back = memory ?? initial(model);
    if (back !== undefined) {
      select(back);
      if (!fromPointer) {
        say(back, false);
      }
    }
  });
  on("blur", clear);

  on("pointerdown", (e) => {
    pressed = true;
    lifted = undefined;
    if (e.pointerType === "touch") {
      touch = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false, moved: false };
    }
  });
  on("pointermove", (e) => {
    lifted = undefined;
    if (e.pointerType !== "touch") {
      pointAt(e);
      return;
    }
    if (touch?.id !== e.pointerId) {
      return;
    }
    if (nav?.drags === true) {
      if (touch.dragging || Math.abs(e.clientX - touch.x) > DRAG) {
        touch.dragging = true;
        pointAt(e, nav.alongRow ? touch.y : e.clientY);
      }
    } else if (Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > DRAG) {
      touch.moved = true;
    }
  });
  on("pointerup", (e) => {
    pressed = false;
    if (e.pointerType !== "mouse") {
      lifted = e.pointerId;
    }
    if (e.pointerType === "touch" && touch?.id === e.pointerId) {
      if (!touch.dragging && !touch.moved) {
        pointAt(e, e.clientY, true);
      }
      touch = undefined;
    }
  });
  on("pointercancel", (e) => {
    pressed = false;
    if (touch?.id === e.pointerId) {
      // The browser took the touch for a scroll or a zoom.
      if (touch.dragging) {
        clear();
      }
      touch = undefined;
    }
  });
  // A touch, or a pen that cannot hover, leaves the plot as it lifts:
  // https://developer.mozilla.org/en-US/docs/Web/API/Element/pointerout_event
  on("pointerleave", (e) => {
    if (e.pointerType !== "touch" && e.pointerId !== lifted) {
      clear();
    }
  });
  plot.ownerDocument.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerType !== "mouse" && !(isNode(e.target) && plot.contains(e.target))) {
        clear();
      }
    },
    { signal },
  );

  const adopt = (m: Model): void => {
    if (model !== undefined && model !== m) {
      sel = sel === undefined ? undefined : rekey(model, sel, m);
      memory = memory === undefined ? undefined : rekey(model, memory, m);
      echoed = echoed === undefined ? undefined : rekey(model, echoed, m);
      lay = undefined;
      nav = undefined;
    }
    model = m;
  };

  return {
    drawn(m, l) {
      adopt(m);
      lay = l;
      nav = navigator(m, l);
      show();
    },
    data: adopt,
    clear,
    reset() {
      anchor?.remove();
      sel = undefined;
      memory = undefined;
      lastX = undefined;
      touch = undefined;
      echoed = undefined;
      show();
      model = undefined;
      lay = undefined;
      nav = undefined;
    },
    echo(s) {
      echoed = s;
      paint();
    },
    carry(s) {
      memory = s;
    },
  };
}
