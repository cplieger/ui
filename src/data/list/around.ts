/**
 * around.ts — what stands round the rows of a list, described: why a reading
 * failed, the terms in force, the order on a narrow page, and the button for
 * further rows.
 * @module
 */

import { h, type Described, type Kid, type Use } from "../../core/draw/draw.js";
import type { ShownPage } from "./options.js";
import type { Orders } from "./orders.js";
import type { AllWords } from "./words.js";

const glyph = (name: string, part?: string): Described =>
  h("span", { class: "cp-icon", "data-cp-icon": name, "data-part": part, "aria-hidden": "true" });

export function notice(
  text: string,
  tone: "danger" | "warning",
  again: (() => void) | undefined,
  words: AllWords,
): Described {
  return h(
    "div",
    { key: "notice", class: "cp-notice", "data-tone": tone },
    glyph(tone === "danger" ? "circle-x" : "triangle-alert"),
    h("div", { "data-part": "body" }, text),
    again !== undefined &&
      h(
        "button",
        { class: "cp-button", type: "button", "data-size": "sm", on: { click: again } },
        words.retry,
      ),
  );
}

/** A search term in force. */
export interface Term {
  readonly name: string;
  /** What it does, such as "Kind: TV". */
  readonly text: string;
}

/** The terms in force. `take` takes the named ones away; without it they are
 *  only told. */
export function termsOf(
  terms: readonly Term[],
  take: ((names: readonly string[]) => void) | undefined,
  words: AllWords,
): Described {
  const chip = ({ name, text }: Term): Described => {
    const away = (): void => {
      take?.([name]);
    };
    const press = (event: Event): void => {
      const { key } = event as KeyboardEvent;
      if (key === "Backspace" || key === "Delete") {
        event.preventDefault();
        away();
      }
    };
    return h(
      "span",
      { key: name, class: "cp-token" },
      h("span", null, text),
      take !== undefined &&
        h(
          "button",
          { type: "button", "aria-label": words.remove(text), on: { click: away, keydown: press } },
          glyph("x"),
        ),
    );
  };
  return h(
    "div",
    { key: "terms", class: "cp-active-filters", role: "group", "aria-label": words.terms },
    terms.map(chip),
    take !== undefined &&
      h(
        "button",
        {
          key: "clear",
          class: "cp-button",
          "data-variant": "quiet",
          "data-size": "sm",
          type: "button",
          on: {
            click: () => {
              take(terms.map(({ name }) => name));
            },
          },
        },
        glyph("funnel-x"),
        words.clearTerms,
      ),
  );
}

/** The order where no head can be pressed. */
export function orderMenu(
  orders: Pick<Orders<never>, "choices" | "now" | "put">,
  words: AllWords,
): Described {
  const { choices, put } = orders;
  const now = orders.now();
  const down = now?.down ?? false;
  return h(
    "div",
    { key: "order", class: "cp-list-order" },
    h(
      "label",
      null,
      h("span", { class: "cp-meta" }, words.sortBy),
      h(
        "span",
        { class: "cp-select" },
        h(
          "select",
          {
            class: "cp-input",
            value: String(now?.column ?? ""),
            on: {
              change: (event) => {
                put(Number((event.currentTarget as HTMLSelectElement).value), down);
              },
            },
          },
          now === undefined && h("option", { key: "", value: "", hidden: true }, words.unsorted),
          choices.map(({ column, head }) =>
            h("option", { key: String(column), value: String(column) }, head),
          ),
        ),
      ),
    ),
    now !== undefined &&
      h(
        "button",
        {
          key: "turn",
          class: "cp-button",
          "data-variant": "quiet",
          "data-size": "sm",
          type: "button",
          "aria-label": words.turn(down),
          on: {
            click: () => {
              put(now.column, !down);
            },
          },
        },
        glyph(down ? "arrow-down" : "arrow-up"),
      ),
  );
}

/** The button for further rows, which `use` wires. `key` tells one set's from
 *  another's. */
export const foot = (key: string, use: Use, words: AllWords): Described =>
  h(
    "div",
    { key: `foot ${key}`, class: "cp-list-foot" },
    h(
      "button",
      { class: "cp-button", type: "button", use },
      // As load-more wants them, so it moves no words of ours.
      glyph("spinner-arc", "busy"),
      h("span", { class: "cp-roll" }, words.more),
    ),
  );

/** How far the list goes: "50 of 412". */
export const reach = (rows: number, total: number, words: AllWords): Kid =>
  h("p", { key: "reach", class: "cp-list-reach cp-meta" }, words.of(rows, total));

type Side = "before" | "after";

/** "51 to 100 of 412". */
export const rangeOf = (
  first: number,
  rows: number,
  total: number | undefined,
  words: AllWords,
): string =>
  words.range(Math.min(first + 1, first + rows), first + rows, Math.max(total ?? 0, first + rows));

/** Which rows stand there, `range`, and the way to the page on each side.
 *  `asked` is the one that is on its way. */
export const pagerOf = (
  page: ShownPage,
  range: string,
  asked: Side | undefined,
  turn: (to: Side) => void,
  words: AllWords,
): Described => {
  const way = (to: Side): Described => {
    const is = page[to] !== undefined;
    return h(
      "button",
      {
        key: to,
        class: "cp-button",
        type: "button",
        "data-size": "sm",
        "aria-busy": asked === to ? "true" : undefined,
        // It keeps the focus until the page has come.
        "aria-disabled": !is || asked !== undefined ? "true" : undefined,
        on: {
          click: () => {
            if (is && asked === undefined) {
              turn(to);
            }
          },
        },
      },
      words[to],
    );
  };
  return h(
    "nav",
    { key: "pager", class: "cp-pager", "aria-label": words.pager },
    h("span", null, range),
    way("before"),
    way("after"),
  );
};
