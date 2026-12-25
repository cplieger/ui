/**
 * chips.ts: a field that holds several short texts as chips and suggests what
 * a call of the app knows while one types. Loaded only by forms that have one.
 * @module
 */

import { enhanceTokens, type Tokens } from "../../src/forms/tokens/tokens.js";
import { h } from "./draw.js";
import { foreign, type Row } from "./entry.js";
import type { Page } from "./run.js";
import { every } from "./sheet.js";

export interface Suggest {
  /** A call that lists what there is, and the field that is the text. */
  readonly call: string;
  readonly value: string;
  /** Words nobody used yet may be added too. */
  readonly own?: true;
}

export function chips(
  page: Page,
  box: HTMLElement,
  list: HTMLElement,
  name: string,
  suggest: Suggest,
  signal: AbortSignal,
): Tokens {
  const { say } = page.said;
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
  void every(page, suggest.call).then(({ items }) => {
    if (!signal.aborted) {
      // The option that adds a new word stands there already, and stays last.
      list.prepend(
        ...(items as readonly Row[]).map((x) => {
          const text = String(x[suggest.value]);
          return h(
            "li",
            { class: "cp-list-row", role: "option", "data-value": text },
            foreign(text),
          );
        }),
      );
    }
  });
  return tokens;
}
