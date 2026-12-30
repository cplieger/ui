/**
 * acts.ts — what a button does: a call that changes something, a way to
 * another page or a copy, with its question before and what comes after.
 * @module
 */

import type { Act, Call } from "../plan.ts";
import { argsOf } from "./args.ts";
import type { ActFile, CallFile, ShownFile, ThenFile } from "./format.ts";
import { list } from "./format.ts";
import { goOf } from "./go.ts";
import { questionOf } from "./question.ts";
import type { Here, Scope } from "./scope.ts";
import { trim, useCall, useRead } from "./scope.ts";
import { fillOf, labelled } from "./shown.ts";
import { holdOpen, sourceOf, surelyThere, whenOf } from "./sources.ts";

/** The name of an act: `pulls.merge.queue`, `go.library`, `copy`. */
const nameOf = ({ call, go, as }: ActFile): string => {
  const does = call ?? (go === undefined ? "copy" : `go.${go.page}`);
  return as === undefined ? does : `${does}.${as}`;
};

export const actsOf = (
  files: readonly ActFile[] | undefined,
  here: Here,
  at: string,
  scope: Scope,
): readonly Act[] | undefined =>
  files?.map((file, i) => actOf(file, here, `${at}/${String(i)}`, scope));

export function actOf(file: ActFile, here: Here, at: string, scope: Scope): Act {
  const { say, app } = scope;
  if ([file.call, file.go, file.copy].filter((one) => one !== undefined).length !== 1) {
    say(at, 'an act does one thing: "call", "go" or "copy"');
  }
  const name = nameOf(file);
  const one = here.acts?.find((act) => nameOf(act) === file.one);
  holdNames(file, here, at, scope);
  const isOffered = (call: string | undefined): boolean =>
    call !== undefined && here.offered?.includes(call) === true;
  const now: Here = {
    ...here,
    offer: isOffered(file.call) || isOffered(one?.call) ? here.offer : undefined,
  };
  return trim<Act>({
    name,
    label: app.words.need(`acts.${name}`, at, say),
    // It is looked at for each row by itself.
    when:
      file.when &&
      whenOf(file.when, { ...now, row: here.several?.row ?? here.row }, `${at}/when`, scope),
    offer: isOffered(file.call) ? file.call : undefined,
    first: file.first === true ? true : undefined,
    danger: file.ask?.danger === true ? true : undefined,
    one: file.one,
    undo: file.undo,
    on: file.on,
    ...doneBy(file, one, now, at, scope),
  });
}

/** Holds the other acts this one names, and what goes with them. */
function holdNames(file: ActFile, here: Here, at: string, { say }: Scope): void {
  const has = (acts: readonly ActFile[] | undefined, name: string | undefined): boolean =>
    name === undefined || acts?.some((act) => nameOf(act) === name) === true;
  if (!has(here.acts, file.one)) {
    say(at, `"one" names "${file.one ?? ""}", and no row has that act`);
  }
  if (!has(here.several ? here.several.list?.many : here.acts, file.undo)) {
    say(at, `"undo" names "${file.undo ?? ""}", and no act beside this one has that name`);
  }
  if (file.on !== undefined && here.acts !== undefined) {
    say(at, 'this act is pressed: only one of the page itself has "on"');
  }
  if (file.undo !== undefined && file.ask !== undefined) {
    say(at, 'an act with "undo" asks nothing before: leave out "ask"');
  }
  if (file.undo !== undefined && file.then?.facts !== undefined) {
    say(at, '"Undo" stands in a message, and "facts" are shown in a dialog: leave one of them out');
  }
  if (file.undo !== undefined && file.then?.words === undefined) {
    say(
      at,
      'an act with "undo" says what was done, and "Undo" stands beside it: give it "then" with "words"',
    );
  }
}

type Done = Pick<Act, "read" | "ask" | "then" | "does">;

