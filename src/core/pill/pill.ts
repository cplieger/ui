/**
 * pill.ts — `enhancePill()` slides one raised pill under the chosen segment
 * of a `.cp-segmented`, the selected tab of a `.cp-tabs` tablist, or the
 * current link of a `nav.cp-tabs` or of the header's `.cp-nav`, on a spring, instead of each choice
 * filling on its own. The pill lands without motion when the page first
 * draws and when the group resizes, and slides when the choice changes.
 * @module
 */

import { instances, until } from "../lifetime/lifetime.js";
import { measure } from "../measure/measure.js";
import { setAttr } from "../tree/tree.js";

export interface PillOptions {
  /** Removes the pill it made, or puts a served one back as it came, and
   *  its listeners. */
  readonly signal?: AbortSignal;
}

const STILL = "data-cp-still";
// What a pill's placing writes on a served one, put back as it came.
const WRITES = ["style", "hidden", STILL] as const;
const record = instances();
const TAB = ':scope > [role="tab"]';
const LINK = ":scope > a";

type Kind = "tab" | "link" | "radio";

const kindOf = (group: HTMLElement): Kind => {
  if (group.getAttribute("role") === "tablist") {
    return "tab";
  }
  return group.querySelector(LINK) === null ? "radio" : "link";
};

/** The selected tab, the current link or the label of the checked radio,
 *  or null when none is. */
function chosen(group: HTMLElement, kind: Kind): HTMLElement | null {
  switch (kind) {
    case "tab":
      return group.querySelector<HTMLElement>(`${TAB}[aria-selected="true"]`);
    case "link":
      return group.querySelector<HTMLElement>(`${LINK}[aria-current="page"]`);
    case "radio":
      return group.querySelector<HTMLElement>(":scope > label:has(> input:checked)");
  }
}

/**
 * Adds the pill to `group`, a `.cp-segmented`, a `.cp-tabs` tablist or a
 * `nav.cp-tabs` of links, or takes over the `.cp-pill` the page was served
 * with. It follows a radio's `change`, a tab's `aria-selected` and a link's
 * `aria-current`, whatever script sets it. A second call on the same group
 * replaces the first.
 */
export function enhancePill(group: HTMLElement, options: PillOptions = {}): void {
  const signal = record.replace(group, options.signal);
  if (signal === null) {
    return;
  }
  const listen = until(signal);
  const served = group.querySelector<HTMLElement>(":scope > .cp-pill");
  const kept = WRITES.map((name) => [name, served?.getAttribute(name) ?? null] as const);
  const pill = served ?? document.createElement("span");
  if (served === null) {
    pill.className = "cp-pill";
    pill.setAttribute("aria-hidden", "true");
  }
  // First, wherever it was served: the choices' rules key on `.cp-pill ~`.
  if (group.firstElementChild !== pill) {
    group.prepend(pill);
  }

  const kind = kindOf(group);
  let frame = 0;
  const read = (still: boolean): (() => void) => {
    const c = chosen(group, kind);
    const at =
      c === null ? {} : { x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight };
    return () => {
      setAttr(pill, "hidden", c === null ? "" : null);
      if (c === null) {
        return;
      }
      if (still) {
        pill.setAttribute(STILL, "");
      }
      for (const [k, n] of Object.entries(at)) {
        pill.style.setProperty(`--cp-pill-${k}`, `${String(n)}px`);
      }
      if (still) {
        cancelAnimationFrame(frame);
        // Two frames: the still position paints before the transition returns.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            pill.removeAttribute(STILL);
          });
        });
      }
    };
  };
  let queued = false;
  const place = (still: boolean): void => {
    queued = false;
    read(still)();
  };
  // An observer's landing waits for the shared frame, so a page of groups
  // reads their layout in one pass; a placing since makes it moot.
  const land = (): (() => void) | undefined => {
    const due = queued && !signal.aborted;
    queued = false;
    return due ? read(true) : undefined;
  };
  const resize = new ResizeObserver(() => {
    queued = true;
    measure(group, land);
  });
  resize.observe(group);
  const selection = new MutationObserver(() => {
    place(false);
  });
  if (kind !== "radio") {
    // A strip held to the width it is given can keep its size while a tab
    // grows, as when its font arrives.
    for (const tab of group.querySelectorAll(kind === "tab" ? TAB : LINK)) {
      resize.observe(tab);
    }
    selection.observe(group, {
      subtree: true,
      attributeFilter: [kind === "tab" ? "aria-selected" : "aria-current"],
    });
  } else {
    // Listened on the document, after the page's own listeners: a change
    // elsewhere may clear the choice, as a typed date clears a date range's
    // quick range, and setting `checked` fires nothing.
    group.ownerDocument.addEventListener(
      "change",
      () => {
        place(false);
      },
      listen,
    );
    // A reset fires before the controls reset
    // (https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#concept-form-reset).
    group.ownerDocument.addEventListener(
      "reset",
      () => {
        setTimeout(() => {
          if (!signal.aborted) {
            place(false);
          }
        }, 0);
      },
      listen,
    );
  }
  place(true);

  signal.addEventListener(
    "abort",
    () => {
      resize.disconnect();
      selection.disconnect();
      cancelAnimationFrame(frame);
      if (served === null) {
        pill.remove();
        return;
      }
      for (const [name, value] of kept) {
        if (value === null) {
          pill.removeAttribute(name);
        } else {
          pill.setAttribute(name, value);
        }
      }
    },
    { once: true },
  );
}
