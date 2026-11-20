/**
 * inline-style.ts — copying one element's inline style onto another
 * through the CSSOM, since a strict `style-src` refuses a style attribute
 * set from script and never a CSSOM write.
 * @module
 * @internal
 */

/** Makes `to`'s inline style `from`'s: every property `to` had goes, and
 *  each of `from`'s is set with its value and its priority. */
export function copyInlineStyle(from: HTMLElement, to: HTMLElement): void {
  to.removeAttribute("style");
  for (const name of from.style) {
    to.style.setProperty(
      name,
      from.style.getPropertyValue(name),
      from.style.getPropertyPriority(name),
    );
  }
}