function doneBy(
  file: ActFile,
  one: ActFile | undefined,
  here: Here,
  at: string,
  scope: Scope,
): Done {
  if (file.call === undefined) {
    for (const key of ["with", "read", "ask", "then"] as const) {
      if (file[key] !== undefined) {
        scope.say(`${at}/${key}`, `only an act that makes a call has "${key}"`);
      }
    }
  }
  if (file.go !== undefined) {
    return { does: { go: goOf(file.go, here, `${at}/go`, scope) } };
  }
  if (file.copy !== undefined) {
    holdOpen(
      scope.app.api.follow(here.row, file.copy, `${at}/copy`, scope.say),
      `${at}/copy`,
      scope.say,
    );
    return { does: { copy: file.copy } };
  }
  const name = file.call ?? "";
  const call = useCall(scope.app, name, at, scope.say);
  if (call === undefined) {
    return { does: { call: name, args: [] } };
  }
  if (call.reads && !call.file) {
    scope.say(at, `"${name}" only reads, so it is no act`);
  }
  const read = file.read && readBefore(file.read, here, `${at}/read`, scope);
  const there = surelyThere(file.when, one?.when);
  const now: Here = { ...here, there, read: read?.answer };
  holdSeen(file, at, scope);
  const asked = list(file.ask?.fields).map((field) =>
    typeof field === "string" ? field : field.name,
  );
  const args = argsOf(call, { with: file.with, asked, there }, now, at, scope);
  return trim<Done>({
    read: read?.call,
    ask: file.ask && questionOf(file.ask, call, now, `${at}/ask`, scope),
    then: file.then && afterwards(file.then, { ...now, answer: call.answer }, `${at}/then`, scope),
    does: trim<Call & { file?: true }>({ call: name, args, file: call.file ? true : undefined }),
  });
}

function readBefore(
  file: CallFile,
  here: Here,
  at: string,
  scope: Scope,
): { readonly call: Call; readonly answer: Here["read"] } | undefined {
  const call = useRead(scope.app, file.call, at, scope.say);
  if (call === undefined) {
    return undefined;
  }
  const args = argsOf(call, { with: file.with }, here, at, scope);
  return { call: { call: call.name, args }, answer: call.answer };
}

/** What is read again and sent has to stand in the question every time, so
 *  nobody agrees to what they did not see. */
function holdSeen(file: ActFile, at: string, { say }: Scope): void {
  const seen = list(file.ask?.facts).flatMap((fact) =>
    typeof fact === "string" || fact.when !== undefined || fact.show === "secret"
      ? []
      : [fact.read],
  );
  for (const [name, source] of Object.entries(file.with ?? {})) {
    const read = typeof source === "string" ? undefined : source.read;
    if (read !== undefined && !seen.includes(read)) {
      say(
        `${at}/with/${name}`,
        `${read} is read again and sent, but the question does not show it, or only sometimes: name it in "facts"`,
      );
    }
  }
}

function afterwards(
  file: ThenFile,
  here: Here,
  at: string,
  scope: Scope,
): NonNullable<Act["then"]> {
  const { app, say } = scope;
  const filled = Object.entries(file.with ?? {});
  for (const [name, one] of filled) {
    if (isSecret(one, here, `${at}/with/${name}`, scope)) {
      say(`${at}/with/${name}`, 'a message says no secret: show it once, in "facts"');
    }
  }
  const names = filled.map(([name]) => name);
  const words =
    file.words === undefined ? undefined : app.words.need(`pages.${file.words}`, at, say, names);
  return trim<NonNullable<Act["then"]>>({
    words,
    fill: fillOf(file.with, list(words), here, `${at}/with`, scope),
    facts:
      file.facts === undefined
        ? undefined
        : list(file.facts).map((fact, i) =>
            labelled(fact, here, `${at}/facts/${String(i)}`, scope),
          ),
    go: file.go && goOf(file.go, here, `${at}/go`, scope),
  });
}

/** Whether a value is marked as secret, by the page or by the API. */
const isSecret = (file: ShownFile, here: Here, at: string, scope: Scope): boolean => {
  if (typeof file !== "string") {
    if (file.words !== undefined || file.each !== undefined || file.meter !== undefined) {
      return false;
    }
    if (file.show === "secret") {
      return true;
    }
  }
  return sourceOf(file, here, at, scope).field?.secret === true;
};
