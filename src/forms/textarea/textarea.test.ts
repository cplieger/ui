import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { enhanceTextarea, utf8Length } from "./textarea.js";
import { frame } from "../../core/test-helpers/frame.js";
import { reported } from "../../feedback/test-helpers/reported.js";
import { imeKey } from "../../core/ime/test-helpers/sequence.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function area(
  value = "",
  doc: Document = document,
): { a: HTMLTextAreaElement; count: HTMLElement } {
  const a = doc.createElement("textarea");
  a.id = "note";
  a.setAttribute("aria-label", "Note");
  a.value = value;
  const count = doc.createElement("span");
  doc.body.append(a, count);
  return { a, count };
}

describe("enhanceTextarea", () => {
  it("counts the characters against the limit and describes the area by the count", () => {
    const { a, count } = area("Dual audio");
    enhanceTextarea(a, { max: 20, count, signal: life.signal });
    expect(count.textContent).toBe("10 / 20");
    expect(a.getAttribute("aria-describedby")).toBe(count.id);
  });

  it("keeps the page's description beside the count, and takes only the count out once its signal aborts", () => {
    const { a, count } = area("Dual audio");
    a.setAttribute("aria-describedby", "note-hint");
    const own = new AbortController();
    enhanceTextarea(a, { max: 20, count, signal: own.signal });
    expect(a.getAttribute("aria-describedby")).toBe(`note-hint ${count.id}`);
    own.abort();
    expect(a.getAttribute("aria-describedby")).toBe("note-hint");
  });

  it("marks the area invalid and the count over once past the limit, and clears both under it", async () => {
    const { a, count } = area("12345");
    enhanceTextarea(a, { max: 6, count, signal: life.signal });
    a.focus();
    await userEvent.keyboard("{End}67");
    expect([a.getAttribute("aria-invalid"), count.hasAttribute("data-cp-over")]).toEqual([
      "true",
      true,
    ]);
    await userEvent.keyboard("{Backspace}");
    expect([a.hasAttribute("aria-invalid"), count.hasAttribute("data-cp-over")]).toEqual([
      false,
      false,
    ]);
    expect(count.textContent).toBe("6 / 6");
  });

  it("counts with no limit, and gives each count its own id", () => {
    const { a, count } = area("abc");
    const second = area("de");
    enhanceTextarea(a, { count, signal: life.signal });
    enhanceTextarea(second.a, { count: second.count, signal: life.signal });
    expect(count.textContent).toBe("3");
    expect(count.id).not.toBe(second.count.id);
    expect(second.a.getAttribute("aria-describedby")).toBe(second.count.id);
  });

  it("ends the first call on a second one, which sends its form once and clears the first's mark", async () => {
    const form = document.createElement("form");
    const { a, count } = area("12345");
    form.append(a, count, document.createElement("button"));
    document.body.append(form);
    let sent = 0;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      sent++;
    });
    enhanceTextarea(a, { max: 6, count, submitOnModEnter: true, signal: life.signal });
    a.focus();
    await userEvent.keyboard("{End}67");
    expect(a.getAttribute("aria-invalid")).toBe("true");
    enhanceTextarea(a, { max: 6, count, submitOnModEnter: true, signal: life.signal });
    expect(a.getAttribute("aria-describedby")).toBe(count.id);
    await userEvent.keyboard("{Backspace}");
    expect([a.hasAttribute("aria-invalid"), count.textContent]).toEqual([false, "6 / 6"]);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(sent).toBe(1);
  });

  it("takes its limit's marks and its height back once its signal aborts", async () => {
    const { a, count } = area("12345");
    a.style.blockSize = "5rem";
    const own = new AbortController();
    enhanceTextarea(a, { max: 4, count, signal: own.signal });
    a.focus();
    await userEvent.keyboard("{End}{Enter}6{Enter}7{Enter}8");
    expect([a.getAttribute("aria-invalid"), count.hasAttribute("data-cp-over")]).toEqual([
      "true",
      true,
    ]);
    own.abort();
    expect([
      a.hasAttribute("aria-invalid"),
      count.hasAttribute("data-cp-over"),
      a.style.blockSize,
    ]).toEqual([false, false, "5rem"]);
  });

  it("leaves an error a form check set while the text is within the limit", async () => {
    const { a, count } = area("ok");
    a.setAttribute("aria-invalid", "true");
    enhanceTextarea(a, { max: 10, count, signal: life.signal });
    a.focus();
    await userEvent.keyboard("{End}!");
    expect(a.getAttribute("aria-invalid")).toBe("true");
  });

  it("counts, marks and sizes its form's text again after an uncancelled reset", async () => {
    const { a, count } = area("ok");
    // The markup's text, which a reset puts back.
    a.defaultValue = "ok";
    const form = document.createElement("form");
    form.append(a, count);
    document.body.append(form);
    enhanceTextarea(a, { max: 6, count, signal: life.signal });
    const first = a.offsetHeight;
    const shown = (): (string | boolean | null)[] => [
      count.textContent,
      a.getAttribute("aria-invalid"),
      count.hasAttribute("data-cp-over"),
    ];
    a.focus();
    await userEvent.keyboard("{End}{Enter}a{Enter}b{Enter}c{Enter}d{Enter}e");
    expect(shown()).toEqual(["12 / 6", "true", true]);
    // Where the engine sizes the area itself, its height follows the text
    // with no script.
    const grows = CSS.supports("field-sizing", "content");
    if (!grows) {
      expect(a.offsetHeight).toBeGreaterThan(first);
    }
    form.reset();
    await expect.poll(shown).toEqual(["2 / 6", null, false]);
    if (!grows) {
      expect(a.offsetHeight).toBe(first);
    }
    // A cancelled reset counts nothing again: a script's text, set with no
    // input event, stays uncounted.
    await userEvent.keyboard("{End}12345");
    a.value = "x";
    form.addEventListener("reset", (e) => {
      e.preventDefault();
    });
    form.reset();
    await new Promise((done) => setTimeout(done, 20));
    expect(shown()).toEqual(["7 / 6", "true", true]);
  });

  it("takes the count's words from the caller", () => {
    const { a, count } = area("abc");
    enhanceTextarea(a, {
      max: 10,
      count,
      words: (n, m) => `${String((m ?? 0) - n)} left`,
      signal: life.signal,
    });
    expect(count.textContent).toBe("7 left");
  });

  it("takes the defaults in place of a words or measure that throws, and reports it", async () => {
    const errors = reported();
    const { a, count } = area("12345");
    const fault = new Error("no words");
    enhanceTextarea(a, {
      max: 6,
      count,
      measure: () => {
        throw fault;
      },
      words: () => {
        throw fault;
      },
      signal: life.signal,
    });
    a.focus();
    await userEvent.keyboard("{End}67");
    expect([count.textContent, a.getAttribute("aria-invalid")]).toEqual(["7 / 6", "true"]);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((e) => e === fault)).toBe(true);
  });

  it("counts what measure counts, such as the UTF-8 bytes a body limit sees", async () => {
    expect([utf8Length("a"), utf8Length("é"), utf8Length("€"), utf8Length("😀")]).toEqual([
      1, 2, 3, 4,
    ]);
    expect([utf8Length("\ud800"), utf8Length("\udc00x")]).toEqual([3, 4]);
    const { a, count } = area("né");
    enhanceTextarea(a, { max: 4, count, measure: utf8Length, signal: life.signal });
    expect(count.textContent).toBe("3 / 4");
    a.focus();
    await userEvent.keyboard("{End}é");
    expect([count.textContent, a.getAttribute("aria-invalid")]).toEqual(["5 / 4", "true"]);
  });

  it("sends its form through the default button on Ctrl or Meta Enter, and only then", async () => {
    const form = document.createElement("form");
    const { a } = area("Hello");
    const send = document.createElement("button");
    send.textContent = "Send";
    form.append(a, send);
    document.body.append(form);
    const submitters: (HTMLElement | null)[] = [];
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submitters.push(e.submitter);
    });
    enhanceTextarea(a, { submitOnModEnter: true, signal: life.signal });
    a.focus();
    a.setSelectionRange(5, 5);
    await userEvent.keyboard("{Enter}");
    expect([submitters.length, a.value]).toEqual([0, "Hello\n"]);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    expect(submitters).toEqual([send, send]);
    expect(a.value).toBe("Hello\n");
    send.disabled = true;
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(submitters).toHaveLength(2);
  });

  it("leaves an input method's Ctrl Enter to it, in WebKit's order too", () => {
    const form = document.createElement("form");
    const { a } = area("Hello");
    form.append(a, document.createElement("button"));
    document.body.append(form);
    let sent = 0;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      sent++;
    });
    enhanceTextarea(a, { submitOnModEnter: true, signal: life.signal });
    expect([imeKey(a, "Enter", { ctrlKey: true }).defaultPrevented, sent]).toEqual([false, 0]);
  });

  it("leaves Ctrl Enter alone without submitOnModEnter", async () => {
    const form = document.createElement("form");
    const { a } = area("");
    form.append(a, document.createElement("button"));
    document.body.append(form);
    let sent = 0;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      sent++;
    });
    enhanceTextarea(a, { signal: life.signal });
    a.focus();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(sent).toBe(0);
  });

  it("sends once for a held Ctrl Enter", () => {
    const form = document.createElement("form");
    const { a } = area("Hello");
    form.append(a, document.createElement("button"));
    document.body.append(form);
    let sent = 0;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      sent++;
    });
    enhanceTextarea(a, { submitOnModEnter: true, signal: life.signal });
    const key = (repeat: boolean) =>
      a.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, repeat, cancelable: true }),
      );
    key(false);
    expect(key(true)).toBe(false);
    key(true);
    expect(sent).toBe(1);
  });
});

describe("enhanceTextarea in a second document", () => {
  it("submits its form by the default button on Ctrl+Enter", () => {
    const { doc, win } = frame();
    const form = doc.createElement("form");
    const send = doc.createElement("button");
    send.textContent = "Send";
    const { a, count } = area("Hi", doc);
    form.append(a, send);
    doc.body.append(form);
    const by: (HTMLElement | null)[] = [];
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      by.push(e.submitter);
    });
    enhanceTextarea(a, { count, submitOnModEnter: true, signal: life.signal });
    a.dispatchEvent(
      new win.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }),
    );
    expect(by).toEqual([send]);
  });
});
