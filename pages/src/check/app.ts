/**
 * app.ts — what `app.json` says for all pages: the menu, how the values of
 * the API's lists look, and what helps with a code.
 * @module
 */

import type { Plan } from "../plan.ts";
import { argsOf } from "./args.ts";
import type { AppFile, MenuFile } from "./format.ts";
import { isOwn, sayNoPage } from "./go.ts";
import type { App, Scope } from "./scope.ts";
import { trim, useRead } from "./scope.ts";
import type { Say } from "./shape.ts";
import { FASTER } from "./shared-words.ts";
import { fitsKind, partsOf } from "./sources.ts";

type Entry = Plan["menu"][number];

export const menuOf = (files: readonly MenuFile[], app: App, say: Say): Plan["menu"] =>
  files.map((file, i) => entryOf(file, app, `/menu/${String(i)}`, say));

function entryOf(file: MenuFile, app: App, at: string, say: Say): Entry {
  const { page: name, icon, words = `${name}.title`, count } = file;
  // What waits has its number in the menu, where an app wants it there.
  if (isOwn(app, name) && name !== "needs") {
    say(at, `"${name}" stands at the end of the header by itself, so no menu names it`);
  }
  sayNoPage(app, name, at, say);
  const page = app.pages.get(name);
  if (page !== undefined) {
    const needed = page.at === undefined ? undefined : partsOf(page.at).find((one) => one.needed);
    if (page.at === undefined || needed !== undefined) {
      const why = needed === undefined ? "has no address" : `needs "${needed.name}"`;
      say(at, `"${name}" ${why}, so the menu cannot open it`);
    }
  }
  return trim<Entry>({
    page: name,
    icon,
    label: app.words.need(`pages.${words}`, at, say),
    count: count && countOf(count, app, `${at}/count`, say),
  });
}

function countOf(
  file: NonNullable<MenuFile["count"]>,
  app: App,
  at: string,
  say: Say,
): Entry["count"] {
  const call = useRead(app, file.call, at, say);
  if (call === undefined) {
    return undefined;
  }
  const field = app.api.follow(call.answer, file.field, at, say);
  if (field !== undefined && !fitsKind(field.kind, "number")) {
    say(at, `${file.field} is no number`);
  }
  // The menu is on no page, so a value can only be a fixed one.
  const nowhere: Scope = {
    app,
    page: { page: "", at: "/", title: "", pieces: {}, zones: "" },
    answers: new Map(),
    unsure: new Set(),
    say,
  };
  const args = argsOf(call, { with: file.with }, {}, at, nowhere);
  return { call: call.name, args, at: file.field };
}

/** The looks of the lists, and under `words` those of a page's own words. */
export function looksOf(app: App, say: Say): Plan["looks"] {
  for (const [list, looks] of Object.entries(app.looks)) {
    const values = app.api.lists.get(list)?.map(String);
    if (list === "words") {
      say("/looks/words", "the look of a word of the pages is not drawn yet", true);
    }
    if (list !== "words" && values === undefined) {
      say(`/looks/${list}`, `the API has no list "${list}"`);
      continue;
    }
    for (const value of Object.keys(looks)) {
      const known = values?.includes(value) ?? app.words.has(value);
      if (!known) {
        const why =
          values === undefined ? `no word "${value}"` : `"${value}" is no value of ${list}`;
        say(`/looks/${list}/${value}`, why);
      }
    }
  }
  return app.looks;
}

/** The codes among those the pages can meet that say that somebody else was
 *  faster. */
export function againOf(
  errors: NonNullable<AppFile["errors"]>,
  app: App,
  say: Say,
): readonly string[] {
  for (const [code, { go }] of Object.entries(errors)) {
    const at = `/errors/${code}`;
    if (!app.codes.has(code)) {
      say(at, `no call of the pages answers with "${code}"`);
    }
    if (go !== undefined) {
      sayNoPage(app, go, at, say);
      say(`${at}/go`, "the way to that page is not shown yet", true);
    }
  }
  const own = Object.keys(errors).filter((code) => errors[code]?.again === true);
  return [...FASTER, ...own].filter((code) => app.codes.has(code));
}
