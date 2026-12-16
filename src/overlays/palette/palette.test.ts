import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { installDialogs } from "../dialog/dialog.js";
import { enhancePalette, type Palette } from "./palette.js";
import { frame } from "../../core/test-helpers/frame.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
});

function page(doc: Document = document): {
  palette: Palette;
  opener: HTMLButtonElement;
  dialog: HTMLDialogElement;
  field: HTMLInputElement;
  empty: HTMLElement;
  ran: string[];
} {
  const root = doc.createElement("div");
  // Static test markup, never caller text.
  root.setHTMLUnsafe(
    '<button type="button" id="opener" commandfor="palette" command="show-modal">Open</button>' +
      '<dialog class="cp-dialog cp-palette" id="palette" aria-label="Command palette">' +
      '<div class="cp-palette-field"><input aria-label="Search actions"></div>' +
      '<ul role="listbox" aria-label="Actions">' +
      '<li class="cp-list-row" role="option"><span>Go to the library</span><kbd>G L</kbd></li>' +
      '<li class="cp-list-row" role="option"><span>Go to releases</span><kbd>G R</kbd></li>' +
      '<li class="cp-list-row" role="option"><span>Open settings</span></li></ul>' +
      '<p class="cp-empty" hidden>No action matches.</p></dialog>',
  );
  doc.body.append(root);
  const dialog = root.querySelector("dialog") as HTMLDialogElement;
  const ran: string[] = [];
  installDialogs({ signal: life.signal });
  const palette = enhancePalette(dialog, {
    onRun: (o) => ran.push(o.querySelector("span")?.textContent ?? ""),
    signal: life.signal,
  });
  return {
    palette,
    opener: root.querySelector("#opener") as HTMLButtonElement,
    dialog,
    field: root.querySelector("input") as HTMLInputElement,
    empty: root.querySelector(".cp-empty") as HTMLElement,
    ran,
  };
}

const shown = (dialog: HTMLDialogElement): string[] =>
  [...dialog.querySelectorAll<HTMLElement>('[role="option"]:not([hidden]) > span')].map(
    (s) => s.textContent,
  );
const active = (field: HTMLInputElement): string | undefined =>
  document.getElementById(field.getAttribute("aria-activedescendant") ?? "")?.querySelector("span")
    ?.textContent;

describe("enhancePalette", () => {
  it("opens with its field focused, every action shown and the first active", () => {
    const { palette, dialog, field } = page();
    palette.open();
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("role")).toBe("combobox");
    expect(field.getAttribute("aria-expanded")).toBe("true");
    expect(shown(dialog)).toEqual(["Go to the library", "Go to releases", "Open settings"]);
    expect(active(field)).toBe("Go to the library");
  });

  it("narrows by an action's words, not its keys, and runs the active one on Enter", async () => {
    const { opener, dialog, field, ran } = page();
    await userEvent.click(opener);
    await userEvent.keyboard("go");
    expect(shown(dialog)).toEqual(["Go to the library", "Go to releases"]);
    await userEvent.keyboard("{ArrowDown}");
    expect(active(field)).toBe("Go to releases");
    await userEvent.keyboard("{Enter}");
    expect(ran).toEqual(["Go to releases"]);
    await expect.poll(() => dialog.open).toBe(false);
    await userEvent.click(opener);
    await userEvent.keyboard("gl");
    expect(shown(dialog)).toEqual([]);
  });

  it("shows the actions that start with the text first, runs the first on Enter, and opens in the list's order", async () => {
    const { opener, dialog, ran } = page();
    await userEvent.click(opener);
    await userEvent.keyboard("se");
    expect(shown(dialog)).toEqual(["Open settings", "Go to releases"]);
    await userEvent.keyboard("{Enter}");
    expect(ran).toEqual(["Open settings"]);
    await expect.poll(() => dialog.open).toBe(false);
    expect(shown(dialog)).toEqual(["Go to the library", "Go to releases", "Open settings"]);
  });

  it("runs an action pressed, and opens again with its field empty", async () => {
    const { opener, dialog, field, ran } = page();
    await userEvent.click(opener);
    await userEvent.keyboard("set");
    await userEvent.click(dialog.querySelector('[role="option"]:not([hidden])') as HTMLElement);
    expect(ran).toEqual(["Open settings"]);
    await expect.poll(() => dialog.open).toBe(false);
    await userEvent.click(opener);
    expect(field.value).toBe("");
    expect(shown(dialog)).toHaveLength(3);
  });

  it("shows and says its empty words while nothing matches", async () => {
    installAnnouncer({ signal: life.signal });
    const { opener, dialog, empty } = page();
    await userEvent.click(opener);
    await userEvent.keyboard("zzz");
    expect(empty.hidden).toBe(false);
    await expect
      .poll(() => dialog.querySelector('[data-cp-politeness="polite"]')?.textContent)
      .toBe("No action matches.");
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}");
    expect(empty.hidden).toBe(true);
  });

  it("closes on Escape, giving focus back to its opener", async () => {
    const { opener, dialog } = page();
    await userEvent.click(opener);
    await userEvent.keyboard("go{Escape}");
    await expect.poll(() => dialog.open).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("throws without a field or a listbox", () => {
    const d = document.createElement("dialog");
    expect(() => enhancePalette(d, { onRun: () => undefined })).toThrow(TypeError);
  });
});

describe("enhancePalette in a second document", () => {
  it("narrows by an action's words, not its keys", () => {
    const { doc, win } = frame();
    const { palette, dialog, field } = page(doc);
    palette.open();
    field.value = "g l";
    field.dispatchEvent(new win.InputEvent("input", { bubbles: true }));
    expect(shown(dialog)).toEqual([]);
  });
});
