import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { reported } from "../../feedback/test-helpers/reported.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { loadPolls } from "./test-helpers/polls.js";
import { enhancePollChips, pollTally, type ThreadPoll } from "./thread.js";

let open: ThreadPoll;
let question = "";
let won: ThreadPoll;
let tied: ThreadPoll;
let life = new AbortController();

beforeAll(async () => {
  ({ open, question, won, tied } = await loadPolls());
});

useSystemSheet({ still: true });

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const rows = (table: HTMLTableElement) => [...(table.tBodies[0]?.rows ?? [])];
const option = (tr: HTMLTableRowElement) => tr.cells[0]?.firstChild?.textContent ?? "";
const count = (tr: HTMLTableRowElement) =>
  tr.querySelector("td[data-bar] > data")?.getAttribute("value");

describe("pollTally", () => {
  it("lists each option in declared order with its count as a bar", () => {
    const table = pollTally(open, { name: question, signal: life.signal });
    document.body.append(table);
    expect(table.matches("table.cp-table")).toBe(true);
    expect(table.getAttribute("aria-label")).toBe(`Ballots on ${question}`);
    expect([...(table.tHead?.rows[0]?.cells ?? [])].map((c) => [c.textContent, c.scope])).toEqual([
      ["Choice", "col"],
      ["Ballots", "col"],
    ]);
    expect(table.tHead?.rows[0]?.cells[1]?.dataset["bar"]).toBe("ballots");
    expect(rows(table).map(option)).toEqual(["newest", "oldest", "either"]);
    expect(rows(table).map(count)).toEqual(["3", "1", "0"]);
    expect(rows(table).map((tr) => tr.cells[0]?.scope)).toEqual(["row", "row", "row"]);
    expect(table.querySelectorAll('td[data-bar="ballots"] > [data-part="bar"]')).toHaveLength(3);
  });

  it("gives no row a tone while the server names no result, whatever leads", () => {
    const table = pollTally(open, { name: question, signal: life.signal });
    expect(table.querySelectorAll("[data-tone]")).toHaveLength(0);
    expect(table.querySelector(".cp-state")).toBeNull();
  });

  it("marks the option the server says won, by tone and in words", () => {
    const table = pollTally(won, { name: "Where does the composer sit?", signal: life.signal });
    const [above, below] = rows(table);
    expect(above?.dataset["tone"]).toBe("success");
    const state = above?.querySelector("th > .cp-state");
    expect(state?.getAttribute("data-tone")).toBe("success");
    expect(state?.textContent).toBe("Won");
    expect(state?.querySelector('.cp-icon[data-cp-icon="circle-check"]')).not.toBeNull();
    expect(above?.cells[0]?.textContent).toBe("above Won");
    expect(below?.hasAttribute("data-tone")).toBe(false);
    expect(below?.querySelector(".cp-state")).toBeNull();
  });

  it("marks each option the server says tied, and only those", () => {
    const table = pollTally(tied, { name: "Which icon marks a reply?", signal: life.signal });
    expect(rows(table).map((tr) => tr.dataset["tone"] ?? null)).toEqual([
      "warning",
      "warning",
      null,
    ]);
    expect(rows(table).map((tr) => tr.querySelector(".cp-state")?.textContent ?? null)).toEqual([
      "Tied",
      "Tied",
      null,
    ]);
  });

  it("marks nothing for an outcome of none", () => {
    const table = pollTally(
      { ...won, result: { outcome: "none", options: [] } },
      { name: "Where does the composer sit?", signal: life.signal },
    );
    expect(table.querySelectorAll("[data-tone]")).toHaveLength(0);
  });

  it("writes the app's words, option words and number format", () => {
    const labels: Record<string, string> = { above: "Au-dessus", below: "En dessous" };
    const table = pollTally(
      {
        ...won,
        options: [
          { option: "above", count: 1234 },
          { option: "below", count: 2 },
        ],
      },
      {
        name: "Composer",
        option: (key) => labels[key] ?? key,
        words: {
          tally: (name) => `Bulletins : ${name}`,
          tallyOption: "Choix",
          tallyCount: "Bulletins",
          won: "Gagné",
        },
        locale: "fr",
        signal: life.signal,
      },
    );
    expect(table.getAttribute("aria-label")).toBe("Bulletins : Composer");
    expect([...(table.tHead?.rows[0]?.cells ?? [])].map((c) => c.textContent)).toEqual([
      "Choix",
      "Bulletins",
    ]);
    expect(rows(table).map(option)).toEqual(["Au-dessus", "En dessous"]);
    expect(rows(table)[0]?.querySelector("td > data")?.textContent).toBe(
      new Intl.NumberFormat("fr").format(1234),
    );
    expect(rows(table)[0]?.querySelector(".cp-state")?.textContent).toBe("Gagné");
  });

  it("names the tally in the default words when the app's throw, and reports the throw", () => {
    const errors = reported();
    const thrown = new Error("no words");
    const table = pollTally(open, {
      name: question,
      words: {
        tally: () => {
          throw thrown;
        },
      },
      signal: life.signal,
    });
    expect(table.getAttribute("aria-label")).toBe(`Ballots on ${question}`);
    expect(errors).toEqual([thrown]);
  });

  it("keeps an option's key when the app's option words throw, and reports each throw", () => {
    const errors = reported();
    const thrown = new Error("no label");
    const table = pollTally(open, {
      name: question,
      option: () => {
        throw thrown;
      },
      signal: life.signal,
    });
    expect(rows(table).map(option)).toEqual(["newest", "oldest", "either"]);
    expect(errors).toEqual([thrown, thrown, thrown]);
  });

  it("throws for a poll the server could not have sent", () => {
    const name = question;
    const bad: unknown[] = [
      { ...open, options: [] },
      {
        ...open,
        options: [
          { option: "a", count: 1 },
          { option: "a", count: 2 },
        ],
      },
      { ...open, options: [{ option: "", count: 1 }] },
      { ...open, state: "ended" },
      { ...won, result: { outcome: "won", options: ["sideways"] } },
      { ...won, result: { outcome: "maybe", options: [] } },
      { ...open, mine: { choice: "sideways" } },
      { ...open, mine: { choice: "newest", replaceBy: Number.NaN } },
    ];
    for (const poll of bad) {
      expect(() => pollTally(poll as ThreadPoll, { name })).toThrow(TypeError);
    }
    for (const n of [-1, 1.5, Number.NaN]) {
      expect(() => pollTally({ ...open, options: [{ option: "a", count: n }] }, { name })).toThrow(
        RangeError,
      );
    }
  });
});

