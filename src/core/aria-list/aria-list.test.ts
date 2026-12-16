import { describe, expect, it } from "vitest";

import { listIds, toggleId } from "./aria-list.js";

function el(value?: string): HTMLElement {
  const d = document.createElement("div");
  if (value !== undefined) {
    d.setAttribute("aria-describedby", value);
  }
  return d;
}

describe("toggleId", () => {
  it("adds its id at the end, or with first at the start, keeping the others in place", () => {
    const d = el(" hint  error ");
    toggleId(d, "aria-describedby", "tip", true);
    expect(d.getAttribute("aria-describedby")).toBe("hint error tip");
    toggleId(d, "aria-describedby", "line", true, true);
    expect(listIds(d, "aria-describedby")).toEqual(["line", "hint", "error", "tip"]);
  });

  it("removes only its id, and the attribute once nothing is left", () => {
    const d = el("hint tip error");
    toggleId(d, "aria-describedby", "tip", false);
    expect(d.getAttribute("aria-describedby")).toBe("hint error");
    const alone = el("tip");
    toggleId(alone, "aria-describedby", "tip", false);
    expect(alone.hasAttribute("aria-describedby")).toBe(false);
    toggleId(alone, "aria-describedby", "tip", false);
    expect(alone.hasAttribute("aria-describedby")).toBe(false);
  });

  it("writes nothing when the list would not change", async () => {
    const d = el("hint tip");
    const writes: MutationRecord[] = [];
    const watch = new MutationObserver((r) => writes.push(...r));
    watch.observe(d, { attributes: true });
    toggleId(d, "aria-describedby", "tip", true);
    toggleId(d, "aria-describedby", "other", false);
    await Promise.resolve();
    watch.disconnect();
    expect(writes).toEqual([]);
  });

  it("works on aria-controls the same way", () => {
    const b = document.createElement("button");
    b.setAttribute("aria-controls", "panel");
    toggleId(b, "aria-controls", "menu", true);
    expect(b.getAttribute("aria-controls")).toBe("panel menu");
    toggleId(b, "aria-controls", "menu", false);
    expect(b.getAttribute("aria-controls")).toBe("panel");
  });
});
