import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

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

describe("showSecret and a page about to close", () => {
  /** Whether the browser asks before it closes or reloads the page. */
  const asks = (): boolean => !dispatchEvent(new Event("beforeunload", { cancelable: true }));

  it("asks until the secret is copied", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.resolve() } });
    const kept = [showSecret(SPEC, defaultAccountWords)];
    expect(asks()).toBe(true);
    await userEvent.click(document.querySelector("dialog .cp-copy")!);
    await vi.waitFor(() => {
      expect(asks()).toBe(false);
    });
    document.querySelector("dialog")!.close();
    await Promise.all(kept);
    vi.unstubAllGlobals();
  });

  it("asks until the person says that they saved the code, and no more once it has closed", async () => {
    const saved = { label: "I saved this code", first: "Save the code first." };
    const kept = [showSecret({ ...SPEC, saved }, defaultAccountWords)];
    expect(asks()).toBe(true);
    const check = document.querySelector("dialog input[type=checkbox]")!;
    await userEvent.click(check);
    expect(asks()).toBe(false);
    await userEvent.click(check);
    expect(asks()).toBe(true);
    await userEvent.click(check);
    expect(asks()).toBe(false);
    document.querySelector("dialog")!.close();
    await Promise.all(kept);
    kept.push(showSecret(SPEC, defaultAccountWords));
    const code = document.querySelector("dialog code")!;
    document.querySelector("dialog")!.close();
    await Promise.all(kept);
    expect(asks()).toBe(false);
    // A listener left behind would hear the old text: closing took it away.
    code.textContent = SPEC.secret;
    expect(asks()).toBe(false);
  });

  it("asks no more once the page was hidden, which took the secret away", async () => {
    const kept = showSecret(SPEC, defaultAccountWords);
    dispatchEvent(new PageTransitionEvent("pagehide"));
    expect(document.querySelector("dialog code")?.textContent).toBe("");
    expect(asks()).toBe(false);
    document.querySelector("dialog")!.close();
    await kept;
  });
});

describe("showSecret's download", () => {
  it("goes with the code's text when the page is hidden", async () => {
    const kept: PromiseLike<unknown>[] = [];
    kept.push(showSecret({ ...SPEC, download: "key.txt" }, defaultAccountWords));
    const dialog = document.querySelector<HTMLDialogElement>("dialog.cp-dialog")!;
    const link = dialog.querySelector<HTMLAnchorElement>("a[download]")!;
    const href = link.href;
    dispatchEvent(new PageTransitionEvent("pagehide"));
    expect(dialog.querySelector("code")?.textContent).toBe("");
    expect(dialog.querySelector("a[download]")).toBeNull();
    await expect(fetch(href)).rejects.toThrow();
    dialog.close();
    await Promise.all(kept);
  });
});
