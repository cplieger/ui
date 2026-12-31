/**
 * check.ts — holds an app's pages against its API document, its generated
 * client and its words, names every fault, and gives the plan the browser
 * draws from.
 * @module
 */

import { type Fault, type PagePlan, type Plan, type OwnName } from "../plan.ts";
import { type Address, addressesOf } from "./addresses.ts";
import { type ApiDocument, readApi } from "./api.ts";
import { againOf, looksOf, menuOf } from "./app.ts";
import { readClient } from "./client.ts";
import { dataOf } from "./data.ts";
import { firstOf } from "./first.ts";
import type { AppFile, PageFile } from "./format.ts";
import { type Home, homeOf } from "./home.ts";
import { pageOf } from "./page.ts";
import type { AppFiles } from "./read-app.ts";
import type { App } from "./scope.ts";
import { confirmsIn, sectionsOf, signInOf } from "./settings.ts";
import { fileOf, isObject, type Say } from "./shape.ts";
import * as shapes from "./shapes.ts";
import { needsOf, signOf, WAITS } from "./sign.ts";
import { partsOf } from "./sources.ts";
import { sayUndrawn } from "./undrawn.ts";
import { readWords } from "./words.ts";

export type { AppFiles } from "./read-app.ts";
export type { Fault, Plan } from "../plan.ts";

/** The number of the format this checker reads. */
const FORMAT = 1;
const WORDS = "words/en.json";
/** An install dialog cuts a longer name of an app. */
const NAME_MAX = 45;

/** The faults so far, each said once. */
function collector(): { sayIn: (file: string) => Say; all: () => readonly Fault[] } {
  const faults = new Map<string, Fault>();
  return {
    sayIn: (file) => (at, why, note) => {
      faults.set(JSON.stringify([file, at, why]), { file, at, why, ...(note && { note }) });
    },
    all: () => [...faults].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, fault]) => fault),
  };
}

/** A fault as a line. */
export const lineOf = ({ file, at, why, note }: Fault): string =>
  `${file} ${at || "/"}: ${note === true ? "(note) " : ""}${why}`;

