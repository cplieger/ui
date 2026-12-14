import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { skeletonListRow } from "../list-row/list-row.js";
import { enhanceReorder } from "./reorder.js";
import { copyInto, frame } from "../../core/test-helpers/frame.js";

let life = new AbortController();
let sheet: HTMLLinkElement;

// A drag's slide is the stylesheet's transition, so the tests link it as
// an app does.
beforeEach(async () => {
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
});

afterEach(async () => {
  life.abort();
  life = new AbortController();
  if (server.browser === "chromium") {
    await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  }
  sheet.remove();
  document.documentElement.classList.remove("cp");
  document.body.replaceChildren();
});

function item(name: string): HTMLLIElement {
  const li = document.createElement("li");
  li.dataset["name"] = name;
  const row = document.createElement("div");
  row.className = "cp-list-row";
  const handle = document.createElement("span");
  handle.dataset["part"] = "handle";
  handle.setAttribute("aria-hidden", "true");
  handle.textContent = "⋮";
  const rank = document.createElement("span");
  rank.dataset["part"] = "rank";
  const text = document.createElement("span");
  text.className = "cp-cell-stack";
  text.textContent = name;
  const moves = document.createElement("span");
  moves.dataset["part"] = "move";
  for (const way of ["up", "down"]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cp-button";
    b.dataset["move"] = way;
    b.setAttribute("aria-label", `Move ${name} ${way}`);
    b.textContent = way;
    moves.append(b);
  }
  row.append(handle, rank, text, moves);
  li.append(row);
  return li;
}

function list(names = ["Japanese", "English", "French"], into: Element = document.body) {
  const ol = document.createElement("ol");
  ol.className = "cp-list cp-reorder";
  ol.setAttribute("aria-label", "Audio languages");
  ol.append(...names.map(item));
  into.append(ol);
  return ol;
}

const order = (ol: Element): string[] =>
  [...ol.children].map((li) => (li as HTMLElement).dataset["name"] ?? "");
const button = (ol: Element, name: string, way: "up" | "down"): HTMLButtonElement =>
  ol.querySelector(`[data-name="${name}"] [data-move="${way}"]`) as HTMLButtonElement;
const ranks = (ol: Element): string[] =>
  [...ol.querySelectorAll('[data-part="rank"]')].map((r) => r.textContent);
/** A row's glide or a drag's slide: any animation but a CSS keyframe one. */
const slides = (el: Element): Animation[] =>
  el.getAnimations().filter((a) => !(a instanceof CSSAnimation));
const transitions = (el: Element): CSSTransition[] =>
  el
    .getAnimations()
    .filter(
      (a): a is CSSTransition => a instanceof CSSTransition && a.transitionProperty === "translate",
    );

