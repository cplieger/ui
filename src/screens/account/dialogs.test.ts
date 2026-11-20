import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formDialog } from "./dialogs.js";
import { reduceMotion } from "./test-helpers/motion.js";

const SPEC = {
  title: "Rename this key",
  submit: "Rename",
  busy: "Renaming…",
  done: "Renamed",
  cancel: "Cancel",
};

beforeEach(reduceMotion);

afterEach(() => {
  document.body.replaceChildren();
});

describe("formDialog and its signal", () => {
  it("opens nothing and settles closed when the signal has already aborted", async () => {
    const d = formDialog({ ...SPEC, signal: AbortSignal.abort() });
    expect(document.querySelector("dialog")).toBeNull();
    await expect(d.closed).resolves.toBeUndefined();
  });

  it("closes the dialog when the signal aborts while it is open", async () => {
    const life = new AbortController();
    const d = formDialog({ ...SPEC, signal: life.signal });
    expect(document.querySelector<HTMLDialogElement>("dialog.cp-dialog")?.open).toBe(true);
    life.abort();
    await expect(d.closed).resolves.toBeUndefined();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog")).toBeNull();
    });
  });
});
