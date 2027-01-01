import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { date } from "../../core/format/format.js";
import { enhanceBatchBar } from "../../data/table/table.js";
import { installAnnouncer } from "../announce/announce.js";
import { reported } from "../test-helpers/reported.js";
import {
  enhanceOutcome,
  type Outcome,
  type OutcomeOptions,
  type OutcomeResult,
  type OutcomeUnresolved,
  type OutcomeWait,
} from "./outcome.js";
import { frame } from "../../core/test-helpers/frame.js";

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

/** Long enough for the announcer's pause to deliver what it holds. */
const delivered = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 300));

const PINNED: OutcomeResult = { href: "#arid", words: "Downloaded · Pinned" };

/** The cell's Retry: the control the module adds beside the button. */
const retryIn = (cell: HTMLTableCellElement): HTMLButtonElement =>
  cell.querySelector(".cp-outcome > button:last-of-type") as HTMLButtonElement;

/** A table row with its Download in the actions cell, and a button after
 *  the table to move focus to. */
function row(doc: Document = document): {
  cell: HTMLTableCellElement;
  button: HTMLButtonElement;
  after: HTMLButtonElement;
} {
  doc.body.insertAdjacentHTML(
    "beforeend",
    '<table class="cp-table"><tbody><tr><td>[Arid] Frieren S01E04</td><td data-col="actions"><span class="cp-outcome">' +
      '<button class="cp-button" data-size="sm" type="button"><span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>' +
      '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span><span class="cp-roll">Download</span></button>' +
      '</span></td></tr></tbody></table><button type="button">After</button>',
  );
  const after = doc.body.lastElementChild as HTMLButtonElement;
  const table = after.previousElementSibling as HTMLTableElement;
  return {
    cell: table.querySelector("td[data-col]") as HTMLTableCellElement,
    button: table.querySelector("td button") as HTMLButtonElement,
    after,
  };
}

function wire(button: HTMLButtonElement, extra: Partial<OutcomeOptions> = {}): Deferred[] {
  return wired(button, extra).calls;
}