function group(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "cp-cluster";
  document.body.append(el);
  return el;
}

const chips = (el: Element) => [...el.querySelectorAll<HTMLButtonElement>(":scope > button")];
const pressed = (el: Element) =>
  chips(el)
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.dataset["option"] ?? "all");

describe("enhancePollChips", () => {
  it("writes All, then a chip per option in declared order, each with its count", () => {
    const el = group();
    enhancePollChips(el, open, { current: null, choose: () => undefined, signal: life.signal });
    expect(el.getAttribute("role")).toBe("group");
    expect(el.getAttribute("aria-label")).toBe("Ballots by choice");
    expect(chips(el).map((b) => b.textContent)).toEqual([
      "All 4",
      "newest 3",
      "oldest 1",
      "either 0",
    ]);
    expect(chips(el).map((b) => b.dataset["option"] ?? null)).toEqual([
      null,
      "newest",
      "oldest",
      "either",
    ]);
    for (const b of chips(el)) {
      expect(b.matches('button.cp-filter-chip[type="button"]')).toBe(true);
      expect(b.querySelector(':scope > .cp-icon[data-cp-icon="check"]')).not.toBeNull();
      expect(b.querySelector(':scope > .cp-badge[data-variant="quiet"]')).not.toBeNull();
    }
    expect(pressed(el)).toEqual(["all"]);
  });

  it("presses the option it shows", () => {
    const el = group();
    enhancePollChips(el, open, { current: "oldest", choose: () => undefined, signal: life.signal });
    expect(pressed(el)).toEqual(["oldest"]);
  });

  it("chooses a pressed option, and All, at once", () => {
    const el = group();
    const chosen: (string | null)[] = [];
    enhancePollChips(el, open, {
      current: null,
      choose: (o) => chosen.push(o),
      signal: life.signal,
    });
    chips(el)[1]?.click();
    expect(pressed(el)).toEqual(["newest"]);
    chips(el)[1]?.click();
    chips(el)[0]?.click();
    expect(pressed(el)).toEqual(["all"]);
    expect(chosen).toEqual(["newest", null]);
  });

  it("writes the app's words and option words", () => {
    const el = group();
    enhancePollChips(el, open, {
      current: null,
      choose: () => undefined,
      option: (key) => key.toUpperCase(),
      words: { all: "Tous", byChoice: "Bulletins par choix" },
      signal: life.signal,
    });
    expect(el.getAttribute("aria-label")).toBe("Bulletins par choix");
    expect(chips(el).map((b) => b.textContent)).toEqual([
      "Tous 4",
      "NEWEST 3",
      "OLDEST 1",
      "EITHER 0",
    ]);
  });

  it("rewrites its chips on a second call, as a re-read brings", () => {
    const el = group();
    enhancePollChips(el, open, { current: null, choose: () => undefined, signal: life.signal });
    enhancePollChips(
      el,
      {
        ...open,
        options: [
          { option: "newest", count: 4 },
          { option: "oldest", count: 1 },
        ],
      },
      { current: "newest", choose: () => undefined, signal: life.signal },
    );
    expect(chips(el).map((b) => b.textContent)).toEqual(["All 5", "newest 4", "oldest 1"]);
    expect(pressed(el)).toEqual(["newest"]);
  });

  it("throws before writing for an option the poll lacks", () => {
    const el = group();
    expect(() => {
      enhancePollChips(el, open, { current: "sideways", choose: () => undefined });
    }).toThrow(TypeError);
    expect(el.childElementCount).toBe(0);
    expect(el.hasAttribute("role")).toBe(false);
  });
});
