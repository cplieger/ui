/**
 * state-history.ts — `createStateHistory()` builds a `.cp-state-history`: a
 * strip of one cell per observation, oldest first, each in its state's
 * tone, with no axis. The strip's name sums the states up in words, a legend
 * pairs each tone with its word, and a Table view toggle shows the same
 * observations as a table, so colour is never the only channel.
 * @module
 */

import { whenAborted } from "../../core/lifetime/lifetime.js";
import { syncTable, tableView, type TableModel } from "../table/view.js";

/** The tones a state can take, as `data-tone` names them. */
export type StateHistoryTone = "accent" | "danger" | "neutral" | "success" | "warning";

/** A state an observation can be in. */
export interface StateHistoryState {
  readonly tone: StateHistoryTone;
  /** The state in words, such as "Answered", in the legend and the table. */
  readonly word: string;
}

/** One observation: its state's key, and its row's label in the table. */
export interface StateHistoryPoint<K extends string = string> {
  readonly state: K;
  /** Such as a time, "14:02". Default from `words.label`. */
  readonly label?: string;
}

/** The words the element writes. */
export interface StateHistoryWords {
  /** One state's share of the summary. Default "22 answered". */
  readonly tally?: (count: number, word: string) => string;
  /** The table's two column headers. Default "Check" and "State". */
  readonly point?: string;
  readonly state?: string;
  /** A row's label when its point has none, `n` counting from 1 for the
   *  oldest. Default "Check 3", and "Check 25, the latest" for the last. */
  readonly label?: (n: number, latest: boolean) => string;
}

export interface StateHistoryOptions<K extends string> {
  /** Such as "Sonarr, the last 25 checks": the strip's and the table's name. */
  readonly name: string;
  /** Each state's tone and word, in the order the summary and legend list
   *  them: `Object.keys` order, so integer-like keys such as "503" come
   *  first, ascending. */
  readonly states: Readonly<Record<K, StateHistoryState>>;
  readonly words?: StateHistoryWords;
  /** A button in the page, written `hidden`, that switches to the table and
   *  back by its `aria-pressed`; pressed at the start shows the table. */
  readonly toggle?: HTMLButtonElement;
  /** Removes the toggle's listener, hides it and shows the strip. */
  readonly signal?: AbortSignal;
}

const SVG = "http://www.w3.org/2000/svg";

function make<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  text?: string,
  ...children: Node[]
): HTMLElementTagNameMap[T] {
  const el = document.createElement(tag);
  if (text !== undefined) {
    el.textContent = text;
  }
  el.append(...children);
  return el;
}

/**
 * Builds the strip, its legend and its table from `points`, oldest first.
 * The legend and the summary name only the states that occur. The table
 * lists the newest first.
 * @throws {RangeError} when a point names a state `states` lacks.
 */
export function createStateHistory<K extends string>(
  points: readonly StateHistoryPoint<NoInfer<K>>[],
  options: StateHistoryOptions<K>,
): HTMLElement {
  const { name, states, words = {}, toggle, signal } = options;
  const tally = words.tally ?? ((n: number, w: string) => `${String(n)} ${w.toLowerCase()}`);
  const label =
    words.label ??
    ((n: number, latest: boolean) =>
      latest ? `Check ${String(n)}, the latest` : `Check ${String(n)}`);
  const counts = new Map<K, number>();
  for (const p of points) {
    if (!Object.hasOwn(states, p.state)) {
      throw new RangeError(`State history: no state named "${p.state}"`);
    }
    counts.set(p.state, (counts.get(p.state) ?? 0) + 1);
  }
  const seen = (Object.keys(states) as K[]).filter((k) => counts.has(k));

  const strip = document.createElementNS(SVG, "svg");
  strip.setAttribute("viewBox", "0 0 100 10");
  strip.setAttribute("preserveAspectRatio", "none");
  strip.setAttribute("role", "img");
  const sum = seen.map((k) => tally(counts.get(k) ?? 0, states[k].word)).join(", ");
  strip.setAttribute("aria-label", sum === "" ? name : `${name}: ${sum}`);
  const w = 100 / points.length;
  // A long history thins the gap with the cells, or a cell's width goes
  // negative and SVG draws nothing.
  const gap = Math.min(0.3, w / 2);
  points.forEach((p, i) => {
    const cell = document.createElementNS(SVG, "rect");
    cell.setAttribute("x", String(i * w + gap / 2));
    cell.setAttribute("width", String(w - gap));
    cell.setAttribute("height", "10");
    cell.setAttribute("rx", "0.6");
    cell.dataset["tone"] = states[p.state].tone;
    strip.append(cell);
  });

  const legend = make("div");
  legend.dataset["part"] = "legend";
  for (const k of seen) {
    const key = make("span", states[k].word);
    key.dataset["tone"] = states[k].tone;
    legend.append(key);
  }

  const t: TableModel = {
    corner: words.point ?? "Check",
    columns: [{ text: words.state ?? "State", num: false }],
    rows: points
      .map((p, i) => ({
        key: String(i),
        head: [p.label ?? label(i + 1, i === points.length - 1)],
        cells: [{ parts: [states[p.state].word], num: false }],
      }))
      .reverse(),
    after: "",
  };
  const panel = make("div");
  panel.className = "cp-panel";
  panel.dataset["flush"] = "";
  panel.dataset["part"] = "table";
  syncTable(panel, t, { label: name }, true);

  const show = (on: boolean): void => {
    strip.toggleAttribute("hidden", on);
    legend.hidden = on;
    panel.hidden = !on;
  };
  const view = tableView(toggle, show, signal);
  show(view.on);
  view.offer(true);
  whenAborted(signal, () => {
    view.offer(false);
    show(false);
  });

  const el = make("div", undefined, strip, legend, panel);
  el.className = "cp-state-history";
  return el;
}
