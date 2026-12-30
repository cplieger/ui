/**
 * filters.ts — the filters of a list, one under another: a search, boxes to
 * tick, one of several, a yes, and the order.
 * @module
 */

import { h, type Kid } from "../../core/draw/draw.js";
import { number } from "../../core/format/format.js";
import { uid } from "../../core/tree/tree.js";
import { enhanceSearch } from "../../forms/search/search.js";
import { alone, coming, type Part, type PartOptions } from "./coming.js";

export interface FilterChoice {
  readonly value: string;
  readonly text: string;
  /** How many there would be with it. */
  readonly count?: number;
}

/** One filter, with what it is set to now. */
export type Filter = {
  /** Tells it apart, such as the name of its search term. */
  readonly name: string;
  readonly label: string;
} & (
  | { readonly kind: "search"; readonly value?: string | undefined }
  /** Several of them, or none for all. */
  | {
      readonly kind: "choices";
      readonly choices: readonly FilterChoice[];
      readonly value?: readonly string[] | undefined;
    }
  /** One of them, or any. */
  | {
      readonly kind: "choice";
      readonly choices: readonly FilterChoice[];
      readonly value?: string | undefined;
    }
  | { readonly kind: "yes"; readonly value?: boolean | undefined }
  /** Always one of them, such as "Newest first". */
  | {
      readonly kind: "order";
      readonly choices: readonly FilterChoice[];
      readonly value: string;
    }
);
type FilterOf<K extends Filter["kind"]> = Extract<Filter, { readonly kind: K }>;

export interface FiltersOptions extends PartOptions {
  /** What is filtered, as a screen reader says it: "Filters of the library". */
  readonly name: string;
  /** Told what a person sets: a text, the values that are ticked, `true`, or
   *  `undefined` for a filter that is off. `isTyping` while they may go on.
   *  Show the filters with it at once, or what they set goes back. */
  readonly onChange: (
    name: string,
    value: string | readonly string[] | true | undefined,
    isTyping: boolean,
  ) => void;
  /** The first of a choice, which filters nothing. Default "Any". */
  readonly any?: string;
  /** The name of the button that empties a search. Default "Clear". */
  readonly clear?: string;
}

const inputOf = (event: Event): HTMLInputElement => event.currentTarget as HTMLInputElement;

export function filters(host: HTMLElement, options: FiltersOptions): Part<readonly Filter[]> {
  const { onChange, any = "Any", clear = "Clear" } = options;
  const base = uid("filters");

  const search = ({ name, label, value = "" }: FilterOf<"search">): Kid =>
    h(
      "div",
      {
        key: name,
        class: "cp-search",
        use: (box, signal) => {
          enhanceSearch(box as HTMLElement, { signal });
        },
      },
      h("input", {
        class: "cp-input",
        type: "search",
        placeholder: label,
        "aria-label": label,
        value,
        on: {
          input: (event) => {
            const { value: text } = inputOf(event);
            onChange(name, text === "" ? undefined : text, true);
          },
        },
      }),
      h("button", {
        class: "cp-button",
        type: "button",
        "data-variant": "quiet",
        "aria-label": clear,
        "data-cp-tip": clear,
      }),
    );

  const row = (
    text: string,
    control: Readonly<Record<string, string | boolean>>,
    set: (input: HTMLInputElement) => void,
    count?: number,
  ): Kid =>
    h(
      "li",
      { key: `row ${String(control["value"] ?? "")}` },
      h(
        "label",
        { class: "cp-list-row" },
        h("input", {
          ...control,
          on: {
            change: (event) => {
              set(inputOf(event));
            },
          },
        }),
        h("span", { class: "cp-cell-stack" }, text),
        count !== undefined &&
          h(
            "span",
            { "data-part": "end" },
            h("span", { class: "cp-badge", "data-variant": "quiet" }, number(count)),
          ),
      ),
    );
  const rows = (...inside: readonly Kid[]): Kid =>
    h(
      "ul",
      {
        class: "cp-list",
        role: "list",
        "data-surface": "plain",
        "data-divider": "none",
        "data-density": "control",
      },
      inside,
    );
  const set = ({ name, label }: Filter, inside: Kid): Kid =>
    h(
      "div",
      { key: name, role: "group", "aria-label": label },
      h("div", { class: "cp-list-heading" }, label),
      inside,
    );

  /** The choices, and what is set and is none of them any more: it stays in
   *  view until a person takes it away. */
  const withLost = (
    choices: readonly FilterChoice[],
    now: readonly string[],
  ): readonly FilterChoice[] => [
    ...choices,
    ...[...new Set(now)]
      .filter((one) => !choices.some(({ value }) => value === one))
      .map((value) => ({ value, text: value })),
  ];
  const several = (filter: FilterOf<"choices">): Kid => {
    const { name, choices, value: now = [] } = filter;
    return set(
      filter,
      rows(
        withLost(choices, now).map(({ value, text, count }) =>
          row(
            text,
            { class: "cp-checkbox", type: "checkbox", value, checked: now.includes(value) },
            (input) => {
              const ticked = input.closest("ul")?.querySelectorAll<HTMLInputElement>(":checked");
              const next = [...(ticked ?? [])].map((one) => one.value);
              onChange(name, next.length === 0 ? undefined : next, false);
            },
            count,
          ),
        ),
      ),
    );
  };
  const one = (filter: FilterOf<"choice">): Kid => {
    const { name, choices } = filter;
    // An empty value says no more than none.
    const now = filter.value === "" ? undefined : filter.value;
    const radio = (text: string, value: string | undefined, count?: number): Kid =>
      row(
        text,
        {
          class: "cp-radio",
          type: "radio",
          name: `${base}-${name}`,
          value: value ?? "",
          checked: now === value,
        },
        () => {
          onChange(name, value, false);
        },
        count,
      );
    return set(
      filter,
      rows(
        radio(any, undefined),
        withLost(choices, now === undefined ? [] : [now]).map(({ value, text, count }) =>
          radio(text, value, count),
        ),
      ),
    );
  };
  const yes = ({ name, label, value = false }: FilterOf<"yes">): Kid =>
    h(
      "div",
      { key: name },
      rows(
        row(label, { class: "cp-checkbox", type: "checkbox", checked: value }, (input) => {
          onChange(name, input.checked ? true : undefined, false);
        }),
      ),
    );
  const order = ({ name, label, choices, value }: FilterOf<"order">): Kid =>
    h(
      "label",
      { key: name, class: "cp-field" },
      h("span", { class: "cp-label" }, label),
      h(
        "span",
        { class: "cp-select" },
        h(
          "select",
          {
            class: "cp-input",
            value,
            on: {
              change: (event) => {
                onChange(name, (event.currentTarget as HTMLSelectElement).value, false);
              },
            },
          },
          withLost(choices, [value]).map((choice) =>
            h("option", { key: choice.value, value: choice.value }, choice.text),
          ),
        ),
      ),
    );

  const drawn = (filter: Filter): Kid => {
    switch (filter.kind) {
      case "search":
        return search(filter);
      case "choices":
        return several(filter);
      case "choice":
        return one(filter);
      case "yes":
        return yes(filter);
      case "order":
        return order(filter);
    }
  };
  return coming(
    host,
    alone(host, options),
    h(
      "div",
      { key: "bones", class: "cp-stack" },
      [1, 2, 3, 4].map(() => h("span", { class: "cp-skeleton", "data-variant": "last" })),
    ),
    (all) =>
      h(
        "div",
        { key: "filters", class: "cp-stack", role: "search", "aria-label": options.name },
        all.map(drawn),
      ),
  );
}
