import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { attributeWrites } from "../../core/test-helpers/writes.js";

import { installDialogs } from "../../overlays/dialog/dialog.js";
import { enhanceReveal, enhanceSecret, shownOnce } from "./secret.js";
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

function saved(
  state = "set",
  doc: Document = document,
): {
  form: HTMLFormElement;
  secret: HTMLElement;
  input: HTMLInputElement;
  replace: HTMLButtonElement;
  wipe: HTMLButtonElement;
  keep: HTMLButtonElement;
} {
  const form = doc.createElement("form");
  form.className = "cp";
  // Static test markup, never caller text.
  form.setHTMLUnsafe(
    `<div class="cp-field cp-secret" data-cp-state="${state}"><span class="cp-label" id="l">API key</span>` +
      '<div data-part="saved"><span class="cp-icon" data-cp-icon="lock" aria-hidden="true"></span><span data-part="state">Saved</span>' +
      '<button class="cp-button" type="button" aria-describedby="l">Replace</button>' +
      '<button class="cp-button" type="button" data-part="clear" aria-describedby="l">Clear</button>' +
      '<input type="checkbox" name="clear" value="sonarr.key" hidden></div>' +
      '<div data-part="edit"><div class="cp-input-wrap"><input class="cp-input" name="key" type="password" aria-labelledby="l"></div>' +
      '<div><button class="cp-button" type="button" data-part="keep">Keep saved value</button></div></div></div>',
  );
  doc.body.append(form);
  const secret = form.querySelector(".cp-secret") as HTMLElement;
  return {
    form,
    secret,
    input: form.querySelector("input[name='key']") as HTMLInputElement,
    replace: form.querySelector("[data-part='saved'] button") as HTMLButtonElement,
    wipe: form.querySelector("[data-part='clear']") as HTMLButtonElement,
    keep: form.querySelector("[data-part='keep']") as HTMLButtonElement,
  };
}

function looks(secret: HTMLElement): (string | boolean | null)[] {
  const wipe = secret.querySelector("[data-part='clear']") as HTMLButtonElement;
  return [
    secret.querySelector(".cp-icon")?.getAttribute("data-cp-icon") ?? null,
    secret.querySelector("[data-part='state']")?.textContent ?? null,
    secret.querySelector("[data-part='saved'] button")?.textContent ?? null,
    secret.querySelector("[data-part='keep']")?.textContent ?? null,
    wipe.hidden,
  ];
}

