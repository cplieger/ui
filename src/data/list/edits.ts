/**
 * edits.ts — fields in the rows of a list, saved together. A change stays
 * while its row is out of view, and what the server brings meanwhile changes
 * the rest of the row and not the change.
 * @module
 */

import { withAsyncFeedback } from "@cplieger/reactive/dom";

import { h, type Described, type Kid } from "../../core/draw/draw.js";
import { safely } from "../../core/safely/safely.js";
import type { AllWords } from "./words.js";

export type FieldValue = string | boolean;

/** A field of a column that a person can change. */
export interface RowField<T> {
  readonly name: string;
  readonly value: (item: T) => FieldValue;
  /** What can be chosen. Without it the field is a yes or a no. */
  readonly choices?: (item: T) => readonly { readonly value: string; readonly text: string }[];
  /** Why it cannot be changed now. It stands under the field. */
  readonly closed?: (item: T) => string | undefined;
}

/** What a person has changed in one item. */
export interface Change<T> {
  readonly key: string;
  /** The item as it came last. */
  readonly item: T;
  /** The new values, by the fields' names. */
  readonly values: Readonly<Record<string, FieldValue>>;
}

/** Why a change was not saved: at its field, or with no `key` in the bar. */
export interface Refusal {
  readonly key?: string;
  readonly field?: string;
  readonly text: string;
}

export interface EditsEnv<T> {
  readonly fields: readonly RowField<T>[];
  /** Saves all changes in one call. */
  readonly save: (changes: readonly Change<T>[]) => Promise<readonly Refusal[] | undefined>;
  readonly key: (item: T) => string;
  /** The items in the page, by their keys. */
  readonly items: () => ReadonlyMap<string, T>;
  /** Draws the fields and the bar anew. */
  readonly changed: () => void;
  readonly tell: (words: string) => void;
  readonly words: Pick<
    AllWords,
    "save" | "discard" | "unsaved" | "changes" | "field" | "dropped" | "unclear"
  >;
  /** Begins every id of this list. */
  readonly id: string;
}

export interface Edits<T> {
  /** The field `name` of `item`, whose row is called `row`. */
  field(field: RowField<T>, head: string, item: T, row: string): Kid;
  bar(): Described | null;
  /** Takes what is true of the items now. */
  news(): void;
  /** The key of the item a person changed last. */
  last(): string | undefined;
}

export function editsOf<T>(env: EditsEnv<T>): Edits<T> {
  const { words } = env;
  const changes = new Map<string, { item: T; readonly values: Map<string, FieldValue> }>();
  let refused: readonly Refusal[] = [];
  let last: string | undefined;
  const closed = ({ closed: why }: RowField<T>, item: T): string | undefined =>
    safely(
      () => why?.(item),
      () => words.unclear,
    );
  const drop = (key: string, name: string): void => {
    const change = changes.get(key);
    change?.values.delete(name);
    if (change?.values.size === 0) {
      changes.delete(key);
    }
  };
  const put = (field: RowField<T>, item: T, value: FieldValue): void => {
    const key = env.key(item);
    last = key;
    refused = refused.filter(
      (r) => r.key !== undefined && (r.key !== key || r.field !== field.name),
    );
    if (value === field.value(item)) {
      drop(key, field.name);
    } else {
      const change = changes.get(key) ?? { item, values: new Map<string, FieldValue>() };
      change.values.set(field.name, value);
      changes.set(key, change);
    }
    env.changed();
  };
  const count = (): number => [...changes.values()].reduce((n, { values }) => n + values.size, 0);
  const said = (): string => {
    const items = env.items();
    const out = [...changes].filter(([key]) => !items.has(key));
    return words.changes(
      count(),
      out.reduce((n, [, { values }]) => n + values.size, 0),
    );
  };
  const save = async (): Promise<void> => {
    const sent = [...changes].map(([key, { item, values }]) => ({
      key,
      item,
      values: Object.fromEntries(values),
    }));
    refused = (await env.save(sent)) ?? [];
    if (refused.length === 0) {
      // What was changed again meanwhile is not saved yet.
      for (const { key, values } of sent) {
        for (const [name, value] of Object.entries(values)) {
          if (changes.get(key)?.values.get(name) === value) {
            drop(key, name);
          }
        }
      }
    } else {
      env.tell(refused.map(({ text }) => text).join(" "));
    }
    env.changed();
  };

  return {
    field: (field, head, item, row) => {
      const key = env.key(item);
      const why = closed(field, item);
      const now = changes.get(key)?.values.get(field.name) ?? field.value(item);
      const wrong = refused.find((r) => r.key === key && r.field === field.name)?.text;
      const note = wrong ?? why;
      const id = `${env.id}-${key}-${field.name}`.replaceAll(/\s+/gu, "_");
      const props = {
        "aria-label": words.field(head, row),
        "aria-invalid": wrong === undefined ? undefined : "true",
        "aria-describedby": note === undefined ? undefined : id,
        disabled: why !== undefined,
      };
      const control =
        field.choices === undefined
          ? h(
              "label",
              { key: "field", "data-part": "field" },
              h("input", {
                ...props,
                class: "cp-checkbox",
                type: "checkbox",
                checked: now === true,
                on: {
                  change: (event) => {
                    put(field, item, (event.currentTarget as HTMLInputElement).checked);
                  },
                },
              }),
            )
          : h(
              "span",
              { key: "field", class: "cp-select", "data-part": "field" },
              h(
                "select",
                {
                  ...props,
                  class: "cp-input",
                  value: String(now),
                  on: {
                    change: (event) => {
                      put(field, item, (event.currentTarget as HTMLSelectElement).value);
                    },
                  },
                },
                field
                  .choices(item)
                  .map(({ value, text }) => h("option", { key: value, value }, text)),
              ),
            );
      return [
        control,
        note !== undefined &&
          h(
            "small",
            { key: "note", id, class: wrong === undefined ? "cp-meta" : "cp-field-error" },
            note,
          ),
      ];
    },
    bar: () => {
      if (changes.size === 0) {
        return null;
      }
      const general = refused.filter(({ key }) => key === undefined || !env.items().has(key));
      return h(
        "div",
        { key: "save", class: "cp-savebar", role: "group", "aria-label": words.unsaved },
        h(
          "div",
          null,
          h("span", { "data-part": "count" }, said()),
          general.map(({ text }) => h("p", { class: "cp-field-error" }, text)),
        ),
        h(
          "button",
          {
            key: "discard",
            class: "cp-button",
            type: "button",
            on: {
              click: () => {
                changes.clear();
                refused = [];
                env.changed();
              },
            },
          },
          words.discard,
        ),
        h(
          "button",
          {
            key: "save",
            class: "cp-button",
            type: "button",
            "data-variant": "primary",
            on: {
              click: (event) => {
                withAsyncFeedback(event.currentTarget as HTMLButtonElement, save).catch(
                  reportError,
                );
              },
            },
          },
          words.save,
        ),
      );
    },
    news: () => {
      const items = env.items();
      let dropped = 0;
      for (const [key, change] of changes) {
        const item = items.get(key);
        if (item === undefined) {
          continue;
        }
        change.item = item;
        for (const field of env.fields) {
          const value = change.values.get(field.name);
          if (value === undefined) {
            continue;
          }
          if (closed(field, item) !== undefined) {
            dropped += 1;
            drop(key, field.name);
          } else if (field.value(item) === value) {
            drop(key, field.name);
          }
        }
      }
      if (dropped > 0) {
        env.tell(words.dropped(dropped));
      }
    },
    last: () => last,
  };
}
