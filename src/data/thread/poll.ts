/**
 * poll.ts — a poll's tally, `pollTally()`, a `.cp-table` of each option's
 * ballots as ranked bars with the server's winner in its tone, and its
 * filter chips, `enhancePollChips()`, one per option after All.
 * @module
 * @internal
 */

import { numbers } from "../../core/format/intl.js";
import { instances, until } from "../../core/lifetime/lifetime.js";
import { safely } from "../../core/safely/safely.js";
import { setAttr } from "../../core/tree/tree.js";
import { glyph, toneGlyph } from "../../foundations/icons/glyph.js";
import { enhanceRankedBars } from "../ranked-bars/ranked-bars.js";
import { wordsOf, type ThreadWords } from "./words.js";

/** One option and its count of live ballots. */
export interface PollOption {
  /** Its key, as a ballot's choice names it. */
  readonly option: string;
  /** A whole number from 0. */
  readonly count: number;
}

/** A closed poll's outcome, as the server decided it, and the options it
 *  names: the winner, or each option tied. */
export interface PollResult {
  readonly outcome: "won" | "tied" | "none";
  readonly options: readonly string[];
}

/** The reader's own live ballot. */
export interface PollBallot {
  readonly choice: string;
  /** Its reason, which the cast form opens holding. */
  readonly body?: string;
  /** When the server stops taking a replace, given while it takes one. */
  readonly replaceBy?: Date | number;
}

/** A poll as one reader reads it. */
export interface ThreadPoll {
  /** In the order the poll declared them. */
  readonly options: readonly PollOption[];
  readonly state: "open" | "closed";
  readonly result?: PollResult;
  readonly mine?: PollBallot;
}

/** An app's words for an option's key, such as a label from its table. */
export type OptionWords = (option: string) => string;

export interface PollTallyOptions {
  /** The poll's name, such as its question, in the table's name. */
  readonly name: string;
  readonly option?: OptionWords;
  readonly words?: ThreadWords;
  /** A BCP 47 language tag for the counts. Default: the page's. */
  readonly locale?: string;
  /** Removes the bars. */
  readonly signal?: AbortSignal;
}

export interface PollChipsOptions {
  /** The option whose ballots show, or null for All. */
  readonly current: string | null;
  /** Shows the ballots of the option pressed, or null for All, such as by
   *  the address's query. */
  readonly choose: (option: string | null) => void;
  readonly option?: OptionWords;
  readonly words?: ThreadWords;
  readonly locale?: string;
  /** Ends the chips' wiring; what is written stays. */
  readonly signal?: AbortSignal;
}

// Sets, so a state or outcome the server added since is refused, whatever
// the app's types say.
const STATES: ReadonlySet<string> = new Set(["open", "closed"]);
const OUTCOMES: ReadonlySet<string> = new Set(["won", "tied", "none"]);

/**
 * Checks `poll` as the server must send it: at least one option, each key
 * once and not empty, each count a whole number from 0, and a result and
 * a ballot naming its options.
 * @throws {TypeError} for a poll that breaks it, a RangeError for a count.
 */
export function checkPoll(poll: ThreadPoll): ThreadPoll {
  if (poll.options.length === 0) {
    throw new TypeError("thread: a poll has no options");
  }
  const keys = new Set<string>();
  for (const { option, count } of poll.options) {
    if (option === "" || keys.has(option)) {
      throw new TypeError(`thread: "${option}" is not an option key of its own`);
    }
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new RangeError(`thread: ${String(count)} is not a count of ballots`);
    }
    keys.add(option);
  }
  if (!STATES.has(poll.state)) {
    throw new TypeError(`thread: "${poll.state}" is not a poll's state`);
  }
  const { result, mine } = poll;
  if (
    result !== undefined &&
    (!OUTCOMES.has(result.outcome) || result.options.some((o) => !keys.has(o)))
  ) {
    throw new TypeError("thread: the result names what the poll lacks");
  }
  if (mine !== undefined && !keys.has(mine.choice)) {
    throw new TypeError(`thread: "${mine.choice}" is not one of the poll's options`);
  }
  if (mine?.replaceBy !== undefined && Number.isNaN(new Date(mine.replaceBy).getTime())) {
    throw new TypeError("thread: not a valid date");
  }
  return poll;
}

/** The app's words for `key`, or the key when they throw. */
export function optionWords(words: OptionWords | undefined, key: string): string {
  return words === undefined
    ? key
    : safely(
        () => words(key),
        () => key,
      );
}

