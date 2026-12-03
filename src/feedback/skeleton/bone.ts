/** One `.cp-skeleton` bar, in `variant` when given. */
export function bone(variant?: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "cp-skeleton";
  if (variant !== undefined) {
    span.dataset["variant"] = variant;
  }
  return span;
}

/** `from`'s shown children, and its runs of bare text between them. */
function lineCounts(from: Element): { readonly shown: number; readonly bare: number } {
  let shown = 0;
  let bare = 0;
  let inText = false;
  for (const n of from.childNodes) {
    if (n instanceof Element) {
      // A hidden child makes no box, so the text either side of it is one
      // run, which a grid or flex container wraps as one item.
      if (!(n instanceof HTMLElement && n.hidden)) {
        shown += 1;
        inText = false;
      }
    } else if (n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim() !== "" && !inText) {
      bare += 1;
      inText = true;
    }
  }
  return { shown, bare };
}

/** The lines `from` shows, one per child not hidden and one per run of
 *  bare text between them; `fallback` with no `from`. A loading row draws a
 *  bar per line. */
export function shownLines(from: Element | null | undefined, fallback: number): number {
  if (from == null) {
    return fallback;
  }
  const { shown, bare } = lineCounts(from);
  return shown + bare;
}

/** `el`'s border-box size along `axis` in CSS px while it is laid out, else
 *  undefined: a loaded row's wrapped lines and parts give it a height its
 *  shape alone does not. The size is the layout one, which a style takes,
 *  never one a transform or zoom above `el` scales. */
export function drawnSize(
  el: Element | null | undefined,
  axis: "height" | "width" = "height",
): number | undefined {
  if (el?.isConnected !== true) {
    return undefined;
  }
  const drawn = el.getBoundingClientRect()[axis];
  const style = getComputedStyle(el);
  const sides = axis === "height" ? (["top", "bottom"] as const) : (["left", "right"] as const);
  let laid = Number.parseFloat(style[axis]);
  if (style.boxSizing !== "border-box") {
    for (const side of sides) {
      laid +=
        Number.parseFloat(style.getPropertyValue(`padding-${side}`)) +
        Number.parseFloat(style.getPropertyValue(`border-${side}-width`));
    }
  }
  if (!(laid > 0)) {
    return undefined;
  }
  // The computed size keeps six digits, which a style can land a 64th of a
  // pixel short of: the drawn one is exact wherever nothing scales it.
  return Math.abs(drawn - laid) < 1e-3 * laid ? drawn : laid;
}

const holders = new WeakSet<Element>();
let resizes: ResizeObserver | undefined;

// The width rides on the skeleton as an attribute, so every clone of it
// carries it too.
const widthOf = (el: Element): string => String(Number.parseFloat(getComputedStyle(el).width));

function release(holder: Element): void {
  const width = widthOf(holder);
  for (const stand of holder.querySelectorAll<HTMLElement>("[data-cp-sized-at]")) {
    if (stand.dataset["cpSizedAt"] !== width) {
      delete stand.dataset["cpSizedAt"];
      stand.style.removeProperty("block-size");
      for (const part of stand.children) {
        if (part instanceof HTMLElement) {
          part.style.removeProperty("min-inline-size");
        }
      }
    }
  }
  if (!holder.isConnected) {
    resizes?.unobserve(holder);
    holders.delete(holder);
  }
}

/** Marks `stand`'s measured sizes, and its clones', as `holder`'s at its
 *  width now: once that width changes, each drops its block size and its
 *  parts' least inline sizes, which the loaded row would no longer take,
 *  and keeps its shape. */
export function sizedAt(stand: HTMLElement, holder: Element | null | undefined): void {
  if (holder == null) {
    return;
  }
  stand.dataset["cpSizedAt"] = widthOf(holder);
  if (!holders.has(holder)) {
    holders.add(holder);
    resizes ??= new ResizeObserver((entries) => {
      for (const { target } of entries) {
        release(target);
      }
    });
    resizes.observe(holder);
  }
}

/** Fills `stack` with a bar per line `from` shows. A stack's two-line
 *  layout counts its element children, so a line of bare text leaves the
 *  loaded stack in the plain one: `stack` then takes `data-cp-untrimmed`,
 *  which keeps its bars out of the two-line layout too. */
export function stackBones(
  stack: HTMLElement,
  from: Element | null | undefined,
  fallback: number,
): void {
  const counts = from == null ? { shown: fallback, bare: 0 } : lineCounts(from);
  stack.append(...Array.from({ length: counts.shown + counts.bare }, () => bone()));
  if (counts.bare > 0) {
    stack.dataset["cpUntrimmed"] = "";
  }
}
