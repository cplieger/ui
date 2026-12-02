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

/** `el`'s border-box block size in px while it is laid out, else undefined:
 *  a loaded row's wrapped lines and parts give it a height its shape alone
 *  does not. */
export function drawnSize(el: Element | null | undefined): number | undefined {
  if (el?.isConnected !== true) {
    return undefined;
  }
  const { height } = el.getBoundingClientRect();
  return height > 0 ? height : undefined;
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
