import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { showSecret } from "./shown.js";
import { reduceMotion } from "./test-helpers/motion.js";
import { defaultAccountWords } from "./words.js";

const SPEC = { title: "Your new key", label: "Key", secret: "cpk_live_example" };

beforeEach(reduceMotion);

afterEach(() => {
  document.body.replaceChildren();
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
