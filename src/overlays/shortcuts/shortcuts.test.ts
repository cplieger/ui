import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { enhanceRovingFocus } from "../../core/roving-focus/roving-focus.js";
import { enhanceShortcuts, type Shortcut, type ShortcutsOptions } from "./shortcuts.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
});

function listDialog(): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "cp-dialog";
  // Static test markup, never caller text.
  d.setHTMLUnsafe(
    '<h2>Keyboard shortcuts</h2><div class="cp-dialog-body"><div class="cp-keys">' +
      "<section><h3>Old</h3><dl><dt>Gone</dt><dd><kbd>Z</kbd></dd></dl></section>" +
      "<p>Release tracker 3.0.0</p></div></div>",
  );
  document.body.append(d);
  return d;
}

function page(options: Partial<ShortcutsOptions> = {}): {
  ran: string[];
  list: HTMLDialogElement;
  keys: ReturnType<typeof enhanceShortcuts>;
} {
  const ran: string[] = [];
  const list = listDialog();
  const map: Shortcut[] = [
    { keys: "/", label: "Search", group: "Anywhere", run: () => ran.push("search") },
    {
      keys: "Mod+K",
      label: "Command palette",
      group: "Anywhere",
      run: () => ran.push("palette"),
    },
    {
      keys: "g o",
      label: "Go to the overview",
      group: "Go to",
      run: () => ran.push("overview"),
    },
    {
      keys: "g l",
      label: "Go to the library",
      group: "Go to",
      run: () => ran.push("library"),
    },
    { keys: "j", label: "Next row", group: "Library", run: () => ran.push("next") },
  ];
  const keys = enhanceShortcuts(map, { list, signal: life.signal, ...options });
  return { ran, list, keys };
}

/** Each section as its heading, then each row as its words and its keys'
 *  text, nested keys in brackets. */
function drawn(list: HTMLDialogElement): string[] {
  const caps = (k: Element): string =>
    k.querySelector("kbd") === null
      ? k.textContent
      : `[${[...k.querySelectorAll("kbd")].map((c) => c.textContent).join(" ")}]`;
  return [...list.querySelectorAll(".cp-keys > section")].map((s) => {
    const rows = [...s.querySelectorAll("dt")].map((dt) => {
      const dd = dt.nextElementSibling as Element;
      const parts = [...dd.childNodes].map((n) =>
        n instanceof Element ? caps(n) : (n.textContent ?? "").trim(),
      );
      return `${dt.textContent}: ${parts.join(" ")}`;
    });
    return `${s.querySelector("h3")?.textContent ?? ""} | ${rows.join(" | ")}`;
  });
}

function field(html: string): HTMLElement {
  const holder = document.createElement("div");
  // Static test markup, never caller text.
  holder.setHTMLUnsafe(html);
  document.body.append(holder);
  return holder.firstElementChild as HTMLElement;
}

const press = (init: KeyboardEventInit, at: Element = document.body): KeyboardEvent => {
  // A real key press is composed, so it leaves a shadow root.
  const e = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  });
  at.dispatchEvent(e);
  return e;
};

const wait = (ms: number): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, ms);
  });

