/**
 * inline-style.ts — copying one element's inline style onto another
 * through the CSSOM, since a strict `style-src` refuses a style attribute
 * set from script and never a CSSOM write.
 * @module
 * @internal
 */

/** Makes `to`'s inline style `from`'s, priorities and shorthands that read
 *  a custom property included: a per-property copy drops those, since each
 *  of their longhands reads as an empty string. */
export function copyInlineStyle(from: HTMLElement, to: HTMLElement): void {
  if (from !== to) {
    to.style.cssText = from.style.cssText;
  }
}
