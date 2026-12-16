import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { showPopoverAt } from "../anchor/anchor.js";
import { frame } from "../../core/test-helpers/frame.js";
import { attributeWrites } from "../../core/test-helpers/writes.js";
import {
  enhanceContextMenu,
  enhanceMenu,
  isStill,
  PRESS_SLOP_PX,
  type ContextMenuOptions,
  type ContextPress,
} from "./menu.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) {
    p.hidePopover();
  }
  document.body.replaceChildren();
});

function item(word: string, role = "menuitem"): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("role", role);
  b.textContent = word;
  return b;
}

function menu(
  words = ["Edit", "Export", "Archive", "Delete"],
  popover = "auto",
): {
  button: HTMLButtonElement;
  panel: HTMLElement;
  items: HTMLButtonElement[];
} {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Actions";
  button.setAttribute("popovertarget", "actions");
  const panel = document.createElement("div");
  panel.id = "actions";
  panel.popover = popover;
  panel.setAttribute("role", "menu");
  panel.className = "cp-popover cp-menu";
  const items = words.map((w) => item(w));
  panel.append(...items);
  document.body.append(button, panel);
  return { button, panel, items };
}

const open = (p: HTMLElement) => p.matches(":popover-open");

describe("enhanceMenu", () => {
  it("works for a menu built before it joins the document", async () => {
    const { button, panel, items } = menu();
    const host = document.createElement("div");
    host.append(panel);
    enhanceMenu(panel, { signal: life.signal });
    document.body.append(host);
    await userEvent.click(button);
    expect(open(panel)).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(items[0]);
  });

  it("adds the menu to the ids its button already controls, and takes only that one out at the end", () => {
    const { button, panel } = menu();
    button.setAttribute("aria-controls", "filters");
    const own = new AbortController();
    enhanceMenu(panel, { signal: own.signal });
    expect(button.getAttribute("aria-controls")).toBe("filters actions");
    own.abort();
    expect(button.getAttribute("aria-controls")).toBe("filters");
  });

  it("ties the button to its menu and says whether it is open", async () => {
    const { button, panel } = menu();
    enhanceMenu(panel, { signal: life.signal });
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    expect(button.getAttribute("aria-controls")).toBe("actions");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(button);
    expect(open(panel)).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });

  it("names its opener once, rewriting nothing as focus and presses come back to it", async () => {
    const { button, panel } = menu();
    enhanceMenu(panel, { signal: life.signal });
    const writes = await attributeWrites(document.body, async () => {
      button.focus();
      button.blur();
      button.focus();
      await userEvent.click(button);
      await userEvent.keyboard("{Escape}");
      await userEvent.keyboard("{ArrowDown}");
    });
    expect(writes.filter((w) => /aria-(haspopup|controls)/.test(w))).toEqual([]);
  });

  it("opens with focus on the first item, and returns focus to the button on Escape", async () => {
    const { button, panel, items } = menu();
    enhanceMenu(panel, { signal: life.signal });
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(items[0]);
    await userEvent.keyboard("{Escape}");
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it("opens on ArrowDown at the first item and on ArrowUp at the last", async () => {
    const { button, panel, items } = menu();
    enhanceMenu(panel, { signal: life.signal });
    button.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(open(panel)).toBe(true);
    expect(document.activeElement).toBe(items.at(-1));
    panel.hidePopover();
    button.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(items[0]);
  });

  it("moves between items with the arrows, wrapping, and with Home and End", async () => {
    const { button, panel, items } = menu();
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(items[3]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(items[0]);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(items[3]);
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(items[0]);
  });

  it("jumps by typed letters, and steps through the items one letter starts", async () => {
    const { button, panel, items } = menu(["Edit", "Export", "Archive", "Delete", "Erase"]);
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    await userEvent.keyboard("e");
    expect(document.activeElement).toBe(items[1]);
    await userEvent.keyboard("e");
    expect(document.activeElement).toBe(items[4]);
    // A pause longer than the typeahead window starts a new search.
    await new Promise((r) => setTimeout(r, 550));
    items[0]?.focus();
    // Typed in one task, so the two letters fall inside the typeahead window
    // however slowly the driver delivers keys on a loaded host.
    for (const key of "er") {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    }
    expect(document.activeElement).toBe(items[4]);
  });

  it("chooses an item: closes, gives focus back and tells the host", async () => {
    const chosen: string[] = [];
    const { button, panel, items } = menu();
    enhanceMenu(panel, {
      signal: life.signal,
      onSelect: (i) => chosen.push(i.textContent),
    });
    await userEvent.click(button);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(chosen).toEqual(["Export"]);
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(button);
    await userEvent.click(button);
    await userEvent.click(items[2] as HTMLElement);
    expect(chosen).toEqual(["Export", "Archive"]);
  });

  it("gives focus back to its button after a choice or Escape when a click gave it none", async () => {
    const { button, panel } = menu();
    enhanceMenu(panel, { signal: life.signal });
    for (const key of ["{Enter}", "{Escape}"]) {
      button.click();
      await expect.poll(() => panel.contains(document.activeElement)).toBe(true);
      await userEvent.keyboard(key);
      expect(open(panel)).toBe(false);
      expect(document.activeElement).toBe(button);
      button.blur();
    }
  });

  it("lets a disabled item take focus but never run", async () => {
    const chosen: string[] = [];
    const { button, panel, items } = menu();
    (items[1] as HTMLElement).setAttribute("aria-disabled", "true");
    enhanceMenu(panel, {
      signal: life.signal,
      onSelect: (i) => chosen.push(i.textContent),
    });
    await userEvent.click(button);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(items[1]);
    await userEvent.keyboard("{Enter}");
    expect(chosen).toEqual([]);
    expect(open(panel)).toBe(true);
  });

  it("keeps the menu open for check and radio items, checks one radio of a group, and reports each choice", async () => {
    const { button, panel } = menu([]);
    const check = item("Show posters", "menuitemcheckbox");
    check.setAttribute("aria-checked", "false");
    const group = document.createElement("div");
    group.setAttribute("role", "group");
    const [byName, byDate] = [item("By name", "menuitemradio"), item("By date", "menuitemradio")];
    byName.setAttribute("aria-checked", "true");
    byDate.setAttribute("aria-checked", "false");
    group.append(byName, byDate);
    panel.append(check, group);
    const chosen: string[] = [];
    enhanceMenu(panel, {
      signal: life.signal,
      onSelect: (i) => chosen.push(`${i.textContent} ${String(i.getAttribute("aria-checked"))}`),
    });
    await userEvent.click(button);
    await userEvent.click(check);
    expect(check.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(byDate);
    expect([byName.getAttribute("aria-checked"), byDate.getAttribute("aria-checked")]).toEqual([
      "false",
      "true",
    ]);
    expect(open(panel)).toBe(true);
    expect(chosen).toEqual(["Show posters true", "By date true"]);
  });

  it("closes on a press outside", async () => {
    const { button, panel } = menu();
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    await userEvent.click(document.body, { position: { x: 600, y: 600 } });
    expect(open(panel)).toBe(false);
  });

  it("serves every opener that names it, a row added later included, and sits by the one pressed", async () => {
    const { button, panel } = menu();
    enhanceMenu(panel, { signal: life.signal });
    const later = document.createElement("button");
    later.type = "button";
    later.textContent = "Row actions";
    later.setAttribute("popovertarget", "actions");
    document.body.prepend(later);
    later.focus();
    expect(later.getAttribute("aria-haspopup")).toBe("menu");
    expect(later.getAttribute("aria-controls")).toBe("actions");
    await userEvent.click(later);
    expect(open(panel)).toBe(true);
    expect(later.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(panel.style.getPropertyValue("position-anchor")).toBe(
      later.style.getPropertyValue("anchor-name"),
    );
    panel.hidePopover();
    // The toggle event that reports the close runs in a later task.
    await expect.poll(() => later.getAttribute("aria-expanded")).toBe("false");
    button.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(later.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes a manual menu on Escape", async () => {
    const { button, panel } = menu(["Pin"], "manual");
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    expect(open(panel)).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(open(panel)).toBe(false);
  });

  it("closes a manual menu on a press outside", async () => {
    const { button, panel } = menu(["Pin"], "manual");
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    expect(open(panel)).toBe(true);
    await userEvent.click(document.body, { position: { x: 600, y: 600 } });
    expect(open(panel)).toBe(false);
  });

  it("closes a manual menu on its own opener's press, as a toggle", async () => {
    const { button, panel } = menu(["Pin"], "manual");
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    expect(open(panel)).toBe(true);
    await userEvent.click(button);
    expect(open(panel)).toBe(false);
  });

  for (const popover of ["auto", "manual"]) {
    it(`gives focus back to what had it when a script opened the ${popover} menu, on Escape and on a choice`, async () => {
      const { button, panel, items } = menu(["Pin", "Remove"], popover);
      button.remove();
      const host = document.createElement("button");
      host.type = "button";
      host.textContent = "Terminal";
      document.body.prepend(host);
      const chosen: string[] = [];
      enhanceMenu(panel, { signal: life.signal, onSelect: (i) => chosen.push(i.textContent) });
      const focused: string[] = [];
      for (const key of ["{Escape}", "{Enter}", "click"]) {
        host.focus();
        showPopoverAt(panel, 40, 40);
        await expect.poll(() => panel.contains(document.activeElement)).toBe(true);
        await (key === "click"
          ? userEvent.click(items[1] as HTMLElement)
          : userEvent.keyboard(key));
        expect(open(panel)).toBe(false);
        focused.push(document.activeElement === host ? "host" : String(document.activeElement));
      }
      expect(focused).toEqual(["host", "host", "host"]);
      expect(chosen).toEqual(["Pin", "Remove"]);
    });
  }

  for (const popover of ["auto", "manual"]) {
    it(`gives focus back to what had it and reports no opener when a script opens the ${popover} menu after a press`, async () => {
      const { button, panel } = menu(["Pin", "Remove"], popover);
      const host = document.createElement("button");
      host.type = "button";
      host.textContent = "Terminal";
      document.body.prepend(host);
      const openers: (Element | null)[] = [];
      enhanceMenu(panel, { signal: life.signal, onSelect: (_, o) => openers.push(o) });
      await userEvent.click(button);
      await userEvent.keyboard("{Escape}");
      host.focus();
      showPopoverAt(panel, 40, 40);
      await expect.poll(() => panel.contains(document.activeElement)).toBe(true);
      expect(button.getAttribute("aria-expanded")).toBe("false");
      await userEvent.keyboard("{Enter}");
      expect(open(panel)).toBe(false);
      expect(document.activeElement).toBe(host);
      expect(openers).toEqual([null]);
    });
  }

  for (const popover of ["auto", "manual"]) {
    it(`gives focus back to what had it in a shadow root when a script opened the ${popover} menu`, async () => {
      const { button, panel } = menu(["Pin", "Remove"], popover);
      button.remove();
      const shadow = document.createElement("div");
      document.body.prepend(shadow);
      const tree = shadow.attachShadow({ mode: "open" });
      const host = document.createElement("button");
      host.type = "button";
      host.textContent = "Terminal";
      tree.append(host, panel);
      enhanceMenu(panel, { signal: life.signal });
      for (const key of ["{Escape}", "{Enter}"]) {
        host.focus();
        showPopoverAt(panel, 40, 40);
        await expect.poll(() => panel.contains(tree.activeElement)).toBe(true);
        await userEvent.keyboard(key);
        expect(open(panel)).toBe(false);
        expect(tree.activeElement).toBe(host);
      }
    });
  }

  it("gives focus back to what had it when a script opens the menu after a press that opened nothing", async () => {
    const { button, panel } = menu(["Pin", "Remove"]);
    button.setAttribute("popovertargetaction", "hide");
    const host = document.createElement("button");
    host.type = "button";
    host.textContent = "Terminal";
    document.body.prepend(host);
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    expect(open(panel)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    host.focus();
    showPopoverAt(panel, 40, 40);
    await expect.poll(() => panel.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(host);
  });

  it("removes its ARIA and closes once its signal aborts", async () => {
    const { button, panel } = menu();
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    life.abort();
    expect(open(panel)).toBe(false);
    expect(button.hasAttribute("aria-haspopup")).toBe(false);
  });
});

describe("one menu that a button and a right click both open", () => {
  it("moves once per key, toggles a check once, and tells the enhancement that opened it", async () => {
    const { button, panel, items } = menu(["Edit", "Export"], "manual");
    const check = item("Pinned", "menuitemcheckbox");
    check.setAttribute("aria-checked", "false");
    panel.append(check);
    const zone = document.createElement("div");
    zone.textContent = "Frieren";
    Object.assign(zone.style, { inlineSize: "300px", blockSize: "100px" });
    document.body.prepend(zone);
    const heard: string[] = [];
    enhanceMenu(panel, {
      signal: life.signal,
      onSelect: (i) => heard.push(`button ${i.textContent}`),
    });
    enhanceContextMenu(zone, panel, {
      touch: "hold",
      signal: life.signal,
      onSelect: (i) => heard.push(`zone ${i.textContent}`),
    });
    await userEvent.click(button);
    expect(document.activeElement).toBe(items[0]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(items[1]);
    await userEvent.click(check);
    expect(check.getAttribute("aria-checked")).toBe("true");
    expect(heard).toEqual(["button Pinned"]);
    await userEvent.keyboard("{Escape}");
    expect(open(panel)).toBe(false);

    zone.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 30 }),
    );
    expect(open(panel)).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(items[1] as HTMLElement);
    expect(heard).toEqual(["button Pinned", "zone Export"]);
    expect(open(panel)).toBe(false);
  });

  it("leaves an open menu with the enhancement that opened it when another enhances it", async () => {
    const { button, panel } = menu(["Edit"], "manual");
    const zone = document.createElement("div");
    document.body.prepend(zone);
    enhanceMenu(panel, { signal: life.signal });
    await userEvent.click(button);
    const late = new AbortController();
    enhanceContextMenu(zone, panel, { touch: "hold", signal: late.signal });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    late.abort();
    expect(open(panel)).toBe(true);
  });

  it("gives focus back to what had it and reports no opener when a script opens it after a right click", async () => {
    const { panel } = menu(["Edit"], "manual");
    const zone = document.createElement("div");
    zone.textContent = "Frieren";
    const host = document.createElement("button");
    host.type = "button";
    document.body.prepend(zone, host);
    const openers: (Element | null)[] = [];
    enhanceMenu(panel, { signal: life.signal });
    enhanceContextMenu(zone, panel, {
      touch: "hold",
      signal: life.signal,
      onSelect: (_, o) => openers.push(o),
    });
    zone.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 30 }),
    );
    await userEvent.keyboard("{Escape}");
    host.focus();
    showPopoverAt(panel, 40, 40);
    await expect.poll(() => panel.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(host);
    expect(openers).toEqual([null]);
  });

  it("keeps the other enhancement working once one's signal aborts", async () => {
    const { panel, items } = menu(["Edit", "Export"], "manual");
    const zone = document.createElement("div");
    zone.textContent = "Frieren";
    document.body.prepend(zone);
    const first = new AbortController();
    enhanceMenu(panel, { signal: first.signal });
    enhanceContextMenu(zone, panel, { touch: "hold", signal: life.signal });
    first.abort();
    zone.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 30 }),
    );
    expect(document.activeElement).toBe(items[0]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(items[1]);
  });
});

describe("the still-press rule", () => {
  it("counts a press still within 10px on each axis, the boundary included, and not one past", () => {
    expect(PRESS_SLOP_PX).toBe(10);
    for (const [dx, dy] of [
      [0, 0],
      [10, 0],
      [0, -10],
      [-10, 10],
    ] as const) {
      expect(isStill(dx, dy)).toBe(true);
    }
    for (const [dx, dy] of [
      [11, 0],
      [0, 11],
      [-11, 0],
      [0, -11],
    ] as const) {
      expect(isStill(dx, dy)).toBe(false);
    }
  });
});

describe("enhanceContextMenu", () => {
  function zone(): HTMLElement {
    const z = document.createElement("ul");
    const row = document.createElement("li");
    row.textContent = "Frieren";
    row.dataset["name"] = "frieren";
    Object.assign(z.style, { inlineSize: "400px", blockSize: "200px" });
    z.append(row);
    document.body.prepend(z);
    return z;
  }

  /** The click a pointer's lift makes, which counts one press in `detail`
   *  (https://w3c.github.io/uievents/#event-type-click); a keyboard's or a
   *  script's counts none. */
  const liftClick = (at: Element): boolean =>
    at.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));

  /** A lone finger's event of `type` at (20, 20) unless `init` says
   *  otherwise, at `timeStamp` if given; whether nothing cancelled it. */
  const finger = (
    at: Element,
    type: string,
    { timeStamp, ...init }: PointerEventInit & { timeStamp?: number } = {},
  ): boolean => {
    const e = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: "touch",
      pointerId: 2,
      isPrimary: true,
      clientX: 20,
      clientY: 20,
      ...init,
    });
    // A constructed event's timeStamp is its creation time, and read-only.
    if (timeStamp !== undefined) {
      Object.defineProperty(e, "timeStamp", { value: timeStamp });
    }
    return at.dispatchEvent(e);
  };

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  it("opens at the pointer on a right click, for the row pressed, with focus on its first item", async () => {
    const { panel, items } = menu(["Pin", "Remove"], "manual");
    const z = zone();
    const for_: string[] = [];
    enhanceContextMenu(z, panel, {
      touch: "hold",
      signal: life.signal,
      onOpen: (t) => for_.push((t as HTMLElement).dataset["name"] ?? ""),
    });
    const row = z.firstElementChild as HTMLElement;
    row.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 30 }),
    );
    expect(open(panel)).toBe(true);
    expect(for_).toEqual(["frieren"]);
    expect(document.activeElement).toBe(items[0]);
    expect(panel.getBoundingClientRect().left).toBeCloseTo(50, 0);
  });

  it("gives focus back to what had it once a click chooses an item", async () => {
    const { panel, items } = menu(["Pin", "Remove"], "manual");
    const z = zone();
    const host = document.createElement("button");
    host.type = "button";
    document.body.prepend(host);
    enhanceContextMenu(z, panel, { touch: "hold", signal: life.signal });
    host.focus();
    (z.firstElementChild as HTMLElement).dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 30 }),
    );
    await userEvent.click(items[1] as HTMLElement);
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(host);
  });

  it("closes on Escape and on a press outside, armed with no timer", () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    enhanceContextMenu(z, panel, { touch: "hold", signal: life.signal });
    const row = z.firstElementChild as HTMLElement;
    row.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 30 }),
    );
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(open(panel)).toBe(false);
    row.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 30 }),
    );
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    expect(open(panel)).toBe(false);
  });

  it("opens on a finger held still, and swallows the click its lift makes", async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    enhanceContextMenu(z, panel, { touch: "hold", signal: life.signal, hold: 30 });
    const row = z.firstElementChild as HTMLElement;
    let clicked = 0;
    row.addEventListener("click", () => (clicked += 1));
    row.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerType: "touch",
        clientX: 20,
        clientY: 20,
      }),
    );
    await new Promise((r) => setTimeout(r, 60));
    expect(open(panel)).toBe(true);
    row.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }));
    liftClick(row);
    expect(clicked).toBe(0);
  });

  it("marks its zone for the stylesheet until its signal aborts", () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const own = new AbortController();
    enhanceContextMenu(z, panel, { touch: "hold", signal: own.signal });
    expect(z.hasAttribute("data-cp-context")).toBe(true);
    own.abort();
    expect(z.hasAttribute("data-cp-context")).toBe(false);
  });

  it("opens nothing for a finger that moves, which is a scroll", async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    enhanceContextMenu(z, panel, { touch: "hold", signal: life.signal, hold: 30 });
    const row = z.firstElementChild as HTMLElement;
    row.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerType: "touch",
        clientX: 20,
        clientY: 20,
      }),
    );
    row.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        pointerType: "touch",
        clientX: 20,
        clientY: 60,
      }),
    );
    await new Promise((r) => setTimeout(r, 60));
    expect(open(panel)).toBe(false);
  });

  const rightClick = (at: Element, init: PointerEventInit = {}): boolean =>
    at.dispatchEvent(
      new PointerEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 50,
        clientY: 30,
        pointerType: "mouse",
        pointerId: 1,
        ...init,
      }),
    );

  it("throws a TypeError before binding anything when touch is missing or neither mode", () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    expect(() => {
      // @ts-expect-error: options is required; a JavaScript call gets the TypeError.
      enhanceContextMenu(z, panel);
    }).toThrow(TypeError);
    for (const options of [{ signal: life.signal }, { touch: "tap" }] as const) {
      expect(() => {
        enhanceContextMenu(z, panel, options as unknown as ContextMenuOptions);
      }).toThrow(TypeError);
    }
    expect(z.hasAttribute("data-cp-context")).toBe(false);
    expect(rightClick(row)).toBe(true);
    expect(open(panel)).toBe(false);
    enhanceContextMenu(z, panel, { touch: "release", signal: life.signal });
    expect(rightClick(row)).toBe(false);
    expect(open(panel)).toBe(true);
  });

  for (const touch of ["hold", "release"] as const) {
    it(`leaves a press on a link or an editable field to the platform under "${touch}"`, () => {
      const { panel } = menu(["Pin"], "manual");
      const z = zone();
      const link = document.createElement("a");
      link.href = "#frieren";
      const word = document.createElement("span");
      word.textContent = "Frieren";
      link.append(word);
      const input = document.createElement("input");
      const area = document.createElement("textarea");
      const editable = document.createElement("div");
      editable.contentEditable = "true";
      const inner = document.createElement("b");
      inner.textContent = "Himmel";
      editable.append(inner);
      const row = z.firstElementChild as HTMLElement;
      row.append(link, input, area, editable);
      let opened = 0;
      enhanceContextMenu(z, panel, { touch, signal: life.signal, onOpen: () => (opened += 1) });
      for (const at of [word, link, input, area, editable, inner]) {
        expect(rightClick(at)).toBe(true);
      }
      expect(opened).toBe(0);
      expect(open(panel)).toBe(false);
      expect(rightClick(row)).toBe(false);
      expect(open(panel)).toBe(true);
    });
  }

  it("asks decline with the press before it cancels, and opens nothing when it says true", () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    const presses: ContextPress[] = [];
    let claim = true;
    let opened = 0;
    enhanceContextMenu(z, panel, {
      touch: "hold",
      signal: life.signal,
      onOpen: () => (opened += 1),
      decline: (p) => {
        presses.push(p);
        return claim;
      },
    });
    expect(rightClick(row, { pointerType: "pen", pointerId: 7, clientX: 60, clientY: 40 })).toBe(
      true,
    );
    expect(open(panel)).toBe(false);
    expect(opened).toBe(0);
    expect(presses).toHaveLength(1);
    const [p] = presses;
    expect(p?.target).toBe(row);
    expect([p?.x, p?.y, p?.pointerType, p?.pointerId]).toEqual([60, 40, "pen", 7]);
    claim = false;
    expect(rightClick(row)).toBe(false);
    expect(open(panel)).toBe(true);
    expect(opened).toBe(1);
    expect(presses.map((q) => q.pointerType)).toEqual(["pen", "mouse"]);
  });

  for (const [shape, init] of [
    ["the spec's", { pointerType: "", pointerId: -1 }],
    ["Chromium's", { pointerType: "mouse", pointerId: 1, button: -1 }],
  ] as const) {
    // A WebDriver press of the menu key fires no contextmenu in Firefox or
    // WebKit, so each engine gets the event built here in both shapes.
    it(`opens at the focused element's box for a keyboard's contextmenu in ${shape} shape`, () => {
      const { panel } = menu(["Pin"], "manual");
      const z = zone();
      const row = z.firstElementChild as HTMLElement;
      row.tabIndex = 0;
      row.focus();
      const presses: ContextPress[] = [];
      enhanceContextMenu(z, panel, {
        touch: "hold",
        signal: life.signal,
        decline: (p) => (presses.push(p), false),
      });
      expect(rightClick(row, { ...init, clientX: 200, clientY: 10 })).toBe(false);
      const box = row.getBoundingClientRect();
      const at = panel.getBoundingClientRect();
      expect(open(panel)).toBe(true);
      expect(at.left).toBeCloseTo(box.left, 0);
      expect(at.top).toBeCloseTo(box.bottom, 0);
      expect(presses).toHaveLength(1);
      expect(presses[0]?.pointerType).toBe("");
      expect(presses[0]?.pointerId).toBe(-1);
      expect([presses[0]?.x, presses[0]?.y]).toEqual([box.left, box.bottom]);
    });
  }

  it("opens a right-to-left menu for a keyboard at the end of the box where its lines start", () => {
    const { panel } = menu(["Pin"], "manual");
    panel.dir = "rtl";
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    row.tabIndex = 0;
    row.focus();
    enhanceContextMenu(z, panel, { touch: "hold", signal: life.signal });
    rightClick(row, { pointerType: "", pointerId: -1 });
    const box = row.getBoundingClientRect();
    const at = panel.getBoundingClientRect();
    expect(open(panel)).toBe(true);
    expect(at.right).toBeCloseTo(box.right, 0);
    expect(at.top).toBeCloseTo(box.bottom, 0);
  });

  for (const touch of ["hold", "release"] as const) {
    it(`leaves a press on a link or a field in a shadow tree to the platform under "${touch}"`, async () => {
      const { panel } = menu(["Pin"], "manual");
      const z = zone();
      const row = z.firstElementChild as HTMLElement;
      const host = document.createElement("span");
      const shadow = host.attachShadow({ mode: "open" });
      const link = document.createElement("a");
      link.href = "#frieren";
      const word = document.createElement("span");
      word.textContent = "Frieren";
      link.append(word);
      const editable = document.createElement("div");
      editable.contentEditable = "true";
      const inner = document.createElement("b");
      inner.textContent = "Himmel";
      editable.append(inner);
      shadow.append(link, editable);
      const slotted = document.createElement("span");
      slotted.textContent = "Fern";
      const linkHost = document.createElement("span");
      linkHost.append(slotted);
      const slotLink = document.createElement("a");
      slotLink.href = "#fern";
      slotLink.append(document.createElement("slot"));
      linkHost.attachShadow({ mode: "open" }).append(slotLink);
      row.append(host, linkHost);
      const opened: Element[] = [];
      enhanceContextMenu(z, panel, {
        touch,
        hold: 30,
        signal: life.signal,
        onOpen: (t) => opened.push(t),
      });
      for (const at of [word, inner, slotted]) {
        expect(rightClick(at, { composed: true })).toBe(true);
        finger(at, "pointerdown", { composed: true, timeStamp: 1000 });
        await wait(60);
        finger(at, "pointerup", { composed: true, timeStamp: 1031 });
      }
      expect(opened).toHaveLength(0);
      expect(open(panel)).toBe(false);
      expect(rightClick(row)).toBe(false);
      expect(opened).toEqual([row]);
    });
  }

  it("names the focused element in a shadow tree as a keyboard's press, at its box", () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    const host = document.createElement("span");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Play";
    host.attachShadow({ mode: "open" }).append(button);
    row.append(host);
    button.focus();
    const presses: ContextPress[] = [];
    const opened: Element[] = [];
    enhanceContextMenu(z, panel, {
      touch: "hold",
      signal: life.signal,
      onOpen: (t) => opened.push(t),
      decline: (p) => (presses.push(p), false),
    });
    expect(rightClick(button, { pointerType: "", pointerId: -1, composed: true })).toBe(false);
    const box = button.getBoundingClientRect();
    expect(presses[0]?.target).toBe(button);
    expect(opened).toEqual([button]);
    expect([presses[0]?.x, presses[0]?.y]).toEqual([box.left, box.bottom]);
  });

  // The engines' own long press needs a touchscreen and a gesture timer, so
  // these build the events it sends; a held finger is one Playwright's
  // touchscreen cannot make, since it only taps.
  it("opens once per touch press whichever of the platform's contextmenu and the hold comes first", async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    let opened = 0;
    enhanceContextMenu(z, panel, {
      touch: "hold",
      hold: 30,
      signal: life.signal,
      onOpen: () => (opened += 1),
    });
    // Android's long press fires contextmenu at 400 ms, before a 500 ms hold.
    finger(row, "pointerdown");
    expect(finger(row, "contextmenu")).toBe(false);
    expect(open(panel)).toBe(true);
    await wait(60);
    finger(row, "pointerup");
    // Windows fires it at the lift instead.
    expect(finger(row, "contextmenu")).toBe(false);
    expect(opened).toBe(1);
    finger(row, "pointerdown", { pointerId: 3 });
    expect(open(panel)).toBe(false);
    await wait(60);
    expect(open(panel)).toBe(true);
    finger(row, "pointerup", { pointerId: 3 });
    expect(finger(row, "contextmenu", { pointerId: 3 })).toBe(false);
    expect(opened).toBe(2);
  });

  it("cancels a later contextmenu of a mouse press that opened the menu and swallows its lift click alone", () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    let opened = 0;
    let clicked = 0;
    row.addEventListener("click", () => (clicked += 1));
    enhanceContextMenu(z, panel, {
      touch: "hold",
      signal: life.signal,
      onOpen: () => (opened += 1),
    });
    const mouse = { pointerType: "mouse", pointerId: 1 } as const;
    finger(row, "pointerdown", { ...mouse, button: 2 });
    expect(rightClick(row)).toBe(false);
    finger(row, "pointerup", { ...mouse, button: 2 });
    expect(rightClick(row)).toBe(false);
    expect(opened).toBe(1);
    // A Control-click's lift still clicks in macOS Safari, and did in Gecko
    // (https://bugzilla.mozilla.org/show_bug.cgi?id=1677334).
    expect(liftClick(row)).toBe(false);
    expect(clicked).toBe(0);
    row.click();
    expect(clicked).toBe(1);
    finger(row, "pointerdown", { ...mouse, button: 0 });
    finger(row, "pointerup", { ...mouse, button: 0 });
    expect(liftClick(row)).toBe(true);
    expect(clicked).toBe(2);
    expect(opened).toBe(1);
  });

  it("hears a click forwarded into the zone after a press outside it", () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    const outside = document.createElement("label");
    document.body.append(outside);
    enhanceContextMenu(z, panel, { touch: "hold", signal: life.signal });
    const mouse = { pointerType: "mouse", pointerId: 1 } as const;
    finger(row, "pointerdown", { ...mouse, button: 2 });
    expect(rightClick(row)).toBe(false);
    finger(row, "pointerup", { ...mouse, button: 2 });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    finger(outside, "pointerdown", { ...mouse, button: 0 });
    finger(outside, "pointerup", { ...mouse, button: 0 });
    // A label's activation forwards its click to its control
    // (https://html.spec.whatwg.org/multipage/forms.html#the-label-element).
    expect(liftClick(row)).toBe(true);
  });

  it("opens on a right click whose press went down outside the zone", () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    let opened = 0;
    enhanceContextMenu(z, panel, {
      touch: "hold",
      signal: life.signal,
      onOpen: () => (opened += 1),
    });
    const mouse = { pointerType: "mouse", pointerId: 1, button: 2 } as const;
    finger(row, "pointerdown", mouse);
    expect(rightClick(row)).toBe(false);
    finger(row, "pointerup", mouse);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    finger(document.body, "pointerdown", mouse);
    expect(rightClick(row)).toBe(false);
    expect(opened).toBe(2);
    expect(open(panel)).toBe(true);
  });

  it("swallows a held touch's lift click through a second finger outside the zone", async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    enhanceContextMenu(z, panel, { touch: "hold", signal: life.signal, hold: 30 });
    finger(row, "pointerdown");
    await wait(60);
    expect(open(panel)).toBe(true);
    finger(document.body, "pointerdown", { pointerId: 3, isPrimary: false });
    finger(row, "pointerup");
    expect(liftClick(row)).toBe(false);
  });

  it("asks decline at the hold with the touch press, then leaves that press to the platform", async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    const presses: ContextPress[] = [];
    let clicked = 0;
    row.addEventListener("click", () => (clicked += 1));
    enhanceContextMenu(z, panel, {
      touch: "hold",
      hold: 30,
      signal: life.signal,
      decline: (p) => (presses.push(p), true),
    });
    finger(row, "pointerdown", { pointerId: 4, clientX: 30, clientY: 25 });
    await wait(60);
    expect(presses).toHaveLength(1);
    const [p] = presses;
    expect(p?.target).toBe(row);
    expect([p?.x, p?.y, p?.pointerType, p?.pointerId]).toEqual([30, 25, "touch", 4]);
    expect(open(panel)).toBe(false);
    finger(row, "pointerup", { pointerId: 4, clientX: 30, clientY: 25 });
    expect(finger(row, "contextmenu", { pointerId: 4, clientX: 30, clientY: 25 })).toBe(true);
    expect(liftClick(row)).toBe(true);
    expect(clicked).toBe(1);
    expect(open(panel)).toBe(false);
  });

  it("holds no touch on a link or an editable field, but does on a row's button", async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    const link = document.createElement("a");
    link.href = "#frieren";
    const word = document.createElement("span");
    word.textContent = "Frieren";
    link.append(word);
    const input = document.createElement("input");
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    const inner = document.createElement("b");
    inner.textContent = "Himmel";
    editable.append(inner);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Play";
    row.append(link, input, editable, button);
    const pressed: Element[] = [];
    enhanceContextMenu(z, panel, {
      touch: "hold",
      hold: 30,
      signal: life.signal,
      onOpen: (t) => pressed.push(t),
    });
    for (const at of [word, input, inner, button]) {
      finger(at, "pointerdown");
      await wait(60);
      finger(at, "pointerup");
    }
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toBe(button);
  });

  it("holds no pen, whose menu comes from its barrel button or the browser's long press", async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    enhanceContextMenu(z, panel, { touch: "hold", hold: 30, signal: life.signal });
    finger(row, "pointerdown", { pointerType: "pen" });
    await wait(60);
    expect(open(panel)).toBe(false);
  });

  // Chromium sends a pen's long-press contextmenu with button -1, its barrel button's with 2.
  for (const [touch, opens] of [
    ["hold", true],
    ["release", false],
  ] as const) {
    it(`takes a pen's long press as a finger's under "${touch}", and opens on its barrel button`, () => {
      const { panel } = menu(["Pin"], "manual");
      const z = zone();
      const row = z.firstElementChild as HTMLElement;
      let opened = 0;
      enhanceContextMenu(z, panel, { touch, signal: life.signal, onOpen: () => (opened += 1) });
      const pen = { pointerType: "pen", pointerId: 5 } as const;
      finger(row, "pointerdown", { ...pen, button: 2 });
      expect(rightClick(row, { ...pen, button: 2 })).toBe(false);
      expect(open(panel)).toBe(true);
      panel.hidePopover();
      finger(row, "pointerdown", pen);
      expect(rightClick(row, { ...pen, button: -1 })).toBe(!opens);
      expect(open(panel)).toBe(opens);
      expect(opened).toBe(opens ? 2 : 1);
    });
  }

  /** During a held touch: a mouse's move far off and lift, and a pen's cancel. */
  const otherPointers = (at: Element): void => {
    const mouse = { pointerType: "mouse", pointerId: 1, clientX: 50, clientY: 50 } as const;
    finger(at, "pointermove", mouse);
    finger(at, "pointerup", mouse);
    finger(at, "pointercancel", { pointerType: "pen", pointerId: 5 });
  };

  it(`keeps a held touch's hold through another pointer's move, lift and cancel under "hold"`, async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    let opened = 0;
    enhanceContextMenu(z, panel, {
      touch: "hold",
      hold: 30,
      signal: life.signal,
      onOpen: () => (opened += 1),
    });
    finger(row, "pointerdown");
    otherPointers(row);
    await wait(60);
    expect(open(panel)).toBe(true);
    expect(opened).toBe(1);
  });

  it(`cancels selectstart only while a touch is held under "hold", and marks only that zone`, () => {
    const { panel } = menu(["Pin"], "manual");
    const rows = zone();
    const text = zone();
    enhanceContextMenu(rows, panel, { touch: "hold", signal: life.signal });
    enhanceContextMenu(text, panel, { touch: "release", signal: life.signal });
    const selects = (at: Element): boolean =>
      at.dispatchEvent(new Event("selectstart", { bubbles: true, cancelable: true }));
    const row = rows.firstElementChild as HTMLElement;
    const line = text.firstElementChild as HTMLElement;
    finger(row, "pointerdown");
    expect(selects(row)).toBe(false);
    finger(row, "pointerup");
    expect(selects(row)).toBe(true);
    finger(row, "pointerdown", { pointerType: "mouse", pointerId: 1 });
    expect(selects(row)).toBe(true);
    finger(line, "pointerdown");
    expect(selects(line)).toBe(true);
    finger(line, "pointerup");
    expect(rows.hasAttribute("data-cp-context")).toBe(true);
    expect(text.hasAttribute("data-cp-context")).toBe(false);
  });

  /** A "release" zone with a 30 ms hold, and the elements its menu opened for. */
  function released(options: Partial<ContextMenuOptions> = {}) {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    const opened: Element[] = [];
    enhanceContextMenu(z, panel, {
      touch: "release",
      hold: 30,
      signal: life.signal,
      onOpen: (t) => opened.push(t),
      ...options,
    });
    /** A finger on `at` lifted `ms` after it went down, `dx` and `dy` from there. */
    const press = (at: Element, ms: number, dx = 0, dy = 0): void => {
      finger(at, "pointerdown", { timeStamp: 1000 });
      finger(at, "pointerup", { timeStamp: 1000 + ms, clientX: 20 + dx, clientY: 20 + dy });
    };
    return { panel, row, opened, press };
  }

  it(`leaves a touch contextmenu before the lift to the platform and opens at the lift under "release"`, async () => {
    const { panel, row, opened } = released();
    let clicked = 0;
    row.addEventListener("click", () => (clicked += 1));
    finger(row, "pointerdown");
    // Gecko selects the word only after an uncancelled contextmenu.
    expect(finger(row, "contextmenu")).toBe(true);
    await wait(60);
    expect(open(panel)).toBe(false);
    finger(row, "pointerup", { clientX: 24, clientY: 27 });
    expect(open(panel)).toBe(true);
    expect(opened).toEqual([row]);
    const at = panel.getBoundingClientRect();
    expect([Math.round(at.left), Math.round(at.top)]).toEqual([24, 27]);
    // Windows fires it at the lift instead.
    expect(finger(row, "contextmenu")).toBe(false);
    expect(liftClick(row)).toBe(false);
    expect(clicked).toBe(0);
    expect(opened).toHaveLength(1);
  });

  /** iOS Safari's contextmenu, which is no PointerEvent (BCD
   *  `contextmenu_event.type_pointerevent`); whether nothing cancelled it. */
  const plainContextmenu = (at: Element): boolean =>
    at.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
    );

  it(`leaves a held touch's plain contextmenu to the platform and opens once at the lift under "release"`, () => {
    const { panel, row, opened } = released();
    finger(row, "pointerdown", { timeStamp: 1000 });
    expect(plainContextmenu(row)).toBe(true);
    expect(open(panel)).toBe(false);
    finger(row, "pointerup", { timeStamp: 1031 });
    expect(opened).toEqual([row]);
  });

  it(`opens nothing at the lift of a press whose contextmenu already opened the menu under "release"`, () => {
    const { panel, row, opened } = released();
    finger(row, "pointerdown", { timeStamp: 1000 });
    expect(rightClick(row)).toBe(false);
    expect(open(panel)).toBe(true);
    finger(row, "pointerup", { timeStamp: 1031 });
    expect(opened).toHaveLength(1);
  });

  it(`opens once for a held touch's plain contextmenu under "hold"`, async () => {
    const { panel } = menu(["Pin"], "manual");
    const z = zone();
    const row = z.firstElementChild as HTMLElement;
    const presses: ContextPress[] = [];
    enhanceContextMenu(z, panel, {
      touch: "hold",
      hold: 30,
      signal: life.signal,
      decline: (p) => (presses.push(p), false),
    });
    finger(row, "pointerdown", { pointerId: 4 });
    expect(plainContextmenu(row)).toBe(false);
    expect(open(panel)).toBe(true);
    await wait(60);
    finger(row, "pointerup", { pointerId: 4 });
    expect(liftClick(row)).toBe(false);
    expect(presses.map((p) => [p.pointerType, p.pointerId])).toEqual([["touch", 4]]);
  });

  it(`opens at the lift only past the hold and within PRESS_SLOP_PX on each axis under "release"`, () => {
    const { row, opened, press } = released();
    press(row, 30);
    press(row, 31, PRESS_SLOP_PX + 1, 0);
    press(row, 31, 0, -(PRESS_SLOP_PX + 1));
    expect(opened).toHaveLength(0);
    press(row, 31);
    press(row, 31, PRESS_SLOP_PX, 0);
    press(row, 31, 0, -PRESS_SLOP_PX);
    press(row, 31, -PRESS_SLOP_PX, PRESS_SLOP_PX);
    expect(opened).toHaveLength(4);
  });

  it(`opens nothing at the lift for a press that moved off, met a second finger, was cancelled or was a pen's`, () => {
    const { row, opened } = released();
    const down = { timeStamp: 1000 };
    const up = { timeStamp: 1031 };
    finger(row, "pointerdown", down);
    finger(row, "pointermove", { clientX: 20, clientY: 20 + PRESS_SLOP_PX + 1 });
    finger(row, "pointermove");
    finger(row, "pointerup", up);
    finger(row, "pointerdown", { ...down, isPrimary: false });
    finger(row, "pointerup", up);
    for (const other of [row, document.body]) {
      finger(row, "pointerdown", down);
      finger(other, "pointerdown", { pointerId: 3, isPrimary: false });
      finger(other, "pointerup", { pointerId: 3, ...up });
      finger(row, "pointerup", up);
    }
    finger(row, "pointerdown", down);
    finger(row, "pointercancel");
    finger(row, "pointerup", up);
    finger(row, "pointerdown", { ...down, pointerType: "pen" });
    finger(row, "pointerup", { ...up, pointerType: "pen" });
    expect(opened).toHaveLength(0);
    finger(row, "pointerdown", down);
    finger(row, "pointerup", up);
    expect(opened).toEqual([row]);
  });

  it(`keeps a held touch's lift through another pointer's move, lift and cancel under "release"`, () => {
    const { row, opened } = released();
    finger(row, "pointerdown", { timeStamp: 1000 });
    otherPointers(row);
    finger(row, "pointerup", { timeStamp: 1031 });
    expect(opened).toEqual([row]);
  });

  it(`opens nothing at the lift for a press on a link or a field, or one that changed the selection`, () => {
    const { row, opened, press } = released();
    const link = document.createElement("a");
    link.href = "#frieren";
    const word = document.createElement("span");
    word.textContent = "Frieren";
    link.append(word);
    const input = document.createElement("input");
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    const inner = document.createElement("b");
    inner.textContent = "Himmel";
    editable.append(inner);
    row.append(link, input, editable);
    for (const at of [word, input, inner]) {
      press(at, 31);
    }
    const selection = document.getSelection() as Selection;
    finger(row, "pointerdown", { timeStamp: 1000 });
    selection.selectAllChildren(word);
    finger(row, "pointerup", { timeStamp: 1031 });
    expect(opened).toHaveLength(0);
    press(row, 31);
    expect(opened).toEqual([row]);
  });

  for (const where of ["in the zone", "around the zone"] as const) {
    it(`opens nothing at the lift for a press that changed a selection in a shadow tree ${where}`, () => {
      const { row, opened } = released();
      const words = ["Himmel", "Heiter"].map((w) => {
        const s = document.createElement("span");
        s.textContent = w;
        return s;
      });
      const [himmel, heiter] = words as [HTMLSpanElement, HTMLSpanElement];
      const host = document.createElement("div");
      if (where === "in the zone") {
        host.attachShadow({ mode: "open" }).append(...words);
        row.append(host);
      } else {
        row.append(...words);
        document.body.append(host);
        host.attachShadow({ mode: "open" }).append(row.parentElement as HTMLElement);
      }
      const selection = document.getSelection() as Selection;
      const select = (s: HTMLSpanElement): void => {
        const text = s.firstChild as Text;
        selection.setBaseAndExtent(text, 0, text, text.length);
      };
      // WebKit names a selection in a shadow tree by its outermost host in
      // anchorNode and focusNode, so this move leaves both unchanged there.
      select(himmel);
      finger(himmel, "pointerdown", { composed: true, timeStamp: 1000 });
      select(heiter);
      finger(himmel, "pointerup", { composed: true, timeStamp: 1031 });
      expect(opened).toHaveLength(0);
      finger(himmel, "pointerdown", { composed: true, timeStamp: 2000 });
      finger(himmel, "pointerup", { composed: true, timeStamp: 2031 });
      expect(opened).toEqual([himmel]);
    });
  }

  it(`asks decline at the lift with the touch press there, then leaves that press to the platform`, () => {
    const presses: ContextPress[] = [];
    const { panel, row, opened } = released({ decline: (p) => (presses.push(p), true) });
    let clicked = 0;
    row.addEventListener("click", () => (clicked += 1));
    finger(row, "pointerdown", { pointerId: 4, clientX: 30, clientY: 25, timeStamp: 1000 });
    expect(presses).toHaveLength(0);
    finger(row, "pointerup", { pointerId: 4, clientX: 33, clientY: 27, timeStamp: 1031 });
    expect(presses).toHaveLength(1);
    const [p] = presses;
    expect(p?.target).toBe(row);
    expect([p?.x, p?.y, p?.pointerType, p?.pointerId]).toEqual([33, 27, "touch", 4]);
    expect(finger(row, "contextmenu", { pointerId: 4 })).toBe(true);
    expect(liftClick(row)).toBe(true);
    expect(clicked).toBe(1);
    expect(open(panel)).toBe(false);
    expect(opened).toHaveLength(0);
  });
});

