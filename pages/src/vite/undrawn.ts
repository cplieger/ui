/**
 * undrawn.ts — what a page can say and the browser does not draw yet. Without
 * this an app would miss a button and never hear why.
 * @module
 */

import type { PagePlan, Plan } from "../plan.ts";

type Owner = Readonly<Record<string, unknown>>;

/** By the name of a member in the plan: whether its value waits for a later
 *  version. An app gives names of its own in the plan too, so the value and
 *  what it belongs to are looked at. */
const WAITS: Readonly<Record<string, (value: unknown, of: Owner, at: string) => boolean>> = {
  tools: (_, { piece }) => typeof piece === "string",
  into: (_, { piece }) => typeof piece === "string",
  parent: (_, { piece }) => piece === "list",
  choose: (value, { piece }) => piece === "list" && value === "one",
  as: (value, { piece }) => piece === "list" && !["rows", "table"].includes(String(value)),
  meter: (_, { total }) => typeof total === "string",
  file: (value) => value === true,
  zone: (value) => value === "tabs",
  show: (value, { value: from }, at) =>
    typeof from === "object" &&
    (value === "picture" ||
      (value === "secret" && !/\/then\/facts\/\d+\/show$/u.test(at)) ||
      (value === "markdown" && !/^\/pieces\/\w+\/text\/show$/u.test(at))),
};

/** A line for each, with its page and its place in the plan. */
export function undrawn({ menu, pages }: Plan): readonly string[] {
  const found = menu
    .filter(({ page }) => !pages.some((one) => one.page === page))
    .map(({ page }) => `app.json /menu: "${page}" is a page of ui and cannot be drawn yet`);
  for (const page of pages) {
    const say = (at: string): void => {
      found.push(`pages/${page.page}.json ${at}: this cannot be drawn yet`);
    };
    for (const name of ["values", "acts"] as const) {
      if (page[name] !== undefined) {
        say(`/${name}`);
      }
    }
    for (const [name, { on }] of Object.entries(page.data)) {
      if (on === "press") {
        say(`/data/${name}/on`);
      }
    }
    // One with an address opens as a whole page until then.
    if (page.at === undefined) {
      say("/stands");
    }
    for (const at of [
      ...filtersOf(page),
      ...waiting(page.pieces, "/pieces"),
      ...waiting(page.zones, "/zones"),
    ]) {
      say(at);
    }
  }
  return found;
}

/** The filters by a number or a time. */
const filtersOf = ({ data, pieces }: PagePlan): readonly string[] =>
  Object.entries(pieces).flatMap(([name, piece]) =>
    piece.piece !== "filters"
      ? []
      : (data[piece.data]?.terms ?? [])
          .filter(
            ({ name: term, kind }) =>
              piece.terms.includes(term) && ["number", "time"].includes(kind),
          )
          .map((term) => `/pieces/${name}/terms/${term.name}`),
  );

function* waiting(value: unknown, at: string): Generator<string> {
  if (typeof value !== "object" || value === null) {
    return;
  }
  for (const [name, one] of Object.entries(value) as [string, unknown][]) {
    const here = `${at}/${name}`;
    if (Object.hasOwn(WAITS, name) && WAITS[name]?.(one, value as Owner, here) === true) {
      yield here;
    } else {
      yield* waiting(one, here);
    }
  }
}

/** What a page says and the browser leaves out without harm, a line each. */
export const leftOut = ({ pages }: Plan): readonly string[] =>
  pages.flatMap(({ page, stands, data, pieces }) =>
    [
      ...(stands === undefined ? [] : ["/stands: it opens as a whole page for now"]),
      ...Object.entries(data)
        .filter(([, { slow }]) => slow !== undefined)
        .map(([name]) => `/data/${name}/slow: its words are not shown yet`),
      ...Object.entries(pieces)
        .filter(([, piece]) => piece.piece === "text" && piece.lines !== undefined)
        .map(([name]) => `/pieces/${name}/lines: the whole text is shown for now`),
    ].map((line) => `pages/${page}.json ${line}`),
  );
