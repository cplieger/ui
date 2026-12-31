/**
 * address.ts — the addresses of an app's pages: the page and the search terms
 * an address names, and the address of a page with these.
 * @module
 */

import {
  codec,
  defineRoutes,
  query,
  queryAll,
  type RouteDef,
  type RouteOf,
  type Routes,
} from "@cplieger/reactive/router";

import { OWN, type Go, type OwnName, type PagePlan, type Read, type Term } from "../plan.ts";
import { argsOf, at, isMissing, plain, valueOf, type Here } from "./values.ts";

/** An address as the router reads it. */
type Route = RouteOf<Readonly<Record<string, RouteDef>>>;

/** Search terms by their names, as an address holds them. */
export type Terms = Readonly<Record<string, string | readonly string[] | boolean | null>>;

/** What an address names. */
interface Place {
  readonly page: string;
  readonly path: Readonly<Record<string, string>>;
  readonly terms: Terms;
}

interface Addresses {
  readonly routes: Routes<Route>;
  /** What `route` names, or `undefined` where no page has the address. */
  readonly placeOf: (route: Route) => Place | undefined;
  readonly routeOf: (place: Place) => Route;
  /** The address `go` leads to from `here`, or `undefined` where a part of it
   *  is missing. */
  readonly href: (go: Go, here: Here) => string | undefined;
}

/** The section of the settings that an address without one opens. */
export const FIRST_SECTION = "general";
/** A section's part of the address: `media_servers` stands at `media-servers`. */
export const segmentOf = (section: string): string => section.replaceAll("_", "-");

const text = codec.text({ minBytes: 1 });

const FIELDS = {
  search: query(text),
  choices: queryAll(text),
  choice: query(text),
  yes: query(codec.bool()),
  order: query(text),
  number: query(codec.text({ pattern: /^-?\d+(?:\.\d+)?$/u })),
  time: query(text),
} as const satisfies Readonly<Record<Term["kind"], unknown>>;

const PART = /:(\w+)[?*]?/gu;

const definitionOf = (path: string, { data }: PagePlan): RouteDef => ({
  path,
  params: Object.fromEntries([...path.matchAll(PART)].map(([, name = ""]) => [name, text])),
  query: Object.fromEntries(
    Object.values(data).flatMap(({ terms, turns }) => [
      ...terms.map(({ name, kind }) => [name, FIELDS[kind]] as const),
      ...(turns === undefined ? [] : [[turns, query(text)] as const]),
    ]),
  ),
});

/** What a page of ui's own keeps in its address: the field of the settings that
 *  is meant, whose people are shown, and the place in the log. */
const OWN_TERMS = ["item", "key", "order", "kind", "user", "before", "after"] as const;

/** The routes of a page of ui's own. No page has a name with a `$`. */
const ownRoutes = (name: OwnName): readonly (readonly [string, RouteDef])[] =>
  OWN[name].map((path, i) => [
    name + "$".repeat(i),
    {
      path,
      params: Object.fromEntries([...path.matchAll(PART)].map(([, part = ""]) => [part, text])),
      query: Object.fromEntries(OWN_TERMS.map((term) => [term, query(text)])),
    },
  ]);

export function addressesOf(pages: readonly PagePlan[], own: readonly OwnName[] = []): Addresses {
  const paths = new Map<string, string>([
    ...own.map((name) => [name, OWN[name][0]] as const),
    ...pages.flatMap(({ page, at }) => (at === undefined ? [] : [[page, at] as const])),
  ]);
  const routes = defineRoutes(
    Object.fromEntries([
      ...own.flatMap(ownRoutes),
      ...pages.flatMap((page) =>
        page.at === undefined ? [] : [[page.page, definitionOf(page.at, page)] as const],
      ),
    ]),
  );
  return {
    routes,
    placeOf: (route) =>
      "path" in route
        ? undefined
        : {
            page: route.name.replace(/\$+$/u, ""),
            // A part that is not there is `null` for the router.
            path: Object.fromEntries(
              Object.entries(route.params as Readonly<Record<string, string | null>>).flatMap(
                ([name, part]) => (part === null ? [] : [[name, part]]),
              ),
            ),
            terms: { ...route.query },
          },
    // The table was made from the pages, so its types know none of their names.
    routeOf: ({ page, path, terms }) =>
      ({ name: page, params: path, query: terms }) as unknown as Route,
    href: ({ page, with: given, terms }, here) => {
      const search = new URLSearchParams();
      const add = (name: string, value: unknown): void => {
        for (const one of Array.isArray(value) ? value : [value]) {
          if (!isMissing(one)) {
            search.append(name, plain(one));
          }
        }
      };
      const whole = terms === undefined ? undefined : at(here.row, terms);
      for (const [name, value] of Object.entries(whole ?? {})) {
        add(name, value);
      }
      const parts = new Map<string, string>();
      const path = paths.get(page) ?? "";
      const isSettings = page === "settings";
      if (isSettings) {
        parts.set("section", FIRST_SECTION);
      }
      const inPath = new Set([...path.matchAll(PART)].map(([, name]) => name));
      for (const [name, from] of Object.entries(given)) {
        const value = valueOf(from, here);
        if (isMissing(value)) {
          continue;
        }
        if (!plain(value).isWellFormed()) {
          return undefined;
        }
        if (inPath.has(name)) {
          const part = isSettings ? segmentOf(plain(value)) : plain(value);
          parts.set(name, encodeURIComponent(part));
        } else {
          add(name, value);
        }
      }
      const { route } = routes.parse(
        path.replace(PART, (_, name: string) => parts.get(name) ?? ""),
        search.toString(),
      );
      return route.name === page ? routes.href(route) : undefined;
    },
  };
}

/** What a read sends: its own values, and the terms the address names. */
export function sentBy(
  read: Read,
  data: PagePlan["data"],
  terms: Readonly<Record<string, unknown>>,
  here: Here,
): Readonly<Record<string, unknown>> {
  const { terms: own } = read.same_as === undefined ? read : (data[read.same_as] ?? read);
  const set = own.map(({ name }) => [name, terms[name]] as const);
  const cursor = read.turns === undefined ? undefined : terms[read.turns];
  return {
    ...argsOf(read.args, here),
    ...Object.fromEntries(set.filter(([, value]) => !isMissing(value))),
    ...(!isMissing(cursor) && { cursor }),
  };
}
