import { describe, expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet({ still: true });

describe("a split button", () => {
  const split = (): HTMLElement =>
    build(
      '<div class="cp-split"><button class="cp-button" type="button">Grab</button><button class="cp-button" type="button" aria-label="More"><span class="cp-icon"></span></button></div>',
    );
  const look = (el: HTMLElement): [boolean, string, string] => [
    Number.parseFloat(getComputedStyle(q(el, ".cp-split > :first-child")).marginInlineEnd) < 0,
    getComputedStyle(q(el, ".cp-split > :last-child")).visibility,
    getComputedStyle(q(el, ".cp-split > :last-child > .cp-icon")).opacity,
  ];
  const WORKING: ReturnType<typeof look> = [true, "hidden", "0"];
  const REST: ReturnType<typeof look> = [false, "visible", "1"];

  it("grows its working action over the caret and hides the caret, whichever part works", () => {
    const el = split();
    expect(look(el)).toEqual(REST);
    const main = q(el, ".cp-split > :first-child");
    const caret = q(el, ".cp-split > :last-child");
    main.setAttribute("data-async-status", "busy");
    expect(look(el)).toEqual(WORKING);
    main.removeAttribute("data-async-status");
    caret.setAttribute("data-async-status", "busy");
    expect(look(el)).toEqual(WORKING);
    caret.removeAttribute("data-async-status");
    expect(look(el)).toEqual(REST);
  });
});