describe("enhanceShortcuts", () => {
  it("draws the list from the map, groups in order, with ? in the first and the last line kept", () => {
    const { list } = page();
    expect(drawn(list)).toEqual([
      "Anywhere | Search: / | Command palette: [Ctrl K] | This list: ?",
      "Go to | Go to the overview: G then O | Go to the library: G then L",
      "Library | Next row: J",
    ]);
    expect(list.querySelector(".cp-keys > :last-child")?.textContent).toBe("Release tracker 3.0.0");
    expect(list.querySelector(".cp-keys h3")?.className).toBe("cp-label");
  });

  it("takes its words as options", () => {
    const { list } = page({ words: { list: "Shortcuts", then: "puis" } });
    expect(drawn(list)[0]).toContain("Shortcuts: ?");
    expect(drawn(list)[1]).toContain("G puis O");
  });

  it("runs a key, a chord, and a sequence whose second key comes within a second", async () => {
    const { ran } = page();
    await userEvent.keyboard("/j{Control>}k{/Control}");
    expect(ran).toEqual(["search", "next", "palette"]);
    await userEvent.keyboard("go");
    expect(ran).toEqual(["search", "next", "palette", "overview"]);
  });

  it("runs Mod as Ctrl off a Mac, never on Meta or on Ctrl with Meta", async () => {
    const { ran } = page();
    await userEvent.keyboard("{Meta>}k{/Meta}{Control>}{Meta>}k{/Meta}{/Control}");
    expect(ran).toEqual([]);
    press({ key: "k", ctrlKey: true });
    expect(ran).toEqual(["palette"]);
  });

  it("runs Ctrl with a character that carries its own Shift", () => {
    const ran = mapOf(["Ctrl+?", "Ctrl++"]);
    press({ key: "?", code: "Slash", ctrlKey: true, shiftKey: true });
    press({ key: "+", code: "Equal", ctrlKey: true, shiftKey: true });
    expect(ran).toEqual(["Ctrl+?", "Ctrl++"]);
  });

  it("takes any one character as a key, past the first plane too, in either case", () => {
    const ran: string[] = [];
    const list = listDialog();
    enhanceShortcuts(
      [{ keys: "𐐀", label: "Deseret", group: "Anywhere", run: () => ran.push("𐐀") }],
      {
        list,
        signal: life.signal,
      },
    );
    expect(drawn(list)[0]).toBe("Anywhere | Deseret: 𐐀 | This list: ?");
    press({ key: "𐐨" });
    press({ key: "𐐀", shiftKey: true });
    expect(ran).toEqual(["𐐀", "𐐀"]);
  });

  it("neither starts nor ends a sequence on a held key's repeat", () => {
    const ran = mapOf(["g g"]);
    press({ key: "g" });
    press({ key: "g", repeat: true });
    press({ key: "g", repeat: true });
    expect(ran).toEqual([]);
    press({ key: "g" });
    press({ key: "g" });
    expect(ran).toEqual(["g g"]);
  });

  it("does nothing on a sequence's first key alone, nor on its second after a second, and takes that key alone", async () => {
    const { ran } = page();
    await userEvent.keyboard("g");
    expect(ran).toEqual([]);
    await wait(1100);
    await userEvent.keyboard("l");
    expect(ran).toEqual([]);
    await userEvent.keyboard("gj");
    expect(ran).toEqual(["next"]);
  });

  it("drops a pending sequence on a key another listener took first", async () => {
    const { ran } = page();
    document.body.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "x") {
          e.preventDefault();
        }
      },
      { signal: life.signal },
    );
    await userEvent.keyboard("gxo");
    expect(ran).toEqual([]);
    await userEvent.keyboard("go");
    expect(ran).toEqual(["overview"]);
  });

  it("answers a letter in either case, and no key with a Ctrl, Alt or Meta it does not name", async () => {
    const { ran } = page();
    await userEvent.keyboard("{Shift>}j{/Shift}");
    await userEvent.keyboard("{Control>}j{/Control}{Alt>}j{/Alt}{Meta>}j{/Meta}");
    await userEvent.keyboard(
      "{Alt>}{Control>}k{/Control}{/Alt}{Shift>}{Control>}k{/Control}{/Shift}",
    );
    expect(ran).toEqual(["next"]);
  });

  it("runs a letter named with Shift only on Shift, and the same letter beside it only without", async () => {
    const ran: string[] = [];
    const entry = (keys: string): Shortcut => ({
      keys,
      label: keys,
      group: "Anywhere",
      run: () => ran.push(keys),
    });
    const list = listDialog();
    enhanceShortcuts([entry("n"), entry("Shift+N"), entry("Shift+A")], {
      list,
      signal: life.signal,
    });
    expect(drawn(list)[0]).toBe(
      "Anywhere | n: N | Shift+N: [Shift N] | Shift+A: [Shift A] | This list: ?",
    );
    await userEvent.keyboard("na");
    expect(ran).toEqual(["n"]);
    await userEvent.keyboard("{Shift>}n{/Shift}{Shift>}a{/Shift}");
    expect(ran).toEqual(["n", "Shift+N", "Shift+A"]);
  });

  it("runs a sequence's second letter named with Shift only on Shift, and the same letter beside it only without", async () => {
    const ran: string[] = [];
    const entry = (keys: string): Shortcut => ({
      keys,
      label: keys,
      group: "Go to",
      run: () => ran.push(keys),
    });
    enhanceShortcuts([entry("g n"), entry("g Shift+N")], {
      list: listDialog(),
      signal: life.signal,
    });
    await userEvent.keyboard("gn");
    expect(ran).toEqual(["g n"]);
    await userEvent.keyboard("g{Shift>}n{/Shift}");
    expect(ran).toEqual(["g n", "g Shift+N"]);
  });

  /** Enhances `keys` in map order and returns what ran. */
  function mapOf(keys: readonly string[]): string[] {
    const ran: string[] = [];
    enhanceShortcuts(
      keys.map((k) => ({ keys: k, label: k, group: "Go to", run: () => ran.push(k) })),
      { list: listDialog(), signal: life.signal },
    );
    return ran;
  }

  it.each([[["g o", "Shift+G l"]], [["Shift+G l", "g o"]]])(
    "starts a sequence named with Shift only on Shift, beside the plain letter's, in %j",
    async (keys) => {
      const ran = mapOf(keys);
      await userEvent.keyboard("{Shift>}g{/Shift}o");
      expect(ran).toEqual([]);
      await userEvent.keyboard("{Shift>}g{/Shift}l");
      expect(ran).toEqual(["Shift+G l"]);
      await userEvent.keyboard("go");
      expect(ran).toEqual(["Shift+G l", "g o"]);
    },
  );

  it.each([[["g o", "Shift+G o", "g l", "Shift+G l"]], [["Shift+G l", "g l", "Shift+G o", "g o"]]])(
    "runs each of a sequence's plain and Shift first keys on its own press, in %j",
    async (keys) => {
      const ran = mapOf(keys);
      await userEvent.keyboard("{Shift>}g{/Shift}o{Shift>}g{/Shift}lgogl");
      expect(ran).toEqual(["Shift+G o", "Shift+G l", "g o", "g l"]);
    },
  );

  it("starts a sequence on its plain letter in either case when the map names no Shift form", async () => {
    const ran = mapOf(["g o"]);
    await userEvent.keyboard("{Shift>}g{/Shift}o");
    expect(ran).toEqual(["g o"]);
  });

  it.each([[["g", "Shift+G l"]], [["Shift+G l", "g"]]])(
    "runs a single letter without Shift and starts its Shift form's sequence with it, in %j",
    async (keys) => {
      const ran = mapOf(keys);
      await userEvent.keyboard("g");
      expect(ran).toEqual(["g"]);
      await userEvent.keyboard("{Shift>}g{/Shift}");
      expect(ran).toEqual(["g"]);
      await userEvent.keyboard("l");
      expect(ran).toEqual(["g", "Shift+G l"]);
    },
  );

  describe("on a Mac, where Option types another character", () => {
    afterEach(() => {
      Reflect.deleteProperty(navigator, "platform");
      Reflect.deleteProperty(navigator, "userAgentData");
    });

    const apple = (): void => {
      Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true });
      Object.defineProperty(navigator, "userAgentData", { value: undefined, configurable: true });
    };

    it("matches an Alt letter or digit by its key's place, a dead key too", () => {
      apple();
      const ran = mapOf(["Alt+K", "Alt+E", "Alt+1"]);
      press({ key: "˚", code: "KeyK", altKey: true });
      press({ key: "Dead", code: "KeyE", altKey: true });
      press({ key: "¡", code: "Digit1", altKey: true });
      press({ key: "˚", code: "KeyK" });
      expect(ran).toEqual(["Alt+K", "Alt+E", "Alt+1"]);
    });

    it("leaves a character typed with Option to a field that takes text, and runs it outside", () => {
      apple();
      const ran = mapOf(["Alt+E", "Alt+5"]);
      const area = field("<textarea></textarea>");
      const input = field('<input type="text">');
      const typed = [
        [area, { key: "Dead", code: "KeyE", altKey: true }],
        [input, { key: "{", code: "Digit5", altKey: true }],
      ] as const;
      const prevented = typed.map(([el, init]) => {
        el.focus();
        const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
        el.dispatchEvent(e);
        return e.defaultPrevented;
      });
      expect([ran, prevented]).toEqual([[], [false, false]]);
      input.blur();
      press({ key: "Dead", code: "KeyE", altKey: true });
      press({ key: "{", code: "Digit5", altKey: true });
      expect(ran).toEqual(["Alt+E", "Alt+5"]);
    });

    it("runs Mod as Command on a Mac, never on Ctrl, and lists it as ⌘", () => {
      apple();
      const { ran, list } = page();
      expect(drawn(list)[0]).toContain("Command palette: [⌘ K]");
      press({ key: "k", ctrlKey: true });
      press({ key: "k", ctrlKey: true, metaKey: true });
      expect(ran).toEqual([]);
      press({ key: "k", metaKey: true });
      expect(ran).toEqual(["palette"]);
    });

    it("leaves a character Option types to a field that takes text, and drops a pending sequence on it", () => {
      apple();
      const ran = mapOf(["Alt+å", "g o"]);
      const area = field("<textarea></textarea>");
      area.focus();
      expect(press({ key: "å", code: "KeyA", altKey: true }, area).defaultPrevented).toBe(false);
      expect(ran).toEqual([]);
      area.blur();
      press({ key: "g" });
      area.focus();
      press({ key: "å", code: "KeyA", altKey: true }, area);
      area.blur();
      press({ key: "o" });
      expect(ran).toEqual([]);
      press({ key: "å", code: "KeyA", altKey: true });
      expect(ran).toEqual(["Alt+å"]);
    });

    it("matches by the typed character only, off a Mac", () => {
      const ran = mapOf(["Alt+K"]);
      press({ key: "˚", code: "KeyK", altKey: true });
      expect(ran).toEqual([]);
      press({ key: "k", code: "KeyK", altKey: true });
      expect(ran).toEqual(["Alt+K"]);
    });
  });

  it("binds the named keys and F1 to F24", async () => {
    const ran: string[] = [];
    const entry = (keys: string): Shortcut => ({
      keys,
      label: keys,
      group: "Anywhere",
      run: () => ran.push(keys),
    });
    enhanceShortcuts([entry("PageDown"), entry("F24"), entry("Ctrl+Tab")], {
      list: listDialog(),
      signal: life.signal,
    });
    await userEvent.keyboard("{PageDown}");
    press({ key: "F24" });
    press({ key: "Tab", ctrlKey: true });
    expect(ran).toEqual(["PageDown", "F24", "Ctrl+Tab"]);
  });

  it("leaves Enter to a focused link or button, and an arrow to a range, and runs them elsewhere", async () => {
    const ran = mapOf(["Enter", "ArrowRight"]);
    const clicked: string[] = [];
    const b = field('<button type="button">Own</button>');
    const a = field('<a href="#own">Own</a>');
    for (const el of [a, b]) {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        clicked.push(el.tagName);
      });
    }
    const range = field('<input type="range" min="0" max="10" value="5" aria-label="Volume">');
    b.focus();
    await userEvent.keyboard("{Enter}");
    a.focus();
    await userEvent.keyboard("{Enter}");
    range.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect([ran, clicked, (range as HTMLInputElement).value]).toEqual([[], ["BUTTON", "A"], "6"]);
    range.blur();
    await userEvent.keyboard("{Enter}{ArrowRight}");
    expect(ran).toEqual(["Enter", "ArrowRight"]);
  });

  it("leaves Enter to a focused ARIA button", () => {
    const ran = mapOf(["Enter"]);
    const b = field('<div role="button" tabindex="0">Own</div>');
    b.focus();
    press({ key: "Enter" }, b);
    expect(ran).toEqual([]);
  });

  it("runs Shift+Space and Ctrl+Space only on exactly those modifiers", () => {
    const ran = mapOf(["Shift+Space", "Ctrl+Space"]);
    press({ key: " " });
    press({ key: " ", ctrlKey: true, shiftKey: true });
    expect(ran).toEqual([]);
    press({ key: " ", shiftKey: true });
    press({ key: " ", ctrlKey: true });
    expect(ran).toEqual(["Shift+Space", "Ctrl+Space"]);
  });

  it.each([[["Space", "Shift+Space"]], [["Shift+Space", "Space"]]])(
    "tells Space from Shift+Space in a map holding both (%j)",
    (keys) => {
      const ran = mapOf(keys);
      press({ key: " " });
      press({ key: " ", shiftKey: true });
      expect(ran).toEqual(["Space", "Shift+Space"]);
    },
  );

  it("names Space as Space, and leaves Space to a focused control it presses", async () => {
    const ran: string[] = [];
    const list = listDialog();
    enhanceShortcuts(
      [
        {
          keys: "Space",
          label: "Play or pause",
          group: "Player",
          run: () => ran.push("play"),
        },
      ],
      { list, signal: life.signal },
    );
    expect(drawn(list)[0]).toBe("Player | Play or pause: Space | This list: ?");
    await userEvent.keyboard(" ");
    expect(ran).toEqual(["play"]);
    const b = field('<button type="button">Own</button>');
    let pressed = 0;
    b.addEventListener("click", () => {
      pressed++;
    });
    b.focus();
    await userEvent.keyboard(" ");
    expect(ran).toEqual(["play"]);
    expect(pressed).toBe(1);
  });

  it("opens the list on ?, and answers nothing while a modal dialog is open", async () => {
    const { ran, list } = page();
    await userEvent.keyboard("?");
    expect(list.open).toBe(true);
    await userEvent.keyboard("j{Control>}k{/Control}");
    expect(ran).toEqual([]);
  });

  it("opens the list from its handle, as from a menu's item", () => {
    const { keys, list } = page();
    keys.open();
    expect(list.open).toBe(true);
    keys.open();
    expect(list.open).toBe(true);
  });

  it.each([
    ['<input aria-label="Name">'],
    ['<input type="search" aria-label="Find">'],
    ['<textarea aria-label="Note"></textarea>'],
    ['<select aria-label="Pick"><option>One</option></select>'],
    ['<div contenteditable="true" aria-label="Text">Hi</div>'],
    ['<div role="textbox" tabindex="0" aria-label="Text"></div>'],
    ['<div role="combobox" tabindex="0" aria-label="Pick"></div>'],
    [
      '<div role="menu"><button class="cp-list-row" role="menuitem" type="button">One</button></div>',
    ],
    [
      '<div role="listbox" aria-label="Pick"><div class="cp-list-row" role="option" tabindex="0">One</div></div>',
    ],
    ['<video controls tabindex="0" aria-label="Clip"></video>'],
    ['<audio controls tabindex="0" aria-label="Clip"></audio>'],
  ])("keeps every single key silent while focus is in %s, and answers a chord", async (html) => {
    const { ran, list } = page();
    const el = field(html);
    const target = el.querySelector<HTMLElement>("[tabindex], button") ?? el;
    target.focus();
    await userEvent.keyboard("j/?g");
    await userEvent.keyboard("o");
    expect(ran).toEqual([]);
    expect(list.open).toBe(false);
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(ran).toEqual(["palette"]);
  });

  it("answers on a checkbox, where a letter types nothing", async () => {
    const { ran } = page();
    (field('<input type="checkbox" aria-label="Pick">') as HTMLInputElement).focus();
    await userEvent.keyboard("j");
    expect(ran).toEqual(["next"]);
  });

  it("answers nothing while focus is in an open popover, which keeps Escape", async () => {
    const { ran } = page();
    const pop = field('<div popover><button type="button">In</button></div>');
    pop.showPopover();
    (pop.querySelector("button") as HTMLButtonElement).focus();
    await userEvent.keyboard("j{Control>}k{/Control}");
    expect(ran).toEqual([]);
    await userEvent.keyboard("{Escape}");
    expect(pop.matches(":popover-open")).toBe(false);
  });

  it("answers nothing while focus is in a modal dialog or an open popover inside a shadow root", () => {
    const { ran } = page();
    const host = field("<div></div>");
    const root = host.attachShadow({ mode: "open" });
    // Static test markup, never caller text.
    root.setHTMLUnsafe(
      '<dialog><button type="button">In</button></dialog><div popover><button type="button">Pop</button></div>',
    );
    const dialog = root.querySelector("dialog") as HTMLDialogElement;
    dialog.showModal();
    const inDialog = dialog.querySelector("button") as HTMLButtonElement;
    inDialog.focus();
    press({ key: "j" }, inDialog);
    press({ key: "k", ctrlKey: true }, inDialog);
    dialog.close();
    const pop = root.querySelector("[popover]") as HTMLElement;
    pop.showPopover();
    const inPop = pop.querySelector("button") as HTMLButtonElement;
    inPop.focus();
    press({ key: "j" }, inPop);
    press({ key: "k", ctrlKey: true }, inPop);
    expect(ran).toEqual([]);
  });

  it("answers nothing while focus is in a popover held by a shadow host inside it", () => {
    const { ran } = page();
    const pop = field("<div popover><div></div></div>");
    const host = pop.firstElementChild as HTMLElement;
    // Static test markup, never caller text.
    host.attachShadow({ mode: "open" }).setHTMLUnsafe('<button type="button">In</button>');
    pop.showPopover();
    const b = host.shadowRoot?.querySelector("button") as HTMLButtonElement;
    b.focus();
    press({ key: "j" }, b);
    expect(ran).toEqual([]);
  });

  it("answers nothing during an input method's composition", () => {
    const { ran } = page();
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", isComposing: true, bubbles: true }),
    );
    expect(ran).toEqual([]);
  });

  it("answers nothing on an input method's own key, and drops a pending sequence on it", () => {
    const { ran } = page();
    press({ key: "g" });
    // WebKit's commit after compositionend: isComposing false, keyCode 229.
    expect(press({ key: "o", keyCode: 229 }).defaultPrevented).toBe(false);
    press({ key: "o" });
    expect(ran).toEqual([]);
  });

  it("leaves a character AltGr types to a field that takes text", () => {
    const ran = mapOf(["Ctrl+Alt+@"]);
    const input = field('<input type="text" aria-label="Mail">');
    input.focus();
    const init = { key: "@", code: "KeyQ", ctrlKey: true, altKey: true, modifierAltGraph: true };
    expect(press(init, input).defaultPrevented).toBe(false);
    expect(ran).toEqual([]);
    input.blur();
    press(init);
    expect(ran).toEqual(["Ctrl+Alt+@"]);
  });

  it("runs nothing on a key whose control cannot act now, and moves focus to the control so it says why", async () => {
    const ran: string[] = [];
    const hand = field(
      '<button type="button" aria-disabled="true" data-cp-tip="Only the task\'s owner hands it on">Hand on</button>',
    );
    enhanceShortcuts(
      [
        {
          keys: "h",
          label: "Hand on the task",
          group: "Task",
          control: () => hand,
          run: () => ran.push("hand on"),
        },
        {
          keys: "g h",
          label: "Hand on from the board",
          group: "Task",
          control: () => hand,
          run: () => ran.push("board"),
        },
      ],
      { list: listDialog(), signal: life.signal },
    );
    expect(press({ key: "h" }).defaultPrevented).toBe(true);
    expect([ran, document.activeElement]).toEqual([[], hand]);
    hand.blur();
    await userEvent.keyboard("gh");
    expect([ran, document.activeElement]).toEqual([[], hand]);
    hand.blur();
    hand.removeAttribute("aria-disabled");
    await userEvent.keyboard("hgh");
    expect(ran).toEqual(["hand on", "board"]);
  });

  it("runs a key whose control is not on the page", () => {
    const ran: string[] = [];
    enhanceShortcuts(
      [
        {
          keys: "h",
          label: "Hand on",
          group: "Task",
          control: () => null,
          run: () => ran.push("h"),
        },
      ],
      { list: listDialog(), signal: life.signal },
    );
    press({ key: "h" });
    expect(ran).toEqual(["h"]);
  });

  it("leaves a key a focused element already took", async () => {
    const { ran } = page();
    const b = field('<button type="button">Own</button>');
    b.addEventListener("keydown", (e) => {
      e.preventDefault();
    });
    b.focus();
    await userEvent.keyboard("j");
    expect(ran).toEqual([]);
  });

  it("turns the single keys off and on, keeping the chords, and redraws the list to match", async () => {
    const { ran, keys, list } = page({ enabled: false });
    expect(drawn(list)).toEqual(["Anywhere | Command palette: [Ctrl K]"]);
    await userEvent.keyboard("j/?go{Control>}k{/Control}");
    expect(ran).toEqual(["palette"]);
    expect(list.open).toBe(false);
    keys.setEnabled(true);
    expect(drawn(list)).toHaveLength(3);
    await userEvent.keyboard("j");
    expect(ran).toEqual(["palette", "next"]);
    keys.setEnabled(false);
    await userEvent.keyboard("j");
    expect(ran).toEqual(["palette", "next"]);
  });

  it("forgets a sequence's first key once the keys turn off", async () => {
    const { ran, keys } = page();
    await userEvent.keyboard("g");
    keys.setEnabled(false);
    keys.setEnabled(true);
    await userEvent.keyboard("o");
    expect(ran).toEqual([]);
  });

  function library(): { links: HTMLAnchorElement[]; boxes: HTMLInputElement[] } {
    const list = listDialog();
    const rows = field(
      '<ul aria-label="Library">' +
        ["Frieren", "Mushishi", "Ping Pong"]
          .map(
            (t) =>
              `<li><input type="checkbox" aria-label="Select ${t}"><a href="#${t}">${t}</a></li>`,
          )
          .join("") +
        "</ul>",
    );
    const roving = enhanceRovingFocus(rows, {
      items: "a",
      orientation: "vertical",
      signal: life.signal,
    });
    enhanceShortcuts(
      [
        { keys: "j", label: "Next row", group: "Library", run: () => roving.move(1) },
        {
          keys: "k",
          label: "Previous row",
          group: "Library",
          run: () => roving.move(-1),
        },
        {
          keys: "x",
          label: "Select the row",
          group: "Library",
          run: () => {
            roving.current()?.parentElement?.querySelector("input")?.click();
          },
        },
      ],
      { list, signal: life.signal },
    );
    return { links: [...rows.querySelectorAll("a")], boxes: [...rows.querySelectorAll("input")] };
  }

  it("moves between a list's rows and selects one through its roving keys", async () => {
    const { links, boxes } = library();
    await userEvent.keyboard("j");
    expect(document.activeElement).toBe(links[0]);
    await userEvent.keyboard("jj");
    expect(document.activeElement).toBe(links[2]);
    await userEvent.keyboard("kx");
    expect(document.activeElement).toBe(links[1]);
    expect(boxes.map((b) => b.checked)).toEqual([false, true, false]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(links[2]);
  });

  it("selects the row of the checkbox focus reached by Tab, and moves on from it", async () => {
    const { links, boxes } = library();
    const after = field('<button type="button">After</button>');
    after.focus();
    // Row 1's link is the Tab stop, so Shift+Tab skips row 3's link for its checkbox.
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(document.activeElement).toBe(boxes[2]);
    await userEvent.keyboard("x");
    expect(boxes.map((b) => b.checked)).toEqual([false, false, true]);
    await userEvent.keyboard("k");
    expect(document.activeElement).toBe(links[1]);
  });

  it("leaves the list and the keys to a map already there when its signal is already aborted", () => {
    const { ran, list } = page();
    const before = drawn(list);
    const gone = AbortSignal.abort();
    const late = enhanceShortcuts(
      [{ keys: "z", label: "Zoom", group: "Other", run: () => ran.push("zoom") }],
      { list, signal: gone },
    );
    late.setEnabled(false);
    late.open();
    press({ key: "z" });
    press({ key: "j" });
    expect([drawn(list), list.open, ran]).toEqual([before, false, ["next"]]);
  });

  it("leaves the list to the map that replaced it once its signal aborts", () => {
    const list = listDialog();
    const old = new AbortController();
    const first = enhanceShortcuts(
      [{ keys: "a", label: "Old", group: "Old", run: () => undefined }],
      { list, signal: old.signal },
    );
    old.abort();
    const ran: string[] = [];
    enhanceShortcuts([{ keys: "b", label: "New", group: "New", run: () => ran.push("b") }], {
      list,
      signal: life.signal,
    });
    const now = drawn(list);
    first.setEnabled(false);
    first.open();
    press({ key: "b" });
    expect([drawn(list), list.open, ran]).toEqual([now, false, ["b"]]);
    expect(now[0]).toBe("New | New: B | This list: ?");
  });

  it("stops listening once its signal aborts", async () => {
    const { ran } = page();
    life.abort();
    await userEvent.keyboard("j");
    expect(ran).toEqual([]);
  });

  it.each([
    [[{ keys: "Foo+K" }], "unknown modifier"],
    [[{ keys: "a b c" }], "not one key or two"],
    [[{ keys: " " }], "not one key or two"],
    [[{ keys: "j" }, { keys: "J" }], "given twice"],
    [[{ keys: "n" }, { keys: "Shift+n" }, { keys: "Shift+N" }], "given twice"],
    [[{ keys: "Mod+K" }, { keys: "Ctrl+K" }], "given twice"],
    [[{ keys: "Meta+K" }, { keys: "Mod+K" }], "given twice"],
    [[{ keys: "Mod+G" }, { keys: "Ctrl+G o" }], "in a sequence"],
    [[{ keys: "g Ctrl+K" }], "in a sequence"],
    [[{ keys: "Mod+G o" }], "in a sequence"],
    [[{ keys: "Alt+G o" }], "in a sequence"],
    [[{ keys: "space" }], "not a key's name"],
    [[{ keys: "ab" }], "not a key's name"],
    [[{ keys: "Esc" }], "not a key's name"],
    [[{ keys: "Del" }], "not a key's name"],
    [[{ keys: "Arrowup" }], "not a key's name"],
    [[{ keys: "SPACE" }], "not a key's name"],
    [[{ keys: "F25" }], "not a key's name"],
    [[{ keys: "Tab" }], "moves focus"],
    [[{ keys: "Shift+Tab" }], "moves focus"],
    [[{ keys: "g Tab" }], "moves focus"],
    [[{ keys: "Shift+/" }], "Shift on a typed character"],
    [[{ keys: "Shift+?" }], "Shift on a typed character"],
    [[{ keys: "Shift+1" }], "Shift on a typed character"],
    [[{ keys: "?" }], "given twice"],
    [[{ keys: "g" }, { keys: "g o" }], "also starts a sequence"],
  ])("throws for %j", (given, says) => {
    const map = given.map((g) => ({
      ...g,
      label: "Thing",
      group: "Anywhere",
      run: () => undefined,
    }));
    expect(() => enhanceShortcuts(map, { list: listDialog(), signal: life.signal })).toThrow(
      new RegExp(says),
    );
  });

  it("reads a long run of modifiers in time, and refuses a control character as a key", () => {
    const entry = (keys: string): Shortcut => ({
      keys,
      label: "Thing",
      group: "Anywhere",
      run: () => undefined,
    });
    const start = performance.now();
    expect(() =>
      enhanceShortcuts([entry(`${"Alt+".repeat(50_000)}\n`)], {
        list: listDialog(),
        signal: life.signal,
      }),
    ).toThrow(/not a key's name/);
    expect(performance.now() - start).toBeLessThan(500);
    expect(() =>
      enhanceShortcuts([entry("Ctrl+\t")], { list: listDialog(), signal: life.signal }),
    ).toThrow(/not a key's name/);
  });

  it("takes entries with no name but their keys, and throws only when keys repeat", () => {
    const entry = (keys: string): Shortcut => ({
      keys,
      label: "Thing",
      group: "Anywhere",
      run: () => undefined,
    });
    expect(() =>
      enhanceShortcuts([entry("j"), entry("k")], { list: listDialog(), signal: life.signal }),
    ).not.toThrow();
    expect(() =>
      enhanceShortcuts([entry("j"), entry("j")], { list: listDialog(), signal: life.signal }),
    ).toThrow(/given twice/);
  });

  it("throws for a list with no .cp-keys", () => {
    const list = document.createElement("dialog");
    expect(() => enhanceShortcuts([], { list })).toThrow(TypeError);
  });
});
