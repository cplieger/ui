/**
 * check.ts — holds an app's pages against its API document, its generated
 * client and its words, names every fault, and gives the plan the browser
 * draws from.
 * @module
 */

import type { Fault, PagePlan, Plan } from "../plan.ts";
import { type Address, addressesOf } from "./addresses.ts";
import { type ApiDocument, readApi } from "./api.ts";
import { againOf, looksOf, menuOf } from "./app.ts";
import { readClient } from "./client.ts";
import type { AppFile, PageFile } from "./format.ts";
import { pageOf } from "./page.ts";
import type { AppFiles } from "./read-app.ts";
import type { App } from "./scope.ts";
import { isObject, type Say } from "./shape.ts";
import * as shapes from "./shapes.ts";
import { readWords } from "./words.ts";

export type { AppFiles } from "./read-app.ts";
export type { Fault, Plan } from "../plan.ts";

/** The number of the format this checker reads. */
const FORMAT = 1;
const WORDS = "words/en.json";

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
} {
  const { sayIn, all } = collector();
  const sayApp = sayIn("app.json");
  const document = documentOf(files.api, sayIn("openapi.json"));
  const right = shapes.app(files.app, "", sayApp);
  if (document === undefined || !right) {
    return { faults: all() };
  }
  const file = files.app as AppFile;
  const app: App = {
    api: readApi(document),
    client: readClient(files.client),
    words: readWords(files.words, sayIn(WORDS)),
    pages: pagesOf(files.pages, sayIn),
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
  if (app.client.version !== app.api.version) {
    sayIn("client.gen.ts")(
      "WIRE_VERSION",
      `the client is of version ${app.client.version ?? "none"}, the API document of ${app.api.version}: make both anew`,
    );
  }

  const pages: PagePlan[] = [];
  for (const [name, page] of app.pages) {
    if (page !== undefined) {
      pages.push(pageOf(page, app, sayIn(fileOf(name))));
    }
  }
  const accounts = accountsOf(document);
  const plan: Plan = {
    name: file.name,
    ...(accounts !== undefined && { accounts }),
    menu: menuOf(file.menu, app, sayApp),
    pages,
    calls: Object.fromEntries(app.calls),
    looks: looksOf(app, sayApp),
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
  const faults = all();
  return faults.every((fault) => fault.note) ? { faults, plan, addresses } : { faults };
}

const fileOf = (page: string): string => `pages/${page}.json`;

/** The path below which access's calls lie, which are named alike in every
 *  app. */
const accountsOf = ({ paths }: ApiDocument): string | undefined =>
  Object.entries(paths)
    .find(([, calls]) => calls["get"]?.operationId === "auth.state")?.[0]
    .replace(/\/state$/u, "");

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
  const addresses = new Map<string, string>();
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
    const other = page.at === undefined ? undefined : addresses.get(page.at);
    if (other !== undefined) {
      say("/at", `"${other}" has this address already`);
    }
    addresses.set(page.at ?? "", name);
  }
  return pages;
}
