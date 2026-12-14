/**
 * roll.ts — `roll()` changes the text of a `.cp-roll` window by sliding the
 * old line out and the new one in, while the window's width glides to the
 * new line's. Words roll up on a spring; a number rolls up when it grows and
 * down when it shrinks, and eases out. Under reduced motion the lines
 * cross-fade in place.
 * @module
 */

import { timing } from "../../foundations/motion/motion.js";
import { reducedMotion } from "../lifetime/lifetime.js";
import { isHTML } from "../realm/realm.js";

export interface RollOptions {
  /** Roll down instead of up, as a number that shrinks does. Default false. */
  readonly down?: boolean;
}

/** The line on show: the window's last child, made from its text if bare. */
function current(host: HTMLElement): HTMLElement {
  const last = host.lastElementChild;
  if (isHTML(last)) {
    return last;
  }
  const line = document.createElement("span");
  line.textContent = host.textContent;
  host.replaceChildren(line);
  return line;
}

/** The text a roll last settled on or is rolling to. */
export function rollText(host: HTMLElement): string {
  return current(host).textContent;
}

/** `line`'s laid-out width. A pressed button scales to 97%, and a box
 *  measured through that transform would hold its words 3% too narrow. */
function widthOf(line: Element): number {
  const width = Number.parseFloat(getComputedStyle(line).inlineSize);
  return Number.isNaN(width) ? 0 : width;
}

/** The width `text` would take in the window, in pixels, unscaled by any
 *  transform on the page. */
export function measureRoll(host: HTMLElement, text: string): number {
  const probe = document.createElement("span");
  probe.textContent = text;
  probe.style.visibility = "hidden";
  host.append(probe);
  const width = widthOf(probe);
  probe.remove();
  return width;
}

/**
 * Rolls `host`, a `.cp-roll`, to `text`. A roll that starts while another
 * runs takes over from the line that one was rolling to, so two lines never
 * show side by side. Rolling to the text on show does nothing.
 */
export function roll(host: HTMLElement, text: string, options: RollOptions = {}): void {
  const from = current(host);
  if (from.textContent === text) {
    return;
  }
  for (const stale of [...host.children]) {
    if (stale !== from) {
      stale.remove();
    }
  }
  for (const a of from.getAnimations()) {
    a.cancel();
  }
  // The line sliding out leaves the name at once, so a control holding the
  // window is read, and found by its name, as the words it rolls to.
  from.setAttribute("aria-hidden", "true");
  const to = document.createElement("span");
  to.textContent = text;
  if (!host.isConnected) {
    host.replaceChildren(to);
    host.style.removeProperty("inline-size");
    return;
  }
  const start = widthOf(from);
  host.style.inlineSize = `${String(start)}px`;
  host.append(to);
  const end = widthOf(to);
  // The width transition needs the start width painted first.
  host.getBoundingClientRect();
  host.style.inlineSize = `${String(end)}px`;

  const sign = options.down === true ? -1 : 1;
  const fade = timing("short", "out");
  let enter: Animation;
  if (reducedMotion()) {
    from.animate([{ opacity: 1 }, { opacity: 0 }], { ...fade, fill: "forwards" });
    enter = to.animate([{ opacity: 0 }, { opacity: 1 }], fade);
  } else if (host.dataset["kind"] === "number") {
    // The travel is the window's height rounded to whole pixels, so the
    // digits come to rest on a pixel row; the window's clip hides the line out.
    const d = host.offsetHeight * sign;
    const glide = timing("medium", "out");
    from.animate([{ translate: "0 0" }, { translate: `0 ${String(-d)}px` }], {
      ...glide,
      fill: "forwards",
    });
    enter = to.animate([{ translate: `0 ${String(d)}px` }, { translate: "0 0" }], glide);
  } else {
    const slide = timing("long", "spring");
    from.animate([{ translate: "0 0" }, { translate: `0 ${String(-110 * sign)}%` }], {
      ...slide,
      fill: "forwards",
    });
    from.animate([{ opacity: 1 }, { opacity: 0 }], { ...fade, fill: "forwards" });
    enter = to.animate([{ translate: `0 ${String(110 * sign)}%` }, { translate: "0 0" }], slide);
    to.animate([{ opacity: 0 }, { opacity: 1 }], fade);
  }
  enter.finished.then(
    () => {
      if (host.lastElementChild === to) {
        from.remove();
      }
    },
    // A later roll cancelled this one and has already removed `from`.
    () => undefined,
  );
}