describe("enhanceSecret", () => {
  it("sends nothing while saved, and Replace opens an empty field with focus", async () => {
    const { form, secret, input, replace } = saved();
    enhanceSecret(secret, { signal: life.signal });
    expect(new FormData(form).has("key")).toBe(false);
    await userEvent.click(replace);
    expect(secret.dataset["cpState"]).toBe("edit");
    expect(document.activeElement).toBe(input);
    await userEvent.keyboard("new-key");
    expect(new FormData(form).get("key")).toBe("new-key");
  });

  it("goes back to Saved with what was typed dropped, says so to the form, and gives focus to Replace", async () => {
    const { form, secret, input, replace, keep } = saved();
    enhanceSecret(secret, { signal: life.signal });
    await userEvent.click(replace);
    await userEvent.keyboard("half");
    let inputs = 0;
    input.addEventListener("input", () => (inputs += 1));
    await userEvent.click(keep);
    expect(secret.dataset["cpState"]).toBe("set");
    expect([input.value, inputs]).toEqual(["", 1]);
    expect(new FormData(form).has("key")).toBe(false);
    expect(document.activeElement).toBe(replace);
  });

  it("draws each state a read answers in its own words, and offers Clear only for a stored one", () => {
    const want = {
      set: ["lock", "Saved", "Replace", "Keep saved value", false],
      not_set: ["circle-dashed", "Not set", "Set", "Cancel", true],
      unreadable: [
        "triangle-alert",
        "Saved, but it cannot be read",
        "Replace",
        "Keep saved value",
        false,
      ],
    };
    for (const [state, look] of Object.entries(want)) {
      const { secret } = saved(state);
      enhanceSecret(secret, { signal: life.signal });
      expect([state, ...looks(secret)]).toEqual([state, ...look]);
      document.body.replaceChildren();
    }
  });

  it("writes the words it is given for each state, its buttons and its error", async () => {
    const words = {
      set: "Gespeichert",
      notSet: "Nicht gesetzt",
      unreadable: "Unlesbar",
      clears: "Wird gelöscht",
      replace: "Ersetzen",
      setNew: "Setzen",
      keep: "Behalten",
      cancel: "Abbrechen",
      empty: (keep: string) => `Neuen Wert eingeben oder ${keep} wählen.`,
    };
    const seen = [];
    for (const state of ["set", "not_set", "unreadable"]) {
      const { secret } = saved(state);
      enhanceSecret(secret, { words, signal: life.signal });
      seen.push(looks(secret).slice(1, 4));
      document.body.replaceChildren();
    }
    const { form, secret, replace, wipe } = saved();
    enhanceSecret(secret, { words, signal: life.signal });
    await userEvent.click(wipe);
    seen.push([secret.querySelector("[data-part='state']")?.textContent]);
    await userEvent.click(replace);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
    });
    form.requestSubmit();
    seen.push([form.querySelector(".cp-field-error")?.textContent]);
    expect(seen).toEqual([
      ["Gespeichert", "Ersetzen", "Behalten"],
      ["Nicht gesetzt", "Setzen", "Abbrechen"],
      ["Unlesbar", "Ersetzen", "Behalten"],
      ["Wird gelöscht"],
      ["Neuen Wert eingeben oder Behalten wählen."],
    ]);
  });

  it("hands the server's state to the next call once the person has changed the view", () => {
    const { secret, replace, wipe } = saved();
    enhanceSecret(secret, { signal: life.signal });
    replace.click();
    expect(secret.dataset["cpState"]).toBe("edit");
    expect(() => enhanceSecret(secret, { signal: life.signal })).not.toThrow();
    expect(secret.dataset["cpState"]).toBe("set");
    const own = new AbortController();
    const field = enhanceSecret(secret, { signal: own.signal });
    wipe.click();
    field.read("unreadable");
    expect(secret.dataset["cpState"]).toBe("clear");
    own.abort();
    expect(secret.dataset["cpState"]).toBe("unreadable");
    enhanceSecret(secret, { signal: life.signal });
    expect([secret.dataset["cpState"], ...looks(secret)]).toEqual([
      "unreadable",
      "triangle-alert",
      "Saved, but it cannot be read",
      "Replace",
      "Keep saved value",
      false,
    ]);
  });

  it("leaves an open or cleared field as it is under a signal that has already aborted", () => {
    const { secret, replace, wipe, input } = saved();
    enhanceSecret(secret, { signal: life.signal });
    replace.click();
    expect(() => enhanceSecret(secret, { signal: AbortSignal.abort() })).not.toThrow();
    expect([secret.dataset["cpState"], input.disabled]).toEqual(["edit", false]);
    secret.querySelector<HTMLButtonElement>("[data-part='keep']")?.click();
    wipe.click();
    expect(() => enhanceSecret(secret, { signal: AbortSignal.abort() })).not.toThrow();
    expect([secret.dataset["cpState"], wipe.getAttribute("aria-pressed")]).toEqual([
      "clear",
      "true",
    ]);
  });

  it("refuses a served bad state under a signal that has already aborted", () => {
    const { secret } = saved("saved");
    const kept = secret.cloneNode(true) as HTMLElement;
    delete kept.dataset["cpState"];
    expect(() => enhanceSecret(secret, { signal: AbortSignal.abort() })).toThrow(
      new TypeError("secret: a state is set, not_set or unreadable"),
    );
    expect(secret.outerHTML).toBe(kept.outerHTML);
  });

  it("refuses a state a read does not answer, and takes only that value off the page", () => {
    const { secret } = saved("saved");
    const kept = secret.cloneNode(true) as HTMLElement;
    kept.removeAttribute("data-cp-state");
    expect(() => enhanceSecret(secret, { signal: life.signal })).toThrow(TypeError);
    expect(secret.outerHTML).toBe(kept.outerHTML);
    secret.dataset["cpState"] = "set";
    const field = enhanceSecret(secret, { signal: life.signal });
    expect(() => field.read("cleared" as "set")).toThrow(TypeError);
  });

  it("Clear sends the field's path in clear and nothing for the field, and a second press keeps it", async () => {
    const { form, secret, wipe } = saved();
    enhanceSecret(secret, { signal: life.signal });
    expect(new FormData(form).getAll("clear")).toEqual([]);
    let inputs = 0;
    form.addEventListener("input", () => (inputs += 1));
    await userEvent.click(wipe);
    expect(new FormData(form).getAll("clear")).toEqual(["sonarr.key"]);
    expect(new FormData(form).has("key")).toBe(false);
    expect([secret.dataset["cpState"], wipe.getAttribute("aria-pressed"), inputs]).toEqual([
      "clear",
      "true",
      1,
    ]);
    expect(looks(secret).slice(0, 2)).toEqual(["trash-2", "Clears when you save"]);
    await userEvent.click(wipe);
    expect(new FormData(form).getAll("clear")).toEqual([]);
    expect([secret.dataset["cpState"], wipe.getAttribute("aria-pressed"), inputs]).toEqual([
      "set",
      "false",
      2,
    ]);
  });

  it("Replace after Clear sends only the new value, never both", async () => {
    const { form, secret, replace, wipe } = saved();
    enhanceSecret(secret, { signal: life.signal });
    await userEvent.click(wipe);
    await userEvent.click(replace);
    await userEvent.keyboard("new-key");
    expect([new FormData(form).getAll("clear"), new FormData(form).get("key")]).toEqual([
      [],
      "new-key",
    ]);
  });

  it("a discard puts back the state the read answered", async () => {
    const { form, secret, input, replace, wipe } = saved();
    enhanceSecret(secret, { signal: life.signal });
    await userEvent.click(wipe);
    form.reset();
    await expect.poll(() => secret.dataset["cpState"]).toBe("set");
    expect(wipe.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(replace);
    await userEvent.keyboard("half");
    form.addEventListener("reset", (e) => e.preventDefault(), { once: true });
    form.reset();
    await new Promise((done) => setTimeout(done));
    expect([secret.dataset["cpState"], input.value]).toEqual(["edit", "half"]);
  });

  it("read shows the state a save answered and drops what waited", async () => {
    const { form, secret, input, replace, wipe } = saved();
    form.addEventListener("submit", (e) => e.preventDefault());
    const field = enhanceSecret(secret, { signal: life.signal });
    await userEvent.click(wipe);
    form.requestSubmit();
    field.read("not_set");
    expect([secret.dataset["cpState"], ...looks(secret)]).toEqual([
      "not_set",
      "circle-dashed",
      "Not set",
      "Set",
      "Cancel",
      true,
    ]);
    expect(new FormData(form).getAll("clear")).toEqual([]);
    await userEvent.click(replace);
    await userEvent.keyboard("new-key");
    input.defaultValue = "new-key";
    form.requestSubmit();
    field.read("set");
    expect([secret.dataset["cpState"], input.value, input.defaultValue, input.disabled]).toEqual([
      "set",
      "",
      "",
      true,
    ]);
  });
});

