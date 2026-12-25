/**
 * chips.ts: a field that holds several short texts as chips and suggests what
 * a call of the app knows while one types. Loaded only by forms that have one.
 * @module
 */

import { enhanceTokens, type Tokens } from "../../src/forms/tokens/tokens.js";
import { h } from "./draw.js";
import { foreign, type Row } from "./entry.js";
import type { Page } from "./run.js";

export interface Suggest {
  /** A call that lists what there is, and the field that is the text. */
  readonly call: string;
  readonly value: string;
  /** The input of that call that searches, for more than fit into one list. */
  readonly search?: string;
  /** Words nobody used yet may be added too. */
  readonly own?: true;
}

/** How many are offered at once. */
const MOST = 200;

export function chips(
  page: Page,
  box: HTMLElement,
  list: HTMLElement,
  name: string,
  suggest: Suggest,
  signal: AbortSignal,
): Tokens {
  const { say } = page.said;
  const field = box.querySelector("input");
  if (field !== null) {
    field.readOnly = false;
  }
  const tokens = enhanceTokens(box, {
    name,
    suggestions: list,
    allowNew: suggest.own === true,
    signal,
    words: {
      remove: (value) => say("chips.remove", { value }),
      added: (value) => say("chips.added", { value }),
      removed: (value) => say("chips.removed", { value }),
      already: (value) => say("chips.already", { value }),
      addNew: (text) => say("chips.new", { text }),
      full: (max) => say("chips.full", { max }),
    },
  });
  let offered: readonly Element[] = [];
  let asked = ""; // what the options answer
  let turn = 0;
  /** Offers what the app lists for `text`. Answers whether there is more. */
  const offer = async (text: string): Promise<boolean> => {
    const mine = ++turn;
    asked = text;
    const { search } = suggest;
    const a = await page.look(suggest.call, {
      limit: MOST,
      ...(search === undefined || text === "" ? {} : { [search]: text }),
    });
    if (signal.aborted || mine !== turn || !a.ok) {
      return false;
    }
    const { items, next } = a.value as { items: readonly Row[]; next: string | null };
    for (const old of offered) {
      old.remove();
    }
    offered = items.map((x) => {
      const value = String(x[suggest.value]);
      return h("li", { class: "cp-list-row", role: "option", "data-value": value }, foreign(value));
    });
    // The option that adds a new word stands there already, and stays last.
    list.prepend(...offered);
    if (document.activeElement === field) {
      field?.dispatchEvent(new Event("input", { bubbles: true })); // the list narrows anew
    }
    return next !== null;
  };
  void offer("").then((more) => {
    if (!more || suggest.search === undefined) {
      return; // all of them are here, so the list narrows by itself
    }
    let wait: ReturnType<typeof setTimeout> | undefined;
    field?.addEventListener(
      "input",
      () => {
        clearTimeout(wait);
        const text = field.value.trim();
        if (text !== asked) {
          wait = setTimeout(() => void offer(text), 250);
        }
      },
      { signal },
    );
  });
  return tokens;
}
