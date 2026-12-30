/**
 * piece.ts — one piece of a page, with the data it shows.
 * @module
 */

import type {
  FactsPlan,
  FiguresPlan,
  FiltersPlan,
  HeadPlan,
  PiecePlan,
  Read,
  TextPlan,
} from "../plan.ts";
import { actsOf } from "./acts.ts";
import type { Schema } from "./api.ts";
import type { FigureFile, PieceFile, ShownFile } from "./format.ts";
import { goOf } from "./go.ts";
import { kindsIn, listOf, rowIn } from "./lists.ts";
import type { Reads } from "./reads.ts";
import type { Here, Scope } from "./scope.ts";
import { codesOf, trim } from "./scope.ts";
import { labelled, labelOf, maybeShown, partsOf, shownOf } from "./shown.ts";
import { whenOf } from "./sources.ts";

type Every = Pick<PiecePlan, "data" | "title" | "when" | "tools" | "into">;
type Own<T> = T extends PiecePlan ? Omit<T, keyof Every> : never;
type Figure = FiguresPlan["items"][number];

export function pieceOf(file: PieceFile, reads: Reads, at: string, scope: Scope): PiecePlan {
  if (!scope.answers.has(file.data)) {
    scope.say(at, `no data "${file.data}"`);
  }
  const answer = scope.answers.get(file.data);
  const row = file.piece === "list" ? rowIn(file, answer, at, scope) : answer;
  const acts = [...(file.acts ?? []), ...kindsIn(file.kinds).flatMap(([, one]) => one.acts ?? [])];
  const here: Here = { row, acts, ...offersIn(row, at, scope) };
  sayUntaken(here, at, scope);

  const whole: Here = { row: answer, acts: file.tools ?? [] };
  return {
    ...trim<Every>({
      data: file.data,
      title: maybeShown(file.title, whole, `${at}/title`, scope, true),
      when: file.when && whenOf(file.when, whole, `${at}/when`, scope),
      tools: actsOf(file.tools, whole, `${at}/tools`, scope),
      into: file.into,
    }),
    ...ownOf(file, reads, here, at, scope),
  };
}

function ownOf(
  file: PieceFile,
  reads: Reads,
  here: Here,
  at: string,
  scope: Scope,
): Own<PiecePlan> {
  switch (file.piece) {
    case "head":
      return headOf(file, here, at, scope);
    case "list":
      return listOf(file, reads[file.data], here, at, scope);
    case "filters":
      return filtersOf(file, reads, at, scope);
    case "figures":
      return figuresOf(file, reads, here, at, scope);
    case "facts":
      return factsOf(file, here, at, scope);
    case "text":
      return textOf(file, here, at, scope);
  }
}

function headOf(file: PieceFile, here: Here, at: string, scope: Scope): Own<HeadPlan> {
  const { back } = file;
  return trim<Own<HeadPlan>>({
    piece: "head",
    back: back && {
      ...goOf(back, here, `${at}/back`, scope),
      label: scope.app.words.need(`pages.${back.page}.title`, `${at}/back`, scope.say),
    },
    line: partsOf(file.line, here, `${at}/line`, scope),
    state: partsOf(file.state, here, `${at}/state`, scope),
    acts: actsOf(file.acts, here, `${at}/acts`, scope),
  });
}

const itemsOf = (
  { piece, items }: PieceFile,
  at: string,
  { say }: Scope,
): NonNullable<PieceFile["items"]> => {
  if (items === undefined) {
    say(at, `the piece "${piece}" needs "items"`);
  }
  return items ?? [];
};

function factsOf(file: PieceFile, here: Here, at: string, scope: Scope): Own<FactsPlan> {
  // The shape of the file has seen to it that they are of this kind.
  const items = itemsOf(file, at, scope) as readonly ShownFile[];
  return {
    piece: "facts",
    items: items.map((one, i) => labelled(one, here, `${at}/items/${String(i)}`, scope)),
  };
}

function textOf(file: PieceFile, here: Here, at: string, scope: Scope): Own<TextPlan> {
  if (file.text === undefined) {
    scope.say(at, 'the piece "text" needs "text"');
  }
  return trim<Own<TextPlan>>({
    piece: "text",
    text: shownOf(file.text ?? { is: "" }, here, `${at}/text`, scope),
    lines: file.lines,
    empty: maybeShown(file.empty, here, `${at}/empty`, scope),
  });
}

/** The read whose search terms `name` follows: its own, or those of another. */
const leaderOf = (reads: Reads, name: string): string => reads[name]?.same_as ?? name;

