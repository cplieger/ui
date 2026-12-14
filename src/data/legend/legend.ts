/**
 * legend.ts — the one legend a chart, a share bar and a state history
 * draw: a list of entries, each a chip of its swatch, its words in a
 * `<bdi>` and an optional value.
 * @module
 */

import { h, type Child } from "../../core/tree/tree.js";

/** An empty legend, `ul.cp-legend.cp-cluster`. */
export function legendList(): HTMLUListElement {
  // WebKit reads a list that draws no marker as a group unless its role says
  // list: https://scottohara.me/blog/2019/01/12/lists-and-safari.html
  return h("ul", { class: "cp-legend cp-cluster", role: "list" });
}

/** Fills `chip` with its swatch, `words` in a `<bdi>`, then `after`, in
 *  place of what it held; returns the `<bdi>`. */
export function fillEntry(
  chip: Element,
  words: readonly (Node | string)[],
  ...after: readonly Child[]
): HTMLElement {
  const bdi = h("bdi", {}, ...words);
  chip.replaceChildren(h("span", { class: "cp-swatch" }), bdi);
  for (const kid of after) {
    if (kid !== false && kid !== undefined && kid !== "") {
      chip.append(kid);
    }
  }
  return bdi;
}

/** An entry: an `li` holding a `span.cp-chip` with `attrs` (its tone or
 *  series), filled as `fillEntry` fills it. */
export function legendEntry(
  attrs: Readonly<Record<string, string | undefined>>,
  words: string,
  ...after: readonly Child[]
): HTMLLIElement {
  const chip = h("span", { ...attrs, class: "cp-chip" });
  fillEntry(chip, [words], ...after);
  return h("li", {}, chip);
}
