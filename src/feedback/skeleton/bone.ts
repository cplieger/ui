/** One `.cp-skeleton` bar, in `variant` when given. */
export function bone(variant?: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "cp-skeleton";
  if (variant !== undefined) {
    span.dataset["variant"] = variant;
  }
  return span;
}

/** The lines `from` shows, one per child not hidden, or one for its bare
 *  text; `fallback` with no `from`. A loading row draws a bar per line. */
export function shownLines(from: Element | null | undefined, fallback: number): number {
  if (from == null) {
    return fallback;
  }
  const shown = [...from.children].filter((el) => !(el instanceof HTMLElement && el.hidden)).length;
  const bare = [...from.childNodes].some(
    (n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim() !== "",
  );
  return shown === 0 && bare ? 1 : shown;
}
