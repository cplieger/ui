/**
 * platform.ts — whether the keyboard's command key is ⌘, for the words a
 * component writes for its keys, and the pointer tier a script sizes for.
 * @module
 */

import { windowOf } from "../realm/realm.js";

/** True on a Mac, an iPhone or an iPad. */
export function onApple(): boolean {
  const nav = navigator as Navigator & { readonly userAgentData?: { readonly platform?: string } };
  return /mac|iphone|ipad/i.test(nav.userAgentData?.platform ?? navigator.platform);
}

/** The pointer tier now in `doc`: the app's `data-pointer` on its root when
 *  it is `"coarse"` or `"fine"`, else a mouse's while `./press` sees one in
 *  use, else the primary pointer's. It must match
 *  the `--cp-pointer` shape.css sets, or a script sizes for the other one. */
export function pointerTier(doc: Document): "fine" | "coarse" {
  const stated = doc.documentElement.dataset["pointer"];
  if (stated === "coarse" || stated === "fine") {
    return stated;
  }
  if (doc.documentElement.hasAttribute("data-cp-mouse")) {
    return "fine";
  }
  return windowOf(doc).matchMedia("(pointer: coarse)").matches ? "coarse" : "fine";
}
