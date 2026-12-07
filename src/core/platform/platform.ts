/**
 * platform.ts — whether the keyboard's command key is ⌘, for the words a
 * component writes for its keys, and the pointer tier a script sizes for.
 * @module
 */

/** True on a Mac, an iPhone or an iPad. */
export function onApple(): boolean {
  const nav = navigator as Navigator & { readonly userAgentData?: { readonly platform?: string } };
  return /mac|iphone|ipad/i.test(nav.userAgentData?.platform ?? navigator.platform);
}

/** The pointer tier now: the app's `data-pointer` on the root when it is
 *  `"coarse"` or `"fine"`, else the primary pointer's. It must match the
 *  tier shape.css sets its tokens for, or a script sizes for the other one. */
export function pointerTier(): "fine" | "coarse" {
  const stated = document.documentElement.dataset["pointer"];
  if (stated === "coarse" || stated === "fine") {
    return stated;
  }
  return matchMedia("(pointer: coarse)").matches ? "coarse" : "fine";
}
