/**
 * href.ts — an address from outside on its way into a link of a part.
 * @module
 */

import { gate } from "../../content/link/link.js";

/** `raw` as the `href` of a link on this page, or undefined where there is
 *  none or `gate` refuses it: the part then shows its words without a link. */
export function safeHref(raw: string | undefined): string | undefined {
  const checked = raw === undefined ? null : gate(raw, { base: new URL(document.baseURI) });
  if (checked === null) {
    return undefined;
  }
  return checked.relative ? checked.text : checked.url.href;
}
