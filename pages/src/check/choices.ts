/**
 * choices.ts — what a person can choose from in a field: a fixed list, the
 * rows of another call, or what the row's offer holds.
 * @module
 */

import type { Asked } from "../plan.ts";
import type { Type } from "./api.ts";
import { argsOf } from "./args.ts";
import type { ChoicesFile } from "./format.ts";
import type { Here, Scope } from "./scope.ts";
import { useRead } from "./scope.ts";
import { holdOpen, sourceOf } from "./sources.ts";

type Choice = NonNullable<Asked["choices"]>[number];

/** The values of a fixed list with the keys of their words, `own` first. */
export function fixedChoices(
  type: Type,
  own: string,
  at: string,
  { app, say }: Scope,
): readonly Choice[] | undefined {
  if (type.values === undefined) {
    return undefined;
  }
  const key = app.words.needValues(type, own, at, say);
  return type.values.map(String).map((value) => ({ value, words: `${key}.${value}` }));
}

export function choicesFrom(
  file: ChoicesFile,
  here: Here,
  at: string,
  scope: Scope,
): Pick<Asked, "read" | "offer"> {
  const { app, say } = scope;
  if (file.offer !== undefined) {
    const { field } = sourceOf({ offer: file.offer }, here, at, scope);
    if (field !== undefined && field.kind !== "array") {
      say(at, `${file.offer} is no list, so there is nothing to choose from`);
    }
    return { offer: file.offer };
  }
  if (file.call === undefined || file.value === undefined) {
    say(at, 'choices come from an "offer", or from a "call" with the "value" of each');
    return {};
  }
  const call = useRead(app, file.call, at, say);
  if (call === undefined) {
    return {};
  }
  const { value, label: text = value } = file;
  const item = app.api.itemsOf(app.api.fieldsOf(call.answer).get("items"));
  for (const pointer of new Set([value, text])) {
    holdOpen(app.api.follow(item, pointer, at, say), at, say);
  }
  const args = argsOf(call, { with: file.with }, here, at, scope);
  return { read: { call: call.name, args, value, text } };
}