describe("enhanceSecret, its wire and its saves", () => {
  const SENTINEL = "sk-live-4242-sentinel";

  it("names no refused state in its error or the page, at the start and after a save", () => {
    const { secret } = saved(SENTINEL);
    let error: unknown;
    try {
      enhanceSecret(secret, { signal: life.signal });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(TypeError);
    expect(String(error)).not.toContain(SENTINEL);
    expect(document.body.outerHTML).not.toContain(SENTINEL);
    secret.dataset["cpState"] = "set";
    const field = enhanceSecret(secret, { signal: life.signal });
    let late: unknown;
    try {
      field.read(SENTINEL as "set");
    } catch (e) {
      late = e;
    }
    expect(late).toBeInstanceOf(TypeError);
    expect(String(late)).not.toContain(SENTINEL);
    expect(document.body.outerHTML).not.toContain(SENTINEL);
  });

  it("sends no path in clear from a box the browser restored checked", async () => {
    const { form, secret, wipe } = saved();
    const box = form.querySelector("input[name='clear']") as HTMLInputElement;
    box.checked = true;
    enhanceSecret(secret, { signal: life.signal });
    expect([
      new FormData(form).getAll("clear"),
      box.disabled,
      box.getAttribute("autocomplete"),
    ]).toEqual([[], true, "off"]);
    box.disabled = false;
    box.checked = true;
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect([new FormData(form).getAll("clear"), wipe.getAttribute("aria-pressed")]).toEqual([
      [],
      "false",
    ]);
    await userEvent.click(wipe);
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(new FormData(form).getAll("clear")).toEqual(["sonarr.key"]);
  });

  it("keeps a Clear chosen while an earlier save was busy", async () => {
    const { form, secret, input, replace, wipe } = saved();
    form.addEventListener("submit", (e) => e.preventDefault());
    const field = enhanceSecret(secret, { signal: life.signal });
    await userEvent.click(replace);
    await userEvent.keyboard("first-key");
    const sent = new FormData(form);
    form.requestSubmit();
    await userEvent.click(wipe);
    field.read("set");
    expect([sent.get("key"), secret.dataset["cpState"], input.value]).toEqual([
      "first-key",
      "clear",
      "",
    ]);
    expect(new FormData(form).getAll("clear")).toEqual(["sonarr.key"]);
    form.requestSubmit();
    field.read("not_set");
    expect([secret.dataset["cpState"], new FormData(form).getAll("clear")]).toEqual([
      "not_set",
      [],
    ]);
  });

  it("keeps a replacement typed while an earlier save was busy", async () => {
    const { form, secret, input, replace } = saved();
    form.addEventListener("submit", (e) => e.preventDefault());
    const field = enhanceSecret(secret, { signal: life.signal });
    await userEvent.click(replace);
    await userEvent.keyboard("first");
    form.requestSubmit();
    await userEvent.keyboard("-then-more");
    field.read("set");
    expect([secret.dataset["cpState"], input.value, input.disabled]).toEqual([
      "edit",
      "first-then-more",
      false,
    ]);
  });

  it("reads a save's outcome per path: kept leaves the state, replaced is set, cleared is not set", async () => {
    const { form, secret, replace, wipe } = saved("unreadable");
    form.addEventListener("submit", (e) => e.preventDefault());
    const field = enhanceSecret(secret, { signal: life.signal });
    field.saved("kept");
    expect(secret.dataset["cpState"]).toBe("unreadable");
    await userEvent.click(replace);
    await userEvent.keyboard("new-key");
    form.requestSubmit();
    field.saved("replaced");
    expect(looks(secret).slice(0, 2)).toEqual(["lock", "Saved"]);
    await userEvent.click(wipe);
    form.requestSubmit();
    field.saved("cleared");
    expect([secret.dataset["cpState"], new FormData(form).getAll("clear")]).toEqual([
      "not_set",
      [],
    ]);
    expect(() => field.saved("cleared-elsewhere" as "kept")).toThrow(TypeError);
  });

  it("stops a save with the field open and empty, and says so on the field", async () => {
    const { form, secret, input, replace } = saved();
    const other = document.createElement("input");
    other.name = "check-every";
    other.value = "30";
    form.append(other);
    let sends = 0;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      sends += 1;
    });
    enhanceSecret(secret, { signal: life.signal });
    await userEvent.click(replace);
    other.value = "45";
    form.requestSubmit();
    expect([sends, input.getAttribute("aria-invalid"), document.activeElement]).toEqual([
      0,
      "true",
      input,
    ]);
    expect(form.querySelector(".cp-field-error")?.textContent).toBe(
      "Type the new value, or choose Keep saved value.",
    );
    await userEvent.keyboard("k");
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    form.requestSubmit();
    expect(sends).toBe(1);
  });
});