describe("enhanceReorder", () => {
  it("gives its list the list role WebKit drops with the markers, keeping a role the page gave", () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    expect(ol.getAttribute("role")).toBe("list");
    const own = list(["Japanese"]);
    own.setAttribute("role", "listbox");
    enhanceReorder(own, { signal: life.signal });
    expect(own.getAttribute("role")).toBe("listbox");
  });

  it("numbers the items and marks the end buttons", () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    expect(ranks(ol)).toEqual(["1", "2", "3"]);
    expect(button(ol, "Japanese", "up").getAttribute("aria-disabled")).toBe("true");
    expect(button(ol, "Japanese", "down").hasAttribute("aria-disabled")).toBe(false);
    expect(button(ol, "French", "down").getAttribute("aria-disabled")).toBe("true");
    expect(button(ol, "French", "up").hasAttribute("aria-disabled")).toBe(false);
  });

  it("moves an item down by one press and keeps focus on the button", async () => {
    const ol = list();
    const onChange = vi.fn<(items: readonly HTMLLIElement[], moved: HTMLLIElement) => void>();
    enhanceReorder(ol, { onChange, signal: life.signal });
    const down = button(ol, "Japanese", "down");
    const blurred = vi.fn();
    down.addEventListener("blur", blurred);
    down.focus();
    await userEvent.keyboard("{Enter}");
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    expect(document.activeElement).toBe(down);
    expect(blurred).not.toHaveBeenCalled();
    expect(ranks(ol)).toEqual(["1", "2", "3"]);
    expect(button(ol, "Japanese", "up").hasAttribute("aria-disabled")).toBe(false);
    expect(button(ol, "English", "up").getAttribute("aria-disabled")).toBe("true");
    expect(onChange).toHaveBeenCalledOnce();
    const [items, moved] = onChange.mock.calls[0] ?? [];
    expect(items?.map((li) => li.dataset["name"])).toEqual(["English", "Japanese", "French"]);
    expect(moved?.dataset["name"]).toBe("Japanese");
  });

  it("moves an item up under a mouse press", async () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    await userEvent.click(button(ol, "French", "up"));
    expect(order(ol)).toEqual(["Japanese", "French", "English"]);
  });

  it("does nothing on an end button", async () => {
    const ol = list();
    const onChange = vi.fn();
    enhanceReorder(ol, { onChange, signal: life.signal });
    const up = button(ol, "Japanese", "up");
    up.focus();
    await userEvent.keyboard("{Enter}");
    expect(order(ol)).toEqual(["Japanese", "English", "French"]);
    expect(document.activeElement).toBe(up);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says the new place politely", async () => {
    installAnnouncer({ signal: life.signal });
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    await userEvent.click(button(ol, "English", "up"));
    const polite = document.querySelector('[aria-live="polite"]');
    await expect.poll(() => polite?.textContent).toBe("English, position 1 of 3");
  });

  it("says the app's words and names", async () => {
    installAnnouncer({ signal: life.signal });
    const ol = list();
    enhanceReorder(ol, {
      name: (li) => (li.dataset["name"] ?? "").toUpperCase(),
      words: (name, at, n) => `${name} ${String(at)}/${String(n)}`,
      signal: life.signal,
    });
    await userEvent.click(button(ol, "English", "down"));
    const polite = document.querySelector('[aria-live="polite"]');
    await expect.poll(() => polite?.textContent).toBe("ENGLISH 3/3");
  });

  it("says only the last place of a held Alt and arrow", async () => {
    installAnnouncer({ signal: life.signal });
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    const down = button(ol, "Japanese", "down");
    down.focus();
    for (let i = 0; i < 2; i++) {
      down.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          altKey: true,
          repeat: i > 0,
          bubbles: true,
          cancelable: true,
        }),
      );
      await new Promise((r) => setTimeout(r, 33));
    }
    expect(order(ol)).toEqual(["English", "French", "Japanese"]);
    await new Promise((r) => setTimeout(r, 150));
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe(
      "Japanese, position 3 of 3",
    );
  });

  it("moves the focused item with Alt and an arrow, except in a text field", async () => {
    const ol = list();
    const field = document.createElement("input");
    field.type = "text";
    field.value = "key";
    ol.querySelector('[data-name="English"] .cp-list-row')?.append(field);
    enhanceReorder(ol, { signal: life.signal });
    const down = button(ol, "English", "down");
    down.focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    expect(document.activeElement).toBe(down);
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    field.focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    expect(document.activeElement).toBe(field);
  });

  it("ignores an arrow without Alt, or with another modifier", async () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    button(ol, "English", "down").focus();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}");
    expect(order(ol)).toEqual(["Japanese", "English", "French"]);
  });

  it("drags an item by its handle and drops it at the slot it is over", async () => {
    const ol = list();
    const onChange = vi.fn();
    enhanceReorder(ol, { onChange, signal: life.signal });
    const first = ol.children[0] as HTMLLIElement;
    const last = ol.children[2] as HTMLLIElement;
    const handle = first.querySelector('[data-part="handle"]') as HTMLElement;
    // A point fixed in the viewport: a target's own place moves as it slides.
    const at = {
      x: last.getBoundingClientRect().left + 8,
      y: last.getBoundingClientRect().bottom - 2,
    };
    await userEvent.pointer([{ target: handle, keys: "[MouseLeft>]" }, { coords: at }]);
    expect(first.hasAttribute("data-cp-lifted")).toBe(true);
    expect(getComputedStyle(first).translate).not.toBe("none");
    expect(getComputedStyle(first).boxShadow).not.toBe("none");
    expect((ol.children[1] as HTMLElement).style.translate).toMatch(/^0px -\d/);
    await userEvent.pointer({ coords: at, keys: "[/MouseLeft]" });
    expect(first.hasAttribute("data-cp-lifted")).toBe(false);
    expect(order(ol)).toEqual(["English", "French", "Japanese"]);
    expect(ranks(ol)).toEqual(["1", "2", "3"]);
    expect(onChange).toHaveBeenCalledOnce();
    expect([...ol.children].map((li) => (li as HTMLElement).style.translate)).toEqual(["", "", ""]);
  });

  it("keeps a dragged item inside its list", async () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    const first = ol.children[0] as HTMLLIElement;
    const handle = first.querySelector('[data-part="handle"]') as HTMLElement;
    const below = ol.getBoundingClientRect().bottom + 200;
    await userEvent.pointer([
      { target: handle, keys: "[MouseLeft>]" },
      { coords: { x: 20, y: Math.min(below, innerHeight - 1) } },
    ]);
    expect(first.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      ol.getBoundingClientRect().bottom + 0.5,
    );
    await userEvent.pointer({ keys: "[/MouseLeft]" });
    expect(order(ol)).toEqual(["English", "French", "Japanese"]);
  });

  it("scrolls the scroller while a drag is near its edge", async () => {
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    box.style.blockSize = "160px";
    document.body.append(box);
    const ol = list(
      Array.from({ length: 12 }, (_, i) => `Item ${String(i + 1)}`),
      box,
    );
    enhanceReorder(ol, { signal: life.signal });
    const handle = ol.querySelector('[data-part="handle"]') as HTMLElement;
    await userEvent.pointer([
      { target: handle, keys: "[MouseLeft>]" },
      { target: box, coords: { x: 20, y: 156 } },
    ]);
    // Released either way, or the held button breaks the next test.
    try {
      await expect.poll(() => box.scrollTop, { timeout: 2000 }).toBeGreaterThan(40);
    } finally {
      await userEvent.pointer({ keys: "[/MouseLeft]" });
    }
    expect(order(ol).indexOf("Item 1")).toBeGreaterThan(1);
  });

  it("scrolls the scroller while a drag nears the edge of what a box around it shows", async () => {
    const clip = document.createElement("div");
    clip.style.overflow = "hidden";
    clip.style.blockSize = "120px";
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    box.style.blockSize = "400px";
    clip.append(box);
    document.body.append(clip);
    const ol = list(
      Array.from({ length: 30 }, (_, i) => `Item ${String(i + 1)}`),
      box,
    );
    enhanceReorder(ol, { signal: life.signal });
    const handle = ol.querySelector('[data-part="handle"]') as HTMLElement;
    await userEvent.pointer([
      { target: handle, keys: "[MouseLeft>]" },
      { target: clip, coords: { x: 20, y: 110 } },
    ]);
    // Released either way, or the held button breaks the next test.
    try {
      await expect.poll(() => box.scrollTop, { timeout: 2000 }).toBeGreaterThan(40);
    } finally {
      await userEvent.pointer({ keys: "[/MouseLeft]" });
    }
  });

  it("slides the others from their old place", async () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    const english = ol.querySelector('[data-name="English"]') as HTMLElement;
    // Read as the press lands, after the list's own listener: the slide can
    // end before a loaded driver's click returns.
    let seen: [number, string] | undefined;
    document.addEventListener(
      "click",
      () => {
        seen = [slides(english).length, english.style.translate];
      },
      { once: true, signal: life.signal },
    );
    await userEvent.click(button(ol, "Japanese", "down"));
    expect(ol.children[0]).toBe(english);
    expect(seen).toEqual([1, ""]);
  });

  it("glides a keyboard move's neighbour and the moved item, which keeps focus, from where each showed", () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    const [japanese, english] = [...ol.children] as [HTMLLIElement, HTMLLIElement];
    const tops = [japanese, english].map((li) => li.getBoundingClientRect().top);
    const down = button(ol, "Japanese", "down");
    down.focus();
    down.click();
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    expect(document.activeElement).toBe(down);
    for (const [i, li] of [japanese, english].entries()) {
      const glides = slides(li);
      expect(glides).toHaveLength(1);
      expect(glides[0]).not.toBeInstanceOf(CSSTransition);
      glides[0]?.pause();
      expect(li.getBoundingClientRect().top).toBeCloseTo(tops[i] ?? 0, 0);
    }
  });

  it("slides a drag's passed neighbours through the dragging transition, which no item outside a drag carries", async () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    const [first, second, last] = [...ol.children] as [HTMLLIElement, HTMLLIElement, HTMLLIElement];
    expect(getComputedStyle(second).transitionDuration).toBe("0s");
    const handle = first.querySelector('[data-part="handle"]') as HTMLElement;
    const at = {
      x: last.getBoundingClientRect().left + 8,
      y: last.getBoundingClientRect().bottom - 2,
    };
    try {
      await userEvent.pointer([{ target: handle, keys: "[MouseLeft>]" }, { coords: at }]);
      expect(transitions(second)).toHaveLength(1);
      expect(transitions(last)).toHaveLength(1);
      expect(transitions(first)).toEqual([]);
    } finally {
      await userEvent.pointer({ coords: at, keys: "[/MouseLeft]" });
    }
    expect(ol.hasAttribute("data-cp-dragging")).toBe(false);
    expect(getComputedStyle(second).transitionDuration).toBe("0s");
  });

  it.runIf(server.browser === "chromium")("moves at once under reduced motion", async () => {
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    await userEvent.click(button(ol, "Japanese", "down"));
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    expect([...ol.children].flatMap(slides)).toEqual([]);
  });

  it("keeps the pressed button in its scroller's view under reduced motion", async () => {
    vi.stubGlobal(
      "matchMedia",
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    box.style.blockSize = "160px";
    document.body.append(box);
    const names = Array.from({ length: 12 }, (_, i) => `Item ${String(i + 1)}`);
    const ol = list(names, box);
    enhanceReorder(ol, { signal: life.signal });
    const view = box.getBoundingClientRect();
    const name = names.findLast(
      (n) => button(ol, n, "down").getBoundingClientRect().bottom <= view.bottom,
    ) as string;
    const down = button(ol, name, "down");
    down.focus();
    await userEvent.keyboard("{Enter}");
    expect(order(ol).indexOf(name)).toBe(names.indexOf(name) + 1);
    expect(document.activeElement).toBe(down);
    const r = down.getBoundingClientRect();
    expect(r.top).toBeGreaterThanOrEqual(view.top - 1);
    expect(r.bottom).toBeLessThanOrEqual(view.bottom + 1);
    expect([...ol.children].flatMap(slides)).toEqual([]);
  });

  it("neither lifts nor saves a loading item's handle", async () => {
    const ol = list();
    const onChange = vi.fn();
    enhanceReorder(ol, { onChange, signal: life.signal });
    ol.replaceChildren(...[...ol.children].map((li) => skeletonListRow(ol, li as HTMLLIElement)));
    const stands = [...ol.children] as HTMLLIElement[];
    const grips = stands.map((li) => li.querySelector('[data-part="handle"]') as HTMLElement);
    await expect
      .poll(() => grips.map((h) => h.getAttribute("aria-disabled")))
      .toEqual(["true", "true", "true"]);
    const [first, , last] = stands as [HTMLLIElement, HTMLLIElement, HTMLLIElement];
    const handle = grips[0] as HTMLElement;
    expect(getComputedStyle(handle).cursor).toBe("auto");
    expect(getComputedStyle(handle).touchAction).toBe("auto");
    const at = {
      x: last.getBoundingClientRect().left + 8,
      y: last.getBoundingClientRect().bottom - 2,
    };
    await userEvent.pointer([{ target: handle, keys: "[MouseLeft>]" }, { coords: at }]);
    expect(first.hasAttribute("data-cp-lifted")).toBe(false);
    await userEvent.pointer({ coords: at, keys: "[/MouseLeft]" });
    expect([...ol.children]).toEqual(stands);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("holds every move while an item is loading and gives them back after", async () => {
    const ol = list();
    const onChange = vi.fn();
    enhanceReorder(ol, { onChange, signal: life.signal });
    const french = ol.children[2] as HTMLLIElement;
    const stand = skeletonListRow(ol, french);
    french.replaceWith(stand);
    await expect
      .poll(() => button(ol, "Japanese", "down").getAttribute("aria-disabled"))
      .toBe("true");
    expect(button(ol, "English", "up").getAttribute("aria-disabled")).toBe("true");
    const grip = ol.querySelector('[data-name="Japanese"] [data-part="handle"]') as HTMLElement;
    expect(grip.getAttribute("aria-disabled")).toBe("true");
    // A click event, as a driver's click waits for an aria-disabled button.
    button(ol, "Japanese", "down").click();
    button(ol, "English", "up").focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    const english = ol.children[1] as HTMLLIElement;
    const at = {
      x: english.getBoundingClientRect().left + 8,
      y: english.getBoundingClientRect().bottom - 2,
    };
    await userEvent.pointer([{ target: grip, keys: "[MouseLeft>]" }, { coords: at }]);
    expect(ol.children[0]?.hasAttribute("data-cp-lifted")).toBe(false);
    await userEvent.pointer({ coords: at, keys: "[/MouseLeft]" });
    expect(order(ol)).toEqual(["Japanese", "English", ""]);
    expect(onChange).not.toHaveBeenCalled();
    stand.replaceWith(french);
    await expect
      .poll(() => button(ol, "Japanese", "down").hasAttribute("aria-disabled"))
      .toBe(false);
    expect(grip.hasAttribute("aria-disabled")).toBe(false);
    expect(button(ol, "Japanese", "up").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button(ol, "Japanese", "down"));
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("gives the moves back once an item's row inside its own item loads, and holds them once it goes back to loading", async () => {
    const ol = list();
    const onChange = vi.fn();
    enhanceReorder(ol, { onChange, signal: life.signal });
    const french = ol.children[2] as HTMLLIElement;
    const row = french.firstElementChild as HTMLElement;
    const stand = skeletonListRow(ol, french).firstElementChild as HTMLElement;
    row.replaceWith(stand);
    await expect
      .poll(() => button(ol, "Japanese", "down").getAttribute("aria-disabled"))
      .toBe("true");
    // The loading row keeps its rank's slot, which still says its place.
    expect(stand.querySelector('[data-part="rank"]')?.textContent).toBe("3");
    stand.replaceWith(row);
    await expect
      .poll(() => button(ol, "Japanese", "down").hasAttribute("aria-disabled"))
      .toBe(false);
    await userEvent.click(button(ol, "Japanese", "down"));
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    expect(onChange).toHaveBeenCalledOnce();
    expect(ranks(ol)).toEqual(["1", "2", "3"]);
  });

  it("drops a drag where it began when an item starts loading during it", async () => {
    const ol = list();
    const onChange = vi.fn();
    enhanceReorder(ol, { onChange, signal: life.signal });
    const [first, , last] = [...ol.children] as [HTMLLIElement, HTMLLIElement, HTMLLIElement];
    const handle = first.querySelector('[data-part="handle"]') as HTMLElement;
    const at = {
      x: last.getBoundingClientRect().left + 8,
      y: last.getBoundingClientRect().bottom - 2,
    };
    await userEvent.pointer([{ target: handle, keys: "[MouseLeft>]" }, { coords: at }]);
    expect(first.hasAttribute("data-cp-lifted")).toBe(true);
    try {
      const row = last.querySelector(".cp-list-row") as HTMLElement;
      row.dataset["skeleton"] = "";
    } finally {
      await userEvent.pointer({ coords: at, keys: "[/MouseLeft]" });
    }
    expect(first.hasAttribute("data-cp-lifted")).toBe(false);
    expect(order(ol)).toEqual(["Japanese", "English", "French"]);
    expect(onChange).not.toHaveBeenCalled();
    expect([...ol.children].map((li) => (li as HTMLElement).style.translate)).toEqual(["", "", ""]);
  });

  it("drops a drag where it began the moment an item starts loading, though it loads again before the release", async () => {
    const ol = list();
    const onChange = vi.fn();
    enhanceReorder(ol, { onChange, signal: life.signal });
    const [first, , last] = [...ol.children] as [HTMLLIElement, HTMLLIElement, HTMLLIElement];
    const handle = first.querySelector('[data-part="handle"]') as HTMLElement;
    const at = {
      x: last.getBoundingClientRect().left + 8,
      y: last.getBoundingClientRect().bottom - 2,
    };
    await userEvent.pointer([{ target: handle, keys: "[MouseLeft>]" }, { coords: at }]);
    expect(first.hasAttribute("data-cp-lifted")).toBe(true);
    const row = last.querySelector(".cp-list-row") as HTMLElement;
    let id = -1;
    handle.addEventListener("pointermove", (e) => (id = e.pointerId), { once: true });
    await userEvent.pointer({ coords: { x: at.x, y: at.y - 1 } });
    try {
      row.dataset["skeleton"] = "";
      // The observers' callbacks run before this await's continuation.
      await Promise.resolve();
      expect(first.hasAttribute("data-cp-lifted")).toBe(false);
      expect(id).toBeGreaterThanOrEqual(0);
      expect(handle.hasPointerCapture(id)).toBe(false);
      expect([...ol.children].map((li) => (li as HTMLElement).style.translate)).toEqual([
        "",
        "",
        "",
      ]);
      delete row.dataset["skeleton"];
      await expect
        .poll(() => button(ol, "Japanese", "down").hasAttribute("aria-disabled"))
        .toBe(false);
      await userEvent.pointer({ coords: { x: at.x, y: at.y - 4 } });
      await new Promise(requestAnimationFrame);
      expect([...ol.children].map((li) => (li as HTMLElement).style.translate)).toEqual([
        "",
        "",
        "",
      ]);
    } finally {
      await userEvent.pointer({ coords: at, keys: "[/MouseLeft]" });
    }
    expect(order(ol)).toEqual(["Japanese", "English", "French"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each(["row", "item"] as const)(
    "drops a drag where it began when an item's %s loads and loads again inside one task",
    async (how) => {
      const ol = list();
      const onChange = vi.fn();
      enhanceReorder(ol, { onChange, signal: life.signal });
      const [first, , last] = [...ol.children] as [HTMLLIElement, HTMLLIElement, HTMLLIElement];
      const handle = first.querySelector('[data-part="handle"]') as HTMLElement;
      const at = {
        x: last.getBoundingClientRect().left + 8,
        y: last.getBoundingClientRect().bottom - 2,
      };
      await userEvent.pointer([{ target: handle, keys: "[MouseLeft>]" }, { coords: at }]);
      expect(first.hasAttribute("data-cp-lifted")).toBe(true);
      try {
        // Both changes land before the observer runs, so it sees a list
        // with no placeholder left in it.
        if (how === "row") {
          const row = last.querySelector(".cp-list-row") as HTMLElement;
          row.dataset["skeleton"] = "";
          delete row.dataset["skeleton"];
        } else {
          const stand = skeletonListRow(ol, last);
          last.replaceWith(stand);
          stand.replaceWith(item("German"));
        }
        await Promise.resolve();
        expect(first.hasAttribute("data-cp-lifted")).toBe(false);
      } finally {
        await userEvent.pointer({ coords: at, keys: "[/MouseLeft]" });
      }
      expect(order(ol)).toEqual(
        how === "row" ? ["Japanese", "English", "French"] : ["Japanese", "English", "German"],
      );
      expect(onChange).not.toHaveBeenCalled();
      expect([...ol.children].map((li) => (li as HTMLElement).style.translate)).toEqual([
        "",
        "",
        "",
      ]);
    },
  );

  it.each(["handle", "item"] as const)(
    "ends a drag whose %s is taken out, released outside the list, and moves again after",
    async (gone) => {
      const ol = list();
      const onChange = vi.fn();
      enhanceReorder(ol, { onChange, signal: life.signal });
      const [first, , last] = [...ol.children] as [HTMLLIElement, HTMLLIElement, HTMLLIElement];
      const handle = first.querySelector('[data-part="handle"]') as HTMLElement;
      const at = {
        x: last.getBoundingClientRect().left + 8,
        y: last.getBoundingClientRect().bottom - 2,
      };
      const out = {
        x: at.x,
        y: Math.min(ol.getBoundingClientRect().bottom + 120, innerHeight - 1),
      };
      await userEvent.pointer([{ target: handle, keys: "[MouseLeft>]" }, { coords: at }]);
      expect(first.hasAttribute("data-cp-lifted")).toBe(true);
      try {
        (gone === "handle" ? handle : first).remove();
        await userEvent.pointer({ coords: out });
      } finally {
        await userEvent.pointer({ coords: out, keys: "[/MouseLeft]" });
      }
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      expect(first.hasAttribute("data-cp-lifted")).toBe(false);
      expect(first.style.translate).toBe("");
      expect([...ol.children].map((li) => (li as HTMLElement).style.translate)).toEqual(
        gone === "handle" ? ["", "", ""] : ["", ""],
      );
      expect(onChange).not.toHaveBeenCalled();
      await userEvent.click(button(ol, "English", "down"));
      expect(order(ol)).toEqual(
        gone === "handle" ? ["Japanese", "French", "English"] : ["French", "English"],
      );
      expect(onChange).toHaveBeenCalledOnce();
    },
  );

  it("lifts and saves neither list for a press on a loading inner list's handle", async () => {
    const outer = list(["Audio", "Subtitles"]);
    const outerChange = vi.fn();
    enhanceReorder(outer, { onChange: outerChange, signal: life.signal });
    const inner = list(["Japanese", "English"], outer.children[0] as HTMLElement);
    const innerChange = vi.fn();
    enhanceReorder(inner, { onChange: innerChange, signal: life.signal });
    const english = inner.children[1] as HTMLLIElement;
    english.replaceWith(skeletonListRow(inner, english));
    const grip = inner.querySelector('[data-name="Japanese"] [data-part="handle"]') as HTMLElement;
    await expect.poll(() => grip.getAttribute("aria-disabled")).toBe("true");
    const below = outer.children[1] as HTMLLIElement;
    const at = {
      x: below.getBoundingClientRect().left + 8,
      y: below.getBoundingClientRect().bottom - 2,
    };
    try {
      await userEvent.pointer([{ target: grip, keys: "[MouseLeft>]" }, { coords: at }]);
      expect(outer.querySelectorAll("[data-cp-lifted]")).toHaveLength(0);
    } finally {
      await userEvent.pointer({ coords: at, keys: "[/MouseLeft]" });
    }
    expect(order(outer)).toEqual(["Audio", "Subtitles"]);
    expect(order(inner)).toEqual(["Japanese", ""]);
    expect(outerChange).not.toHaveBeenCalled();
    expect(innerChange).not.toHaveBeenCalled();
  });

  it("numbers items the app adds later", async () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    ol.append(item("German"));
    await expect.poll(() => ranks(ol)).toEqual(["1", "2", "3", "4"]);
    expect(button(ol, "French", "down").hasAttribute("aria-disabled")).toBe(false);
    expect(button(ol, "German", "down").getAttribute("aria-disabled")).toBe("true");
  });

  it("leaves a nested list's items to that list", async () => {
    const outer = list(["Audio", "Subtitles"]);
    enhanceReorder(outer, { signal: life.signal });
    const inner = list(["Japanese", "English"], outer.children[0] as HTMLElement);
    enhanceReorder(inner, { signal: life.signal });
    expect(ranks(inner)).toEqual(["1", "2"]);
    await userEvent.click(button(inner, "Japanese", "down"));
    expect(order(inner)).toEqual(["English", "Japanese"]);
    expect(order(outer)).toEqual(["Audio", "Subtitles"]);
    expect(
      (outer.children[0] as HTMLElement).querySelector(':scope > .cp-list-row [data-part="rank"]')
        ?.textContent,
    ).toBe("1");
    await userEvent.click(button(outer, "Audio", "down"));
    expect(order(outer)).toEqual(["Subtitles", "Audio"]);
    expect(ranks(inner)).toEqual(["1", "2"]);
    expect(button(inner, "English", "up").getAttribute("aria-disabled")).toBe("true");
    expect(button(inner, "English", "down").hasAttribute("aria-disabled")).toBe(false);
    await userEvent.click(button(inner, "English", "down"));
    expect(order(inner)).toEqual(["Japanese", "English"]);
  });

  it("neither moves nor numbers for an unwired list nested in an item", async () => {
    const outer = list(["Audio", "Subtitles"]);
    enhanceReorder(outer, { signal: life.signal });
    const inner = list(["Japanese", "English"], outer.children[0] as HTMLElement);
    await userEvent.click(button(inner, "Japanese", "down"));
    expect(order(outer)).toEqual(["Audio", "Subtitles"]);
    expect(ranks(inner)).toEqual(["", ""]);
  });

  it("stops with its signal", async () => {
    const ol = list();
    enhanceReorder(ol, { signal: life.signal });
    await userEvent.click(button(ol, "Japanese", "down"));
    life.abort();
    expect([...ol.children].map((li) => (li as HTMLElement).style.cssText)).toEqual(["", "", ""]);
    await userEvent.click(button(ol, "Japanese", "down"));
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
  });

  it("does nothing with a signal already aborted", () => {
    const ol = list();
    life.abort();
    enhanceReorder(ol, { signal: life.signal });
    expect(ranks(ol)).toEqual(["", "", ""]);
  });
});

describe("enhanceReorder in a second document", () => {
  it("moves an item down by its button and keeps focus there", () => {
    const { doc } = frame();
    const ol = copyInto(doc, list());
    enhanceReorder(ol, { signal: life.signal });
    const down = button(ol, "Japanese", "down");
    down.focus();
    down.click();
    expect(order(ol)).toEqual(["English", "Japanese", "French"]);
    expect(doc.activeElement).toBe(down);
  });
});