/**
 * Builds the poll's tally: a `table.cp-table` of each option, in declared
 * order, and its ballots in a `[data-bar]` cell drawn as ranked bars. The
 * options the server's result names take its tone, the winner `success`
 * and each tied `warning`, with the outcome in a `.cp-state`; with no
 * result nothing is marked, whichever leads.
 * @throws {TypeError} or a RangeError for a poll `checkPoll` refuses.
 */
export function pollTally(poll: ThreadPoll, options: PollTallyOptions): HTMLTableElement {
  checkPoll(poll);
  const w = wordsOf(options.words);
  const format = numbers(options.locale);
  const { result } = poll;
  const mark =
    result?.outcome === "won"
      ? { tone: "success" as const, words: w.won }
      : result?.outcome === "tied"
        ? { tone: "warning" as const, words: w.tied }
        : undefined;
  const marked = new Set(mark === undefined ? [] : result?.options);
  const head = document.createElement("tr");
  const choice = document.createElement("th");
  choice.scope = "col";
  choice.textContent = w.tallyOption;
  const ballots = document.createElement("th");
  ballots.scope = "col";
  ballots.dataset["bar"] = "ballots";
  ballots.textContent = w.tallyCount;
  head.append(choice, ballots);
  const body = document.createElement("tbody");
  for (const { option, count } of poll.options) {
    const name = document.createElement("th");
    name.scope = "row";
    name.append(optionWords(options.option, option));
    const cell = document.createElement("td");
    cell.dataset["bar"] = "ballots";
    const value = document.createElement("data");
    value.value = String(count);
    value.textContent = format.format(count);
    cell.append(value);
    const tr = document.createElement("tr");
    if (mark !== undefined && marked.has(option)) {
      tr.dataset["tone"] = mark.tone;
      const state = document.createElement("span");
      state.className = "cp-state";
      state.dataset["tone"] = mark.tone;
      state.append(glyph(toneGlyph(mark.tone)), mark.words);
      name.append(" ", state);
    }
    tr.append(name, cell);
    body.append(tr);
  }
  const thead = document.createElement("thead");
  thead.append(head);
  const table = document.createElement("table");
  table.className = "cp-table";
  table.setAttribute("aria-label", w.tally(options.name));
  table.append(thead, body);
  enhanceRankedBars(table, options.signal === undefined ? {} : { signal: options.signal });
  return table;
}

const chipsRecord = instances();

function chip(words: string, count: string, option: string | null): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cp-filter-chip";
  if (option !== null) {
    button.dataset["option"] = option;
  }
  const badge = document.createElement("span");
  badge.className = "cp-badge";
  badge.dataset["variant"] = "quiet";
  badge.textContent = count;
  button.append(glyph("check"), words, " ", badge);
  return button;
}

/**
 * Writes into `el`, a `.cp-cluster`, a `.cp-filter-chip` button for All
 * and one per option in declared order, each with its ballots in a
 * `.cp-badge`, and names `el` as their group. The chip of `current` is
 * pressed; pressing another presses it and calls `choose`. A second call
 * rewrites the chips and ends the first's wiring.
 * @throws {TypeError} or a RangeError for a poll `checkPoll` refuses, or
 * a `current` it lacks, before any write.
 */
export function enhancePollChips(el: Element, poll: ThreadPoll, options: PollChipsOptions): void {
  checkPoll(poll);
  const { current } = options;
  if (current !== null && !poll.options.some((o) => o.option === current)) {
    throw new TypeError(`thread: "${current}" is not one of the poll's options`);
  }
  const life = chipsRecord.replace(el, options.signal);
  if (life === null) {
    return;
  }
  const w = wordsOf(options.words);
  const format = numbers(options.locale);
  const total = poll.options.reduce((sum, o) => sum + o.count, 0);
  const all = chip(w.all, format.format(total), null);
  const chips = [
    all,
    ...poll.options.map((o) =>
      chip(optionWords(options.option, o.option), format.format(o.count), o.option),
    ),
  ];
  const press = (on: HTMLButtonElement): void => {
    for (const c of chips) {
      setAttr(c, "aria-pressed", String(c === on));
    }
  };
  for (const c of chips) {
    c.addEventListener(
      "click",
      () => {
        if (c.getAttribute("aria-pressed") === "true") {
          return;
        }
        press(c);
        options.choose(c.dataset["option"] ?? null);
      },
      until(life),
    );
  }
  press(chips.find((c) => (c.dataset["option"] ?? null) === current) ?? all);
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", w.byChoice);
  el.replaceChildren(...chips);
}
