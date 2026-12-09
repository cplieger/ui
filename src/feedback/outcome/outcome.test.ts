import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { installAnnouncer } from "../announce/announce.js";
import { reported } from "../test-helpers/reported.js";
import { enhanceOutcome, type OutcomeOptions, type OutcomeResult } from "./outcome.js";

let life = new AbortController();
let sheet: HTMLLinkElement;

beforeAll(async () => {
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
});

afterAll(() => {
  sheet.remove();
  document.documentElement.classList.remove("cp");
});

beforeEach(() => {
  installAnnouncer({ signal: life.signal });
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

interface Deferred {
  readonly promise: Promise<OutcomeResult>;
  resolve(result: OutcomeResult): void;
  reject(reason: unknown): void;
}

function deferred(): Deferred {
  return Promise.withResolvers<OutcomeResult>();
}

async function until(check: () => boolean, ms = 2000): Promise<void> {
  const end = performance.now() + ms;
  while (!check()) {
    if (performance.now() > end) {
      throw new Error("timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const said = (politeness: "polite" | "assertive"): string =>
  document.querySelector(`[aria-live="${politeness}"]`)?.textContent ?? "";

const PINNED: OutcomeResult = { href: "#arid", words: "Downloaded · Pinned" };

/** The cell's Retry: the control the module adds beside the button. */
const retryIn = (cell: HTMLTableCellElement): HTMLButtonElement =>
  cell.querySelector(".cp-outcome > button:last-of-type") as HTMLButtonElement;

/** A table row with its Download in the actions cell, and a button after
 *  the table to move focus to. */
function row(): {
  cell: HTMLTableCellElement;
  button: HTMLButtonElement;
  after: HTMLButtonElement;
} {
  document.body.insertAdjacentHTML(
    "beforeend",
    '<table class="cp-table"><tbody><tr><td>[Arid] Frieren S01E04</td><td data-col="actions"><span class="cp-outcome">' +
      '<button class="cp-button" data-size="sm" type="button"><span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>' +
      '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span><span class="cp-roll">Download</span></button>' +
      '</span></td></tr></tbody></table><button type="button" id="after">After</button>',
  );
  return {
    cell: document.querySelector("td[data-col]") as HTMLTableCellElement,
    button: document.querySelector("td button") as HTMLButtonElement,
    after: document.querySelector("#after") as HTMLButtonElement,
  };
}

function wire(button: HTMLButtonElement, extra: Partial<OutcomeOptions> = {}): Deferred[] {
  const calls: Deferred[] = [];
  enhanceOutcome(button, {
    run: () => {
      const d = deferred();
      calls.push(d);
      return d.promise;
    },
    words: { busy: "Downloading…" },
    signal: life.signal,
    ...extra,
  });
  return calls;
}

describe("enhanceOutcome", () => {
  it("runs busy and focusable, then the link to the result takes the cell and focus", async () => {
    const { cell, button } = row();
    const calls = wire(button);
    button.focus();
    button.click();
    button.click();
    expect(calls).toHaveLength(1);
    await until(() => button.getAttribute("aria-busy") === "true");
    expect(button.disabled).toBe(false);
    expect(button.querySelector(".cp-roll")?.textContent).toContain("Downloading…");
    expect(document.activeElement).toBe(button);
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    const link = cell.querySelector(":scope > .cp-outcome > a") as HTMLAnchorElement;
    expect([button.inert, retryIn(cell).inert]).toEqual([true, true]);
    expect(getComputedStyle(button).visibility).toBe("hidden");
    expect(link.getAttribute("href")).toBe("#arid");
    expect(link.textContent).toBe("Downloaded · Pinned");
    expect(link.querySelector('.cp-icon[aria-hidden="true"]')?.getAttribute("data-cp-icon")).toBe(
      "circle-check",
    );
    expect(document.activeElement).toBe(link);
    await until(() => said("polite") === "Downloaded · Pinned");
  });

  it("says the app's words for a success", async () => {
    const { button } = row();
    const calls = wire(button, {
      words: { busy: "Downloading…", said: (r) => `${r.words.split(" · ")[0] ?? ""} and pinned.` },
    });
    button.click();
    calls[0]?.resolve(PINNED);
    await until(() => said("polite") !== "");
    expect(said("polite")).toBe("Downloaded and pinned.");
  });

  it("settles a failure into its failed state above Retry, which takes focus", async () => {
    const { cell, button } = row();
    const calls = wire(button, {
      words: {
        busy: "Downloading…",
        failedSaid: (reason) =>
          `Download failed: ${(reason as Error).message.replace(/^\w/, (c) => c.toLowerCase())}`,
      },
    });
    button.focus();
    button.click();
    calls[0]?.reject(new Error("The provider timed out."));
    await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
    const state = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    const retry = retryIn(cell);
    expect([button.inert, retry.inert]).toEqual([true, false]);
    expect(getComputedStyle(retry).visibility).toBe("visible");
    expect([state.dataset["cpState"], state.textContent]).toEqual([
      "failed",
      "The provider timed out.",
    ]);
    const danger = document.body.appendChild(document.createElement("span"));
    danger.style.color = "var(--cp-danger-11)";
    expect(getComputedStyle(state).color).toBe(getComputedStyle(danger).color);
    expect(retry.type).toBe("button");
    expect(retry.querySelector(".cp-roll")?.textContent).toBe("Retry");
    expect(retry.getAttribute("aria-describedby")).toBe(state.id);
    expect(document.activeElement).toBe(retry);
    await until(() => said("assertive") === "Download failed: the provider timed out.");
  });

  it("settles in the default words when the app's words throw", async () => {
    const errors = reported();
    const { cell, button } = row();
    const fails = (reason: unknown): string => (reason as { body: { detail: string } }).body.detail;
    const calls = wire(button, {
      words: { busy: "Downloading…", failed: fails, failedSaid: fails },
    });
    button.click();
    calls[0]?.reject(new Error("The provider timed out."));
    await until(() => cell.querySelector(".cp-state") !== null);
    expect(cell.querySelector(".cp-state")?.textContent).toBe("The provider timed out.");
    expect(retryIn(cell).inert).toBe(false);
    await until(() => said("assertive") === "The provider timed out.");
    expect(errors).toHaveLength(2);
  });

  it("says the result's words when the app's success words throw", async () => {
    const errors = reported();
    const { cell, button } = row();
    const calls = wire(button, {
      words: {
        busy: "Downloading…",
        said: () => {
          throw new Error("no words");
        },
      },
    });
    button.click();
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    await until(() => said("polite") === "Downloaded · Pinned");
    expect(errors).toHaveLength(1);
  });

  it("falls back to its own sentence for a rejection with no message", async () => {
    const { cell, button } = row();
    const calls = wire(button);
    button.click();
    calls[0]?.reject("nope");
    await until(() => cell.querySelector(".cp-state") !== null);
    expect(cell.querySelector(".cp-state")?.textContent).toBe("The action failed.");
    await until(() => said("assertive") === "The action failed.");
  });

  it("retries through the same cycle, and a success then replaces the failure", async () => {
    const { cell, button } = row();
    const calls = wire(button, { words: { busy: "Downloading…", retry: "Try again" } });
    button.click();
    calls[0]?.reject(new Error("The provider timed out."));
    const retry = retryIn(cell);
    expect(retry.inert).toBe(true);
    await until(() => !retry.inert);
    expect(retry.textContent).toBe("Try again");
    retry.click();
    await until(() => retry.getAttribute("aria-busy") === "true");
    expect(document.activeElement).toBe(retry);
    calls[1]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    expect(cell.querySelectorAll(".cp-outcome")).toHaveLength(1);
    expect(cell.querySelector(".cp-state")).toBeNull();
    expect(retry.inert).toBe(true);
    expect(retry.hasAttribute("aria-describedby")).toBe(false);
    expect(document.activeElement).toBe(cell.querySelector(".cp-outcome > a"));
  });

  it("leaves focus where the reader moved it", async () => {
    const { cell, button, after } = row();
    const calls = wire(button);
    button.focus();
    button.click();
    after.focus();
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    expect(document.activeElement).toBe(after);
  });

  it("writes nothing once its signal ends the work under way", async () => {
    const { cell, button } = row();
    const calls = wire(button);
    button.click();
    life.abort();
    calls[0]?.resolve(PINNED);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(button.inert).toBe(false);
    expect(cell.querySelector(".cp-outcome > :is(a, .cp-state)")).toBeNull();
    expect(button.hasAttribute("aria-busy")).toBe(false);
  });

  it("passes its signal to the work and aborts it with the module's", () => {
    const { button } = row();
    let given: AbortSignal | undefined;
    enhanceOutcome(button, {
      run: (signal) => {
        given = signal;
        return new Promise(() => undefined);
      },
      words: { busy: "Downloading…" },
      signal: life.signal,
    });
    button.click();
    expect(given?.aborted).toBe(false);
    life.abort();
    expect(given?.aborted).toBe(true);
  });

  describe("in a ranked row", () => {
    const DOWNLOAD =
      '<button class="cp-button" data-size="sm" type="button"><span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>' +
      '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span><span class="cp-roll">Download</span></button>';

    /** A release table whose Rank column sits just before the actions cell. */
    async function ranked(
      content: string,
    ): Promise<{ table: HTMLTableElement; cell: HTMLTableCellElement }> {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<table class="cp-table"><tbody><tr><td>[Okay-Subs] Frieren S01E04</td><td data-col="num">2nd</td>' +
          `<td data-col="actions">${content}</td></tr></tbody></table>`,
      );
      const table = document.querySelector("table") as HTMLTableElement;
      table.style.inlineSize = "36rem";
      // A web font loads on its first use, and the first frame must not
      // be laid out in the fallback.
      table.getBoundingClientRect();
      await document.fonts.ready;
      return { table, cell: table.querySelector('td[data-col="actions"]') as HTMLTableCellElement };
    }

    interface Frame {
      readonly rank: number;
      readonly width: number;
      readonly end: number;
    }

    /** Where Rank starts, how wide the actions cell is, and where the
     *  visible state ends: a button's box, or a link's or sentence's text. */
    function frame(cell: HTMLTableCellElement, shown: Element): Frame {
      const rank = (cell.previousElementSibling as HTMLElement).getBoundingClientRect().left;
      let end = shown.getBoundingClientRect().right;
      if (!(shown instanceof HTMLButtonElement)) {
        const text = document.createRange();
        text.selectNodeContents(shown);
        end = text.getBoundingClientRect().right;
      }
      return { rank, width: cell.getBoundingClientRect().width, end };
    }

    function same(frames: readonly Frame[]): void {
      const [first] = frames;
      const all = JSON.stringify(frames);
      for (const f of frames) {
        expect(f.rank, all).toBe(first?.rank);
        expect(f.width, all).toBe(first?.width);
        expect(f.end, all).toBeCloseTo(first?.end ?? Number.NaN, 0);
      }
    }

    it("holds Rank and the cell's width from rest through busy to the link", async () => {
      const { cell } = await ranked(`<span class="cp-outcome">${DOWNLOAD}</span>`);
      const button = cell.querySelector("button") as HTMLButtonElement;
      const calls = wire(button);
      const frames = [frame(cell, button)];
      button.click();
      await until(() => button.getAttribute("aria-busy") === "true");
      frames.push(frame(cell, button));
      calls[0]?.resolve(PINNED);
      await until(() => cell.querySelector(".cp-outcome > a") !== null);
      frames.push(frame(cell, cell.querySelector(".cp-outcome > a") as Element));
      same(frames);
    });

    for (const retry of ["Retry", "Try the download again"]) {
      it(`holds Rank and the cell's width through a failure and ${retry}'s busy state to the link`, async () => {
        const { cell } = await ranked(`<span class="cp-outcome">${DOWNLOAD}</span>`);
        const button = cell.querySelector("button") as HTMLButtonElement;
        const calls = wire(button, { words: { busy: "Downloading…", retry } });
        const frames = [frame(cell, button)];
        button.click();
        await until(() => button.getAttribute("aria-busy") === "true");
        frames.push(frame(cell, button));
        calls[0]?.reject(new Error("The provider timed out."));
        await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
        const again = document.activeElement === document.body ? null : document.activeElement;
        const shownRetry = [...cell.querySelectorAll<HTMLButtonElement>(".cp-outcome button")].find(
          (b) => b.querySelector(".cp-roll")?.textContent === retry && !b.inert,
        ) as HTMLButtonElement;
        expect(again).toBe(shownRetry);
        frames.push(frame(cell, shownRetry));
        const sentence = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
        const box = cell.querySelector(":scope > .cp-outcome") as HTMLElement;
        const { left, right } = box.getBoundingClientRect();
        const lines = document.createRange();
        lines.selectNodeContents(sentence);
        for (const line of lines.getClientRects()) {
          expect(line.left).toBeGreaterThanOrEqual(left - 0.5);
          expect(line.right).toBeLessThanOrEqual(right + 0.5);
        }
        expect(sentence.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          shownRetry.getBoundingClientRect().top,
        );
        shownRetry.click();
        await until(() => shownRetry.getAttribute("aria-busy") === "true");
        frames.push(frame(cell, shownRetry));
        calls[1]?.resolve(PINNED);
        await until(() => cell.querySelector(".cp-outcome > a") !== null);
        frames.push(frame(cell, cell.querySelector(".cp-outcome > a") as Element));
        same(frames);
      });
    }

    it("holds Rank and the cell's width through a final failure, its sentence where the button was", async () => {
      const { cell } = await ranked(`<span class="cp-outcome">${DOWNLOAD}</span>`);
      const button = cell.querySelector("button") as HTMLButtonElement;
      const calls = wire(button, { retryable: () => false });
      const frames = [frame(cell, button)];
      button.click();
      await until(() => button.getAttribute("aria-busy") === "true");
      frames.push(frame(cell, button));
      calls[0]?.reject(new Error("The job ended: Interrupted."));
      await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
      const sentence = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
      frames.push(frame(cell, sentence));
      same(frames);
      const box = (
        cell.querySelector(":scope > .cp-outcome") as HTMLElement
      ).getBoundingClientRect();
      const lines = document.createRange();
      lines.selectNodeContents(sentence);
      for (const line of lines.getClientRects()) {
        expect(line.left).toBeGreaterThanOrEqual(box.left - 0.5);
        expect(line.right).toBeLessThanOrEqual(box.right + 0.5);
      }
      // No empty row is left where Retry would sit: the sentence is centred
      // in the cell's content, as the button was.
      const { top, bottom } = sentence.getBoundingClientRect();
      expect((top + bottom) / 2).toBeCloseTo((box.top + box.bottom) / 2, 0);
    });

    it("holds its width when the button is enhanced before it is in its cell", async () => {
      const outcome = document.createElement("span");
      outcome.className = "cp-outcome";
      outcome.innerHTML = DOWNLOAD;
      const button = outcome.querySelector("button") as HTMLButtonElement;
      const calls = wire(button);
      const { cell } = await ranked("");
      cell.append(outcome);
      const frames = [frame(cell, button)];
      button.click();
      await until(() => button.getAttribute("aria-busy") === "true");
      frames.push(frame(cell, button));
      calls[0]?.reject(new Error("The provider timed out."));
      await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
      frames.push(frame(cell, document.activeElement as Element));
      same(frames);
    });
  });

  it("settles a failure the app calls final into its sentence with no Retry, the sentence taking focus", async () => {
    const asked: unknown[] = [];
    const spent = new Error("The job ended: Interrupted.");
    const { cell, button } = row();
    const calls = wire(button, {
      retryable: (reason) => {
        asked.push(reason);
        return reason !== spent;
      },
    });
    button.focus();
    button.click();
    calls[0]?.reject(spent);
    await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
    const state = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    const retry = retryIn(cell);
    expect(asked).toEqual([spent]);
    expect([button.inert, retry.inert]).toEqual([true, true]);
    expect(getComputedStyle(retry).visibility).toBe("hidden");
    expect(retry.hasAttribute("aria-describedby")).toBe(false);
    expect(state.textContent).toBe("The job ended: Interrupted.");
    expect(state.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(state);
    // Focus on the sentence says it once; the live regions stay quiet.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
    button.click();
    retry.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toHaveLength(1);
  });

  it("says a final failure assertively, once, and leaves focus where the reader moved it", async () => {
    const { cell, button, after } = row();
    const calls = wire(button, {
      retryable: () => false,
      words: { busy: "Downloading…", failedSaid: () => "Download failed: the job ended." },
    });
    button.focus();
    button.click();
    after.focus();
    calls[0]?.reject(new Error("The job ended: Interrupted."));
    await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
    expect(document.activeElement).toBe(after);
    expect(retryIn(cell).inert).toBe(true);
    await until(() => said("assertive") === "Download failed: the job ended.");
  });

  it("says a final failure assertively when its row was hidden and the sentence cannot take focus", async () => {
    const { cell, button } = row();
    const calls = wire(button, {
      retryable: () => false,
      words: { busy: "Downloading…", failedSaid: () => "Download failed: the job ended." },
    });
    button.focus();
    button.click();
    (cell.closest("tr") as HTMLTableRowElement).hidden = true;
    calls[0]?.reject(new Error("The job ended: Interrupted."));
    await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
    const state = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    expect(document.activeElement).not.toBe(state);
    await until(() => said("assertive") === "Download failed: the job ended.");
  });

  it("ends on a final failure after a Retry, its sentence in place of the first", async () => {
    const spent = new Error("The job ended: Failed.");
    const { cell, button } = row();
    const calls = wire(button, { retryable: (reason) => reason !== spent });
    button.focus();
    button.click();
    calls[0]?.reject(new Error("Couldn't reach the server."));
    const retry = retryIn(cell);
    await until(() => !retry.inert);
    expect(document.activeElement).toBe(retry);
    retry.click();
    calls[1]?.reject(spent);
    await until(() => retry.inert);
    const state = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    expect(cell.querySelectorAll(".cp-state")).toHaveLength(1);
    expect(state.textContent).toBe("The job ended: Failed.");
    expect(retry.hasAttribute("aria-describedby")).toBe(false);
    expect(document.activeElement).toBe(state);
  });

  it("offers Retry when the app's retryable throws", async () => {
    const errors = reported();
    const { cell, button } = row();
    const calls = wire(button, {
      retryable: () => {
        throw new Error("no answer");
      },
    });
    button.click();
    calls[0]?.reject(new Error("The provider timed out."));
    const retry = retryIn(cell);
    await until(() => !retry.inert);
    expect(cell.querySelector(".cp-state")?.textContent).toBe("The provider timed out.");
    expect(errors).toHaveLength(1);
  });

  it("puts a second failure's sentence in place of the first, still describing Retry", async () => {
    const { cell, button } = row();
    const calls = wire(button);
    button.click();
    calls[0]?.reject(new Error("The provider timed out."));
    const retry = retryIn(cell);
    await until(() => !retry.inert);
    retry.click();
    calls[1]?.reject(new Error("The file is gone."));
    await until(() => cell.querySelector(".cp-state")?.textContent === "The file is gone.");
    expect(cell.querySelectorAll(".cp-state")).toHaveLength(1);
    expect(retry.getAttribute("aria-describedby")).toBe(cell.querySelector(".cp-state")?.id);
    expect(retry.inert).toBe(false);
    await until(() => said("assertive").endsWith("The file is gone."));
  });

  it("runs nothing from a control that is no longer on show", async () => {
    const { cell, button } = row();
    const calls = wire(button);
    button.click();
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    button.click();
    retryIn(cell).click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toHaveLength(1);
  });

  it("throws a TypeError for a button with no .cp-roll", () => {
    const button = document.createElement("button");
    expect(() => {
      enhanceOutcome(button, { run: () => Promise.resolve(PINNED), words: { busy: "…" } });
    }).toThrow(TypeError);
  });

  it("throws a TypeError naming the wrapper for a button directly in its cell", () => {
    const { button } = row();
    const cell = document.querySelector("td[data-col]") as HTMLElement;
    cell.replaceChildren(button);
    expect(() => {
      enhanceOutcome(button, { run: () => Promise.resolve(PINNED), words: { busy: "…" } });
    }).toThrow(
      new TypeError(
        'enhanceOutcome: the button must sit in a <span class="cp-outcome"> that is its cell\'s content',
      ),
    );
    expect([...cell.children]).toEqual([button]);
  });
});

describe("the failure's sentence", () => {
  const B = '<button class="cp-button" type="button">Download</button>';
  const INERT = '<button class="cp-button" type="button" inert>Download</button>';
  const S = '<span class="cp-state">The provider timed out.</span>';
  const sentence = (inner: string) => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<table class="cp-table"><tbody><tr><td data-col="actions"><span class="cp-outcome">${inner}</span></td></tr></tbody></table>`,
    );
    return document.querySelector(".cp-state") as HTMLElement;
  };
  const place = (el: HTMLElement) => [
    getComputedStyle(el).gridRowStart,
    getComputedStyle(el).marginBlockEnd,
  ];

  it.each([
    ["after a shown button", B + S, "1"],
    ["before a shown button", S + B, "1"],
    ["between an inert button and a shown one", INERT + S + B, "1"],
    ["after an inert button", INERT + S, "2"],
    ["before an inert button", S + INERT, "2"],
    ["with no button", S, "2"],
  ] as const)("takes the button's row only when no button is on show: %s", (_name, inner, line) => {
    const state = sentence(inner);
    expect(getComputedStyle(state).gridRowStart).toBe(line);
    expect(getComputedStyle(state).marginBlockEnd === "0px").toBe(line === "2");
  });

  it("moves to the button's place when the last shown button turns inert, and back", () => {
    const state = sentence(S + B + INERT);
    const above = place(state);
    const shown = document.querySelector(".cp-outcome > button:not([inert])") as HTMLElement;
    shown.inert = true;
    expect(place(state)).toEqual(["2", "0px"]);
    shown.inert = false;
    expect(place(state)).toEqual(above);
    expect(above[0]).toBe("1");
  });
});
