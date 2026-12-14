/**
 * radio-focus.ts — `installRadioFocus()` puts `data-cp-focus-ring` on a
 * radio the arrow keys moved focus to without `:focus-visible`, so the
 * stylesheet still rings it. WebKit's arrow handler focuses the next radio
 * with default options, no keyboard trigger (https://github.com/WebKit/WebKit/blob/a415d9ca9d2394db7ee277be71f8b29b02252f8f/Source/WebCore/html/RadioInputType.cpp#L161).
 * Chromium and Firefox match `:focus-visible` there.
 * @module
 */

import { shared } from "../lifetime/lifetime.js";
import { isTag } from "../realm/realm.js";

export interface RadioFocusOptions {
  /** Ends this call's hold on the listeners. Default: none, held for the
   *  page's life. */
  readonly signal?: AbortSignal;
}

const ATTR = "data-cp-focus-ring";
const ARROWS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

let ringed: Element | null = null;

function isRadio(el: unknown): el is HTMLInputElement {
  return isTag(el, "input") && el.type === "radio";
}

function clear(): void {
  ringed?.removeAttribute(ATTR);
  ringed = null;
}

function listen(signal: AbortSignal): void {
  // Set by an arrow keydown on a radio and read by the focusin its default
  // action fires, so the mark lands in the same task: a timer would wait
  // behind a busy page's other tasks while the radio sits unringed.
  let arrow = false;
  document.addEventListener(
    "keydown",
    (e) => {
      arrow =
        ARROWS.has(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey && isRadio(e.composedPath()[0]);
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "focusin",
    (e) => {
      const el = e.composedPath()[0];
      if (arrow && isRadio(el) && el !== ringed && !el.matches(":focus-visible")) {
        clear();
        el.setAttribute(ATTR, "");
        ringed = el;
      }
      arrow = false;
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "keyup",
    () => {
      arrow = false;
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "focusout",
    (e) => {
      if (e.composedPath()[0] === ringed) {
        clear();
      }
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "pointerdown",
    () => {
      arrow = false;
      clear();
    },
    { capture: true, signal },
  );
  signal.addEventListener("abort", clear, { once: true });
}

const page = shared((signal) => {
  listen(signal);
});

/**
 * Starts the repair, once for the page however many parts of it call this.
 * The listeners stay until every caller's signal has aborted; a caller with
 * no signal holds them for the page's life.
 */
export function installRadioFocus(options: RadioFocusOptions = {}): void {
  page.install(options);
}
