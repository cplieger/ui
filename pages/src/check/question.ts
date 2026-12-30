/**
 * question.ts — the question before an act: its words, the facts to see and
 * the fields to fill in.
 * @module
 */

import type { Act, Asked } from "../plan.ts";
import type { ApiCall, Kind } from "./api.ts";
import { choicesFrom, fixedChoices } from "./choices.ts";
import type { AskedFile, AskFile } from "./format.ts";
import { list } from "./format.ts";
import type { Here, Scope } from "./scope.ts";
import { trim } from "./scope.ts";
import { fillOf, labelled } from "./shown.ts";

type Question = NonNullable<Act["ask"]>;

export function questionOf(
  file: AskFile,
  call: ApiCall,
  here: Here,
  at: string,
  scope: Scope,
): Question {
  const { app, say } = scope;
  const filled = Object.keys(file.with ?? {});
  const word = (part: string): string =>
    app.words.need(`pages.${file.words}.${part}`, at, say, filled);
  const [title, press] = [word("title"), word("press")];
  const text = app.words.has(`pages.${file.words}.text`) ? word("text") : undefined;
  return trim<Question>({
    title,
    text,
    press,
    fill: fillOf(file.with, [title, press, ...list(text)], here, `${at}/with`, scope),
    facts: list(file.facts).map((fact, i) =>
      labelled(fact, here, `${at}/facts/${String(i)}`, scope),
    ),
    fields: list(file.fields).flatMap((field, i) => {
      const asked = typeof field === "string" ? { name: field } : field;
      return askedOf(asked, call, here, `${at}/fields/${String(i)}`, scope);
    }),
  });
}

function askedOf(
  file: AskedFile,
  call: ApiCall,
  here: Here,
  at: string,
  scope: Scope,
): readonly Asked[] {
  const { app, say } = scope;
  const take = call.takes.get(file.name);
  if (take === undefined) {
    say(at, `"${call.name}" takes no "${file.name}"`);
    return [];
  }
  const own = `fields.${call.name}.${file.name}`;
  const type = app.api.typeOf(take.schema);
  const kind = kindOf(type.kind);
  if (kind === undefined) {
    say(at, `"${file.name}" is a whole ${type.kind}, and a question has no field for that`);
  }
  const choices = fixedChoices(type, own, at, scope);
  const from = file.from && choicesFrom(file.from, here, at, scope);
  const isChoice = choices !== undefined || from !== undefined;
  return [
    trim<Asked>({
      name: file.name,
      to: take.to,
      label: app.words.need(own, at, say),
      kind: isChoice ? "choice" : (kind ?? "text"),
      number: isChoice && kind === "number" ? true : undefined,
      // The server takes only what the row offers, and nobody knows what it
      // does without.
      needed: take.needed || from?.offer !== undefined,
      choices,
      ...from,
    }),
  ];
}

function kindOf(kind: Kind): Asked["kind"] | undefined {
  switch (kind) {
    case "boolean":
      return "yes";
    case "integer":
    case "number":
      return "number";
    case "string":
    case "any":
      return "text";
    case "object":
    case "array":
      return undefined;
  }
}
