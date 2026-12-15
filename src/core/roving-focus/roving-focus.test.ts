import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { frame } from "../test-helpers/frame.js";
import { attributeWrites, sameValueWrites } from "../test-helpers/writes.js";
import { enhanceRovingFocus } from "./roving-focus.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function toolbar(
  words = ["Bold", "Italic", "Link"],
  doc: Document = document,
): {
  bar: HTMLElement;
  buttons: HTMLButtonElement[];
  after: HTMLButtonElement;
} {
  const before = doc.createElement("button");
  before.textContent = "Before";
  const bar = doc.createElement("div");
  bar.setAttribute("role", "toolbar");
  const buttons = words.map((w) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = w;
    return b;
  });
  bar.append(...buttons);
  const after = doc.createElement("button");
  after.textContent = "After";
  doc.body.append(before, bar, after);
  before.focus();
  return { bar, buttons, after };
}

describe("enhanceRovingFocus", () => {
  it("makes the group one Tab stop at its first item", async () => {
    const { bar, buttons, after } = toolbar();
    enhanceRovingFocus(bar, { signal: life.signal });
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(buttons[0]);
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(after);
  });

  it("moves the Tab stop with an arrow by rewriting only the two items it moves between", async () => {
    const { bar, buttons } = toolbar(["Bold", "Italic", "Link", "Code"]);
    enhanceRovingFocus(bar, { signal: life.signal });
    await userEvent.keyboard("{Tab}");
    expect(await sameValueWrites(bar, () => userEvent.keyboard("{ArrowRight}"))).toEqual([]);
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1]);
  });

  it("writes no tab order for a key, a press or a focus that leaves the Tab stop where it is", async () => {
    const { bar, buttons } = toolbar();
    enhanceRovingFocus(bar, { signal: life.signal });
    const writes = await attributeWrites(bar, async () => {
      await userEvent.keyboard("{Tab}{Home}");
      await userEvent.click(buttons[0] as HTMLButtonElement);
    });
    expect(writes).toEqual([]);
  });

  it("moves with the arrows, wrapping, and with Home and End, and Tab comes back to the last used", async () => {
    const { bar, buttons } = toolbar();
    enhanceRovingFocus(bar, { signal: life.signal });
    await userEvent.keyboard("{Tab}{ArrowRight}");
    expect(document.activeElement).toBe(buttons[1]);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(buttons[2]);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(buttons[0]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(buttons[2]);
    await userEvent.keyboard("{Home}{ArrowRight}{Tab}{Shift>}{Tab}{/Shift}");
    expect(document.activeElement).toBe(buttons[1]);
  });

  it("stops at the ends when told not to wrap, and runs the inline arrows the other way right to left", async () => {
    const { bar, buttons } = toolbar();
    bar.dir = "rtl";
    enhanceRovingFocus(bar, { signal: life.signal, wrap: false });
    await userEvent.keyboard("{Tab}{ArrowRight}");
    expect(document.activeElement).toBe(buttons[0]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(buttons[1]);
  });

  it("leaves an arrow to the browser at an end it cannot pass, so the page scrolls, and keeps Home and End", () => {
    const { bar, buttons } = toolbar();
    enhanceRovingFocus(bar, { signal: life.signal, orientation: "vertical", wrap: false });
    const first = buttons[0] as HTMLButtonElement;
    const last = buttons[2] as HTMLButtonElement;
    const press = (on: HTMLElement, key: string) =>
      on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    first.focus();
    expect(press(first, "ArrowUp"), "ArrowUp").toBe(true);
    expect(press(first, "Home"), "Home").toBe(false);
    expect(document.activeElement).toBe(first);
    last.focus();
    expect(press(last, "ArrowDown"), "ArrowDown").toBe(true);
    expect(press(last, "End"), "End").toBe(false);
    expect(document.activeElement).toBe(last);
    expect(press(last, "ArrowUp"), "ArrowUp").toBe(false);
    expect(document.activeElement).toBe(buttons[1]);
  });

  it("leaves a key with a modifier to the browser, such as Alt+Left for Back", () => {
    const { bar, buttons } = toolbar();
    enhanceRovingFocus(bar, { signal: life.signal });
    const first = buttons[0] as HTMLButtonElement;
    first.focus();
    for (const mod of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
      const e = new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
        [mod]: true,
      });
      expect(first.dispatchEvent(e), mod).toBe(true);
      expect(document.activeElement, mod).toBe(first);
    }
  });

  it("uses the up and down arrows for a vertical group, and skips a disabled item", async () => {
    const { bar, buttons } = toolbar(["One", "Two", "Three"]);
    (buttons[1] as HTMLButtonElement).disabled = true;
    enhanceRovingFocus(bar, { signal: life.signal, orientation: "vertical" });
    await userEvent.keyboard("{Tab}{ArrowRight}");
    expect(document.activeElement).toBe(buttons[0]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(buttons[2]);
  });

  it("makes the item a press reached the one Tab returns to, and puts the tab order back when its signal aborts", async () => {
    const { bar, buttons } = toolbar();
    enhanceRovingFocus(bar, { signal: life.signal });
    await userEvent.click(buttons[2] as HTMLElement);
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, -1, 0]);
    life.abort();
    expect(buttons.every((b) => !b.hasAttribute("tabindex"))).toBe(true);
  });

  it("moves by its handle as the arrows do, and from outside enters at the item Tab would", () => {
    const { bar, buttons, after } = toolbar();
    const roving = enhanceRovingFocus(bar, { signal: life.signal, wrap: false });
    roving.move(1);
    expect(document.activeElement).toBe(buttons[0]);
    roving.move(1);
    roving.move(1);
    roving.move(1);
    expect(document.activeElement).toBe(buttons[2]);
    roving.move(-1);
    expect(document.activeElement).toBe(buttons[1]);
    expect(roving.current()).toBe(buttons[1]);
    after.focus();
    roving.move(-1);
    expect(document.activeElement).toBe(buttons[1]);
    life.abort();
    after.focus();
    roving.move(1);
    expect(document.activeElement).toBe(after);
  });

  it("wraps its handle's moves as its arrows wrap", () => {
    const { bar, buttons } = toolbar();
    const roving = enhanceRovingFocus(bar, { signal: life.signal });
    (buttons[0] as HTMLButtonElement).focus();
    roving.move(-1);
    expect(document.activeElement).toBe(buttons[2]);
    roving.move(1);
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("moves from the row of a control that is not an item, such as a row's checkbox", () => {
    const list = document.createElement("ul");
    const rows = ["Frieren", "Mushishi", "Ping Pong"].map((name) => {
      const li = document.createElement("li");
      const box = document.createElement("input");
      box.type = "checkbox";
      const link = document.createElement("a");
      link.href = `#${name}`;
      link.textContent = name;
      li.append(box, link);
      return { box, link };
    });
    list.append(...rows.map((r) => r.box.parentElement as HTMLElement));
    document.body.append(list);
    const roving = enhanceRovingFocus(list, {
      items: "a",
      orientation: "vertical",
      signal: life.signal,
    });
    expect(roving.current()).toBe(rows[0]?.link);
    rows[1]?.box.focus();
    roving.move(1);
    expect(document.activeElement).toBe(rows[2]?.link);
    rows[1]?.box.focus();
    roving.move(-1);
    expect(document.activeElement).toBe(rows[0]?.link);
  });

  it("makes a press on a control in an item's row that focuses nothing settle on that row and step from it", () => {
    const list = document.createElement("ul");
    const rows = ["Frieren", "Mushishi", "Ping Pong", "Monster"].map((name) => {
      const li = document.createElement("li");
      const box = document.createElement("input");
      box.type = "checkbox";
      const link = document.createElement("a");
      link.href = `#${name}`;
      link.textContent = name;
      li.append(box, link);
      return { box, link };
    });
    list.append(...rows.map((r) => r.box.parentElement as HTMLElement));
    const outside = document.createElement("button");
    document.body.append(list, outside);
    const roving = enhanceRovingFocus(list, {
      items: "a",
      orientation: "vertical",
      signal: life.signal,
    });
    outside.focus();
    rows[2]?.box.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(roving.current()).toBe(rows[2]?.link);
    expect(rows.map((r) => r.link.tabIndex)).toEqual([-1, -1, 0, -1]);
    roving.move(1);
    expect(document.activeElement).toBe(rows[3]?.link);
  });

  it("focuses a pressed item that took no focus without scrolling its group", () => {
    const { bar, buttons } = toolbar(["Bold", "Italic", "Link", "Quote", "Code"]);
    bar.style.cssText = "display: flex; inline-size: 8rem; overflow-x: auto;";
    for (const b of buttons) {
      b.style.cssText = "flex: none; inline-size: 5rem;";
    }
    enhanceRovingFocus(bar, { signal: life.signal });
    const pressed = buttons[3] as HTMLElement;
    pressed.click();
    expect({ focused: document.activeElement === pressed, scrolled: bar.scrollLeft }).toEqual({
      focused: true,
      scrolled: 0,
    });
  });

  it("leaves focus where a press on a row's control put it", () => {
    const list = document.createElement("ul");
    const li = document.createElement("li");
    const box = document.createElement("input");
    box.type = "checkbox";
    const link = document.createElement("a");
    link.href = "#Frieren";
    li.append(box, link);
    list.append(li);
    document.body.append(list);
    enhanceRovingFocus(list, { items: "a", orientation: "vertical", signal: life.signal });
    box.focus();
    box.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(document.activeElement).toBe(box);
  });

  it("leaves focus where a row's own click handler moved it", async () => {
    const list = document.createElement("ul");
    const links = ["One", "Two", "Three"].map((name) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = `#${name}`;
      a.textContent = name;
      li.append(a);
      list.append(li);
      return a;
    });
    const heading = document.createElement("h2");
    heading.tabIndex = -1;
    heading.textContent = "Detail";
    document.body.append(list, heading);
    enhanceRovingFocus(list, { items: "a", orientation: "vertical", signal: life.signal });
    links[1]?.addEventListener("click", (e) => {
      e.preventDefault();
      heading.focus();
    });
    await userEvent.click(links[1] as HTMLElement);
    expect(document.activeElement).toBe(heading);
  });

  it("settles on the row a row's own click handler focused in the group", async () => {
    const list = document.createElement("ul");
    const links = ["One", "Two", "Three"].map((name) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = `#${name}`;
      a.textContent = name;
      li.append(a);
      list.append(li);
      return a;
    });
    document.body.append(list);
    const roving = enhanceRovingFocus(list, {
      items: "a",
      orientation: "vertical",
      signal: life.signal,
    });
    links[0]?.addEventListener("click", (e) => {
      e.preventDefault();
      links[2]?.focus();
    });
    await userEvent.click(links[0] as HTMLElement);
    expect(document.activeElement).toBe(links[2]);
    expect(roving.current()).toBe(links[2]);
    expect(links.map((l) => l.tabIndex)).toEqual([-1, -1, 0]);
  });

  it("steps from a pressed row that focuses nothing while another row's item has focus", () => {
    const list = document.createElement("ul");
    const rows = ["Frieren", "Mushishi", "Ping Pong", "Monster"].map((name) => {
      const li = document.createElement("li");
      const box = document.createElement("input");
      box.type = "checkbox";
      const link = document.createElement("a");
      link.href = `#${name}`;
      link.textContent = name;
      li.append(box, link);
      return { box, link };
    });
    list.append(...rows.map((r) => r.box.parentElement as HTMLElement));
    document.body.append(list);
    const roving = enhanceRovingFocus(list, {
      items: "a",
      orientation: "vertical",
      signal: life.signal,
    });
    rows[0]?.link.focus();
    rows[2]?.box.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    roving.move(1);
    expect(document.activeElement).toBe(rows[3]?.link);
  });

  it("makes a focus on a control in an item's row settle the Tab stop and current() on that row", async () => {
    const list = document.createElement("ul");
    const rows = ["Frieren", "Mushishi", "Ping Pong"].map((name) => {
      const li = document.createElement("li");
      const box = document.createElement("input");
      box.type = "checkbox";
      const link = document.createElement("a");
      link.href = `#${name}`;
      link.textContent = name;
      li.append(box, link);
      return { box, link };
    });
    list.append(...rows.map((r) => r.box.parentElement as HTMLElement));
    const after = document.createElement("button");
    after.textContent = "After";
    document.body.append(list, after);
    const roving = enhanceRovingFocus(list, {
      items: "a",
      orientation: "vertical",
      signal: life.signal,
    });
    const links = rows.map((r) => r.link);
    expect(roving.current()).toBe(links[0]);
    rows[2]?.box.focus();
    expect(roving.current()).toBe(links[2]);
    expect(links.map((l) => l.tabIndex)).toEqual([-1, -1, 0]);

    rows[0]?.link.focus();
    expect(roving.current()).toBe(links[0]);
    after.focus();
    // Back from after the list, Tab skips row 3's link (not the Tab stop) and lands on its checkbox.
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(document.activeElement).toBe(rows[2]?.box);
    expect(roving.current()).toBe(links[2]);
    expect(links.map((l) => l.tabIndex)).toEqual([-1, -1, 0]);
  });

  it("keeps one Tab stop when items come later, and hands it on when its item leaves", async () => {
    const { bar, buttons, after } = toolbar();
    enhanceRovingFocus(bar, { signal: life.signal, orientation: "vertical" });
    await userEvent.click(buttons[1] as HTMLElement);
    const early = document.createElement("button");
    early.textContent = "Early";
    const wrap = document.createElement("div");
    const late = document.createElement("button");
    late.textContent = "Late";
    wrap.append(late);
    bar.prepend(early);
    bar.append(wrap);
    await Promise.resolve();
    expect([early, ...buttons, late].map((b) => b.tabIndex)).toEqual([-1, -1, 0, -1, -1]);
    buttons[1]?.remove();
    await Promise.resolve();
    expect(early.tabIndex).toBe(0);
    after.focus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(document.activeElement).toBe(early);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(late);
  });

  it("skips an item in a hidden or inert row, or a disabled one, for Tab, moves and current()", async () => {
    const list = document.createElement("ul");
    // Static test markup, never caller text.
    list.setHTMLUnsafe(
      '<li hidden><a href="#a">A</a></li><li inert><a href="#b">B</a></li><li><a href="#c">C</a></li><li><button type="button" disabled>D</button></li><li><a href="#e">E</a></li>',
    );
    document.body.append(list);
    const [a, b, c, , e] = [...list.querySelectorAll<HTMLElement>("a, button")];
    const roving = enhanceRovingFocus(list, {
      items: "a, button",
      orientation: "vertical",
      signal: life.signal,
    });
    expect([a, b, c, e].map((i) => i?.tabIndex)).toEqual([-1, -1, 0, -1]);
    expect(roving.current()).toBe(c);
    roving.move(1);
    expect(document.activeElement).toBe(c);
    roving.move(1);
    expect(document.activeElement).toBe(e);
    roving.move(1);
    expect(document.activeElement).toBe(c);
  });

  it("hands the Tab stop on when its item's row is hidden", async () => {
    const list = document.createElement("ul");
    // Static test markup, never caller text.
    list.setHTMLUnsafe('<li><a href="#a">A</a></li><li><a href="#b">B</a></li>');
    document.body.append(list);
    const [a, b] = [...list.querySelectorAll("a")];
    const roving = enhanceRovingFocus(list, { items: "a", signal: life.signal });
    (a?.parentElement as HTMLElement).hidden = true;
    await Promise.resolve();
    expect([a?.tabIndex, b?.tabIndex, roving.current()]).toEqual([-1, 0, b]);
  });

  it("keeps one Tab stop when an item that held it comes back", async () => {
    const { bar, buttons } = toolbar();
    enhanceRovingFocus(bar, { signal: life.signal });
    await userEvent.click(buttons[2] as HTMLElement);
    const back = buttons[2] as HTMLButtonElement;
    back.remove();
    await Promise.resolve();
    bar.append(back);
    await Promise.resolve();
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
  });

  it("keeps one Tab stop when a second call replaces the first and the first's signal aborts", () => {
    const { bar, buttons } = toolbar();
    const first = new AbortController();
    enhanceRovingFocus(bar, { signal: first.signal });
    enhanceRovingFocus(bar, { signal: life.signal });
    first.abort();
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
  });

  it("puts back the tab order the items were served with when its signal aborts", () => {
    const { bar, buttons } = toolbar();
    buttons.forEach((b, n) => {
      b.tabIndex = n === 1 ? 0 : -1;
    });
    enhanceRovingFocus(bar, { signal: life.signal });
    const later = document.createElement("button");
    bar.append(later);
    (buttons[2] as HTMLButtonElement).focus();
    life.abort();
    expect(buttons.map((b) => b.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
    expect(later.hasAttribute("tabindex")).toBe(false);
  });
});

describe("enhanceRovingFocus in a second document", () => {
  it("moves by its handle from the item that has focus", () => {
    const { doc } = frame();
    const { bar, buttons } = toolbar(["Bold", "Italic", "Link"], doc);
    const roving = enhanceRovingFocus(bar, { signal: life.signal });
    buttons[1]?.focus();
    roving.move(1);
    expect(doc.activeElement).toBe(buttons[2]);
  });
});
