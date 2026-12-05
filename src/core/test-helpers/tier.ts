/**
 * The pointer tier the page's engine reports. A test file named
 * `*.tier.test.ts` runs twice, once with a mouse and once on a touchscreen
 * (vitest.config.ts), because no engine lets a page change what
 * `(pointer: coarse)` matches once it has loaded.
 */
export const TIER: "fine" | "coarse" = matchMedia("(pointer: coarse)").matches ? "coarse" : "fine";

/** The least press size the tier asks for, in CSS pixels: WCAG 2.5.8's 24px
 *  under a mouse and the 44px finger target under touch. */
export const TARGET = TIER === "coarse" ? 44 : 24;
