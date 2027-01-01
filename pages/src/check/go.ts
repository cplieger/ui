/**
 * go.ts — a way to another page, held against what that page needs.
 * @module
 */

import type { From, Go, OwnName } from "../plan.ts";
import type { GoFile, PageFile, Sources } from "./format.ts";
import { type App, type Here, namesUnder, type Scope, trim } from "./scope.ts";
import { partsOf, sourceOf } from "./sources.ts";
import type { Say } from "./shape.ts";

/** What can be given to a page of ui's own, for its address. */
const TAKES: Readonly<Record<OwnName, readonly string[]>> = {
  account: [],
  needs: [],
  settings: ["section", "item"],
};

/** ui's own sections of the settings, which every app has, or one with
 *  accounts. */
const SECTIONS = ["general", "about"];
export const OF_ACCOUNTS = ["people", "security"];
/** Those of the app's API whose form stands in no section of its own. */
export const ELSEWHERE = new Set(["backups", "reach"]);

/** Whether the API has the section `name`: a page can call something
 *  `settings.<name>.save` too, but only storewire's takes a `value` whole, under
 *  the tag it was read with. */
export function isSection(
  name: string,
  { api: { calls } }: App,
  of: "settings" | "signin" = "settings",
): boolean {
  const takes = calls.get(`${of}.${name}.save`)?.takes;
  return calls.has(`${of}.${name}.get`) && takes?.has("value") === true && takes.has("If-Match");
}

/** The app's own sections, but for those that stand under "Data" and "Security",
 *  or access's of the sign-in. */
export const sectionsIn = (app: App, of: "settings" | "signin" = "settings"): readonly string[] =>
  [...app.api.calls.keys()]
    .flatMap((call) => {
      const [first, name, last, ...more] = call.split(".");
      return first === of && name !== undefined && last === "save" && more.length === 0
        ? [name]
        : [];
    })
    .filter((name) => (of === "signin" || !ELSEWHERE.has(name)) && isSection(name, app, of));

const hasData = ({ api: { calls } }: App): boolean =>
  ["backups.state", "settings.changes", "settings.import.check"].some((call) => calls.has(call));

/** The sections of the settings by their part of the address. */
const sectionsOf = (app: App): readonly string[] => [
  ...new Set([
    ...SECTIONS,
    ...(app.own.includes("account") ? OF_ACCOUNTS : []),
    ...(sectionsIn(app, "signin").length > 0 || isSection("reach", app) ? ["security"] : []),
    ...sectionsIn(app),
    ...(hasData(app) ? ["data"] : []),
    ...(app.api.calls.has("settings.confirm") ? ["by_itself"] : []),
  ]),
];

export const isOwn = ({ own }: App, page: string): page is OwnName =>
  (own as readonly string[]).includes(page);

/** Says when the app has no page `name`. */
export function sayNoPage(app: App, name: string, at: string, say: Say): void {
  if (!app.pages.has(name) && !isOwn(app, name)) {
    say(at, `the app has no page "${name}"`);
  }
}

const termsOf = (page: PageFile): ReadonlySet<string> =>
  new Set(Object.values(page.data ?? {}).flatMap((read) => read.address ?? []));

export function goOf(file: GoFile, here: Here, at: string, scope: Scope): Go {
  const { page: name, with: given = {}, terms } = file;
  sayNoPage(scope.app, name, at, scope.say);
  const page = scope.app.pages.get(name);
  if (isOwn(scope.app, name)) {
    for (const key of Object.keys(given).filter((one) => !TAKES[name].includes(one))) {
      scope.say(`${at}/with/${key}`, `"${name}" takes no "${key}"`);
    }
    if (terms !== undefined) {
      scope.say(`${at}/terms`, `"${name}" takes no search terms`);
    }
    const section = given["section"] as { readonly is?: unknown } | undefined;
    const known = sectionsOf(scope.app);
    if (typeof section?.is === "string" && !known.includes(section.is)) {
      scope.say(
        `${at}/with/section`,
        `the settings have no section "${section.is}", only ${known.join(", ")}`,
      );
    }
  }
  if (page !== undefined) {
    holdParts(page, given, at, scope);
    if (terms !== undefined) {
      holdTerms(page, terms, here, `${at}/terms`, scope);
    }
  }
  return trim<Go>({ page: name, with: fromAll(given, here, `${at}/with`, scope), terms });
}

export const fromAll = (
  given: Sources,
  here: Here,
  at: string,
  scope: Scope,
): Record<string, From> =>
  Object.fromEntries(
    Object.entries(given).map(([key, source]) => [
      key,
      sourceOf(source, here, `${at}/${key}`, scope).from,
    ]),
  );

/** A page without an address takes whatever it reads from its path. */
function holdParts(page: PageFile, given: Sources, at: string, { say }: Scope): void {
  const parts =
    page.at === undefined
      ? [...namesUnder(page, "path")].map((name) => ({ name, needed: true }))
      : partsOf(page.at);
  for (const { name, needed } of parts) {
    if (needed && !Object.hasOwn(given, name)) {
      say(at, `"${page.page}" needs "${name}", and nothing gives it`);
    }
  }
  const taken = new Set([...parts.map((part) => part.name), ...termsOf(page)]);
  for (const name of Object.keys(given)) {
    if (!taken.has(name)) {
      say(`${at}/with/${name}`, `"${page.page}" takes no "${name}"`);
    }
  }
}

function holdTerms(page: PageFile, terms: string, here: Here, at: string, scope: Scope): void {
  const field = scope.app.api.follow(here.row, terms, at, scope.say);
  if (field === undefined) {
    return;
  }
  const names = [...scope.app.api.fieldsOf(field.schema).keys()];
  if (names.length === 0) {
    scope.say(at, `the API does not say which search terms are in ${terms}`);
  }
  for (const name of names) {
    if (!termsOf(page).has(name)) {
      scope.say(at, `"${page.page}" has no search term "${name}" in its address`);
    }
  }
}
