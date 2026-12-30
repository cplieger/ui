/**
 * edits.ts — fields in the rows of a list, saved together, or each at once. A
 * change stays while its row is out of view, and what the server brings
 * meanwhile changes the rest of the row and not the change.
 * @module
 */

import { h, type Described, type Kid } from "../../core/draw/draw.js";
import { safely } from "../../core/safely/safely.js";
import type { Busy } from "./acts.js";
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
  /** The item as it was when the first change was made, with its version, so
   *  the server can refuse a change to one that is another by now. */
  readonly item: T;
  /** The new values, by the fields' names. */
  readonly values: Readonly<Record<string, FieldValue>>;
}

/** Why a change was not saved: a field's of one item, or all of it. */
export interface Refusal {
  readonly key?: string;
  readonly field?: string;
  readonly text: string;
}

export interface EditsEnv<T> {
  readonly fields: readonly { readonly head: string; readonly field: RowField<T> }[];
  /** Saves all changes in one call. */
  readonly save: (changes: readonly Change<T>[]) => Promise<readonly Refusal[] | undefined>;
  /** Saves a change as soon as it is made. */
  readonly each: boolean;
  readonly key: (item: T) => string;
  /** What a row is called. */
  readonly name: (item: T) => string;
  /** The items in the page. */
  readonly items: () => Iterable<T>;
  /** Draws the fields and the bar anew. */
  readonly changed: () => void;
  readonly tell: (words: string) => void;
  readonly busy: Busy;
  readonly words: Pick<
    AllWords,
    "save" | "discard" | "unsaved" | "changes" | "field" | "dropped" | "unclear" | "unsent"
  >;
  /** Begins every id of this list. */
  readonly id: string;
}

export interface Edits<T> {
  /** The control of a field. */
  field(field: RowField<T>, head: string, item: T): Kid;
  bar(): Described | null;
  /** The fields' values of `item` as they stand, changed or not. */
  now(item: T): Readonly<Record<string, FieldValue>>;
  /** Takes what is true of the items now. */
  news(): void;
  /** How many changes wait to be saved, and gives them up. */
  waiting(): number;
  discard(): void;
  /** The key of the item a person changed last. */
  last(): string | undefined;
}

interface Changed<T> {
  /** As it was at the first change. */
  readonly item: T;
  /** As it came last. After a refusal a person has seen it, and the next save
   *  sends this one. */
  seen: T;
  refused?: boolean;
  readonly row: string;
  readonly values: Map<string, FieldValue>;
}

