import { describe, expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { turnWhile } from "../turn/turn.js";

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

  it("grows its working action over the caret and hides the caret", () => {
    const el = split();
    expect(look(el)).toEqual(REST);
    const main = q(el, ".cp-split > :first-child");
    main.setAttribute("data-async-status", "busy");
    expect(look(el)).toEqual(WORKING);
    main.removeAttribute("data-async-status");
    expect(look(el)).toEqual(REST);
  });

  it("keeps a caret in view and uncovered while it works itself or holds focus", async () => {
    const el = split();
    const main = q(el, ".cp-split > :first-child") as HTMLButtonElement;
    const caret = q(el, ".cp-split > :last-child") as HTMLButtonElement;
    caret.focus();
    main.setAttribute("data-async-status", "busy");
    expect(look(el)).toEqual(REST);
    expect(document.activeElement).toBe(caret);
    main.removeAttribute("data-async-status");
    const work = Promise.withResolvers<undefined>();
    const run = turnWhile(caret, work.promise);
    expect(caret.getAttribute("data-async-status")).toBe("pending");
    main.focus();
    expect(look(el)).toEqual(REST);
    main.setAttribute("data-async-status", "busy");
    expect(look(el)).toEqual(REST);
    main.removeAttribute("data-async-status");
    work.resolve(undefined);
    await run;
  });
});
