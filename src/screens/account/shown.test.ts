import { afterEach, beforeEach, describe, expect, it } from "vitest";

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
