import { ASYNC_TIMING } from "@cplieger/reactive/dom";
import { describe, expect, it, vi } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { enhanceConfirm } from "./confirm.js";

useSystemSheet();

describe("a fixed confirm under css/system", () => {
  it("is as wide while busy as at rest when its busy icon has a larger size", async () => {
    const host = build(
      `<button type="button" class="cp-button"><span class="cp-icon" data-cp-icon="save"></span><span class="cp-icon" data-part="busy" data-cp-icon="spinner-arc" data-cp-icon-size="hero"></span><span class="cp-icon" data-part="done" data-cp-icon="check"></span><span class="cp-roll">Save</span></button>`,
    );
    const b = q(host, "button") as HTMLButtonElement;
    const c = enhanceConfirm(b, {
      width: "fixed",
      busy: "Saving every change",
      done: "Saved",
    });
    const copy = q(b, ':scope > [data-part="faces"] > :nth-child(2) > .cp-icon');
    expect(copy.dataset["cpIconSize"]).toBe("hero");
    expect(copy.dataset["cpIcon"]).toBe("spinner-arc");
    // The busy words are the widest, so the busy face sets the width. A
    // face laid in the fallback font before the page's font loads would
    // measure other words than the busy state shows.
    await document.fonts.load(getComputedStyle(b).font, "Saving every change");
    const rest = b.getBoundingClientRect().width;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const work = Promise.withResolvers<undefined>();
      const run = c.run(() => work.promise);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyDelay);
      expect(b.getAttribute("data-async-status")).toBe("busy");
      expect(b.getBoundingClientRect().width).toBeCloseTo(rest, 1);
      work.resolve(undefined);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyMin);
      await run;
    } finally {
      vi.useRealTimers();
    }
  });

  it("turns no spinner in the hidden copy that holds its width", () => {
    const host = build(
      `<button type="button" class="cp-button"><span class="cp-icon" data-cp-icon="download"></span><span class="cp-icon" data-part="busy" data-cp-icon="spinner-arc"></span><span class="cp-icon" data-part="done" data-cp-icon="check"></span><span class="cp-roll">Grab</span></button>`,
    );
    const b = q(host, "button") as HTMLButtonElement;
    enhanceConfirm(b, { width: "fixed", busy: "Grabbing…", done: "Grabbed" });
    const faces = q(b, ':scope > [data-part="faces"]');
    expect(faces.querySelector('[data-cp-icon="spinner-arc"]')).not.toBeNull();
    expect(faces.getAnimations({ subtree: true })).toEqual([]);
  });
});