describe("enhanceReveal", () => {
  it("shows and hides the text, and says whether it shows through aria-pressed", async () => {
    const input = document.createElement("input");
    input.type = "password";
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", "Show password");
    document.body.append(input, button);
    enhanceReveal(button, input, { signal: life.signal });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(button);
    expect([input.type, button.getAttribute("aria-pressed")]).toEqual(["text", "true"]);
    await userEvent.click(button);
    expect([input.type, button.getAttribute("aria-pressed")]).toEqual(["password", "false"]);
    expect(button.getAttribute("aria-label")).toBe("Show password");
  });
});

describe("shownOnce", () => {
  function shown(): { d: HTMLDialogElement; code: HTMLElement } {
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    const code = document.createElement("code");
    code.textContent = "cpk_test-key";
    const done = document.createElement("button");
    done.type = "button";
    done.textContent = "Done";
    done.addEventListener("click", () => d.close());
    d.append(code, done);
    document.body.append(d);
    return { d, code };
  }

  it("keeps the dialog on Escape until the secret is copied, saying why", async () => {
    installDialogs({ signal: life.signal });
    const { d } = shown();
    const once = shownOnce(d.querySelector("code") as HTMLElement, {
      dialog: d,
      signal: life.signal,
    });
    d.showModal();
    await userEvent.keyboard("{Escape}");
    expect(d.open).toBe(true);
    await expect
      .poll(() => d.querySelector('[aria-live="polite"]')?.textContent)
      .toBe("Copy it first. It is not shown again.");
    once.copied();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => d.open).toBe(false);
  });

  it("clears the secret when the dialog closes and when the page is hidden", () => {
    const { d, code } = shown();
    shownOnce(code, { dialog: d, signal: life.signal });
    d.showModal();
    (d.querySelector("button") as HTMLButtonElement).click();
    return expect
      .poll(() => code.textContent)
      .toBe("")
      .then(() => {
        code.textContent = "cpk_again";
        dispatchEvent(new PageTransitionEvent("pagehide"));
        expect(code.textContent).toBe("");
      });
  });
});

