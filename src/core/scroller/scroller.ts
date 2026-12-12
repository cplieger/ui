/**
 * scroller.ts — where an element scrolls and what of it the reader sees,
 * the one helper the lists' behaviours and the layouts share.
 * @module
 * @internal
 */

/** A band of the viewport in px; empty when its bottom is at or above its
 *  top. */
interface Band {
  readonly top: number;
  readonly bottom: number;
}

/** The page's own scroller. */
export function pageScroller(): HTMLElement {
  const root = document.scrollingElement;
  return root instanceof HTMLElement ? root : document.documentElement;
}

/** Whether `el` scrolls its own content now. */
function scrolls(el: Element): boolean {
  return scrollsItself(el) && el.scrollHeight > el.clientHeight;
}

/** The nearest box around `el`, or `el` itself with `self`, that scrolls
 *  now, else the page. */
export function scrollerOf(el: Element, self = false): HTMLElement {
  for (let at = self ? el : el.parentElement; at !== null; at = at.parentElement) {
    if (at instanceof HTMLElement && scrolls(at)) {
      return at;
    }
  }
  return pageScroller();
}

/** A `scroll-padding` value at its used length for a scrollport `port` px
 *  tall. Engines return a percentage unresolved, alone or inside calc(),
 *  min() or max(), so such a value is measured as a box's height in a block
 *  as tall as the scrollport, its basis
 *  (https://drafts.csswg.org/css-scroll-snap-1/#scroll-padding). */
function used(value: string, port: number): number {
  if (value === "auto" || value === "") {
    return 0;
  }
  if (/^[\d.]+px$/.test(value)) {
    return Number.parseFloat(value);
  }
  const block = document.createElement("div");
  const probe = document.createElement("div");
  // The page's own rules must not pad or bound either box.
  block.style.all = "initial";
  block.style.position = "fixed";
  block.style.visibility = "hidden";
  block.style.blockSize = `${String(port)}px`;
  probe.style.all = "initial";
  probe.style.display = "block";
  probe.style.blockSize = value;
  block.append(probe);
  document.documentElement.append(block);
  const length = probe.getBoundingClientRect().height;
  const full = block.getBoundingClientRect().height;
  block.remove();
  // The ratio leaves out a zoom on the root, which scales both boxes.
  return full > 0 ? (length / full) * port : length;
}

/** The part of `scroller`'s block start or end its `scroll-padding`
 *  covers, as a sticky header or a bar fixed at the window's foot does, in
 *  px of the layout viewport. */
function padOf(scroller: Element, side: "start" | "end"): number {
  const style = getComputedStyle(scroller);
  const value = side === "start" ? style.scrollPaddingBlockStart : style.scrollPaddingBlockEnd;
  if (scroller !== pageScroller()) {
    return used(value, scroller.clientHeight);
  }
  // The viewport's offsets are in screen px, the root's lengths in its own,
  // its computed zoom apart. A transform on the root does not move where the
  // browser rests a target, so it is left out.
  const raw = Number.parseFloat(getComputedStyle(document.documentElement).zoom);
  const zoom = Number.isFinite(raw) && raw > 0 ? raw : 1;
  return used(value, document.documentElement.clientHeight / zoom) * zoom;
}

/** The part of `scroller`'s start its `scroll-padding-block-start` covers,
 *  as a sticky header does. */
export function coveredStart(scroller: Element): number {
  return padOf(scroller, "start");
}

/** The part of `scroller`'s end its `scroll-padding-block-end` covers, as
 *  a bar fixed at the window's foot does. */
export function coveredEnd(scroller: Element): number {
  return padOf(scroller, "end");
}

/** The element `el` lays out in: its slot when slotted, a shadow root's
 *  host. */
function parentBox(el: Element): Element | null {
  const up = el.assignedSlot ?? el.parentNode;
  return up instanceof ShadowRoot ? up.host : up instanceof Element ? up : null;
}

/** Every box whose scroll moves `el`, innermost first, then the page's
 *  scroller; past a fixed box, `el` itself included, the page is left out,
 *  since its scroll does not move it. */
