/**
 * fields.ts — the fields of a form as the plan has them, for ui's form, and what
 * goes out of them.
 * @module
 */

import type { Choice, Entry, Field, Values as StartValues } from "@cplieger/ui/form";

import type { FormField, FormGroup, FormPart } from "../plan.ts";
import type { ReadChoices } from "./choices.ts";
import { at, holds, withAt } from "./values.ts";

type Values = Readonly<Record<string, unknown>>;

export interface FieldsSite {
  readonly words: Readonly<Record<string, string>>;
  readonly choices: ReadChoices;
  /** What is stored, as it was read last. */
  readonly stored: () => unknown;
}

const isGroup = (part: FormPart): part is FormGroup => "group" in part;
/** Where a field stands in the values, for a page's own way of reading them. */
const pointerOf = (name: string): string => `/${name.replaceAll(".", "/")}`;

export const fieldsOf = (parts: readonly FormPart[], site: FieldsSite): readonly Entry[] =>
  parts.map((part): Entry => {
    if (!isGroup(part)) {
      return fieldOf(part, site);
    }
    const { group, help, folded, when, fields } = part;
    return {
      group: site.words[group] ?? "",
      ...(help !== undefined && { help: site.words[help] ?? "" }),
      ...(folded === true && { folded }),
      ...shownWhen({ when }),
      fields: fields.map((field) => fieldOf(field, site)),
    };
  });

const shownWhen = ({ when }: { readonly when?: FormPart["when"] | undefined }) =>
  when !== undefined && { when: (now: Values) => holds(when, { row: now }) };

function fieldOf(field: FormField, site: FieldsSite): Field {
  const { words, choices, stored } = site;
  const { name, label, help, needed, when } = field;
  const base = {
    name,
    label: words[label] ?? name,
    ...(help !== undefined && { help: words[help] ?? "" }),
    ...(needed === true && { needed }),
    ...shownWhen({ when }),
  };
  switch (field.kind) {
    case "choice":
    case "choices": {
      const { kind, choices: fixed = [], read } = field;
      const zones = field.kind === "choice" && field.zones === true;
      return {
        ...base,
        kind,
        choices: zones
          ? { read: () => Promise.resolve(zonesWith(at(stored(), pointerOf(name)))) }
          : read === undefined
            ? fixed.map((one) => ({ value: one.value, text: words[one.words] ?? one.value }))
            : { read: (_, signal) => choices(read, {}, signal) },
      };
    }
    case "rows": {
      const { kind, fields, key, ordered, most, one, add } = field;
      return {
        ...base,
        kind,
        fields: fields.map((one) => fieldOf(one, site)),
        start: startOf(fields),
        ...(key !== undefined && { key }),
        ...(ordered === true && { ordered }),
        ...(most !== undefined && { most }),
        one: words[one] ?? "",
        add: words[add] ?? "",
      };
    }
    default: {
      const { empty: _, when: _when, ...own } = field;
      return { ...own, ...base };
    }
  }
}

/** Every time zone the browser knows, and `is`, for which another browser may
 *  have another name. */
function zonesWith(is: unknown): readonly Choice[] {
  const all = new Set(["UTC", ...Intl.supportedValuesOf("timeZone")]);
  if (typeof is === "string" && is !== "") {
    all.add(is);
  }
  return [...all].sort().map((value) => ({ value, text: value.replaceAll("_", " ") }));
}

/** A tick in a new row is not set, and not unknown. */
const startOf = (fields: readonly FormField[]): StartValues =>
  fields.reduce<unknown>(
    (row, { name, kind }) => (kind === "yes" ? withAt(row, pointerOf(name), false) : row),
    {},
  ) as StartValues;

const isNothing = (value: unknown): boolean =>
  value === undefined || value === null || value === "";

/** What tells a row from the others. A new one has nothing yet. */
function keyOf({ key, keyed }: Extract<FormField, { readonly kind: "rows" }>, row: Values): Values {
  if (key === undefined) {
    return {};
  }
  return isNothing(row[key]) ? (keyed === true ? { [key]: "" } : {}) : { [key]: row[key] };
}

/** What the call takes of `values`: all that `parts` have, also what is hidden,
 *  and in the place of nothing what the API takes for it. */
export function sentOf(parts: readonly FormPart[], values: unknown): Values {
  let sent: unknown = {};
  for (const field of parts.flatMap((part) => (isGroup(part) ? part.fields : [part]))) {
    const { name, kind, empty } = field;
    if (kind === "secret") {
      continue;
    }
    const is = at(values, pointerOf(name));
    // An object has to be there, also where nothing in it is chosen.
    for (let end = name.indexOf("."); end !== -1; end = name.indexOf(".", end + 1)) {
      const around = pointerOf(name.slice(0, end));
      sent = at(sent, around) === undefined ? withAt(sent, around, {}) : sent;
    }
    const goes = isNothing(is)
      ? empty
      : kind === "rows"
        ? (is as readonly Values[]).map((row) => ({
            ...keyOf(field, row),
            ...sentOf(field.fields, row),
          }))
        : is;
    if (goes !== undefined) {
      sent = withAt(sent, pointerOf(name), goes);
    }
  }
  return sent as Values;
}