export function editsOf<T>(env: EditsEnv<T>): Edits<T> {
  const { words } = env;
  const changes = new Map<string, Changed<T>>();
  /** What is being saved. The server has it soon, or refuses it. */
  let sent: readonly Change<T>[] | undefined;
  let refused: readonly Refusal[] = [];
  let last: string | undefined;

  const closed = ({ closed: why }: RowField<T>, item: T): string | undefined =>
    safely(
      () => why?.(item),
      () => words.unclear,
    );
  const onItsWay = (key: string, name: string): FieldValue | undefined =>
    sent?.find((change) => change.key === key)?.values[name];
  /** What a field has without the changes that are not on their way. */
  const base = (field: RowField<T>, item: T, key: string): FieldValue =>
    onItsWay(key, field.name) ?? field.value(item);
  const drop = (key: string, name: string): void => {
    const change = changes.get(key);
    change?.values.delete(name);
    if (change?.values.size === 0) {
      changes.delete(key);
    }
    refused = refused.filter((r) => r.key !== key || r.field !== name);
  };
  const put = (field: RowField<T>, item: T, value: FieldValue): void => {
    const key = env.key(item);
    last = key;
    refused = refused.filter((r) => r.key !== key || r.field !== field.name);
    // While it is on its way nobody knows what the server will have, so what a
    // person wants stays said.
    if (onItsWay(key, field.name) === undefined && value === field.value(item)) {
      drop(key, field.name);
    } else {
      const change = changes.get(key) ?? {
        item,
        seen: item,
        row: env.name(item),
        values: new Map(),
      };
      change.values.set(field.name, value);
      changes.set(key, change);
    }
    env.changed();
    if (env.each) {
      void sendEach();
    }
  };
  const news = (): void => {
    let dropped = 0;
    for (const item of env.items()) {
      const key = env.key(item);
      const change = changes.get(key);
      if (change !== undefined) {
        change.seen = item;
      }
      for (const { field } of change === undefined ? [] : env.fields) {
        const value = change?.values.get(field.name);
        // One that is on its way is judged once the answer is there.
        if (value === undefined || onItsWay(key, field.name) !== undefined) {
          continue;
        }
        const gone =
          closed(field, item) !== undefined ||
          (typeof value === "string" &&
            field.choices?.(item).every((choice) => choice.value !== value) === true);
        if (gone || field.value(item) === value) {
          drop(key, field.name);
          dropped += Number(gone);
        }
      }
    }
    if (dropped > 0) {
      env.tell(words.dropped(dropped));
    }
  };
  /** Whether it was saved. */
  const save = async (): Promise<boolean> => {
    const now = [...changes].map(([key, { item, seen, refused: again, values }]) => ({
      key,
      item: again === true ? seen : item,
      values: Object.fromEntries(values),
    }));
    sent = now;
    let isSaved: boolean;
    try {
      refused = (await env.save(now)) ?? [];
      isSaved = refused.length === 0;
      for (const { key, values } of refused.length === 0 ? now : []) {
        for (const [name, value] of Object.entries(values)) {
          // What was changed again meanwhile is not saved yet.
          if (changes.get(key)?.values.get(name) === value) {
            drop(key, name);
          }
        }
      }
    } finally {
      sent = undefined;
    }
    for (const { key } of now) {
      const change = changes.get(key);
      if (change !== undefined) {
        change.refused = true;
      }
    }
    news();
    if (refused.length > 0) {
      env.tell(refused.map(reason).join(" "));
    }
    env.changed();
    return isSaved;
  };
  /** One call at a time: what is changed meanwhile goes with the next. */
  const sendEach = async (): Promise<void> => {
    while (sent === undefined && changes.size > 0) {
      const now = [...changes].flatMap(([key, { values }]) =>
        [...values].map(([name, value]) => ({ key, name, value })),
      );
      const unsent: readonly Refusal[] = await save().then(
        () => refused,
        (error: unknown) => {
          reportError(error);
          env.tell(words.unsent);
          return [{ text: words.unsent }];
        },
      );
      if (unsent.length === 0) {
        continue;
      }
      // It goes back to what is stored, unless it was changed again.
      for (const { key, name, value } of now) {
        if (changes.get(key)?.values.get(name) === value) {
          drop(key, name);
        }
      }
      refused = now.flatMap(({ key, name }) =>
        unsent
          .filter((r) => (r.key ?? key) === key && (r.field ?? name) === name)
          .map(({ text }) => ({ key, field: name, text })),
      );
      env.changed();
    }
  };
  /** A refusal with the row and the field it is for. */
  const reason = ({ key, field, text }: Refusal): string => {
    const row = key === undefined ? undefined : changes.get(key)?.row;
    const head = env.fields.find((one) => one.field.name === field)?.head;
    return row === undefined
      ? text
      : `${head === undefined ? row : words.field(head, row)}: ${text}`;
  };
  const discard = (): void => {
    changes.clear();
    refused = [];
    env.changed();
  };
  const said = (): string => {
    const here = new Set([...env.items()].map(env.key));
    let n = 0;
    let out = 0;
    for (const [key, { values }] of changes) {
      n += values.size;
      out += here.has(key) ? 0 : values.size;
    }
    return words.changes(n, out);
  };

  return {
    field: (field, head, item) => {
      const key = env.key(item);
      const why = closed(field, item);
      const change = changes.get(key)?.values.get(field.name);
      const now = change ?? base(field, item, key);
      const wrong =
        change === undefined && !env.each
          ? undefined
          : refused.find((r) => r.key === key && r.field === field.name)?.text;
      const note = wrong ?? why;
      const id = `${env.id}-${key}-${field.name}`.replaceAll(/\s+/gu, "_");
      const props = {
        "aria-label": words.field(head, env.name(item)),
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
                class: env.each ? "cp-switch" : "cp-checkbox",
                type: "checkbox",
                role: env.each ? "switch" : undefined,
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
      if (changes.size === 0 || env.each) {
        return null;
      }
      const saving = sent !== undefined;
      return h(
        "div",
        { key: "save", class: "cp-savebar", role: "group", "aria-label": words.unsaved },
        h(
          "div",
          null,
          h("span", { "data-part": "count" }, said()),
          // All of them: a row may be out of view.
          refused.map((one) => h("p", { class: "cp-field-error" }, reason(one))),
        ),
        h(
          "button",
          {
            key: "discard",
            class: "cp-button",
            type: "button",
            on: { click: discard },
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
            "aria-disabled": saving ? "true" : undefined,
            on: {
              click: (event) => {
                if (!saving) {
                  env.busy(event.currentTarget as HTMLButtonElement, save);
                }
              },
            },
          },
          words.save,
        ),
      );
    },
    now: (item) => {
      const key = env.key(item);
      return Object.fromEntries(
        env.fields.map(({ field }) => [
          field.name,
          changes.get(key)?.values.get(field.name) ?? base(field, item, key),
        ]),
      );
    },
    news: () => {
      safely(news, () => undefined);
    },
    waiting: () =>
      env.each ? 0 : [...changes.values()].reduce((n, { values }) => n + values.size, 0),
    discard,
    last: () => last,
  };
}
