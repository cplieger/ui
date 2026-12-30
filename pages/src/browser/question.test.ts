import type { FieldRefusal } from "@cplieger/ui/form";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { closeDialog, installDialogs } from "../../../src/overlays/dialog/dialog.js";
import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import { fillIn, showOnce, type Asking } from "./question.ts";

useSystemSheet();

let life: AbortController;
beforeEach(() => {
  life = new AbortController();
  installDialogs({ signal: life.signal });
});
afterEach(() => {
  life.abort();
  vi.restoreAllMocks();
});

const dialog = (): HTMLDialogElement => document.querySelector("dialog[open]")!;
const button = (name: string): HTMLButtonElement =>
  [...dialog().querySelectorAll("button")].find((one) => one.textContent === name)!;
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 3000 });

describe("a question that is filled in", () => {
  const asking = (send: Asking["send"]): Asking => ({
    title: "Drop it?",
    text: "It goes to the closed ones.",
    press: "Drop",
    danger: true,
    facts: [{ label: "Owner", value: "kim" }],
    fields: [{ name: "note", label: "Note", kind: "text" }],
    start: {},
    send,
  });

  test("has the first field under the fingers, and ends once that is taken", async () => {
    const send = vi.fn(() => Promise.resolve(undefined));
    const over = fillIn(asking(send), life.signal);
    expect(dialog().getAttribute("aria-label")).toBe("Drop it?");
    expect(dialog().textContent).toContain("It goes to the closed ones.OwnerkimNote");
    await until(() => expect(document.activeElement?.matches("input")).toBe(true));
    await userEvent.keyboard("old{Enter}");
    expect(await over).toBe(true);
    expect(send).toHaveBeenCalledExactlyOnceWith({ note: "old" });
    expect(document.querySelector("dialog")).toBeNull();
  });

  test("shows in red what cannot be taken back", () => {
    void fillIn(
      asking(() => Promise.resolve(undefined)),
      life.signal,
    );
    expect(button("Drop").dataset["tone"]).toBe("danger");
  });

  test("is not closed by Escape or Cancel while it is being sent", async () => {
    let answer: (why: readonly FieldRefusal[] | undefined) => void = () => undefined;
    const send = () => new Promise<readonly FieldRefusal[] | undefined>((ok) => (answer = ok));
    const over = fillIn(asking(send), life.signal);
    button("Drop").click();
    await until(() => expect(button("Drop").getAttribute("aria-busy")).toBe("true"));
    await userEvent.keyboard("{Escape}");
    button("Cancel").click();
    expect(dialog()).not.toBeNull();
    answer([{ field: "note", text: "Say why." }]);
    await until(() => expect(dialog().textContent).toContain("Say why."));
    await userEvent.keyboard("{Escape}");
    expect(await over).toBe(false);
  });

  test("that the page closes while it is being sent waits for what came of it", async () => {
    let answer: (why: undefined) => void = () => undefined;
    const over = fillIn(
      asking(() => new Promise((ok) => (answer = ok))),
      life.signal,
    );
    button("Drop").click();
    await until(() => expect(button("Drop").getAttribute("aria-busy")).toBe("true"));
    closeDialog(dialog());
    let isOver = false;
    void over.then(() => (isOver = true));
    await new Promise((later) => setTimeout(later, 50));
    expect(isOver).toBe(false);
    answer(undefined);
    expect(await over).toBe(true);
  });

  test("that the page closed before a refusal came is over, for a message to say why", async () => {
    let answer: (why: readonly FieldRefusal[]) => void = () => undefined;
    const over = fillIn(
      asking(() => new Promise((ok) => (answer = ok))),
      life.signal,
    );
    button("Drop").click();
    await until(() => expect(button("Drop").getAttribute("aria-busy")).toBe("true"));
    closeDialog(dialog());
    answer([{ field: "note", text: "Say why." }]);
    expect(await over).toBe(true);
  });

  test("ends unanswered with the page, and is not asked after it", async () => {
    const send = vi.fn();
    const over = fillIn(asking(send), life.signal);
    life.abort();
    expect(await over).toBe(false);
    expect(await fillIn(asking(send), life.signal)).toBe(false);
    expect(document.querySelector("dialog")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("what is shown once", () => {
  const once = {
    title: "The key is made",
    facts: [
      { label: "Name", value: "deploy", secret: false },
      { label: "Key", value: "made-up", secret: true },
    ],
  };

  test("is not closed by chance before its secret was copied", async () => {
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const over = showOnce(once, life.signal);
    expect(dialog().textContent).toContain("Copy it before you close this.");
    expect(dialog().querySelector("dl")?.textContent).toBe("Namedeploy");
    await userEvent.keyboard("{Escape}");
    await new Promise((later) => setTimeout(later, 100));
    expect(dialog()).not.toBeNull();
    button("Copy").click();
    await until(() => expect(write).toHaveBeenCalledWith("made-up"));
    await until(() => expect(button("Copy").dataset["asyncStatus"]).toBe("success"));
    await userEvent.keyboard("{Escape}");
    await over;
    expect(document.body.textContent).not.toContain("made-up");
  });

  test("leaves no secret on a page that the browser keeps", async () => {
    const over = showOnce(once, life.signal);
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect(dialog().textContent).not.toContain("made-up");
    button("Done").click();
    await over;
  });

  test("goes when a person says that they are done, or the page is hidden", async () => {
    const over = showOnce(once, life.signal);
    button("Done").click();
    await over;
    const other = showOnce(once, life.signal);
    closeDialog(dialog());
    await other;
    expect(document.querySelector("dialog")).toBeNull();
  });
});