function filtersOf(file: PieceFile, reads: Reads, at: string, scope: Scope): Own<FiltersPlan> {
  const { say, answers, app } = scope;
  const { data, counts } = file;
  const inAddress = reads[data]?.terms.map((term) => term.name) ?? [];
  const terms = file.terms ?? inAddress;
  for (const name of terms.filter((one) => !inAddress.includes(one))) {
    say(`${at}/terms`, `"${name}" does not stand in the address of "${data}"`);
  }
  if (terms.length === 0) {
    say(at, `no search term of "${data}" stands in the address, so there is nothing to filter`);
  }
  if (counts !== undefined) {
    holdCounts(file, counts, reads, `${at}/counts`, scope);
  }
  const itself = app.api.fieldsOf(answers.get(data)).has("facets") ? data : undefined;
  const of = counts ?? itself;
  const counted = app.api.fieldsOf(app.api.fieldsOf(answers.get(of ?? "")).get("facets"));
  for (const { name, kind, choices } of reads[data]?.terms ?? []) {
    // A map says nothing of its keys.
    const isCounted = of !== undefined && (counted.size === 0 || counted.has(name));
    if (terms.includes(name) && kind === "choices" && choices === undefined && !isCounted) {
      say(
        at,
        `"${name}" takes any text, and no "facets" count it, so there is nothing to choose from`,
      );
    }
  }
  return trim<Own<FiltersPlan>>({
    piece: "filters",
    terms,
    counts: of === undefined ? undefined : { of, at: "/facets" },
  });
}

function holdCounts(
  { data }: PieceFile,
  counts: string,
  reads: Reads,
  at: string,
  { app, answers, say }: Scope,
): void {
  if (!answers.has(counts)) {
    say(at, `no data "${counts}"`);
    return;
  }
  app.api.follow(answers.get(counts), "/facets", at, say);
  if (leaderOf(reads, counts) !== data) {
    say(at, `"${counts}" does not take the search terms of "${data}": say "same_as" there`);
  }
}

function figuresOf(
  file: PieceFile,
  reads: Reads,
  here: Here,
  at: string,
  scope: Scope,
): Own<FiguresPlan> {
  const items = itemsOf(file, at, scope) as readonly FigureFile[];
  const read = reads[leaderOf(reads, file.data)];
  return trim<Own<FiguresPlan>>({
    piece: "figures",
    items: items.map((one, i) => figureOf(one, read, here, `${at}/items/${String(i)}`, scope)),
    above_zero: file.above_zero === true ? true : undefined,
  });
}

function figureOf(
  file: FigureFile,
  read: Read | undefined,
  here: Here,
  at: string,
  scope: Scope,
): Figure {
  return trim<Figure>({
    label:
      file.label === undefined
        ? labelOf(file.value, here, at, scope)
        : scope.app.words.need(`pages.${file.label}`, at, scope.say),
    value: shownOf(file.value, here, `${at}/value`, scope),
    reading: maybeShown(file.reading, here, `${at}/reading`, scope),
    sets: file.sets && setsOf(file.sets, read, `${at}/sets`, scope),
    go: file.go && goOf(file.go, here, `${at}/go`, scope),
  });
}

/** The search terms a press on a figure sets, as the address holds them. */
function setsOf(
  sets: Readonly<Record<string, string>>,
  read: Read | undefined,
  at: string,
  { say }: Scope,
): NonNullable<Figure["sets"]> {
  return Object.fromEntries(
    Object.entries(sets).map(([name, value]): [string, string | readonly string[] | boolean] => {
      const term = read?.terms.find((one) => one.name === name);
      const values =
        term?.kind === "yes" ? ["true", "false"] : term?.choices?.map((one) => one.value);
      if (term === undefined) {
        say(at, `"${name}" does not stand in the address`);
      } else if (values?.includes(value) === false) {
        say(at, `"${value}" is no value of "${name}": ${values.join(", ")}`);
      }
      switch (term?.kind) {
        case "choices":
          return [name, [value]];
        case "yes":
          return [name, value === "true"];
        default:
          return [name, value];
      }
    }),
  );
}

/** What a row offers: the shape of one offer, and the calls it can be for. */
function offersIn(
  row: Schema | undefined,
  at: string,
  { app, say }: Scope,
): Pick<Here, "offer" | "offered"> {
  const { api, words } = app;
  const offer = api.itemsOf(api.fieldsOf(row).get("offers"));
  const fields = api.fieldsOf(offer);
  const [offered, reasons] = ["call", "blocked"].map((name) => {
    const field = fields.get(name);
    return field && api.typeOf(field).values?.map(String);
  });
  if (offered === undefined) {
    return {};
  }
  if (fields.has("blocked") && reasons === undefined) {
    say(
      at,
      "the API gives the reason why something is blocked as free text, so no sentence can stand for it",
    );
  }
  const codes = new Set(offered.flatMap((call) => codesOf(app, call)));
  for (const reason of reasons ?? []) {
    words.need(`errors.${reason}`, at, say);
    if (!codes.has(reason)) {
      say(at, `"${reason}" is a reason for "blocked", and none of these calls answers with it`);
    }
  }
  return { offer, offered };
}

/** Tells of the calls a row offers and no act takes. */
function sayUntaken({ acts = [], offered = [] }: Here, at: string, { say }: Scope): void {
  const untaken = offered.filter((call) => !acts.some((act) => act.call === call));
  if (acts.length > 0 && untaken.length > 0) {
    say(at, `a row can offer ${untaken.join(", ")}, and no act takes it`, true);
  }
}
