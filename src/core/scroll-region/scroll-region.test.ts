import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { layoutPasses, mostPasses, readInOneFrame } from "../test-helpers/layout-passes.js";
import { attributeWrites } from "../test-helpers/writes.js";
import { enhanceScrollRegion } from "./scroll-region.js";

useSystemSheet();

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const twoFrames = (): Promise<void> =>
  new Promise((done) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        done();
      });
    });
  });

const stop = (el: Element): (string | null)[] =>
  ["tabindex", "role", "aria-labelledby", "aria-label"].map((n) => el.getAttribute(n));

const ON = ["0", "region", "lib-h", null];
const OFF = [null, null, null, null];

function panel(width: string): { box: HTMLElement; panel: HTMLElement; table: HTMLTableElement } {
  const box = document.createElement("div");
  box.style.inlineSize = width;
  // Static test markup, never caller text.
  box.setHTMLUnsafe(
    '<h2 id="lib-h">Library</h2><div class="cp-panel" data-flush>' +
      '<table class="cp-table" aria-labelledby="lib-h"><thead><tr><th>Title</th><th>Size</th></tr></thead>' +
      '<tbody><tr><td><span style="display: inline-block; inline-size: 30rem">Frieren</span></td><td>31 GB</td></tr></tbody></table></div>',
  );
  document.body.append(box);
  return {
    box,
    panel: box.querySelector<HTMLElement>(".cp-panel")!,
    table: box.querySelector("table")!,
  };
}

// Runs its `onRole` inside the write that changes its role.
class RoleHook extends HTMLElement {
  static observedAttributes = ["role"];
  onRole: (() => void) | undefined;
  attributeChangedCallback(): void {
    this.onRole?.();
  }
}
customElements.define("cp-test-role-hook", RoleHook);