/** `wire`, with the handle `enhanceOutcome` answers. */
function wired(
  button: HTMLButtonElement,
  extra: Partial<OutcomeOptions> = {},
): { calls: Deferred[]; outcome: Outcome } {
  const calls: Deferred[] = [];
  const outcome = enhanceOutcome(button, {
    run: () => {
      const d = deferred();
      calls.push(d);
      return d.promise;
    },
    words: { busy: "Downloading…" },
    signal: life.signal,
    ...extra,
  });
  return { calls, outcome };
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
    await delivered();
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
  });

  /** The click a double click ends with. */
  const secondClick = (): MouseEvent =>
    new MouseEvent("click", { detail: 2, bubbles: true, cancelable: true });

  it("runs once at a double click, and leaves the link a quick answer put in its place unfollowed", async () => {
    const { cell, button } = row();
    const run = vi.fn(() => Promise.resolve(PINNED));
    enhanceOutcome(button, { run, words: { busy: "Downloading…" }, signal: life.signal });
    let followed = 0;
    cell.addEventListener("click", (e) => {
      followed += (e.target as Element).closest("a") !== null && !e.defaultPrevented ? 1 : 0;
      e.preventDefault();
    });
    await userEvent.dblClick(button, { delay: 60 });
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    cell.querySelector(".cp-outcome > a")?.dispatchEvent(secondClick());
    expect([run.mock.calls.length, followed]).toEqual([1, 0]);
    await userEvent.click(cell.querySelector(".cp-outcome > a") as HTMLElement);
    expect(followed).toBe(1);
  });

  it("leaves Undo unpressed by a double click on the Retry it comes up for", async () => {
    const { cell, button } = row();
    const undo = vi.fn(() => Promise.resolve());
    const run = vi
      .fn<() => Promise<OutcomeResult>>()
      .mockRejectedValueOnce(new Error("Refused"))
      .mockResolvedValue({ words: "Ignored", undo });
    enhanceOutcome(button, { run, words: { busy: "Ignoring…" }, signal: life.signal });
    await userEvent.click(button);
    const retry = retryIn(cell);
    await until(() => !retry.inert);
    await userEvent.dblClick(retry, { delay: 60 });
    await delivered();
    [...cell.querySelectorAll("button")]
      .find((b) => b.textContent.includes("Undo"))!
      .dispatchEvent(secondClick());
    expect([run.mock.calls.length, undo.mock.calls.length]).toEqual([2, 0]);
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

  it("says a failure once when focus moving to Retry speaks it, with Retry described before focus and the app's descriptions kept", async () => {
    const { cell, button } = row();
    button.setAttribute("aria-describedby", "download-hint");
    const calls = wire(button);
    const retry = retryIn(cell);
    retry.setAttribute("aria-describedby", "retry-hint");
    let atFocus: string | null = null;
    retry.addEventListener("focus", () => {
      atFocus = retry.getAttribute("aria-describedby");
    });
    button.focus();
    button.click();
    calls[0]?.reject(new Error("The provider timed out."));
    await until(() => document.activeElement === retry);
    const line = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    expect(atFocus).toBe(`${line.id} retry-hint`);
    expect(button.getAttribute("aria-describedby")).toBe("download-hint");
    await delivered();
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
    retry.click();
    calls[1]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    expect([
      button.getAttribute("aria-describedby"),
      retry.getAttribute("aria-describedby"),
    ]).toEqual(["download-hint", "retry-hint"]);
  });

  it("settles in the default words when the app's words throw", async () => {
    const errors = reported();
    const { cell, button, after } = row();
    const fails = (reason: unknown): string => (reason as { body: { detail: string } }).body.detail;
    const calls = wire(button, {
      words: { busy: "Downloading…", failed: fails, failedSaid: fails },
    });
    button.click();
    after.focus();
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
    const { after } = row();
    button.click();
    after.focus();
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    await until(() => said("polite") === "Downloaded · Pinned");
    expect(errors).toHaveLength(1);
  });

  it("falls back to its own sentence for a rejection with no message", async () => {
    const { cell, button, after } = row();
    const calls = wire(button);
    button.click();
    after.focus();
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

  it("writes nothing under a signal that has already aborted", () => {
    const { button } = row();
    const before = document.body.innerHTML;
    const outcome = enhanceOutcome(button, {
      run: () => Promise.resolve(PINNED),
      words: { busy: "Downloading…" },
      signal: AbortSignal.abort(),
    });
    outcome.succeed(PINNED);
    button.click();
    expect(document.body.innerHTML).toBe(before);
  });

  it("ends the first call on a second one on the same button, and runs a press once", async () => {
    const { cell, button } = row();
    const first = wire(button);
    const second = wire(button);
    expect(cell.querySelectorAll(".cp-outcome > button")).toHaveLength(2);
    button.click();
    expect([first.length, second.length]).toEqual([0, 1]);
    second[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    expect(cell.querySelectorAll(".cp-outcome > a")).toHaveLength(1);
  });

  it("takes back the controls and the line it made once its signal aborts", async () => {
    const { cell, button } = row();
    const own = new AbortController();
    const calls = wire(button, { signal: own.signal });
    button.focus();
    button.click();
    calls[0]?.reject(new Error("The provider timed out."));
    await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
    own.abort();
    expect([...cell.querySelectorAll(".cp-outcome > *")]).toEqual([button]);
    expect([button.inert, button.hasAttribute("aria-describedby")]).toEqual([false, false]);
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

    it("holds Rank and the cell's width through the waiting line, past the bound and the act again, to the link", async () => {
      const { cell } = await ranked(`<span class="cp-outcome">${DOWNLOAD}</span>`);
      const button = cell.querySelector("button") as HTMLButtonElement;
      const { calls, outcome } = wired(button, {
        words: { busy: "Downloading…", again: "Download again" },
      });
      const since = new Date(Date.now() - 60_000);
      const facts = { act: "Download", by: "you", since, waitingFor: "the provider to show it" };
      const frames = [frame(cell, button)];
      outcome.wait(facts);
      frames.push(frame(cell, cell.querySelector(".cp-outcome > .cp-state") as Element));
      outcome.wait({ ...facts, overdue: true });
      const again = [...cell.querySelectorAll<HTMLButtonElement>(".cp-outcome > button")].find(
        (b) => !b.inert,
      ) as HTMLButtonElement;
      frames.push(frame(cell, again));
      again.click();
      await until(() => again.getAttribute("aria-busy") === "true");
      frames.push(frame(cell, again));
      calls[0]?.resolve(PINNED);
      await until(() => cell.querySelector(".cp-outcome > a") !== null);
      frames.push(frame(cell, cell.querySelector(".cp-outcome > a") as Element));
      same(frames);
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

describe("an outcome that can be undone", () => {
  const MUTED = "Muted until a new push";
  const undoIn = (cell: HTMLTableCellElement): HTMLButtonElement | undefined =>
    [...cell.querySelectorAll<HTMLButtonElement>(".cp-outcome > button")].find((b) =>
      b.textContent.includes("Undo"),
    );
  const tone = (value: string): string => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.color = value;
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  };

  it("writes words with no link as plain text in the success tone, which takes focus and is said once", async () => {
    const { cell, button } = row();
    const calls = wire(button);
    button.focus();
    button.click();
    calls[0]?.resolve({ words: MUTED });
    await until(() => cell.querySelector(".cp-outcome > .cp-state") !== null);
    const state = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    expect(cell.querySelector(".cp-outcome > a")).toBeNull();
    expect([state.dataset["cpState"], state.textContent]).toEqual(["done", MUTED]);
    expect(getComputedStyle(state).color).toBe(tone("var(--cp-success-11)"));
    expect(getComputedStyle(state).gridRowStart).toBe("2");
    expect(document.activeElement).toBe(state);
    expect(undoIn(cell)).toBeUndefined();
    expect(cell.querySelectorAll(".cp-outcome > button")).toHaveLength(2);
    await delivered();
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
  });

  it("offers a quiet Undo after the words, which takes focus described by them, and brings the action back once it resolves", async () => {
    const { cell, button } = row();
    const undos: Deferred[] = [];
    const signals: AbortSignal[] = [];
    const calls = wire(button);
    button.focus();
    button.click();
    calls[0]?.resolve({
      words: MUTED,
      undo: (signal) => {
        signals.push(signal);
        const d = deferred();
        undos.push(d);
        return d.promise.then(() => undefined);
      },
    });
    await until(() => undoIn(cell)?.inert === false);
    const undo = undoIn(cell) as HTMLButtonElement;
    const state = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    expect([undo.dataset["variant"], undo.dataset["size"], undo.type]).toEqual([
      "quiet",
      "sm",
      "button",
    ]);
    expect([getComputedStyle(state).gridRowStart, getComputedStyle(undo).gridRowStart]).toEqual([
      "1",
      "2",
    ]);
    expect(undo.compareDocumentPosition(state) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(undo.getAttribute("aria-describedby")).toBe(state.id);
    expect(document.activeElement).toBe(undo);
    expect(button.inert).toBe(true);
    undo.click();
    await until(() => undo.getAttribute("aria-busy") === "true");
    expect(undo.querySelector(".cp-roll")?.textContent).toContain("Undoing…");
    expect(signals).toHaveLength(1);
    undos[0]?.resolve({ words: "" });
    await until(() => !button.inert);
    expect([undo.inert, state.isConnected]).toEqual([true, false]);
    expect(document.activeElement).toBe(button);
    button.click();
    expect(calls).toHaveLength(2);
  });

  it("links the words above Undo when the result has an address, focus on the link", async () => {
    const { cell, button } = row();
    const calls = wire(button);
    button.focus();
    button.click();
    calls[0]?.resolve({ href: "#triage", words: "Added triage", undo: () => Promise.resolve() });
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    const link = cell.querySelector(".cp-outcome > a") as HTMLAnchorElement;
    const undo = undoIn(cell) as HTMLButtonElement;
    expect([link.getAttribute("href"), link.textContent]).toEqual(["#triage", "Added triage"]);
    expect([getComputedStyle(link).gridRowStart, getComputedStyle(undo).gridRowStart]).toEqual([
      "1",
      "2",
    ]);
    expect(undo.inert).toBe(false);
    expect(undo.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(document.activeElement).toBe(link);
  });

  it("shows a failed undo's sentence above Undo, said assertively, and Undo runs again", async () => {
    const { cell, button } = row();
    let tries = 0;
    const calls = wire(button, {
      words: { busy: "Muting…", undo: "Unmute", undoing: "Unmuting…" },
    });
    button.click();
    calls[0]?.resolve({
      words: MUTED,
      undo: () =>
        ++tries === 1 ? Promise.reject(new Error("GitHub refused the change.")) : Promise.resolve(),
    });
    const unmute = (): HTMLButtonElement | undefined =>
      [...cell.querySelectorAll<HTMLButtonElement>(".cp-outcome > button")].find((b) =>
        b.textContent.includes("Unmute"),
      );
    await until(() => unmute()?.inert === false);
    const undo = unmute() as HTMLButtonElement;
    undo.focus();
    undo.click();
    await until(
      () =>
        (cell.querySelector(".cp-outcome > .cp-state") as HTMLElement | null)?.dataset[
          "cpState"
        ] === "failed",
    );
    const state = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    expect(state.textContent).toBe("GitHub refused the change.");
    expect([undo.inert, undo.getAttribute("aria-describedby")]).toEqual([false, state.id]);
    expect(document.activeElement).toBe(undo);
    await until(() => said("assertive") === "GitHub refused the change.");
    undo.click();
    await until(() => !button.inert);
    expect(document.activeElement).toBe(button);
  });

  it("says a failed undo with no message of its own as the act still holding, and keeps its link", async () => {
    const { cell, button } = row();
    const calls = wire(button);
    button.click();
    calls[0]?.resolve({
      href: "#triage",
      words: "Added triage",
      undo: () => Promise.reject(new Error()),
    });
    await until(() => undoIn(cell)?.inert === false);
    const undo = undoIn(cell) as HTMLButtonElement;
    undo.focus();
    undo.click();
    await until(() => said("assertive") !== "");
    const state = cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;
    const link = cell.querySelector(".cp-outcome > a") as HTMLAnchorElement | null;
    expect([state.dataset["cpState"], state.textContent]).toEqual([
      "failed",
      "Couldn't undo. The action still holds.",
    ]);
    expect(said("assertive")).toBe("Couldn't undo. The action still holds.");
    expect([link?.getAttribute("href"), link?.textContent]).toEqual(["#triage", "Added triage"]);
    // The link, the sentence and Undo stand one above the next.
    const [l, s, u] = [link as HTMLElement, state, undo].map((el) => el.getBoundingClientRect());
    expect(l?.bottom).toBeLessThanOrEqual((s?.top ?? 0) + 0.5);
    expect(s?.bottom).toBeLessThanOrEqual((u?.top ?? 0) + 0.5);
    expect(document.activeElement).toBe(undo);
    expect(undo.getAttribute("aria-describedby")).toBe(state.id);
  });

  it("says the app's own words for a failed undo", async () => {
    const { cell, button } = row();
    const calls = wire(button, {
      words: { busy: "Muting…", undoFailed: () => "Still muted: the change was refused." },
    });
    button.click();
    calls[0]?.resolve({ words: MUTED, undo: () => Promise.reject(new Error("403")) });
    await until(() => undoIn(cell)?.inert === false);
    undoIn(cell)?.click();
    await until(() => said("assertive") === "Still muted: the change was refused.");
    expect(cell.querySelector(".cp-outcome > .cp-state")?.textContent).toBe(
      "Still muted: the change was refused.",
    );
  });

  it("says what was done without a link when its address is none to follow", () => {
    const { cell, button } = row();
    wired(button).outcome.succeed({ href: "javascript:alert(1)", words: "Re-run · run 413" });
    expect(cell.querySelector("a")).toBeNull();
    expect(cell.querySelector(".cp-outcome > .cp-state")?.textContent).toBe("Re-run · run 413");
  });

  it("drops an undo's answer once the app's row has moved the cell, and draws Undo from the handle", async () => {
    const { cell, button } = row();
    const pending = Promise.withResolvers<undefined>();
    const { outcome } = wired(button);
    outcome.succeed({ words: MUTED, undo: () => pending.promise });
    const undo = undoIn(cell) as HTMLButtonElement;
    expect(undo.inert).toBe(false);
    undo.click();
    await until(() => undo.getAttribute("aria-busy") === "true");
    outcome.succeed({ href: "#run", words: "Re-run · run 413" });
    pending.resolve(undefined);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(undo.inert).toBe(true);
    expect(button.inert).toBe(true);
    expect(cell.querySelector(".cp-outcome > a")?.textContent).toBe("Re-run · run 413");
    outcome.rest();
    expect([button.inert, undo.inert]).toEqual([false, true]);
  });
});

describe("an act still on its way", () => {
  const near = (at: Date): string => date(at, "near");
  const SINCE = new Date(Date.now() - 2 * 60_000);
  const NEXT = new Date(Date.now() + 2 * 60_000);
  const SENT: OutcomeWait = {
    act: "Download",
    by: "you",
    since: SINCE,
    waitingFor: "the provider to show it",
    nextCheck: NEXT,
  };
  const WAITING = `Download sent at ${near(SINCE)} by you. Waiting for the provider to show it · next check ${near(NEXT)}`;
  const OVERDUE = `Download sent at ${near(SINCE)} by you. Not shown yet, and it may still take effect.`;
  const AGAIN = { busy: "Downloading…", again: "Download again" };

  /** The refusal a press meets while the first press is unresolved, as
   *  `@cplieger/reactive`'s client answers it. */
  const unresolved = (detail: Record<string, unknown>, retryAfterMs?: number): object => ({
    ok: false,
    failure: "http",
    status: 409,
    code: "action_unresolved",
    noEffect: true,
    detail,
    ...(retryAfterMs !== undefined && { retryAfterMs }),
  });

  const lineIn = (cell: HTMLTableCellElement): HTMLElement =>
    cell.querySelector(".cp-outcome > .cp-state") as HTMLElement;

  /** The control the module adds for the act offered again. */
  const againIn = (cell: HTMLTableCellElement): HTMLButtonElement | undefined =>
    [...cell.querySelectorAll<HTMLButtonElement>(".cp-outcome > button")].find(
      (b) => b.querySelector(".cp-roll")?.textContent === "Download again",
    );

  /** The colour `token` paints, read off a probe in the page. */
  const paint = (token: string): string => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.color = `var(${token})`;
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  };

  /** Waits for the polite region to hold words, then empties it, so a
   *  later announcement shows as words again. */
  async function heard(words: string): Promise<void> {
    await until(() => said("polite") === words);
    (document.querySelector('[aria-live="polite"]') as HTMLElement).textContent = "";
  }

  const CHECKING = "Checking whether the download was sent";
  const LOST = { code: "outcome_unknown" };

  interface Read {
    readonly signal: AbortSignal;
    readonly answer: PromiseWithResolvers<undefined>;
  }

  /** The app outcome.md shows: a lost answer may have run, and `check`
   *  reads `store.record`, its record of the act, once each answer is let
   *  through, drawing it, or `rest` for none. */
  function app(button: HTMLButtonElement): {
    calls: Deferred[];
    reads: Read[];
    outcome: Outcome;
    store: { record: OutcomeWait | undefined };
  } {
    const calls: Deferred[] = [];
    const reads: Read[] = [];
    const store: { record: OutcomeWait | undefined } = { record: undefined };
    const outcome: Outcome = enhanceOutcome(button, {
      run: () => {
        const d = deferred();
        calls.push(d);
        return d.promise;
      },
      mayHaveRun: (reason) => reason === LOST,
      check: async (signal) => {
        const answer = Promise.withResolvers<undefined>();
        reads.push({ signal, answer });
        await answer.promise;
        if (store.record === undefined) {
          outcome.rest();
        } else {
          outcome.wait(store.record);
        }
      },
      words: { ...AGAIN, checking: CHECKING },
      signal: life.signal,
    });
    return { calls, reads, outcome, store };
  }

  /** The cell's control worded `words`. */
  const named = (cell: HTMLTableCellElement, words: string): HTMLButtonElement =>
    [...cell.querySelectorAll<HTMLButtonElement>(".cp-outcome > button")].find(
      (b) => b.querySelector(".cp-roll")?.textContent === words,
    ) as HTMLButtonElement;

  it("starts a freshly drawn cell in the waiting line, in the button's place, with every control held", async () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    outcome.wait(SENT);
    const line = lineIn(cell);
    expect([line.dataset["cpState"], line.textContent]).toEqual(["busy", WAITING]);
    expect([button.inert, retryIn(cell).inert]).toEqual([true, true]);
    expect(getComputedStyle(button).visibility).toBe("hidden");
    expect(getComputedStyle(line).color).toBe(paint("--cp-ink-muted"));
    expect(getComputedStyle(line).color).not.toBe(paint("--cp-danger-11"));
    const mark = getComputedStyle(line, "::before");
    expect([mark.content, mark.maskImage === "none", mark.animationName === "none"]).toEqual([
      '""',
      false,
      false,
    ]);
    // The mark flows with the wrapped line's first words.
    expect([getComputedStyle(line).display, mark.display]).toEqual(["block", "inline-block"]);
    // No control left on show: the line sits where the button was.
    const box = (cell.querySelector(":scope > .cp-outcome") as HTMLElement).getBoundingClientRect();
    const { top, bottom } = line.getBoundingClientRect();
    expect((top + bottom) / 2).toBeCloseTo((box.top + box.bottom) / 2, 0);
    expect(document.activeElement).toBe(document.body);
    await until(() => said("polite") === WAITING);
    expect(said("assertive")).toBe("");
  });

  it("says the waiting line once when it appears, never on a next-check update", async () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    outcome.wait(SENT);
    await heard(WAITING);
    const later = new Date(NEXT.getTime() + 2 * 60_000);
    outcome.wait({ ...SENT, nextCheck: later });
    expect(lineIn(cell).textContent).toBe(
      `Download sent at ${near(SINCE)} by you. Waiting for the provider to show it · next check ${near(later)}`,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
  });

  it("says the line of each act that appears, then writes a refresh of the second silently", async () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    outcome.wait(SENT);
    await heard(WAITING);
    const other: OutcomeWait = {
      ...SENT,
      act: "Download of 2",
      since: new Date(SINCE.getTime() + 60_000),
    };
    const text = `Download of 2 sent at ${near(other.since)} by you. Waiting for the provider to show it · next check ${near(NEXT)}`;
    outcome.wait(other);
    expect(lineIn(cell).textContent).toBe(text);
    await heard(text);
    outcome.wait({ ...other, nextCheck: new Date(NEXT.getTime() + 60_000) });
    await delivered();
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
  });

  it("leaves out the next check when the app cannot say it, and writes the app's own words", async () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    const { nextCheck: _, ...unsure } = SENT;
    outcome.wait(unsure);
    expect(lineIn(cell).textContent).toBe(
      `Download sent at ${near(SINCE)} by you. Waiting for the provider to show it`,
    );
    const seen: OutcomeWait[] = [];
    const { cell: other, button: second } = row();
    const { outcome: own } = wired(second, {
      words: {
        busy: "Downloading…",
        waiting: (facts) => {
          seen.push(facts);
          return "Download sent. The provider has it.";
        },
      },
    });
    own.wait(SENT);
    expect(seen).toEqual([SENT]);
    expect(lineIn(other).textContent).toBe("Download sent. The provider has it.");
  });

  it("writes the default line when the app's waiting words throw", () => {
    const errors = reported();
    const { cell, button } = row();
    const { outcome } = wired(button, {
      words: {
        busy: "Downloading…",
        waiting: () => {
          throw new Error("no words");
        },
      },
    });
    outcome.wait(SENT);
    expect(lineIn(cell).textContent).toBe(WAITING);
    expect(errors).toHaveLength(1);
  });

  it("throws for a date its default words cannot write, and leaves the cell and a press under way as they were", async () => {
    const errors = reported();
    const { cell, button } = row();
    const { calls, outcome } = wired(button);
    button.click();
    await until(() => button.getAttribute("aria-busy") === "true");
    expect(() => {
      outcome.wait({ ...SENT, since: new Date(Number.NaN) });
    }).toThrow(RangeError);
    expect(lineIn(cell)).toBeNull();
    expect(button.inert).toBe(false);
    expect(errors).toHaveLength(0);
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
  });

  it("keeps focus on a line shown alone through a next-check update, then follows it to the link and back to the act", async () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    button.focus();
    outcome.wait(SENT);
    outcome.wait({ ...SENT, nextCheck: new Date(NEXT.getTime() + 60_000) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(lineIn(cell));
    outcome.succeed(PINNED);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(cell.querySelector(".cp-outcome > a"));
    outcome.rest();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(button);
  });

  it("moves focus to the line when it was on the button, which says it once", async () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    button.focus();
    outcome.wait(SENT);
    const line = lineIn(cell);
    expect(line.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(line);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
  });

  it("checks a lost answer in the checking line, which takes focus from a press on the page, and is back at rest when the read finds no record", async () => {
    const { cell, button } = row();
    const { calls, reads } = app(button);
    button.click();
    calls[0]?.reject(LOST);
    await until(() => reads.length === 1);
    expect([lineIn(cell).dataset["cpState"], lineIn(cell).textContent]).toEqual(["busy", CHECKING]);
    expect(cell.querySelector('[data-cp-state="failed"]')).toBeNull();
    expect(document.activeElement).toBe(lineIn(cell));
    reads[0]?.answer.resolve(undefined);
    await until(() => !button.inert);
    expect(lineIn(cell)).toBeNull();
    expect(document.activeElement).toBe(button);
    await delivered();
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
    expect(reads).toHaveLength(1);
  });

  it("checks after a refusal in a tab with no record of the act, and is back at rest when the read finds none", async () => {
    const { cell, button, after } = row();
    const { calls, reads } = app(button);
    button.click();
    after.focus();
    calls[0]?.reject(unresolved({}));
    await until(() => reads.length === 1);
    expect(lineIn(cell).textContent).toBe("Not sent again: the first press is still on its way");
    reads[0]?.answer.resolve(undefined);
    await until(() => !button.inert);
    expect(lineIn(cell)).toBeNull();
    expect(reads).toHaveLength(1);
  });

  it("shows a lost answer the app does not say may have run as the failure, and reads nothing", async () => {
    const { cell, button } = row();
    const reads: AbortSignal[] = [];
    const calls = wire(button, {
      check: (signal) => {
        reads.push(signal);
        return Promise.resolve();
      },
    });
    button.click();
    calls[0]?.reject(LOST);
    await until(() => lineIn(cell) !== null);
    expect([lineIn(cell).dataset["cpState"], lineIn(cell).textContent]).toEqual([
      "failed",
      "The action failed.",
    ]);
    await delivered();
    expect(reads).toHaveLength(0);
  });

  it("keeps the result the record showed before the press's answer was lost, and reads nothing", async () => {
    const { cell, button } = row();
    const { calls, reads, outcome } = app(button);
    button.click();
    await until(() => button.getAttribute("aria-busy") === "true");
    outcome.succeed(PINNED);
    calls[0]?.reject(LOST);
    await delivered();
    expect(cell.querySelector(".cp-outcome > a")?.textContent).toBe("Downloaded · Pinned");
    expect(lineIn(cell)).toBeNull();
    expect(reads).toHaveLength(0);
  });

  it("reads once when a wait's bound ends, and offers the act again on an overdue answer", async () => {
    const { cell, button } = row();
    const { reads, outcome, store } = app(button);
    const facts: OutcomeWait = { ...SENT, boundEnds: new Date(Date.now() + 200) };
    outcome.wait(facts);
    expect(reads).toHaveLength(0);
    await until(() => reads.length === 1);
    store.record = { ...facts, overdue: true };
    reads[0]?.answer.resolve(undefined);
    await until(() => againIn(cell)?.inert === false);
    expect(lineIn(cell).textContent).toBe(OVERDUE);
    await delivered();
    expect(reads).toHaveLength(1);
  });

  it("reads after a refusal and once more at its Retry-After", async () => {
    const { cell, button, after } = row();
    const { calls, reads } = app(button);
    button.click();
    after.focus();
    calls[0]?.reject(unresolved({}, 200));
    await until(() => reads.length === 1);
    await until(() => reads.length === 2);
    reads[1]?.answer.resolve(undefined);
    await until(() => lineIn(cell) === null);
    await delivered();
    expect(reads).toHaveLength(2);
  });

  it("reads on the app's check only while a line is on show, and a move ends the read under way", async () => {
    const { button } = row();
    const { reads, outcome } = app(button);
    outcome.check();
    await delivered();
    expect(reads).toHaveLength(0);
    outcome.wait(SENT);
    outcome.check();
    await until(() => reads.length === 1);
    expect(reads[0]?.signal.aborted).toBe(false);
    outcome.wait({ ...SENT, nextCheck: new Date(NEXT.getTime() + 60_000) });
    expect(reads[0]?.signal.aborted).toBe(true);
  });

  it("offers Check status when the read fails, which takes focus from the line and reads once more", async () => {
    const { cell, button } = row();
    const { calls, reads, store } = app(button);
    button.click();
    calls[0]?.reject(LOST);
    await until(() => reads.length === 1);
    reads[0]?.answer.reject(new Error("offline"));
    const check = named(cell, "Check status");
    await until(() => !check.inert);
    const line = lineIn(cell);
    expect([line.dataset["cpState"], line.textContent]).toEqual([
      "idle",
      "Couldn't check whether it was sent",
    ]);
    expect(check.getAttribute("aria-describedby")).toBe(line.id);
    expect(document.activeElement).toBe(check);
    await delivered();
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
    check.click();
    expect([line.dataset["cpState"], line.textContent, check.inert]).toEqual([
      "busy",
      CHECKING,
      true,
    ]);
    expect(document.activeElement).toBe(line);
    await until(() => reads.length === 2);
    store.record = SENT;
    reads[1]?.answer.resolve(undefined);
    await until(() => lineIn(cell).textContent === WAITING);
  });

  it("shows a press refused as action_unresolved as the not-sent line, with no failure", async () => {
    const { cell, button, after } = row();
    const { calls } = wired(button);
    const since = new Date(Math.floor(SINCE.getTime() / 1000) * 1000);
    button.focus();
    button.click();
    after.focus();
    calls[0]?.reject(unresolved({ action_id: "act-7", since: since.toISOString() }));
    await until(() => lineIn(cell) !== null);
    const line = lineIn(cell);
    const text = `Not sent again: the first press, at ${near(since)}, is still on its way`;
    expect([line.dataset["cpState"], line.textContent]).toEqual(["busy", text]);
    expect([button.inert, retryIn(cell).inert]).toEqual([true, true]);
    expect(getComputedStyle(line).color).not.toBe(paint("--cp-danger-11"));
    expect(line.textContent).not.toMatch(/refused|failed|unknown/i);
    expect(document.activeElement).toBe(after);
    await until(() => said("polite") === text);
    expect(said("assertive")).toBe("");
    expect(document.querySelector(".cp-toast")).toBeNull();
  });

  it("gives the not-sent words the refusal's facts, the bound's end from Retry-After", async () => {
    const { cell, button } = row();
    const facts: OutcomeUnresolved[] = [];
    const { calls } = wired(button, {
      words: {
        busy: "Downloading…",
        notSent: (refused) => {
          facts.push(refused);
          return "Not sent again: the download from earlier is still on its way.";
        },
      },
    });
    button.click();
    const reason = unresolved(
      { action_id: "act-7", since: "2026-12-08T13:02:00.123456789Z" },
      120_000,
    );
    const before = Date.now();
    calls[0]?.reject(reason);
    await until(() => lineIn(cell) !== null);
    const [refused] = facts;
    expect(refused?.reason).toBe(reason);
    expect(refused?.since?.getTime()).toBe(Date.UTC(2026, 11, 8, 13, 2, 0, 123));
    expect(refused?.boundEnds?.getTime()).toBeGreaterThanOrEqual(before + 120_000);
    expect(refused?.boundEnds?.getTime()).toBeLessThanOrEqual(Date.now() + 120_000);
    expect(lineIn(cell).textContent).toBe(
      "Not sent again: the download from earlier is still on its way.",
    );
  });

  it("writes the whole not-sent line from what the refusal holds, the first press before the bound's end", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-08T13:20:00Z"));
      const first = near(new Date("2026-12-08T13:02:00Z"));
      const ends = near(new Date("2026-12-08T13:21:00Z"));
      expect(first).not.toBe(ends);
      const cases: [object, string][] = [
        [
          unresolved({ since: "2026-12-08T13:02:00Z" }, 60_000),
          `Not sent again: the first press, at ${first}, is still on its way · can be sent again after ${ends}`,
        ],
        [unresolved({ since: "yesterday" }), "Not sent again: the first press is still on its way"],
        [
          unresolved({ since: "2026-12-08T13:02:00.1234567891Z" }),
          "Not sent again: the first press is still on its way",
        ],
        [
          unresolved({ since: "2026-12-07T24:00:00Z" }),
          "Not sent again: the first press is still on its way",
        ],
        [
          unresolved({ since: "2026-02-30T13:02:00Z" }),
          "Not sent again: the first press is still on its way",
        ],
        [unresolved({}, -5), "Not sent again: the first press is still on its way"],
        [
          { code: "action_unresolved", detail: "act-7", retryAfterMs: Number.MAX_VALUE },
          "Not sent again: the first press is still on its way",
        ],
      ];
      for (const [reason, text] of cases) {
        document.body.replaceChildren();
        const { cell, button } = row();
        const { calls } = wired(button);
        button.click();
        calls[0]?.reject(reason);
        await until(() => lineIn(cell) !== null);
        expect(lineIn(cell).textContent).toBe(text);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the act, what the app waits for and the wait's time when the refusal has none, in the not-sent line once a wait gave them", async () => {
    const { cell, button } = row();
    const { calls, outcome } = wired(button, { words: AGAIN });
    outcome.wait({ ...SENT, overdue: true });
    (againIn(cell) as HTMLButtonElement).click();
    calls[0]?.reject(unresolved({ since: "2026-12-08T13:02:00Z" }));
    await until(() => lineIn(cell).textContent.startsWith("Not sent"));
    expect(lineIn(cell).textContent).toBe(
      `Not sent again: Download from ${near(new Date(Date.UTC(2026, 11, 8, 13, 2)))} is still on its way. Waiting for the provider to show it · next check ${near(NEXT)}`,
    );
    outcome.fail(unresolved({}));
    expect(lineIn(cell).textContent).toBe(
      `Not sent again: Download from ${near(SINCE)} is still on its way. Waiting for the provider to show it · next check ${near(NEXT)}`,
    );
    outcome.wait({ ...SENT, overdue: true, nextCheck: new Date(Date.now() - 60_000) });
    outcome.fail(unresolved({}));
    expect(lineIn(cell).textContent).toBe(
      `Not sent again: Download from ${near(SINCE)} is still on its way. Waiting for the provider to show it`,
    );
  });

  it("leaves out of the not-sent line a wait's time that does not read as a time", () => {
    const { cell, button } = row();
    const { outcome } = wired(button, { words: { busy: "Downloading…", waiting: () => "Sent." } });
    outcome.wait({ ...SENT, since: new Date(Number.NaN) });
    outcome.fail(unresolved({}));
    expect(lineIn(cell).textContent).toBe(
      `Not sent again: Download is still on its way. Waiting for the provider to show it · next check ${near(NEXT)}`,
    );
  });

  it("keeps the not-sent line when the record's wait for the act comes after the refusal, said once", async () => {
    const { cell, button, after } = row();
    const { calls, outcome } = wired(button);
    button.click();
    after.focus();
    calls[0]?.reject(unresolved({}));
    await heard("Not sent again: the first press is still on its way");
    outcome.wait(SENT);
    expect(lineIn(cell).textContent).toBe(
      `Not sent again: Download from ${near(SINCE)} is still on its way. Waiting for the provider to show it · next check ${near(NEXT)}`,
    );
    await delivered();
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
    outcome.wait({ ...SENT, overdue: true });
    expect(lineIn(cell).textContent).toBe(OVERDUE);
  });

  it("shows a refusal that comes after the record's wait for the act as the not-sent line, said once", async () => {
    const { cell, button, after } = row();
    const { calls, outcome } = wired(button);
    button.click();
    after.focus();
    await until(() => button.getAttribute("aria-busy") === "true");
    outcome.wait(SENT);
    await heard(WAITING);
    calls[0]?.reject(unresolved({}));
    const text = `Not sent again: Download from ${near(SINCE)} is still on its way. Waiting for the provider to show it · next check ${near(NEXT)}`;
    await until(() => lineIn(cell).textContent === text);
    await heard(text);
    expect(said("assertive")).toBe("");
  });

  it("drops a refusal that comes after the cell moved to another act, saying nothing and leaving focus", async () => {
    const { cell, button, after } = row();
    const { calls, outcome } = wired(button);
    button.click();
    after.focus();
    await until(() => button.getAttribute("aria-busy") === "true");
    const since = new Date(SINCE.getTime() - 60_000);
    outcome.wait({ ...SENT, since });
    const other = `Download sent at ${near(since)} by you. Waiting for the provider to show it · next check ${near(NEXT)}`;
    await heard(other);
    calls[0]?.reject(unresolved({ since: SINCE.toISOString() }));
    await delivered();
    expect(lineIn(cell).textContent).toBe(other);
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
    expect(document.activeElement).toBe(after);
  });

  it("keeps the result the record showed before a press's refusal came", async () => {
    const { cell, button } = row();
    const { calls, outcome } = wired(button);
    button.click();
    await until(() => button.getAttribute("aria-busy") === "true");
    outcome.succeed(PINNED);
    calls[0]?.reject(unresolved({}));
    await delivered();
    expect(cell.querySelector(".cp-outcome > a")?.textContent).toBe("Downloaded · Pinned");
    expect(lineIn(cell)).toBeNull();
  });

  it("shows a refusal the app hands over as evidence as the not-sent line", () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    outcome.fail(unresolved({ since: "2026-12-08T13:02:00Z" }));
    expect(lineIn(cell).dataset["cpState"]).toBe("busy");
    expect(retryIn(cell).inert).toBe(true);
  });

  it("past the bound, says what was not seen in a neutral tone, above the act offered again in its own words", async () => {
    const { cell, button } = row();
    const { calls, outcome } = wired(button, { words: AGAIN });
    outcome.wait(SENT);
    await heard(WAITING);
    outcome.wait({ ...SENT, overdue: true });
    const line = lineIn(cell);
    const again = againIn(cell) as HTMLButtonElement;
    expect([line.dataset["cpState"], line.textContent]).toEqual(["idle", OVERDUE]);
    expect(getComputedStyle(line).color).toBe(paint("--cp-ink-muted"));
    expect(getComputedStyle(line, "::before").content).toBe("none");
    expect([button.inert, retryIn(cell).inert, again.inert]).toEqual([true, true, false]);
    expect(again.type).toBe("button");
    expect(again.getAttribute("aria-describedby")).toBe(line.id);
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      again.getBoundingClientRect().top,
    );
    expect(document.activeElement).toBe(document.body);
    await heard(OVERDUE);
    again.click();
    await until(() => again.getAttribute("aria-busy") === "true");
    expect(calls).toHaveLength(1);
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    expect(lineIn(cell)).toBeNull();
    expect(again.inert).toBe(true);
    expect(again.hasAttribute("aria-describedby")).toBe(false);
    expect(document.activeElement).toBe(cell.querySelector(".cp-outcome > a"));
  });

  it("follows a press made with focus on the page into the line, then past the bound to the act offered again, described before focus and said once", async () => {
    const { cell, button } = row();
    const { calls, outcome } = wired(button, { words: AGAIN });
    button.click();
    await until(() => button.getAttribute("aria-busy") === "true");
    expect(document.activeElement).toBe(document.body);
    outcome.wait(SENT);
    const line = lineIn(cell);
    expect(document.activeElement).toBe(line);
    calls[0]?.reject(new Error("The provider timed out."));
    await delivered();
    const again = againIn(cell) as HTMLButtonElement;
    let atFocus: string | null = null;
    again.addEventListener("focus", () => {
      atFocus = again.getAttribute("aria-describedby");
    });
    outcome.wait({ ...SENT, overdue: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(again);
    expect(atFocus).toBe(line.id);
    await delivered();
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
  });

  it("past the bound, offers the act's own button when the app names no words for it, keeping the app's description", async () => {
    const { cell, button } = row();
    button.setAttribute("aria-describedby", "download-hint");
    const { calls, outcome } = wired(button);
    outcome.wait({ ...SENT, overdue: true });
    const line = lineIn(cell);
    expect([line.dataset["cpState"], line.textContent]).toEqual(["idle", OVERDUE]);
    expect(cell.querySelectorAll(".cp-outcome > button")).toHaveLength(2);
    expect([button.inert, retryIn(cell).inert]).toEqual([false, true]);
    expect(getComputedStyle(button).visibility).toBe("visible");
    expect(button.getAttribute("aria-describedby")).toBe(`${line.id} download-hint`);
    outcome.rest();
    expect(button.getAttribute("aria-describedby")).toBe("download-hint");
    outcome.wait({ ...SENT, overdue: true });
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      button.getBoundingClientRect().top,
    );
    button.click();
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    expect(lineIn(cell)).toBeNull();
  });

  it("writes the app's own words past the bound", () => {
    const { cell, button } = row();
    const { outcome } = wired(button, {
      words: {
        ...AGAIN,
        overdue: (facts) =>
          `The provider has not shown the download from ${near(facts.since)}. It may still start.`,
      },
    });
    outcome.wait({ ...SENT, overdue: true });
    expect(lineIn(cell).textContent).toBe(
      `The provider has not shown the download from ${near(SINCE)}. It may still start.`,
    );
  });

  it("replaces the line with the link when the app's row shows the result", async () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    outcome.wait(SENT);
    await heard(WAITING);
    outcome.succeed(PINNED);
    expect(lineIn(cell)).toBeNull();
    expect(cell.querySelector(".cp-outcome > a")?.textContent).toBe("Downloaded · Pinned");
    await until(() => said("polite") === "Downloaded · Pinned");
  });

  it("replaces the line with the failure above Retry when the app's row shows it failed", async () => {
    const { cell, button } = row();
    const { calls, outcome } = wired(button);
    outcome.wait(SENT);
    outcome.fail(new Error("The provider timed out."));
    const line = lineIn(cell);
    expect([line.dataset["cpState"], line.textContent]).toEqual([
      "failed",
      "The provider timed out.",
    ]);
    expect(line.hasAttribute("tabindex")).toBe(false);
    expect(retryIn(cell).inert).toBe(false);
    expect(retryIn(cell).getAttribute("aria-describedby")).toBe(line.id);
    await until(() => said("assertive") === "The provider timed out.");
    retryIn(cell).click();
    expect(calls).toHaveLength(1);
  });

  it("puts the act back at rest from the waiting line or the link, saying nothing, and a press then runs it", async () => {
    const { cell, button } = row();
    const { calls, outcome } = wired(button);
    outcome.wait(SENT);
    await heard(WAITING);
    outcome.rest();
    expect(lineIn(cell)).toBeNull();
    expect([button.inert, retryIn(cell).inert]).toEqual([false, true]);
    expect(getComputedStyle(button).visibility).toBe("visible");
    expect(button.hasAttribute("aria-describedby")).toBe(false);
    button.click();
    calls[0]?.resolve(PINNED);
    await until(() => document.activeElement === cell.querySelector(".cp-outcome > a"));
    outcome.rest();
    expect(cell.querySelector(".cp-outcome > a")).toBeNull();
    expect(button.inert).toBe(false);
    expect(document.activeElement).toBe(button);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect([said("polite"), said("assertive")]).toEqual(["", ""]);
  });

  it("drops a press's own answer once the app's row has moved the cell", async () => {
    const { cell, button } = row();
    const { calls, outcome } = wired(button);
    button.click();
    outcome.wait(SENT);
    calls[0]?.reject(new Error("The provider timed out."));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(lineIn(cell).textContent).toBe(WAITING);
    expect(said("assertive")).toBe("");
    outcome.wait({ ...SENT, overdue: true });
    const { cell: other, button: second } = row();
    const { calls: more, outcome: moved } = wired(second);
    second.click();
    moved.wait(SENT);
    more[0]?.resolve(PINNED);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(other.querySelector(".cp-outcome > a")).toBeNull();
    expect(lineIn(other).textContent).toBe(WAITING);
  });

  it("writes nothing once its signal has ended", () => {
    const { cell, button } = row();
    const { outcome } = wired(button);
    life.abort();
    outcome.wait(SENT);
    outcome.succeed(PINNED);
    outcome.fail(new Error("The provider timed out."));
    expect(cell.querySelector(".cp-outcome > :is(a, .cp-state)")).toBeNull();
    expect(button.inert).toBe(false);
  });

  it("never reads Unknown on screen, in a name or description, or in what either region says, in any state", async () => {
    const { cell, button, after } = row();
    const { calls, reads, outcome } = app(button);
    const box = cell.querySelector(":scope > .cp-outcome") as HTMLElement;
    const seen: string[] = [];
    const heardIn: string[] = [];
    // Each state's markup, the words its controls are described by, and
    // what each region says once its pause has delivered.
    const look = async (): Promise<void> => {
      await delivered();
      const described = [...box.querySelectorAll("[aria-describedby]")].map((c) =>
        (c.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" "),
      );
      const polite = said("polite");
      seen.push(box.outerHTML, ...described, polite, said("assertive"));
      heardIn.push(polite);
      for (const region of document.querySelectorAll("[aria-live]")) {
        region.textContent = "";
      }
    };
    after.focus();
    outcome.wait(SENT);
    await look();
    outcome.wait({ ...SENT, overdue: true });
    await look();
    (againIn(cell) as HTMLButtonElement).click();
    calls[0]?.reject(unresolved({ since: "2026-12-08T13:02:00Z" }, 60_000));
    await until(() => lineIn(cell).textContent.startsWith("Not sent"));
    await look();
    reads[0]?.answer.reject(new Error("offline"));
    await until(() => !named(cell, "Check status").inert);
    await look();
    outcome.rest();
    button.click();
    calls[1]?.reject(LOST);
    await until(() => cell.querySelector(".cp-state")?.textContent === CHECKING);
    await look();
    reads[1]?.answer.reject(new Error("offline"));
    await until(() => !named(cell, "Check status").inert);
    await look();
    expect(heardIn).toEqual([
      WAITING,
      OVERDUE,
      expect.stringMatching(/^Not sent again: /),
      "",
      CHECKING,
      "Couldn't check whether it was sent",
    ]);
    for (const words of seen) {
      expect(words).not.toMatch(/unknown/i);
    }
  });

  it("in a batch bar, ends a press when the selection changes, so the next press sends the rows its label names", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<section class="cp-batchbar" aria-label="Selected runs"><span class="cp-batch-count"></span>' +
        '<button class="cp-button" data-size="sm" type="button" data-batch-clear>Clear</button><span class="cp-outcome">' +
        '<button class="cp-button" data-variant="primary" data-size="sm" type="button" data-batch-action="Re-run"><span class="cp-icon" data-cp-icon="rotate-cw" aria-hidden="true"></span>' +
        '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span><span class="cp-roll">Re-run</span></button></span></section>' +
        '<input type="checkbox" value="412"><input type="checkbox" value="88"><input type="checkbox" value="301">',
    );
    const boxes = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    const action = document.querySelector("[data-batch-action]") as HTMLButtonElement;
    const roll = action.querySelector(".cp-roll") as HTMLElement;
    const sent: string[][] = [];
    const calls: Deferred[] = [];
    const wiring: { outcome?: Outcome } = {};
    const bar = enhanceBatchBar(document.querySelector(".cp-batchbar") as HTMLElement, {
      boxes: () => boxes,
      onChange: () => {
        wiring.outcome?.rest();
      },
      signal: life.signal,
    });
    wiring.outcome = enhanceOutcome(action, {
      run: () => {
        sent.push(boxes.filter((b) => b.checked).map((b) => b.value));
        const d = deferred();
        calls.push(d);
        return d.promise;
      },
      words: { busy: "Re-running…" },
      onRest: bar.sync,
      signal: life.signal,
    });
    boxes[0]?.click();
    await until(() => roll.textContent === "Re-run 1");
    action.click();
    await until(() => action.getAttribute("aria-busy") === "true");
    boxes[1]?.click();
    boxes[2]?.click();
    await until(() => !action.hasAttribute("aria-busy") && roll.textContent === "Re-run 3");
    action.click();
    expect(sent).toEqual([["412"], ["412", "88", "301"]]);
    calls[0]?.resolve(PINNED);
    await delivered();
    expect(document.querySelector(".cp-batchbar a")).toBeNull();
    expect(action.getAttribute("aria-busy")).toBe("true");
  });

  describe("at a phone's width, in both themes", () => {
    afterEach(async () => {
      delete document.documentElement.dataset["theme"];
      await page.viewport(1280, 720);
    });

    for (const theme of ["light", "dark"] as const) {
      it(`wraps the waiting and overdue lines inside the cell, muted in the ${theme} theme`, async () => {
        await page.viewport(360, 720);
        document.documentElement.dataset["theme"] = theme;
        const { cell, button } = row();
        (cell.closest("table") as HTMLTableElement).style.inlineSize = "100%";
        const { outcome } = wired(button, { words: AGAIN });
        const box = (
          cell.querySelector(":scope > .cp-outcome") as HTMLElement
        ).getBoundingClientRect();
        const width = cell.getBoundingClientRect().width;
        for (const facts of [SENT, { ...SENT, overdue: true }]) {
          outcome.wait(facts);
          const line = lineIn(cell);
          const lines = document.createRange();
          lines.selectNodeContents(line);
          for (const rect of lines.getClientRects()) {
            expect(rect.left).toBeGreaterThanOrEqual(box.left - 0.5);
            expect(rect.right).toBeLessThanOrEqual(box.right + 0.5);
          }
          expect(cell.getBoundingClientRect().width).toBe(width);
          expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
          expect(getComputedStyle(line).color).toBe(paint("--cp-ink-muted"));
          expect(getComputedStyle(line).colorScheme).toBe(theme);
        }
      });
    }
  });
});

describe("enhanceOutcome in a second document", () => {
  it("gives focus to the link to the result once the run succeeds", async () => {
    const { doc } = frame();
    const { cell, button } = row(doc);
    const calls = wire(button);
    button.focus();
    button.click();
    await until(() => calls.length === 1);
    calls[0]?.resolve(PINNED);
    await until(() => cell.querySelector(".cp-outcome > a") !== null);
    expect(doc.activeElement).toBe(cell.querySelector(".cp-outcome > a"));
  });
});