/** Every fault of an app. With none but notes there is the plan as well. */
export function check(files: AppFiles): {
  readonly faults: readonly Fault[];
  readonly plan?: Plan;
  /** The addresses of the pages, for the server. */
  readonly addresses?: readonly Address[];
  readonly home?: Home;
} {
  const { sayIn, all } = collector();
  const sayApp = sayIn("app.json");
  const document = documentOf(files.api, sayIn("openapi.json"));
  const right = shapes.app(files.app, "", sayApp);
  if (document === undefined || !right) {
    return { faults: all() };
  }
  const file = files.app as AppFile;
  const pathOf = (name: string): string | undefined =>
    Object.entries(document.paths).find(([, calls]) => calls["get"]?.operationId === name)?.[0];
  // access and httpwire name their calls alike in every app.
  const accounts = pathOf("auth.state")?.replace(/\/state$/u, "");
  const version = pathOf("document.version");
  const written = pagesOf(files.pages, sayIn);
  const waits = pathOf(WAITS);
  // A page of the app that shows what waits stands in the place of ui's.
  const theirs = [...written].find(
    ([, page]) =>
      page?.at !== undefined &&
      !partsOf(page.at).some(({ needed }) => needed) &&
      Object.values(page.data ?? {}).some(({ call }) => call === WAITS),
  )?.[0];
  const own: readonly OwnName[] = [
    ...(accounts === undefined ? [] : (["account"] as const)),
    ...(waits === undefined || theirs !== undefined ? [] : (["needs"] as const)),
    "settings",
  ];
  const app: App = {
    api: readApi(document),
    client: readClient(files.client),
    words: readWords(files.words, sayIn(WORDS)),
    pages: written,
    own,
    looks: file.looks ?? {},
    calls: new Map(),
    codes: new Set(),
  };
  if (file.format !== FORMAT) {
    sayApp(
      "/format",
      `the pages are written in format ${String(file.format)}, and this is ${String(FORMAT)}`,
    );
  }
  const length = Array.from(file.name).length;
  if (
    length === 0 ||
    length > NAME_MAX ||
    file.name.trim() !== file.name ||
    /\p{Cc}/u.test(file.name)
  ) {
    sayApp("/name", `has 1 to ${String(NAME_MAX)} characters, with no space at its ends`);
  }
  if (app.client.version !== app.api.version) {
    sayIn("client.gen.ts")(
      "WIRE_VERSION",
      `the client is of version ${app.client.version ?? "none"}, the API document of ${app.api.version}: make both anew`,
    );
  }

  for (const name of own) {
    if (app.pages.has(name)) {
      sayIn(fileOf(name))("/page", `"${name}" is the name of a page that ui draws in every app`);
    }
  }
  const pages: PagePlan[] = [];
  for (const [name, page] of app.pages) {
    if (page !== undefined) {
      pages.push(pageOf(page, app, sayIn(fileOf(name))));
    }
  }
  const [live, now] = [pathOf("lists.live"), pathOf("lists.now")];
  const home = homeOf(
    file.home,
    Object.values(document.paths).flatMap((calls) =>
      Object.values(calls).flatMap(({ operationId }) => operationId ?? []),
    ),
    app.client.functions,
    sayApp,
  );
  const sign = signOf(file.conditions ?? {}, app, sayApp);
  const needs = waits === undefined ? undefined : needsOf(waits, theirs, app, sayApp);
  const sections = sectionsOf(file.settings ?? {}, app, sayApp);
  const signin = signInOf(app, sayApp);
  const data = dataOf(app, pathOf, sayApp);
  const first = firstOf(file.first_start, sections, app, pathOf, sayApp);
  const plan: Plan = {
    name: file.name,
    ...(home !== undefined && { home: true }),
    ...(accounts !== undefined && { accounts }),
    ...(live !== undefined && now !== undefined && { lists: { live, now } }),
    wire: app.api.version,
    ...(needs !== undefined && { needs }),
    own,
    ...(sections.length > 0 && { sections }),
    ...(data !== undefined && { data }),
    ...(first !== undefined && { first }),
    ...(confirmsIn(app, sayApp) === true && { confirms: true }),
    ...(signin.length > 0 && { signin }),
    ...(version !== undefined && { version }),
    menu: menuOf(file.menu, app, sayApp),
    pages,
    calls: Object.fromEntries(app.calls),
    looks: looksOf(app, sayApp),
    ...sign,
    again: againOf(file.errors ?? {}, app, sayApp),
    words: app.words.used(),
  };
  // What a page that cannot be read would have used is not known.
  if (pages.length === app.pages.size) {
    app.words.sayLeftOver(sayIn(WORDS));
  }
  const addresses = addressesOf(plan, Object.keys(document.paths), (page, why) => {
    sayIn(fileOf(page))("/at", why);
  });
  for (const name of own) {
    if (Object.keys(document.paths).some((path) => path.split("/")[1] === name)) {
      sayApp("", `the API answers below /${name}, where a page stands that ui draws in every app`);
    }
  }
  sayUndrawn(plan, sayIn);
  const faults = all();
  return faults.every((fault) => fault.note)
    ? { faults, plan, addresses, ...(home !== undefined && { home }) }
    : { faults };
}

function documentOf(file: unknown, say: Say): ApiDocument | undefined {
  const right =
    isObject(file) &&
    isObject(file["paths"]) &&
    isObject(file["info"]) &&
    typeof file["info"]["version"] === "string";
  if (!right) {
    say("", 'is no API document: it needs "paths" and a version in "info"');
    return undefined;
  }
  return file as unknown as ApiDocument;
}

/** The pages by their name, which is that of their file. */
function pagesOf(
  files: Readonly<Record<string, unknown>>,
  sayIn: (file: string) => Say,
): ReadonlyMap<string, PageFile | undefined> {
  const pages = new Map<string, PageFile | undefined>();
  for (const [name, file] of Object.entries(files)) {
    const say = sayIn(fileOf(name));
    const page = shapes.page(file, "", say) ? (file as PageFile) : undefined;
    pages.set(name, page);
    if (page === undefined) {
      continue;
    }
    if (page.page !== name) {
      say("/page", `the page "${page.page}" stands in the file of "${name}"`);
    }
    if (page.at?.startsWith("/") === false) {
      say("/at", "an address begins with /");
    }
  }
  return pages;
}
