import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { showSecret } from "./shown.js";
import { reduceMotion } from "./test-helpers/motion.js";
import { defaultAccountWords } from "./words.js";

const SPEC = { title: "Your new key", label: "Key", secret: "cpk_live_example" };

beforeEach(reduceMotion);

afterEach(() => {
  document.body.replaceChildren();
});

describe("showSecret held until saved", () => {
  const HELD = {
    ...SPEC,
    title: "Your recovery code",
    saved: { label: "I saved this code", first: "Save the code first." },
  };

  it("keeps the code through a script's direct submission until the box is checked", async () => {
    const shown = showSecret(HELD, defaultAccountWords);
    const dialog = document.querySelector<HTMLDialogElement>("dialog.cp-dialog")!;
    const code = dialog.querySelector("code")!;
    const done = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Done")!;
    done.form?.submit();
    expect(dialog.open).toBe(true);
    expect(code.textContent).toBe(HELD.secret);

    done.click();
    expect(dialog.open).toBe(true);
    expect(code.textContent).toBe(HELD.secret);

    dialog.querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
    done.click();
    await expect(shown).resolves.toBeUndefined();
    expect(code.textContent).toBe("");
  });
});

describe("showSecret and its signal", () => {
  it("shows nothing and resolves when the signal has already aborted", async () => {
    const shown = showSecret(SPEC, defaultAccountWords, AbortSignal.abort());
    expect(document.querySelector("dialog")).toBeNull();
    await expect(shown).resolves.toBeUndefined();
  });

  it("closes the dialog and resolves when the signal aborts while it is open", async () => {
    const life = new AbortController();
    const shown = showSecret(SPEC, defaultAccountWords, life.signal);
    expect(document.querySelector<HTMLDialogElement>("dialog.cp-dialog")?.open).toBe(true);
    life.abort();
    await expect(shown).resolves.toBeUndefined();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog")).toBeNull();
    });
  });
});