describe("a row's primary, copied into its menu while the row hides it", () => {
  type Primary = "split" | "button" | "link" | "none";

  /** Two pull request rows sharing one ⋯ menu and one caret menu. */
  function pulls(kind: Primary = "split") {
    const pressed: string[] = [];
    const list = document.createElement("ul");
    list.className = "cp-list";
    const row = (n: number) => {
      const li = document.createElement("li");
      const r = document.createElement("div");
      r.className = "cp-list-row";
      r.innerHTML = `<span class="cp-cell-stack">Fix #${String(n)}</span>`;
      let primary: HTMLElement | null = null;
      if (kind === "split") {
        primary = document.createElement("div");
        primary.className = "cp-split";
        primary.innerHTML = `<button class="cp-button" type="button">Merge #${String(n)}</button><button class="cp-button" type="button" popovertarget="merge-as" aria-label="Merge as, #${String(n)}">v</button>`;
      } else if (kind === "button") {
        primary = document.createElement("button");
        primary.className = "cp-button";
        primary.textContent = "Re-run failed jobs";
      } else if (kind === "link") {
        const a = document.createElement("a");
        a.className = "cp-button";
        a.href = `https://example.test/pull/${String(n)}`;
        a.rel = "external";
        a.textContent = "Open on GitHub";
        primary = a;
      }
      if (primary !== null) {
        primary.dataset["part"] = "primary";
        r.append(primary);
      }
      const more = document.createElement("button");
      more.type = "button";
      more.setAttribute("popovertarget", "more");
      more.setAttribute("aria-label", `More for #${String(n)}`);
      r.append(more);
      r.addEventListener("click", (e) => {
        const b = e.target instanceof Element ? e.target.closest("button, a") : null;
        if (b !== null && b !== more && b.getAttribute("popovertarget") === null) {
          pressed.push(`${b.textContent.trim()} on #${String(n)}`);
        }
      });
      li.append(r);
      list.append(li);
      return { li, row: r, more, primary };
    };
    const a = row(482);
    const b = row(483);
    const more = document.createElement("div");
    more.id = "more";
    more.popover = "auto";
    more.setAttribute("role", "menu");
    more.className = "cp-popover cp-menu";
    more.append(item("Merge"), item("Close"), item("Mute"));
    const caretMenu = document.createElement("div");
    caretMenu.id = "merge-as";
    caretMenu.popover = "auto";
    caretMenu.setAttribute("role", "menu");
    caretMenu.setAttribute("aria-label", "Merge as");
    caretMenu.className = "cp-popover cp-menu";
    caretMenu.append(item("Squash and merge"), item("Rebase and merge"));
    document.body.append(list, more, caretMenu);
    return { a, b, more, caretMenu, pressed };
  }

  const narrow = (row: { primary: HTMLElement | null }) => {
    if (row.primary !== null) {
      row.primary.style.display = "none";
    }
  };
  const words = (menu: HTMLElement) =>
    [...menu.querySelectorAll(":scope > *, :scope > [role=group] > *")].map((n) =>
      n.tagName === "HR"
        ? "—"
        : n.getAttribute("role") === "group"
          ? `[${n.getAttribute("aria-label") ?? ""}]`
          : n.textContent.trim(),
    );

  it("draws a narrow row's primary first and presses that row's primary when chosen", async () => {
    const { a, b, more, pressed } = pulls();
    narrow(a);
    narrow(b);
    enhanceMenu(more, { signal: life.signal });
    await userEvent.click(a.more);
    expect(words(more).slice(0, 2)).toEqual(["Merge #482", "—"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(b.more);
    expect((more.querySelector("[role=menuitem]") as HTMLElement).textContent).toBe("Merge #483");
    await userEvent.click(more.querySelector("[role=menuitem]") as HTMLElement);
    expect(pressed).toEqual(["Merge #483 on #483"]);
    expect(open(more)).toBe(false);
    await expect.poll(() => more.querySelectorAll("[role=menuitem]").length).toBe(3);
  });

  it("adds a split's caret items in a group named as its menu, chosen for that row's caret", async () => {
    const { a, b, more, caretMenu } = pulls();
    narrow(b);
    const heard: [string, string][] = [];
    enhanceMenu(more, { signal: life.signal });
    enhanceMenu(caretMenu, {
      signal: life.signal,
      onSelect: (i, opener) =>
        heard.push([i.textContent, opener?.getAttribute("aria-label") ?? ""]),
    });
    await userEvent.click(b.more);
    expect(words(more)).toEqual([
      "Merge #483",
      "—",
      "[Merge as]",
      "Squash and merge",
      "Rebase and merge",
      "—",
      "Merge",
      "Close",
      "Mute",
    ]);
    const squash = [...more.querySelectorAll<HTMLElement>("[role=group] > *")][0] as HTMLElement;
    await userEvent.click(squash);
    expect(heard).toEqual([["Squash and merge", "Merge as, #483"]]);
    expect(open(caretMenu)).toBe(false);
    const caretA = a.primary?.lastElementChild as HTMLElement;
    await userEvent.click(caretA);
    await userEvent.click(caretMenu.querySelector("[role=menuitem]") as HTMLElement);
    expect(heard.at(-1)).toEqual(["Squash and merge", "Merge as, #482"]);
  });

  it("copies only the caret items that row's onOpen leaves shown, set both ways each open", async () => {
    const { a, b, more, caretMenu } = pulls();
    const rebase = caretMenu.lastElementChild as HTMLElement;
    enhanceMenu(more, { signal: life.signal });
    enhanceMenu(caretMenu, {
      signal: life.signal,
      onOpen: (opener) => {
        rebase.hidden = opener.getAttribute("aria-label") === "Merge as, #483";
      },
    });
    narrow(a);
    narrow(b);
    const copied = () => [...more.querySelectorAll("[role=group] > *")].map((n) => n.textContent);
    await userEvent.click(a.more);
    expect(copied()).toEqual(["Squash and merge", "Rebase and merge"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(b.more);
    expect(copied()).toEqual(["Squash and merge"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(a.more);
    expect(copied()).toEqual(["Squash and merge", "Rebase and merge"]);
    await userEvent.keyboard("{Escape}");
    for (const r of [a, b]) {
      (r.primary as HTMLElement).style.display = "";
    }
    await userEvent.click(b.primary?.lastElementChild as HTMLElement);
    expect(rebase.hidden).toBe(true);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(a.primary?.lastElementChild as HTMLElement);
    expect(rebase.hidden).toBe(false);
    expect(open(caretMenu)).toBe(true);
  });

  it("gives the main button's item alone for a caret menu never enhanced or left empty", async () => {
    const { a, b, more, caretMenu } = pulls();
    narrow(a);
    enhanceMenu(more, { signal: life.signal });
    await userEvent.click(a.more);
    expect(words(more).slice(0, 3)).toEqual(["Merge #482", "—", "Merge"]);
    await userEvent.keyboard("{Escape}");
    enhanceMenu(caretMenu, {
      signal: life.signal,
      onOpen: () => {
        for (const i of caretMenu.children) {
          (i as HTMLElement).hidden = true;
        }
      },
    });
    narrow(b);
    await userEvent.click(b.more);
    expect(words(more).slice(0, 3)).toEqual(["Merge #483", "—", "Merge"]);
  });

  it("tells a shared ⋯ menu's onSelect which row's button opened it", async () => {
    const { a, b, more } = pulls();
    const heard: string[] = [];
    enhanceMenu(more, {
      signal: life.signal,
      onSelect: (i, opener) =>
        heard.push(`${i.textContent} ${opener?.getAttribute("aria-label") ?? ""}`),
    });
    for (const r of [a, b]) {
      await userEvent.click(r.more);
      await userEvent.click(more.querySelector("[role=menuitem]:nth-child(2)") as HTMLElement);
    }
    expect(heard).toEqual(["Close More for #482", "Close More for #483"]);
  });

  it("hands a shared ⋯ menu to the row a script opens it for with source", async () => {
    const { a, b, more } = pulls();
    const heard: string[] = [];
    const opened: string[] = [];
    enhanceMenu(more, {
      signal: life.signal,
      onOpen: (opener) => opened.push(opener.getAttribute("aria-label") ?? ""),
      onSelect: (i, opener) =>
        heard.push(`${i.textContent} ${opener?.getAttribute("aria-label") ?? ""}`),
    });
    await userEvent.click(a.more);
    await userEvent.keyboard("{Escape}");
    expect(open(more)).toBe(false);
    more.showPopover({ source: b.more });
    expect(open(more)).toBe(true);
    await expect.poll(() => b.more.getAttribute("aria-expanded")).toBe("true");
    expect(a.more.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(more.querySelector("[role=menuitem]:nth-child(2)") as HTMLElement);
    expect(heard).toEqual(["Close More for #483"]);
    expect(opened).toEqual(["More for #482", "More for #483"]);
  });

  it("passes the pressed element to a context menu's onSelect, and draws the copy first", async () => {
    const { a, caretMenu, pressed } = pulls();
    narrow(a);
    const { panel } = menu(["Pin", "Remove"], "manual");
    const heard: (Element | null)[] = [];
    enhanceMenu(caretMenu, { signal: life.signal });
    enhanceContextMenu(a.li.parentElement as HTMLElement, panel, {
      touch: "hold",
      signal: life.signal,
      onSelect: (_i, opener) => heard.push(opener),
    });
    const words_ = a.row.querySelector(".cp-cell-stack") as HTMLElement;
    words_.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
    );
    expect(document.activeElement?.textContent).toBe("Merge #482");
    await userEvent.keyboard("{Enter}");
    expect(pressed).toEqual(["Merge #482 on #482"]);
    expect(heard).toEqual([words_]);
  });

  it("copies a button primary as a button item and a link primary as a link, never twice", async () => {
    const buttons = pulls("button");
    narrow(buttons.a);
    enhanceMenu(buttons.more, { signal: life.signal });
    await userEvent.click(buttons.a.more);
    const first = buttons.more.firstElementChild as HTMLElement;
    expect([first.tagName, first.textContent]).toEqual(["BUTTON", "Re-run failed jobs"]);
    expect(buttons.more.querySelector("[role=group]")).toBeNull();
    await userEvent.keyboard("{Escape}");
    document.body.replaceChildren();
    const links = pulls("link");
    narrow(links.a);
    enhanceMenu(links.more, { signal: life.signal });
    await userEvent.click(links.a.more);
    const link = links.more.firstElementChild as HTMLAnchorElement;
    expect([link.tagName, link.getAttribute("role"), link.href, link.rel]).toEqual([
      "A",
      "menuitem",
      "https://example.test/pull/482",
      "external",
    ]);
    expect(words(links.more)).toEqual(["Open on GitHub", "—", "Merge", "Close", "Mute"]);
  });

  it("copies a disabled primary as an item that cannot be chosen", async () => {
    const { a, more, pressed } = pulls("button");
    narrow(a);
    (a.primary as HTMLButtonElement).disabled = true;
    enhanceMenu(more, { signal: life.signal });
    await userEvent.click(a.more);
    const copy = more.firstElementChild as HTMLElement;
    expect(copy.getAttribute("aria-disabled")).toBe("true");
    copy.click();
    expect(open(more)).toBe(true);
    expect(pressed).toEqual([]);
  });

  it("draws no copy for a row with no primary or one it shows, and takes it away on close", async () => {
    const none = pulls("none");
    enhanceMenu(none.more, { signal: life.signal });
    await userEvent.click(none.a.more);
    expect(words(none.more)).toEqual(["Merge", "Close", "Mute"]);
    await userEvent.keyboard("{Escape}");
    document.body.replaceChildren();
    const { a, b, more } = pulls("button");
    narrow(b);
    enhanceMenu(more, { signal: life.signal });
    await userEvent.click(a.more);
    expect(words(more)).toEqual(["Merge", "Close", "Mute"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(b.more);
    expect(more.children).toHaveLength(5);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => more.children.length).toBe(3);
  });

  it("focuses the copy first when ArrowDown opens a narrow row's menu", async () => {
    const { a, more } = pulls("button");
    narrow(a);
    enhanceMenu(more, { signal: life.signal });
    a.more.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Re-run failed jobs");
  });
});

describe("a menu in a second document", () => {
  function menuIn(
    doc: Document,
    popover: string,
  ): { button: HTMLElement; panel: HTMLElement; items: HTMLElement[] } {
    const button = doc.createElement("button");
    button.textContent = "Actions";
    button.setAttribute("popovertarget", "actions");
    const panel = doc.createElement("div");
    panel.id = "actions";
    panel.popover = popover;
    panel.setAttribute("role", "menu");
    const items = ["Pin", "Remove"].map((w) => {
      const b = doc.createElement("button");
      b.setAttribute("role", "menuitem");
      b.textContent = w;
      return b;
    });
    panel.append(...items);
    doc.body.append(button, panel);
    return { button, panel, items };
  }

  it("takes its opener's press and runs a chosen item", async () => {
    const { doc } = frame();
    const { button, panel, items } = menuIn(doc, "auto");
    const chosen: [string, Element | null][] = [];
    enhanceMenu(panel, {
      signal: life.signal,
      onSelect: (i, o) => chosen.push([i.textContent, o]),
    });
    button.click();
    expect(open(panel)).toBe(true);
    // The toggle event that reports the opening runs in a later task.
    await expect.poll(() => button.getAttribute("aria-expanded")).toBe("true");
    items[1]?.click();
    expect(open(panel)).toBe(false);
    expect(chosen).toEqual([["Remove", button]]);
  });

  it("gives focus back to its opener once a click chooses an item", async () => {
    const { doc } = frame();
    const { button, panel, items } = menuIn(doc, "auto");
    enhanceMenu(panel, { signal: life.signal });
    button.click();
    await expect.poll(() => panel.matches(":focus-within")).toBe(true);
    items[0]?.click();
    expect(doc.activeElement).toBe(button);
  });

  it("closes a manual menu on Escape and on a press outside", () => {
    const { doc, win } = frame();
    const { button, panel } = menuIn(doc, "manual");
    enhanceMenu(panel, { signal: life.signal });
    button.click();
    expect(open(panel)).toBe(true);
    doc.body.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(open(panel)).toBe(false);
    button.click();
    expect(open(panel)).toBe(true);
    doc.body.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, composed: true }));
    expect(open(panel)).toBe(false);
  });

  it("opens a context menu on a right click in its zone", () => {
    const { doc, win } = frame();
    const { panel, items } = menuIn(doc, "manual");
    const z = doc.createElement("p");
    z.textContent = "Frieren";
    doc.body.prepend(z);
    const pressed: (Element | null)[] = [];
    enhanceContextMenu(z, panel, {
      touch: "hold",
      signal: life.signal,
      onSelect: (_, o) => pressed.push(o),
    });
    z.dispatchEvent(
      new win.MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 20,
        clientY: 20,
      }),
    );
    expect(open(panel)).toBe(true);
    items[0]?.click();
    expect(open(panel)).toBe(false);
    expect(pressed).toEqual([z]);
  });

  it(`judges a touch press at its lift by its own document's fingers and selection`, () => {
    const { doc, win } = frame();
    const { panel } = menuIn(doc, "manual");
    const z = doc.createElement("p");
    z.textContent = "Frieren";
    doc.body.prepend(z);
    let opened = 0;
    enhanceContextMenu(z, panel, {
      touch: "release",
      hold: 30,
      signal: life.signal,
      onOpen: () => (opened += 1),
    });
    const finger = (at: EventTarget, type: string, pointerId: number, timeStamp: number) => {
      const e = new win.PointerEvent(type, {
        bubbles: true,
        pointerType: "touch",
        pointerId,
        isPrimary: pointerId === 2,
        clientX: 20,
        clientY: 20,
      });
      Object.defineProperty(e, "timeStamp", { value: timeStamp });
      at.dispatchEvent(e);
    };
    finger(z, "pointerdown", 2, 1000);
    finger(doc.body, "pointerdown", 3, 1010);
    finger(doc.body, "pointerup", 3, 1020);
    finger(z, "pointerup", 2, 1031);
    finger(z, "pointerdown", 2, 1000);
    doc.getSelection()?.selectAllChildren(z);
    finger(z, "pointerup", 2, 1031);
    expect(opened).toBe(0);
    finger(z, "pointerdown", 2, 1000);
    document.getSelection()?.selectAllChildren(document.body);
    finger(z, "pointerup", 2, 1031);
    expect(opened).toBe(1);
  });
});
