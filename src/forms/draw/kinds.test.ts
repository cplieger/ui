import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { server, userEvent } from "vitest/browser";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { form, type Saving } from "./form.js";
import type { Field } from "./fields.js";
import type { SecretState, Values } from "./model.js";

useSystemSheet();

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
});

/** Shows one field, and gives what a save of it sends. */
const one = (
  field: Field,
  data: Values,
  secrets: Record<string, SecretState> = {},
): (() => Promise<Saving | undefined>) => {
  let sent: Saving | undefined;
  form(host, {
    name: "One",
    fields: [field],
    submit: "Save",
    save: (saving) => {
      sent = saving;
      return Promise.resolve(undefined);
    },
    signal: life.signal,
  }).show({ data, secrets });
  return async () => {
    sent = undefined;
    host.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
    await new Promise((done) => setTimeout(done));
    return sent;
  };
};
const control = <E extends HTMLElement = HTMLInputElement>(what = "input"): E =>
  host.querySelector(`[data-field] ${what}`) as E;
const type = (text: string, what = "input"): void => {
  const el = control(what);
  el.focus();
  el.value = text;
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
const error = (): string | undefined => host.querySelector(".cp-field-error")?.textContent;
const choices = (n: number): { value: string; text: string }[] =>
  Array.from({ length: n }, (_, i) => ({ value: `v${String(i)}`, text: `Choice ${String(i)}` }));

describe("a text", () => {
  it("brings the keyboard of its format, or a box of lines", () => {
    one({ name: "a", label: "A", kind: "text", format: "url", example: "http://nas" }, { a: "" });
    expect([control().type, control().placeholder]).toEqual(["url", "http://nas"]);
    host.replaceChildren();
    one({ name: "a", label: "A", kind: "text", lines: 4 }, { a: "x\ny" });
    expect(control<HTMLTextAreaElement>("textarea").rows).toBe(4);
    expect(control("textarea").value).toBe("x\ny");
  });

  it.each([
    ["192.168.1.20:8989", "http://192.168.1.20:8989"],
    ["172.31.0.4", "http://172.31.0.4"],
    ["172.32.0.4", "https://172.32.0.4"],
    ["8.8.8.8", "https://8.8.8.8"],
    ["sonarr:8989/tv", "http://sonarr:8989/tv"],
    ["nas.local", "http://nas.local"],
    ["nas.fritz.box", "http://nas.fritz.box"],
    ["100.100.1.2:8989", "http://100.100.1.2:8989"],
    ["100.128.1.2", "https://100.128.1.2"],
    ["nas.home.arpa:8989", "http://nas.home.arpa:8989"],
    ["[fd00::1]:8989", "http://[fd00::1]:8989"],
    ["[0:0:0:0:0:0:0:1]:8989", "http://[0:0:0:0:0:0:0:1]:8989"],
    ["[2001:db8::1]:8989", "https://[2001:db8::1]:8989"],
    ["[nas]:8989", "[nas]:8989"],
    ["sonarr.example.org/tv?a=1", "https://sonarr.example.org/tv?a=1"],
    ["local.example.org", "https://local.example.org"],
    ["https://sonarr.example.org", "https://sonarr.example.org"],
    ["HTTP://nas", "HTTP://nas"],
    ["http:/nas", "http:/nas"],
    ["ftp://nas", "ftp://nas"],
    ["//nas", "//nas"],
    ["mailto:ada@example.org", "mailto:ada@example.org"],
    ["urn:isbn:1", "urn:isbn:1"],
    ["my nas:8989", "my nas:8989"],
    ["ada:secret@nas:8989", "ada:secret@nas:8989"],
    ["", ""],
  ])("shows the whole address of %j when one leaves it", async (typed, whole) => {
    const save = one({ name: "a", label: "A", kind: "text", format: "url" }, { a: "" });
    type(typed);
    expect(control().value).toBe(typed);
    control().dispatchEvent(new Event("change", { bubbles: true }));
    expect(control().value).toBe(whole);
    expect((await save())?.values["a"] ?? "").toBe(whole);
  });

  it("completes an address before Enter saves it", async () => {
    let sent: Saving | undefined;
    form(host, {
      name: "One",
      fields: [{ name: "a", label: "A", kind: "text", format: "url" }],
      submit: "Save",
      save: (saving) => {
        sent = saving;
        return Promise.resolve(undefined);
      },
      signal: life.signal,
    }).show({ data: { a: "" } });
    await userEvent.type(control(), "nas:8989{Enter}");
    await expect.poll(() => sent?.values).toEqual({ a: "http://nas:8989" });
  });

  it("completes an address that a phone keeps in focus while the button is pressed", async () => {
    const save = one({ name: "a", label: "A", kind: "text", format: "url" }, { a: "" });
    type("nas:8989");
    expect((await save())?.values).toEqual({ a: "http://nas:8989" });
    expect(control().value).toBe("http://nas:8989");
  });

  it("leaves a text of no format as it is typed", () => {
    one({ name: "a", label: "A", kind: "text" }, { a: "" });
    type("nas:8989");
    control().dispatchEvent(new Event("change", { bubbles: true }));
    expect(control().value).toBe("nas:8989");
  });

  it("says when it is too long", async () => {
    const save = one({ name: "a", label: "A", kind: "text", most: 3 }, { a: "" });
    type("four");
    expect(await save()).toBeUndefined();
    expect(error()).toBe("Use at most 3 characters.");
    type("abc");
    expect((await save())?.values).toEqual({ a: "abc" });
  });
});

describe("a choice", () => {
  it("stands beside the others up to six, and in a menu from seven on", () => {
    one({ name: "a", label: "A", kind: "choice", choices: choices(6) }, { a: "v1" });
    expect(host.querySelector("fieldset > legend")?.textContent).toBe("A");
    expect(host.querySelectorAll("input[type=radio]")).toHaveLength(6);
    expect(control("input:checked").value).toBe("v1");
    host.replaceChildren();
    one({ name: "a", label: "A", kind: "choice", choices: choices(7) }, { a: "v1" });
    const select = control<HTMLSelectElement>("select");
    expect([select.labels[0]?.textContent, select.value, select.options.length]).toEqual([
      "A",
      "v1",
      7,
    ]);
  });

  it("is searched for among more than 15", () => {
    one({ name: "a", label: "A", kind: "choice", choices: choices(15) }, { a: "v1" });
    expect(host.querySelectorAll("select")).toHaveLength(1);
    host.replaceChildren();
    one({ name: "a", label: "A", kind: "choice", choices: choices(16) }, { a: "v1" });
    expect(control().getAttribute("role")).toBe("combobox");
  });

  it("is one set for the keyboard, in each form by itself", () => {
    one({ name: "a", label: "A", kind: "choice", choices: choices(2) }, { a: "v0" });
    const other = host.cloneNode() as HTMLElement;
    document.body.append(other);
    const names = new Set([...host.querySelectorAll("input")].map((el) => el.name));
    expect(names.size).toBe(1);
    expect([...names][0]).not.toBe("a");
    other.remove();
  });

  it("keeps a stored value that is no choice in view, and sends it", async () => {
    const save = one({ name: "a", label: "A", kind: "choice", choices: choices(7) }, { a: "old" });
    expect(control<HTMLSelectElement>("select").selectedOptions[0]?.textContent).toBe(
      "old: No longer there",
    );
    expect((await save())?.values).toEqual({ a: "old" });
    const select = control<HTMLSelectElement>("select");
    select.value = "v2";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect((await save())?.values).toEqual({ a: "v2" });
  });
});

describe("several choices", () => {
  it("go out in the order they stand in, with what is no choice any more", async () => {
    const save = one(
      { name: "a", label: "A", kind: "choices", choices: choices(3) },
      { a: ["v2", "old"] },
    );
    const boxes = [...host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    expect(boxes.map((b) => b.checked)).toEqual([false, false, true, true]);
    boxes[0]?.click();
    expect((await save())?.values).toEqual({ a: ["old", "v0", "v2"] });
    boxes[2]?.click();
    expect((await save())?.values).toEqual({ a: ["old", "v0"] });
  });
});

describe("a number", () => {
  it("steps as fine as its step and what stands there", () => {
    one({ name: "a", label: "A", kind: "number", step: 0.1, min: 0 }, { a: 0.25 });
    const [less, more] = [...host.querySelectorAll<HTMLButtonElement>(".cp-stepper button")];
    more?.click();
    expect(control().value).toBe("0.35");
    less?.click();
    less?.click();
    less?.click();
    less?.click();
    expect(control().value).toBe("0");
  });

  it("begins at the least there can be, and may be left empty", async () => {
    const save = one({ name: "a", label: "A", kind: "number", min: 5 }, {});
    expect(control().value).toBe("");
    host.querySelectorAll<HTMLButtonElement>(".cp-stepper button")[1]?.click();
    expect(control().value).toBe("5");
    type("");
    expect((await save())?.values["a"]).toBeUndefined();
    expect(error()).toBeUndefined();
  });

  it("has its thousands apart where it counts something, but not while somebody is in it", async () => {
    const field = { name: "a", label: "A", kind: "number", unit: "lines", max: 1_000_000 } as const;
    const save = one(field, { a: 100_000 });
    expect(control().value).toBe("100,000");
    host.querySelector<HTMLButtonElement>(".cp-stepper button")?.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(control());
    expect(control().value).toBe("100000");
    // Whoever comes by keyboard has all of it marked, and types over it.
    await userEvent.keyboard("250000");
    expect(control().value).toBe("250000");
    await userEvent.keyboard("{ArrowUp}");
    expect(control().value).toBe("250001");
    await userEvent.tab();
    expect(control().value).toBe("250,001");
    expect((await save())?.values).toEqual({ a: 250_001 });
    control().focus();
    await userEvent.keyboard("{End}00");
    control().blur();
    await new Promise((done) => setTimeout(done));
    expect(error()).toBe("Enter 1,000,000 or less.");
  });

  it("has plain digits for as long as somebody is in it, whoever changes the number", () => {
    const field = { name: "a", label: "A", kind: "number", unit: "lines" } as const;
    one(field, { a: 1_234_567 });
    const input = control();
    input.focus();
    input.setSelectionRange(3, 5, "backward");
    host.querySelectorAll<HTMLButtonElement>(".cp-stepper button")[1]?.click();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("1234568");
    type("  ");
    input.blur();
    expect(input.value).toBe("");
  });

  // WebKit puts it itself, after the event of a script's focus.
  const placed = it.skipIf(server.browser === "webkit");
  placed("leaves the place in the number where somebody has come into it", () => {
    one({ name: "a", label: "A", kind: "number", unit: "lines" }, { a: -1_234_567.5 });
    const input = control();
    expect(input.value).toBe("-1,234,567.5");
    for (const [from, to, marked] of [
      [3, 7, "234"],
      [0, 12, "-1234567.5"],
      [7, 7, ""],
    ] as const) {
      input.setSelectionRange(from, to);
      input.focus();
      expect(input.value).toBe("-1234567.5");
      const [start, end] = [input.selectionStart ?? 0, input.selectionEnd ?? 0];
      expect(input.value.slice(start, end)).toBe(marked);
      expect(input.value.slice(0, start)).toBe(["", "-1", "-1234"][[0, 3, 7].indexOf(from)]);
      input.blur();
    }
  });

  describe("on a page in another language", () => {
    const { lang } = document.documentElement;
    afterEach(() => {
      document.documentElement.lang = lang;
    });

    it.each(["de", "fr", "de-CH", "en-IN", "en"])(
      "in %s, a number typed as it was shown is the same number",
      async (language) => {
        document.documentElement.lang = language;
        const field = { name: "a", label: "A", kind: "number", unit: "lines" } as const;
        const save = one(field, { a: 1_234_567 });
        const seen = control().value;
        expect(seen).toBe(new Intl.NumberFormat(language).format(1_234_567));
        // A press of the mouse, in every browser.
        await userEvent.click(control());
        expect(control().value).toBe("1234567");
        await userEvent.fill(control(), "7");
        await userEvent.fill(control(), seen);
        expect((await save())?.values).toEqual({ a: 1_234_567 });
      },
    );

    it("a fraction is no thousand when somebody types at its end", async () => {
      document.documentElement.lang = "de";
      const save = one({ name: "a", label: "A", kind: "number", step: 0.001 }, { a: 1.12 });
      await userEvent.click(control());
      await userEvent.keyboard("{End}5");
      expect(control().value).toBe("1,125");
      expect((await save())?.values).toEqual({ a: 1.125 });
    });
  });

  it("writes one that is a name as it is typed", async () => {
    one({ name: "port", label: "Port", kind: "number", max: 65_535 }, { port: 18_451 });
    expect(control().value).toBe("18451");
    type("70000");
    control().blur();
    await new Promise((done) => setTimeout(done));
    expect(error()).toBe("Enter 65535 or less.");
  });

  it("takes a zero for a number and not for nothing", async () => {
    const save = one({ name: "a", label: "A", kind: "number", needed: true }, { a: 3 });
    type("0");
    expect((await save())?.values).toEqual({ a: 0 });
  });
});

describe("an amount", () => {
  it("holds the small unit, and names its limits in words", async () => {
    const save = one(
      {
        name: "a",
        label: "A",
        kind: "amount",
        of: "ms",
        unit: "min",
        min: 60_000,
        max: 86_400_000,
      },
      { a: 5_400_000 },
    );
    expect(control().value).toBe("90");
    type("2 days");
    expect(await save()).toBeUndefined();
    expect(error()).toBe("Enter 1 min to 1440 min.");
    type("1 h 30 min");
    expect((await save())?.values).toEqual({ a: 5_400_000 });
  });
});

describe("a time", () => {
  const reload = (): boolean => dispatchEvent(new Event("beforeunload", { cancelable: true }));

  it("that is half filled in is a change, and is not sent", async () => {
    const save = one({ name: "a", label: "A", kind: "time" }, { a: "" });
    await userEvent.click(control());
    await userEvent.keyboard("10");
    expect(control().value).toBe("");
    expect(reload()).toBe(false);
    expect(await save()).toBeUndefined();
    expect(error()).toBe("Enter a time, such as 14:30.");
    expect(control().validity.badInput).toBe(true);
  });

  it("that is half filled in says so once one leaves it", async () => {
    one({ name: "a", label: "A", kind: "time" }, { a: "" });
    await userEvent.click(control());
    await userEvent.keyboard("10");
    host.querySelector<HTMLButtonElement>("button[type=submit]")?.focus();
    expect(error()).toBe("Enter a time, such as 14:30.");
    expect(control().validity.badInput).toBe(true);
  });

  it("can be emptied part by part", async () => {
    const save = one({ name: "a", label: "A", kind: "time" }, { a: "04:17" });
    control().focus();
    await userEvent.keyboard("{Delete}{ArrowRight}{Delete}{ArrowRight}{Delete}");
    expect(control().validity.badInput).toBe(false);
    expect((await save())?.values).toEqual({ a: "" });
    expect(error()).toBeUndefined();
  });

  it("goes out as it stands", async () => {
    const save = one({ name: "a", label: "A", kind: "time" }, { a: "04:17" });
    expect([control().type, control().value]).toEqual(["time", "04:17"]);
    type("05:00");
    expect((await save())?.values).toEqual({ a: "05:00" });
  });
});

describe("tokens", () => {
  const press = (key: string): void => {
    control(".cp-tokens > input").dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true }),
    );
  };

  it("take one with Enter, and take one away", async () => {
    const save = one({ name: "a", label: "A", kind: "tokens" }, { a: ["x"] });
    type("y", ".cp-tokens > input");
    press("Enter");
    expect((await save())?.values).toEqual({ a: ["x", "y"] });
    host.querySelector<HTMLButtonElement>(".cp-token button")?.click();
    await new Promise((done) => setTimeout(done, 250));
    expect((await save())?.values).toEqual({ a: ["y"] });
  });

  it("send what was typed without an Enter", async () => {
    const save = one({ name: "a", label: "A", kind: "tokens" }, { a: ["x"] });
    type("y", ".cp-tokens > input");
    expect((await save())?.values).toEqual({ a: ["x", "y"] });
    expect(control(".cp-tokens > input").value).toBe("");
  });

  it("show another set that comes from the server", () => {
    const f = form(host, {
      name: "One",
      fields: [{ name: "a", label: "A", kind: "tokens" }],
      save: () => Promise.resolve(undefined),
      signal: life.signal,
    });
    const said = (): (string | null)[] =>
      [...host.querySelectorAll(".cp-token")].map((t) => t.textContent);
    f.show({ data: { a: ["x", "y"] } });
    f.show({ data: { a: ["y", "z"] } });
    expect(said()).toEqual(["y", "z"]);
    f.show({ data: { a: [] } });
    expect(said()).toEqual([]);
  });
});

