/**
 * platform.ts — whether the keyboard's command key is ⌘, for the words a
 * component writes for its keys.
 * @module
 */

/** True on a Mac, an iPhone or an iPad. */
export function onApple(): boolean {
  const nav = navigator as Navigator & { readonly userAgentData?: { readonly platform?: string } };
  return /mac|iphone|ipad/i.test(nav.userAgentData?.platform ?? navigator.platform);
}
