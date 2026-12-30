import { afterEach, describe, expect, it, vi } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { pointerTier } from "../platform/platform.js";
import { TIER } from "../test-helpers/tier.js";
import { installPress } from "./press.js";

useSystemSheet();

const root = document.documentElement;
let life = new AbortController();
afterEach(() => {
  life.abort();
  life = new AbortController();
  delete root.dataset["pointer"];
});

const send = (type: string, pointerType: string): void => {
  document.body.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true }));
};
/** A button of the page that follows the pointer in use. */
function start(): { readonly tall: () => number } {
  installPress({ signal: life.signal });
  const button = q(build('<button class="cp-button" type="button">Go</button>'), "button");
  button.style.transition = "none";
  return { tall: () => button.getBoundingClientRect().height };
}
const pass = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

describe(`where a ${TIER} pointer is the main one`, () => {
  it("a mouse in use gets the mouse's sizes, in CSS and in script", () => {
    const { tall } = start();
    send("pointermove", "mouse");
    expect([tall(), pointerTier(document)]).toEqual([32, "fine"]);
  });

  it("a finger or a pen that moves changes nothing", () => {
    const { tall } = start();
    send("pointermove", "touch");
    send("pointermove", "pen");
    expect([tall(), pointerTier(document)]).toEqual([TIER === "coarse" ? 44 : 32, TIER]);
  });

  it("a finger gets its own back once its tap is over", async () => {
    const { tall } = start();
    send("pointermove", "mouse");
    send("pointerup", "touch");
    await pass(100);
    expect(tall()).toBe(32);
    await vi.waitFor(() => {
      expect([tall(), pointerTier(document)]).toEqual([TIER === "coarse" ? 44 : 32, TIER]);
    });
  });

  it("a mouse that moves on right after a tap keeps its sizes", async () => {
    const { tall } = start();
    send("pointermove", "mouse");
    send("pointerup", "touch");
    send("pointermove", "mouse");
    await pass(400);
    expect(tall()).toBe(32);
  });

  it("the finger's sizes stay where the app states them", () => {
    root.dataset["pointer"] = "coarse";
    const { tall } = start();
    send("pointermove", "mouse");
    expect([tall(), pointerTier(document)]).toEqual([44, "coarse"]);
  });

  it("nothing is left of it once the press is over", () => {
    start();
    send("pointermove", "mouse");
    life.abort();
    expect(root.hasAttribute("data-cp-mouse")).toBe(false);
    expect(pointerTier(document)).toBe(TIER);
  });
});