describe("enhanceScrollRegion", () => {
  it("makes a table's panel a stop and a region named by its heading only while the table overflows it", async () => {
    const p = panel("60rem");
    enhanceScrollRegion(p.panel, { signal: life.signal });
    await expect.poll(() => stop(p.panel)).toEqual([null, null, null, null]);
    p.box.style.inlineSize = "16rem";
    await expect.poll(() => stop(p.panel)).toEqual(["0", "region", "lib-h", null]);
    await expect
      .element(page.getByRole("region", { name: "Library", exact: true }))
      .toBeInTheDocument();
    p.box.style.inlineSize = "60rem";
    await expect.poll(() => stop(p.panel)).toEqual([null, null, null, null]);
  });

  it("writes no stop, role or name again on a resize that leaves the table overflowing", async () => {
    const p = panel("16rem");
    enhanceScrollRegion(p.panel, { signal: life.signal });
    // Resized with it: once this one takes its stop, the same pass has read
    // and written the first.
    const witness = panel("60rem");
    enhanceScrollRegion(witness.panel, { signal: life.signal });
    await expect.poll(() => [stop(p.panel), stop(witness.panel)]).toEqual([ON, OFF]);
    const writes = await attributeWrites(p.panel, async () => {
      p.box.style.inlineSize = "15rem";
      witness.box.style.inlineSize = "16rem";
      await expect.poll(() => stop(witness.panel)).toEqual(ON);
    });
    expect(writes).toEqual([]);
  });

  it("starts on, so a page can focus a box it is still inserting", () => {
    const p = panel("60rem");
    p.panel.remove();
    enhanceScrollRegion(p.panel, { signal: life.signal });
    expect(stop(p.panel)).toEqual(["0", "region", "lib-h", null]);
  });

  it("follows a row added to its table and a box that scrolls down", async () => {
    const p = panel("60rem");
    enhanceScrollRegion(p.panel, { signal: life.signal });
    await expect.poll(() => p.panel.hasAttribute("role")).toBe(false);
    const wide = document.createElement("tr");
    wide
      .insertCell()
      .append(Object.assign(document.createElement("span"), { textContent: "x".repeat(400) }));
    p.table.tBodies[0]!.append(wide);
    await expect.poll(() => p.panel.getAttribute("role")).toBe("region");

    const list = document.createElement("div");
    list.className = "cp-list-scroll";
    list.style.setProperty("--cp-list-h", "6rem");
    // Static test markup, never caller text.
    list.setHTMLUnsafe(
      `<ul class="cp-list" data-surface="plain" aria-label="Entries">${"<li><div class='cp-list-row'>Row</div></li>".repeat(12)}</ul>`,
    );
    document.body.append(list);
    enhanceScrollRegion(list, { signal: life.signal });
    await expect.poll(() => stop(list)).toEqual(["0", "region", null, "Entries"]);
  });

  it("reads every changed region's overflow in one pass a frame, before any writes", async () => {
    const boxes = Array.from({ length: 12 }, () => {
      const box = document.createElement("div");
      Object.assign(box.style, { inlineSize: "10rem", blockSize: "3rem", overflow: "hidden" });
      box.append(Object.assign(document.createElement("span"), { textContent: "short" }));
      document.body.append(box);
      enhanceScrollRegion(box, { label: "Log", signal: life.signal });
      return box;
    });
    await expect.poll(() => boxes.every((b) => !b.hasAttribute("role"))).toBe(true);
    const passes = await layoutPasses(
      document.body,
      () => {
        for (const box of boxes) {
          box.firstElementChild!.textContent = "x".repeat(200);
        }
      },
      () => boxes.every((b) => b.getAttribute("role") === "region"),
    );
    expect(mostPasses(passes)).toBe(1);
    expect(readInOneFrame(passes, boxes)).toBe(true);
  });

  it("reads every resized region's overflow in one pass a frame, before any writes", async () => {
    const panels = Array.from({ length: 12 }, () => panel("60rem"));
    for (const p of panels) {
      enhanceScrollRegion(p.panel, { signal: life.signal });
    }
    await expect.poll(() => panels.every((p) => !p.panel.hasAttribute("role"))).toBe(true);
    const passes = await layoutPasses(
      document.body,
      () => {
        for (const p of panels) {
          p.box.style.inlineSize = "16rem";
        }
      },
      () => panels.every((p) => p.panel.getAttribute("role") === "region"),
    );
    expect(mostPasses(passes)).toBe(1);
    expect(
      readInOneFrame(
        passes,
        panels.map((p) => p.panel),
      ),
    ).toBe(true);
  });

  it("writes nothing to a region the page stops while the shared frame writes", async () => {
    const other = new AbortController();
    const hook = document.createElement("cp-test-role-hook") as RoleHook;
    const boxes = [hook, document.createElement("div")];
    for (const [i, box] of boxes.entries()) {
      Object.assign(box.style, { display: "block", inlineSize: "10rem", overflow: "hidden" });
      box.append(Object.assign(document.createElement("span"), { textContent: "short" }));
      document.body.append(box);
      enhanceScrollRegion(box, { label: "Log", signal: i === 0 ? life.signal : other.signal });
    }
    await expect.poll(() => boxes.every((b) => !b.hasAttribute("role"))).toBe(true);
    hook.onRole = () => {
      other.abort();
    };
    const writes = await attributeWrites(boxes[1]!, async () => {
      for (const box of boxes) {
        box.firstElementChild!.textContent = "x".repeat(200);
      }
      await expect.poll(() => hook.getAttribute("role")).toBe("region");
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
    expect([other.signal.aborted, writes]).toEqual([true, []]);
  });

  it("keeps following a box that is removed and put back", async () => {
    const p = panel("60rem");
    enhanceScrollRegion(p.panel, { signal: life.signal });
    await expect.poll(() => stop(p.panel)).toEqual([null, null, null, null]);
    p.panel.remove();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    p.box.append(p.panel);
    p.box.style.inlineSize = "16rem";
    await expect.poll(() => stop(p.panel)).toEqual(["0", "region", "lib-h", null]);
  });

  it("holds the stop while focused once the content fits, until focus leaves", async () => {
    const p = panel("16rem");
    // Unfocused and resized with it: once this one drops its stop, the same
    // pass has read the focused box.
    const witness = panel("16rem");
    const after = document.createElement("button");
    after.textContent = "After";
    document.body.append(after);
    enhanceScrollRegion(p.panel, { signal: life.signal });
    enhanceScrollRegion(witness.panel, { signal: life.signal });
    await expect.poll(() => p.panel.getAttribute("role")).toBe("region");
    p.panel.focus();
    p.box.style.inlineSize = "60rem";
    witness.box.style.inlineSize = "60rem";
    await expect.poll(() => stop(witness.panel)).toEqual(OFF);
    expect([document.activeElement, p.panel.getAttribute("tabindex")]).toEqual([p.panel, "0"]);
    await userEvent.tab();
    expect(document.activeElement).toBe(after);
    await expect.poll(() => stop(p.panel)).toEqual([null, null, null, null]);
  });

  it("keeps the stop of a box that fits only while focus moves out of its content", async () => {
    const p = panel("16rem");
    const inner = document.createElement("button");
    inner.textContent = "Inside";
    p.panel.append(inner);
    const after = document.createElement("button");
    after.textContent = "After";
    document.body.append(after);
    enhanceScrollRegion(p.panel, { signal: life.signal });
    await expect.poll(() => stop(p.panel).slice(0, 2)).toEqual(["0", "region"]);
    inner.focus();
    inner.addEventListener("blur", () => {
      p.box.style.inlineSize = "60rem";
    });
    after.addEventListener("focus", () => {
      p.box.style.inlineSize = "16rem";
    });
    after.focus();
    const atOnce = stop(p.panel).slice(0, 2);
    await twoFrames();
    await twoFrames();
    expect([atOnce, stop(p.panel).slice(0, 2)]).toEqual([
      ["0", "region"],
      ["0", "region"],
    ]);
  });

  it("takes a given label, keeps a name of the box's own, and follows its name's holder", async () => {
    const p = panel("16rem");
    enhanceScrollRegion(p.panel, { label: "Table", signal: life.signal });
    await expect.poll(() => stop(p.panel)).toEqual(["0", "region", null, "Table"]);

    const q = panel("16rem");
    q.panel.setAttribute("aria-label", "Own");
    enhanceScrollRegion(q.panel, { signal: life.signal });
    await expect.poll(() => stop(q.panel)).toEqual(["0", "region", null, "Own"]);

    const r = panel("16rem");
    enhanceScrollRegion(r.panel, { signal: life.signal });
    r.table.setAttribute("aria-labelledby", "other-h");
    await expect.poll(() => r.panel.getAttribute("aria-labelledby")).toBe("other-h");
  });

  it("holds back a name of the page's own while the box has no role to say it with", async () => {
    const p = panel("60rem");
    p.panel.setAttribute("aria-label", "Own");
    const watch = new AbortController();
    enhanceScrollRegion(p.panel, { signal: watch.signal });
    await expect.poll(() => stop(p.panel)).toEqual(OFF);
    p.box.style.inlineSize = "16rem";
    await expect.poll(() => stop(p.panel)).toEqual(["0", "region", null, "Own"]);
    p.box.style.inlineSize = "60rem";
    await expect.poll(() => stop(p.panel)).toEqual(OFF);
    watch.abort();
    expect(stop(p.panel)).toEqual([null, null, null, "Own"]);

    const q = panel("60rem");
    q.panel.setAttribute("aria-label", "Own");
    q.panel.setAttribute("role", "group");
    enhanceScrollRegion(q.panel, { signal: life.signal });
    await expect.poll(() => stop(q.panel)).toEqual([null, "group", null, "Own"]);

    // A named section is a region without our help.
    const r = panel("60rem");
    const section = document.createElement("section");
    section.setAttribute("aria-label", "Own");
    section.append(...r.panel.childNodes);
    r.panel.replaceWith(section);
    enhanceScrollRegion(section, { signal: life.signal });
    await expect.poll(() => stop(section)).toEqual([null, null, null, "Own"]);
  });

  it("gives back the page's own attributes when the content fits and when its signal aborts", async () => {
    const p = panel("16rem");
    p.panel.setAttribute("tabindex", "-1");
    const watch = new AbortController();
    enhanceScrollRegion(p.panel, { signal: watch.signal });
    await expect.poll(() => stop(p.panel)).toEqual(["0", "region", "lib-h", null]);
    watch.abort();
    expect(stop(p.panel)).toEqual(["-1", null, null, null]);
    // Resized with it: once this one takes its stop, the pass that would
    // have read the first, were it still watched, has run.
    const witness = panel("60rem");
    enhanceScrollRegion(witness.panel, { signal: life.signal });
    await expect.poll(() => stop(witness.panel)).toEqual(OFF);
    p.box.style.inlineSize = "15rem";
    witness.box.style.inlineSize = "16rem";
    await expect.poll(() => stop(witness.panel)).toEqual(ON);
    expect(stop(p.panel)).toEqual(["-1", null, null, null]);
  });
});
