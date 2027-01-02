import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { enhanceCopy } from "./copy.js";
import { frame } from "../../core/test-helpers/frame.js";

let life = new AbortController();
let sheet: HTMLLinkElement;

beforeAll(async () => {
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve) => sheet.addEventListener("load", resolve, { once: true }));
  document.head.append(sheet);
  await loaded;
  document.documentElement.classList.add("cp");
});

afterAll(() => {
  sheet.remove();
  document.documentElement.classList.remove("cp");
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  vi.restoreAllMocks();
  getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

function key(doc: Document = document): { code: HTMLElement; button: HTMLButtonElement } {
  const box = doc.createElement("div");
  box.className = "cp-code";
  // Static test markup, never caller text.
  box.setHTMLUnsafe(
    '<code>cpk_test-key</code><button class="cp-button cp-copy" type="button">Copy</button>',
  );
  doc.body.append(box);
  return {
    code: box.querySelector("code") as HTMLElement,
    button: box.querySelector("button") as HTMLButtonElement,
  };
}

const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;

describe("enhanceCopy", () => {
  it("writes the text, turns the button done and says Copied, only once the write happened", async () => {
    installAnnouncer({ signal: life.signal });
    const written: string[] = [];
    vi.spyOn(Clipboard.prototype, "writeText").mockImplementation(async (t) => {
      written.push(t);
    });
    const { code, button } = key();
    enhanceCopy(button, { source: code, signal: life.signal });
    await userEvent.click(button);
    await expect.poll(() => button.getAttribute("data-async-status")).toBe("success");
    expect(written).toEqual(["cpk_test-key"]);
    await expect.poll(polite).toBe("Copied");
    expect(button.textContent).toBe("Copy");
  });

  it("selects the text and names the copy keys when the clipboard refuses", async () => {
    vi.spyOn(Clipboard.prototype, "writeText").mockRejectedValue(
      new DOMException("denied", "NotAllowedError"),
    );
    const { code, button } = key();
    enhanceCopy(button, { source: code, signal: life.signal });
    await userEvent.click(button);
    const hint = () => code.parentElement?.nextElementSibling as HTMLElement;
    await expect.poll(() => hint().hidden).toBe(false);
    expect(hint().textContent).toMatch(/^Selected\. Press (Ctrl\+C|⌘C) to copy\.$/);
    expect(getSelection()?.toString()).toBe("cpk_test-key");
    expect(button.hasAttribute("data-async-status")).toBe(false);
  });

  it("copies a text that is not on the page, and its words are the caller's", async () => {
    installAnnouncer({ signal: life.signal });
    const written: string[] = [];
    vi.spyOn(Clipboard.prototype, "writeText").mockImplementation(async (t) => {
      written.push(t);
    });
    const { button } = key();
    enhanceCopy(button, {
      text: () => "https://feed.example/rss",
      copied: "Feed address copied",
      signal: life.signal,
    });
    await userEvent.click(button);
    await expect.poll(polite).toBe("Feed address copied");
    expect(written).toEqual(["https://feed.example/rss"]);
  });

  it("puts a text that is not on the page in the hint, selected, when the clipboard refuses", async () => {
    vi.spyOn(Clipboard.prototype, "writeText").mockRejectedValue(
      new DOMException("denied", "NotAllowedError"),
    );
    const { button } = key();
    enhanceCopy(button, { text: () => "https://feed.example/rss", signal: life.signal });
    await userEvent.click(button);
    const hint = () => button.parentElement?.nextElementSibling as HTMLElement;
    await expect.poll(() => hint().hidden).toBe(false);
    expect(hint().querySelector("code")?.textContent).toBe("https://feed.example/rss");
    expect(getSelection()?.toString()).toBe("https://feed.example/rss");
  });

  it("tells the page after a written copy, and not after a refused one", async () => {
    let copies = 0;
    const write = vi.spyOn(Clipboard.prototype, "writeText").mockResolvedValue(undefined);
    const { code, button } = key();
    enhanceCopy(button, { source: code, onCopy: () => (copies += 1), signal: life.signal });
    await userEvent.click(button);
    await expect.poll(() => copies).toBe(1);
    write.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    await userEvent.click(button);
    await expect
      .poll(() => (code.parentElement?.nextElementSibling as HTMLElement).hidden)
      .toBe(false);
    expect(copies).toBe(1);
  });

  it.each([
    ["written", (w: PromiseWithResolvers<undefined>) => w.resolve(undefined)],
    [
      "refused",
      (w: PromiseWithResolvers<undefined>) =>
        w.reject(new DOMException("denied", "NotAllowedError")),
    ],
  ])(
    "shows, says and selects nothing for a write %s after its signal aborted",
    async (_how, settle) => {
      installAnnouncer({ signal: life.signal });
      const write = Promise.withResolvers<undefined>();
      const asked = vi.spyOn(Clipboard.prototype, "writeText").mockReturnValue(write.promise);
      let copies = 0;
      const own = new AbortController();
      const { code, button } = key();
      // The page's own hint stays in the page after the abort.
      const hint = document.createElement("p");
      hint.hidden = true;
      document.body.append(hint);
      enhanceCopy(button, { source: code, hint, onCopy: () => (copies += 1), signal: own.signal });
      await userEvent.click(button);
      expect(asked).toHaveBeenCalledOnce();
      own.abort();
      settle(write);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect([button.hasAttribute("data-async-status"), copies, polite() ?? ""]).toEqual([
        false,
        0,
        "",
      ]);
      expect([getSelection()?.toString(), hint.hidden, hint.textContent]).toEqual(["", true, ""]);
    },
  );

  // WCAG 4.1.2: a stop the keys reach is a named region, and a key that fits
  // has nothing to scroll, so it is no stop.
  it("makes the machine text a named region the keys reach only while it overflows its box", async () => {
    const field = document.createElement("div");
    field.className = "cp-field";
    // Static test markup, never caller text.
    field.setHTMLUnsafe(
      '<span class="cp-label" id="key-l">API key, shown once</span><div class="cp-code" role="group" aria-labelledby="key-l"><code>cpk_9a1f43b2e07d4c55a8</code><button class="cp-button cp-copy" type="button">Copy</button></div>',
    );
    field.style.inlineSize = "40rem";
    document.body.append(field);
    const code = field.querySelector("code") as HTMLElement;
    const button = field.querySelector("button") as HTMLButtonElement;
    enhanceCopy(button, { source: code, signal: life.signal });
    const stop = () => [code.tabIndex, code.getAttribute("role")];
    await expect.poll(stop).toEqual([-1, null]);
    field.style.inlineSize = "8rem";
    await expect.poll(stop).toEqual([0, "region"]);
    await expect.element(code).toHaveRole("region");
    await expect.element(code).toHaveAccessibleName("API key, shown once");
    field.style.inlineSize = "40rem";
    await expect.poll(stop).toEqual([-1, null]);
    expect(code.hasAttribute("aria-labelledby")).toBe(false);
    code.textContent = "cpk_".padEnd(400, "9");
    await expect.poll(stop).toEqual([0, "region"]);
    life.abort();
    expect([...code.attributes].map((a) => a.name)).toEqual([]);
  });

  it("names the machine text's region by its box's own label when it has no labelling element", async () => {
    const box = document.createElement("div");
    box.className = "cp-code";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Feed address");
    // Static test markup, never caller text.
    box.setHTMLUnsafe(
      `<code>${"https://feed.example/".padEnd(300, "x")}</code><button class="cp-button cp-copy" type="button">Copy</button>`,
    );
    box.style.inlineSize = "12rem";
    document.body.append(box);
    const code = box.querySelector("code") as HTMLElement;
    enhanceCopy(box.querySelector("button") as HTMLButtonElement, {
      source: code,
      signal: life.signal,
    });
    await expect.poll(() => code.tabIndex).toBe(0);
    await expect.element(code).toHaveAccessibleName("Feed address");
  });

  it("keeps a source's own stop and name, and puts them back once it fits and once its signal aborts", async () => {
    const box = document.createElement("div");
    box.className = "cp-code";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Feed address");
    // Static test markup, never caller text.
    box.setHTMLUnsafe(
      '<code tabindex="-1" role="log" aria-label="Recovery codes">x</code><button class="cp-button cp-copy" type="button">Copy</button>',
    );
    box.style.inlineSize = "40rem";
    document.body.append(box);
    const code = box.querySelector("code") as HTMLElement;
    enhanceCopy(box.querySelector("button") as HTMLButtonElement, {
      source: code,
      signal: life.signal,
    });
    const own = () => [...code.attributes].map((a) => `${a.name}=${a.value}`);
    const before = ["tabindex=-1", "role=log", "aria-label=Recovery codes"];
    code.textContent = "x".repeat(400);
    await expect.poll(() => code.tabIndex).toBe(0);
    expect(code.getAttribute("role")).toBe("region");
    await expect.element(code).toHaveAccessibleName("Recovery codes");
    code.textContent = "x";
    await expect.poll(own).toEqual(before);
    code.textContent = "x".repeat(400);
    await expect.poll(() => code.tabIndex).toBe(0);
    life.abort();
    expect(own()).toEqual(before);
  });

  it("keeps a name the page gives the source later, through overflow, a fit and teardown", async () => {
    const box = document.createElement("div");
    box.className = "cp-code";
    box.style.inlineSize = "12rem";
    // Static test markup, never caller text.
    box.setHTMLUnsafe(
      '<code aria-label="Key A">x</code><button class="cp-button cp-copy" type="button">Copy</button>',
    );
    document.body.append(box);
    const code = box.querySelector("code") as HTMLElement;
    enhanceCopy(box.querySelector("button") as HTMLButtonElement, {
      source: code,
      signal: life.signal,
    });
    code.textContent = "x".repeat(400);
    await expect.poll(() => code.tabIndex).toBe(0);
    code.setAttribute("aria-label", "Key B");
    code.textContent = "y".repeat(400);
    await expect.element(code).toHaveAccessibleName("Key B");
    expect(code.getAttribute("aria-label")).toBe("Key B");
    code.textContent = "y";
    await expect.poll(() => code.hasAttribute("tabindex")).toBe(false);
    // A `<code>` that fits is no region, so its name waits.
    expect(code.getAttribute("aria-label")).toBeNull();
    code.textContent = "y".repeat(400);
    await expect.poll(() => code.tabIndex).toBe(0);
    await expect.element(code).toHaveAccessibleName("Key B");
    life.abort();
    expect([...code.attributes].map((a) => `${a.name}=${a.value}`)).toEqual(["aria-label=Key B"]);
  });

  it("keeps a stop and role the page gives a source that fits, when its signal aborts at once", () => {
    const { code, button } = key();
    enhanceCopy(button, { source: code, signal: life.signal });
    code.setAttribute("tabindex", "-1");
    code.setAttribute("role", "log");
    life.abort();
    expect([code.getAttribute("tabindex"), code.getAttribute("role")]).toEqual(["-1", "log"]);
  });

  it("follows its box's name while the text overflows", async () => {
    const box = document.createElement("div");
    box.className = "cp-code";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Feed address");
    // Static test markup, never caller text.
    box.setHTMLUnsafe(
      `<code>${"https://feed.example/".padEnd(300, "x")}</code><button class="cp-button cp-copy" type="button">Copy</button>`,
    );
    box.style.inlineSize = "12rem";
    document.body.append(box);
    const code = box.querySelector("code") as HTMLElement;
    enhanceCopy(box.querySelector("button") as HTMLButtonElement, {
      source: code,
      signal: life.signal,
    });
    await expect.poll(() => code.tabIndex).toBe(0);
    box.setAttribute("aria-label", "Old feed address");
    await expect.poll(() => code.getAttribute("aria-label")).toBe("Old feed address");
    await expect.element(code).toHaveAccessibleName("Old feed address");
    box.removeAttribute("aria-label");
    await expect.poll(() => code.hasAttribute("aria-label")).toBe(false);
  });

  it("needs a source or a text, and removes the hint it made once its signal aborts", () => {
    const { code, button } = key();
    expect(() => enhanceCopy(button, {})).toThrow(TypeError);
    enhanceCopy(button, { source: code, signal: life.signal });
    expect(document.querySelectorAll(".cp-help")).toHaveLength(1);
    life.abort();
    expect(document.querySelectorAll(".cp-help")).toHaveLength(0);
  });
});

describe("enhanceCopy in a second document", () => {
  it("selects the text in its own page when the clipboard refuses", async () => {
    vi.spyOn(Clipboard.prototype, "writeText").mockRejectedValue(
      new DOMException("denied", "NotAllowedError"),
    );
    const { doc } = frame();
    const { code, button } = key(doc);
    enhanceCopy(button, { source: code, signal: life.signal });
    button.click();
    const hint = () => code.parentElement?.nextElementSibling as HTMLElement;
    await expect.poll(() => hint().hidden).toBe(false);
    expect(doc.getSelection()?.toString()).toBe("cpk_test-key");
  });
});
