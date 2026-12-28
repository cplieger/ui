import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formDialog } from "./dialogs.js";
import { refuse } from "./test-helpers/fake.js";
import { reduceMotion } from "./test-helpers/motion.js";
import { submitsNatively } from "./test-helpers/native.js";
import { defaultAccountWords } from "./words.js";

const SPEC = {
  title: "Rename this key",
  submit: "Rename",
  busy: "Renaming…",
  done: "Renamed",
  words: defaultAccountWords,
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

describe("formDialog's form", () => {
  it("never submits natively, whatever its caller listens for", async () => {
    const d = formDialog(SPEC);
    const password = document.createElement("input");
    password.type = "password";
    password.name = "password";
    password.value = "correct horse";
    d.stack.append(password);
    expect(await submitsNatively(d.form)).toBe(false);
    await d.close();
  });
});

describe("formDialog as it closes", () => {
  it("counts as busy and runs no work from close() until it has closed", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const d = formDialog(SPEC);
    expect(d.busy()).toBe(false);
    kept.push(d.close());
    expect(d.busy()).toBe(true);
    const work = vi.fn(() => Promise.resolve(true));
    await expect(d.run(work, () => true)).resolves.toBeUndefined();
    await d.closed;
    expect(work).not.toHaveBeenCalled();
    await Promise.all(kept);
  });
});

describe("formDialog and a rate limit", () => {
  it("holds its button through the wait an answer names, and leaves every other answer to its caller", async () => {
    const d = formDialog(SPEC);
    const submit = d.form.querySelector<HTMLButtonElement>("button[type='submit']")!;
    expect(d.waits(refuse(429, "rate_limited"))).toBe(false);
    expect(d.waits(refuse(503, "auth_busy", undefined, { "Retry-After": "30" }))).toBe(false);
    expect(submit.hasAttribute("aria-disabled")).toBe(false);
    expect(d.waits(refuse(429, "rate_limited", undefined, { "Retry-After": "30" }))).toBe(true);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    expect(d.form.textContent).toContain("Too many attempts. Try again in 0:30.");
    await d.close();
  });
});
