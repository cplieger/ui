/**
 * aria-list.ts — one id in an element's `aria-describedby` or
 * `aria-controls`, added or removed with the other ids the page or another
 * module wrote kept as they are.
 * @module
 * @internal
 */

/** An ARIA attribute whose value is a list of ids. */
export type IdList = "aria-describedby" | "aria-controls";

/** The ids in `el`'s `name`, in order. */
export function listIds(el: Element, name: IdList): string[] {
  return (el.getAttribute(name) ?? "").split(/\s+/).filter((t) => t !== "");
}

/**
 * Puts `id` in `el`'s `name` when `on`, at the end or, with `first`, at the
 * start, and takes it out otherwise; every other id stays in its place. A
 * list left empty removes the attribute, and an unchanged list writes
 * nothing, so no observer of the attribute sees a write.
 */
export function toggleId(el: Element, name: IdList, id: string, on: boolean, first = false): void {
  const ids = listIds(el, name);
  const kept = ids.filter((t) => t !== id);
  const next = on ? (first ? [id, ...kept] : [...kept, id]) : kept;
  if (next.join(" ") === ids.join(" ")) {
    return;
  }
  if (next.length === 0) {
    el.removeAttribute(name);
  } else {
    el.setAttribute(name, next.join(" "));
  }
}
