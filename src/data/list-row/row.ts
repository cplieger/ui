/**
 * row.ts — what the list modules share about a row: which element an item
 * stands for, where focus lands on a row a module placed, and how focus
 * survives a move of a row's nodes.
 * @module
 * @internal
 */

import { isCharacterData, isHTML, isTag } from "../../core/realm/realm.js";

const FOCUSABLE =
  ':is(a[href], button, input, select, textarea, [tabindex]):not(:disabled, input[type="hidden"])';

/** The row `el` stands for: an item's `.cp-list-row`, else `el`. */
export function rowOf(el: Element): Element {
  return isTag(el, "li") ? (el.querySelector(":scope > .cp-list-row") ?? el) : el;
}

// A control the page does not render, such as one in a closed <details>
// or under [hidden], ignores focus(), so focus would drop to the page.
const takesFocus = (el: Element): el is HTMLElement =>
  isHTML(el) && el.matches(FOCUSABLE) && el.checkVisibility();

/** The first part of `el` that takes focus, `el` itself first. */
function focusableIn(el: Element): HTMLElement | null {
  if (takesFocus(el)) {
    return el;
  }
  return [...el.querySelectorAll(FOCUSABLE)].find(takesFocus) ?? null;
}

/** Where focus lands on `item`, a row a list module placed: a row with a
 *  tabindex of its own, such as a message read whole, takes it itself;
 *  else its first part that takes focus, such as its title link, else the
 *  row. */
export function landing(item: Element): Element {
  const row = rowOf(item);
  return focusableIn(row) ?? row;
}

/** Focuses `el`, which takes `tabindex="-1"` until it loses focus when it
 *  takes no focus of its own; says whether it gave `el` that tabindex. */
export function focusOn(el: Element, options?: FocusOptions): boolean {
  if (!isHTML(el)) {
    return false;
  }
  const give = !el.matches(FOCUSABLE);
  if (give) {
    el.tabIndex = -1;
    el.addEventListener(
      "blur",
      () => {
        el.removeAttribute("tabindex");
      },
      { once: true },
    );
  }
  el.focus(options);
  return give;
}

/** The selection's endpoints when both are inside `within`. */
function selectionIn(
  within: Element,
):
  | { readonly base: Node; readonly at: number; readonly extent: Node; readonly to: number }
  | undefined {
  const sel = within.ownerDocument.getSelection();
  if (sel === null || sel.rangeCount === 0) {
    return undefined;
  }
  const { anchorNode, anchorOffset, focusNode, focusOffset } = sel;
  if (anchorNode === null || focusNode === null) {
    return undefined;
  }
  return within.contains(anchorNode) && within.contains(focusNode)
    ? { base: anchorNode, at: anchorOffset, extent: focusNode, to: focusOffset }
    : undefined;
}

const fits = (node: Node, offset: number): boolean =>
  node.isConnected && offset <= (isCharacterData(node) ? node.length : node.childNodes.length);

/** Records the focus, a field's caret and a selection inside `within`, and
 *  returns what puts them back after its nodes move, since a move drops
 *  focus and a removal collapses the selection. */
export function holdFocus(within: Element): () => void {
  const now = within.ownerDocument.activeElement;
  const active = isHTML(now) && within.contains(now) ? now : undefined;
  const field = isTag(active, "input") || isTag(active, "textarea") ? active : undefined;
  const caret =
    field?.selectionStart == null
      ? undefined
      : {
          start: field.selectionStart,
          end: field.selectionEnd ?? field.selectionStart,
          direction: field.selectionDirection ?? "none",
        };
  // A field's caret is its own; the document's selection then names its box.
  const range = field === undefined ? selectionIn(within) : undefined;
  return () => {
    if (
      active !== undefined &&
      within.ownerDocument.activeElement !== active &&
      active.isConnected
    ) {
      active.focus({ preventScroll: true });
      if (field !== undefined && caret !== undefined) {
        field.setSelectionRange(caret.start, caret.end, caret.direction);
      }
    }
    const sel = within.ownerDocument.getSelection();
    if (
      range !== undefined &&
      sel !== null &&
      fits(range.base, range.at) &&
      fits(range.extent, range.to) &&
      (sel.anchorNode !== range.base ||
        sel.anchorOffset !== range.at ||
        sel.focusNode !== range.extent ||
        sel.focusOffset !== range.to)
    ) {
      sel.setBaseAndExtent(range.base, range.at, range.extent, range.to);
    }
  };
}
