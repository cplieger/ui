/**
 * reads.ts — what a page reads, and which search terms of it stand in the
 * page's address.
 * @module
 */

import type { Read, Term } from "../plan.ts";
import type { ApiCall, Type } from "./api.ts";
import { argsOf } from "./args.ts";
import { fixedChoices } from "./choices.ts";
import type { PageFile, ReadFile } from "./format.ts";
import type { Scope } from "./scope.ts";
import { namesUnder, trim } from "./scope.ts";

export type Reads = Readonly<Record<string, Read>>;

/** The reads of a page. `calls` has the call of each that the API knows. */
export function readsOf(
  page: PageFile,
  calls: ReadonlyMap<string, ApiCall | undefined>,
  scope: Scope,
): Reads {
  const reads = Object.entries(page.data ?? {}).flatMap(([name, file]) => {
    const at = `/data/${name}`;
    if (waitsForItself(page, name)) {
      scope.say(at, `what "${name}" needs comes from "${name}" itself`);
    }
    const call = calls.get(name);
    return call === undefined ? [] : [[name, readOf(name, file, call, page, scope)] as const];
  });
  return Object.fromEntries(reads);
}

/** Whether `name` takes a value that comes, over however many steps, from its
 *  own answer. */
function waitsForItself(page: PageFile, name: string): boolean {
  const before = (read: string): readonly string[] => {
    const given = page.data?.[read]?.with;
    const starts = [...namesUnder(given, "value")].map((value) => page.values?.[value]?.start);
    return [given, ...starts].flatMap((from) => [...namesUnder(from, "of")]);
  };
  const waiting = new Set(before(name));
  // A set gives what is added while it is walked, each once.
  for (const read of waiting) {
    for (const one of before(read)) {
      waiting.add(one);
    }
  }
  return waiting.has(name);
}

/** The name in the address for the place of a table's page, where the server
 *  gives the pages on both sides. */
function turnsOf(name: string, call: ApiCall, page: PageFile, { app }: Scope): string | undefined {
  const lists = Object.values(page.pieces).filter(({ piece }) => piece === "list");
  // What a list in rows shows as well grows for both.
  const tables = new Set(
    lists
      .map(({ data }) => data)
      .filter((data) => lists.every((one) => one.data !== data || one.columns !== undefined)),
  );
  const fields = app.api.fieldsOf(call.answer);
  const isPaged = ["next_cursor", "prev_cursor", "offset", "total"].every((one) => fields.has(one));
  return tables.has(name) && call.takes.has("cursor") && isPaged
    ? tables.size === 1
      ? "cursor"
      : `${name}.cursor`
    : undefined;
}

function readOf(name: string, file: ReadFile, call: ApiCall, page: PageFile, scope: Scope): Read {
  const at = `/data/${name}`;
  if (file.same_as !== undefined) {
    holdSameTerms(file.same_as, call, page, at, scope);
  }
  if (file.with?.["cursor"] !== undefined) {
    scope.say(`${at}/with/cursor`, 'the page sends "cursor" by itself');
  }
  return trim<Read>({
    call: call.name,
    args: argsOf(call, { with: file.with }, {}, at, scope),
    terms: (file.address ?? []).flatMap((name) => termOf(name, call, `${at}/address`, scope)),
    same_as: file.same_as,
    turns: turnsOf(name, call, page, scope),
    on: file.on,
    slow: file.slow && scope.app.words.need(`pages.${file.slow.words}`, at, scope.say),
  });
}

function holdSameTerms(
  other: string,
  call: ApiCall,
  page: PageFile,
  at: string,
  { say }: Scope,
): void {
  const read = Object.hasOwn(page.data ?? {}, other) ? page.data?.[other] : undefined;
  if (read === undefined) {
    say(at, `no data "${other}"`);
  } else if (read.address?.some((term) => call.takes.has(term)) !== true) {
    say(at, `"${call.name}" takes none of the search terms of "${other}"`);
  }
}

function termOf(name: string, call: ApiCall, at: string, scope: Scope): readonly Term[] {
  const { app, say } = scope;
  const take = call.takes.get(name);
  if (take === undefined) {
    say(at, `"${call.name}" takes no "${name}"`);
    return [];
  }
  const type = app.api.typeOf(take.schema);
  const item = app.api.itemsOf(take.schema);
  const own = `fields.${call.name}.${name}`;
  return [
    trim<Term>({
      name,
      label: app.words.need(own, at, say),
      kind: kindOfTerm(name, type),
      choices: fixedChoices(item === undefined ? type : app.api.typeOf(item), own, at, scope),
    }),
  ];
}

function kindOfTerm(name: string, type: Type): Term["kind"] {
  if (type.kind === "array") {
    return "choices";
  }
  if (type.values !== undefined) {
    return name === "sort" ? "order" : "choice";
  }
  if (type.kind === "boolean") {
    return "yes";
  }
  if (type.kind === "integer" || type.kind === "number") {
    return "number";
  }
  return type.format === "date-time" || type.format === "date" ? "time" : "search";
}