describe("a long secret", () => {
  it("gets a box, whose text no browser remembers", async () => {
    const save = one(
      { name: "a", label: "Key file", kind: "secret", long: true },
      {},
      { a: "not_set" },
    );
    host.querySelector<HTMLButtonElement>("[data-field] button")?.click();
    type("-----BEGIN\nKEY", "textarea");
    expect(control("textarea").getAttribute("autocomplete")).toBe("off");
    expect((await save())?.values).toEqual({ a: "-----BEGIN\nKEY" });
  });

  it("can be removed only where nothing needs it", () => {
    const buttons = (): (string | null)[] =>
      [...host.querySelectorAll("[data-field] button")].map((b) => b.textContent);
    one({ name: "a", label: "Key", kind: "secret" }, {}, { a: "usable" });
    expect(buttons()).toEqual(["Replace", "Remove"]);
    host.replaceChildren();
    one({ name: "a", label: "Key", kind: "secret", needed: true }, {}, { a: "usable" });
    expect(buttons()).toEqual(["Replace"]);
  });

  it("is to be typed again where the server cannot use it", () => {
    one({ name: "a", label: "Key", kind: "secret" }, {}, { a: "again" });
    expect(host.textContent).toContain("Type it again");
  });
});

it("draws sixty fields for each letter in less than a frame", () => {
  const fields: Field[] = Array.from({ length: 60 }, (_, i) => ({
    name: `f${String(i)}`,
    label: `Field ${String(i)}`,
    kind: i % 3 === 0 ? "text" : "yes",
    when: (now) => now["f0"] !== "hide",
  }));
  fields[0] = { name: "f0", label: "First", kind: "text" };
  one(fields[0], {});
  host.replaceChildren();
  form(host, {
    name: "Many",
    fields,
    save: () => Promise.resolve(undefined),
    signal: life.signal,
  }).show({ data: {} });
  type("warm");
  const from = performance.now();
  for (let i = 0; i < 20; i++) {
    type(`text ${String(i)}`);
  }
  const each = (performance.now() - from) / 20;
  expect(host.querySelectorAll("[data-field]")).toHaveLength(60);
  console.info(`60 fields: ${each.toFixed(1)} ms for a letter`);
  expect(each).toBeLessThan(100);
});

describe("what describes a control", () => {
  const words = (el: Element): string[] =>
    (el.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "");

  it("has the unit of a number and of an amount", () => {
    one({ name: "a", label: "A", kind: "number", unit: "days", help: "At the most." }, { a: 1 });
    expect(words(control())).toEqual(["days", "At the most."]);
    host.replaceChildren();
    one({ name: "a", label: "A", kind: "amount", of: "bytes", unit: "GB" }, { a: 1e9 });
    expect(words(control())).toEqual(["GB"]);
  });

  it("has the error of a secret that must be set", async () => {
    const save = one({ name: "a", label: "Key", kind: "secret", needed: true }, {});
    expect(await save()).toBeUndefined();
    expect(document.activeElement).toBe(control());
    expect(words(control())).toEqual(["Fill this in."]);
  });

  it("asks no single choice of a set to be filled in", () => {
    one({ name: "a", label: "A", kind: "choice", choices: choices(2), needed: true }, { a: "v0" });
    expect(control().hasAttribute("aria-required")).toBe(false);
  });
});
