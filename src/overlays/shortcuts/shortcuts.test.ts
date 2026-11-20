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
    { id: "search", keys: "/", label: "Search", group: "Anywhere", run: () => ran.push("search") },
    {
      id: "palette",
      keys: "Mod+K",
      label: "Command palette",
      group: "Anywhere",
      run: () => ran.push("palette"),
    },
    {
      id: "overview",
      keys: "g o",
      label: "Go to the overview",
      group: "Go to",
      run: () => ran.push("overview"),
    },
    {
      id: "library",
      keys: "g l",
      label: "Go to the library",
      group: "Go to",
      run: () => ran.push("library"),
    },
    { id: "next", keys: "j", label: "Next row", group: "Library", run: () => ran.push("next") },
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
    await userEvent.keyboard("{Meta>}k{/Meta}");
    expect(ran).toEqual(["search", "next", "palette", "overview", "palette"]);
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
      id: keys,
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
      id: keys,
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
      keys.map((k) => ({ id: k, keys: k, label: k, group: "Go to", run: () => ran.push(k) })),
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

    const press = (init: KeyboardEventInit): void => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
    };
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
      id: keys,
      keys,
      label: keys,
      group: "Anywhere",
      run: () => ran.push(keys),
    });
    enhanceShortcuts([entry("PageDown"), entry("F24"), entry("Shift+Tab")], {
      list: listDialog(),
      signal: life.signal,
    });
    await userEvent.keyboard("{PageDown}{Shift>}{Tab}{/Shift}");
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "F24", bubbles: true }));
    expect(ran).toEqual(["PageDown", "Shift+Tab", "F24"]);
  });

  it("names Space as Space, and leaves Space to a focused control it presses", async () => {
    const ran: string[] = [];
    const list = listDialog();
    enhanceShortcuts(
      [
        {
          id: "play",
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
    ['<div role="menu"><button role="menuitem" type="button">One</button></div>'],
    ['<div role="listbox" aria-label="Pick"><div role="option" tabindex="0">One</div></div>'],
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

  it("answers nothing during an input method's composition", () => {
    const { ran } = page();
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", isComposing: true, bubbles: true }),
    );
    expect(ran).toEqual([]);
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
        { id: "next", keys: "j", label: "Next row", group: "Library", run: () => roving.move(1) },
        {
          id: "previous",
          keys: "k",
          label: "Previous row",
          group: "Library",
          run: () => roving.move(-1),
        },
        {
          id: "select",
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
    [[{ keys: "Shift+/" }], "Shift on a typed character"],
    [[{ keys: "Shift+?" }], "Shift on a typed character"],
    [[{ keys: "Shift+1" }], "Shift on a typed character"],
    [[{ keys: "?" }], "given twice"],
    [[{ keys: "g" }, { keys: "g o" }], "also starts a sequence"],
  ])("throws for %j", (given, says) => {
    const map = given.map((g, i) => ({
      id: String(i),
      ...g,
      label: "Thing",
      group: "Anywhere",
      run: () => undefined,
    }));
    expect(() => enhanceShortcuts(map, { list: listDialog(), signal: life.signal })).toThrow(
      new RegExp(says),
    );
  });

  it.each([
    [["a", "b", "a"], 'id "a" is given twice'],
    [["a", "shortcuts-list"], 'id "shortcuts-list" is given twice'],
    [["a", ""], "an entry has no id"],
  ])("throws for the ids %j, since the person's own keys are kept by id", (ids, says) => {
    const map = ids.map((id, i) => ({
      id,
      keys: ["j", "k", "l"][i] ?? "m",
      label: "Thing",
      group: "Anywhere",
      run: () => undefined,
    }));
    expect(() => enhanceShortcuts(map, { list: listDialog(), signal: life.signal })).toThrow(
      new RegExp(says),
    );
  });

  it("throws for a list with no .cp-keys", () => {
    const list = document.createElement("dialog");
    expect(() => enhanceShortcuts([], { list })).toThrow(TypeError);
  });
});