describe("enhanceSecret and shownOnce in a second document", () => {
  it("drops a restored Clear when its own page is shown from the cache", () => {
    const { doc, win } = frame();
    const { form, secret } = saved("set", doc);
    const box = form.querySelector("input[name='clear']") as HTMLInputElement;
    enhanceSecret(secret, { signal: life.signal });
    box.disabled = false;
    box.checked = true;
    win.dispatchEvent(new win.PageTransitionEvent("pageshow", { persisted: true }));
    expect(new FormData(form).getAll("clear")).toEqual([]);
  });

  it("clears a field's secret when its own page is hidden", () => {
    const { doc, win } = frame();
    const input = doc.createElement("input");
    input.value = "cpk_test-key";
    doc.body.append(input);
    shownOnce(input, { signal: life.signal });
    win.dispatchEvent(new win.PageTransitionEvent("pagehide"));
    expect(input.value).toBe("");
  });
});

describe("enhanceSecret and shownOnce write only what changed", () => {
  it("rewrites no disabled state, look or default value on a read of the state it shows", async () => {
    const { secret } = saved();
    const field = enhanceSecret(secret, { signal: life.signal });
    field.read("set");
    const writes = await attributeWrites(secret, () => {
      field.read("set");
    }, ["disabled", "value", "data-cp-state", "data-cp-icon"]);
    expect(writes).toEqual([]);
  });

  it("rewrites no default value when the page is hidden again", async () => {
    const input = document.createElement("input");
    input.value = "sk-live-4242";
    document.body.append(input);
    shownOnce(input, { signal: life.signal });
    dispatchEvent(new Event("pagehide"));
    const writes = await attributeWrites(input, () => {
      dispatchEvent(new Event("pagehide"));
    }, ["value"]);
    expect([writes, input.value]).toEqual([[], ""]);
  });
});