export function scrollersOf(el: Element): HTMLElement[] {
  const out: HTMLElement[] = [];
  const page = pageScroller();
  const html = document.documentElement;
  // The body's overflow is the viewport's while the root's is visible.
  const bodyScrolls = getComputedStyle(html).overflowY !== "visible";
  for (let at: Element | null = el; at !== null && at !== html && at !== page; at = parentBox(at)) {
    const { overflowY, position } = getComputedStyle(at);
    if (
      at !== el &&
      at instanceof HTMLElement &&
      overflowY !== "visible" &&
      overflowY !== "clip" &&
      (at !== document.body || bodyScrolls)
    ) {
      out.push(at);
    }
    if (position === "fixed") {
      return out;
    }
  }
  out.push(page);
  return out;
}

/** How far `scroller` can still scroll toward its end, in px. */
const further = (scroller: Element): number =>
  scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;

/**
 * Whether the reader has yet to see `el`'s end, and `margin` px past it, and
 * can still scroll to it: a box around `el` that scrolls, or the page, ends
 * above that point, its end padding counted as covered, and can scroll
 * further toward its end. Past a scroller's last position nothing is left
 * to reach.
 */
export function endUnseen(el: Element, margin = 0): boolean {
  const end = el.getBoundingClientRect().bottom + margin - 1;
  const page = pageScroller();
  const root = getComputedStyle(document.documentElement);
  for (let at = el.parentElement; at !== null && at !== page; at = at.parentElement) {
    const propagated = at === document.body && root.overflowY === "visible";
    if (propagated || !scrolls(at)) {
      continue;
    }
    const bottom = at.getBoundingClientRect().top + at.clientTop + at.clientHeight - coveredEnd(at);
    if (end > bottom && further(at) > 1) {
      return true;
    }
  }
  const vv = window.visualViewport;
  const shown = vv === null ? innerHeight : vv.offsetTop + vv.height;
  const bottom = Math.min(shown, innerHeight - coveredEnd(page));
  return end > bottom && (further(page) > 1 || shown < innerHeight - 1);
}

/**
 * Where `scroller` shows its content, in px of the layout viewport, its
 * start padding counted as covered. It moves only with the scroller's own
 * box, never with a pinch zoom's pan or the on-screen keyboard, so an
 * offset from its top keeps a place.
 */
export function viewOf(scroller: HTMLElement): Band {
  const pad = padOf(scroller, "start");
  if (scroller === document.scrollingElement) {
    return { top: pad, bottom: innerHeight };
  }
  const top = scroller.getBoundingClientRect().top + scroller.clientTop;
  return { top: top + pad, bottom: top + scroller.clientHeight };
}

/** Whether `el` is its own scroller, overflowing now or not. */
function scrollsItself(el: Element): boolean {
  const y = getComputedStyle(el).overflowY;
  return y === "auto" || y === "scroll";
}

/**
 * Where `el` can be seen now: the visual viewport, which a pinch zoom or the
 * on-screen keyboard shrinks, cut by every box around `el` that clips, each
 * one's start padding counted as covered. With `inside`, `el`'s own box cuts
 * it too, for what `el` shows of its content.
 */
export function seenOf(el: Element, inside = false): Band {
  const vv = window.visualViewport;
  const page = pageScroller();
  const root = getComputedStyle(document.documentElement);
  let top = Math.max(vv?.offsetTop ?? 0, padOf(page, "start"));
  let bottom = vv === null ? innerHeight : vv.offsetTop + vv.height;
  const from = inside ? el : el.parentElement;
  for (let at = from; at !== null && at !== page; at = at.parentElement) {
    const style = getComputedStyle(at);
    // The body's overflow is the viewport's while the root's is visible.
    const propagated = at === document.body && root.overflowY === "visible";
    if (style.display === "contents" || style.overflowY === "visible" || propagated) {
      continue;
    }
    const box = at.getBoundingClientRect().top + at.clientTop;
    top = Math.max(top, box + (style.overflowY === "clip" ? 0 : padOf(at, "start")));
    bottom = Math.min(bottom, box + at.clientHeight);
  }
  return { top, bottom };
}
