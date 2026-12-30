/**
 * undrawn.ts — what a page can say and the browser does not draw yet. Without
 * this an app would miss a button and never hear why.
 * @module
 */

import type { PagePlan, Plan } from "../plan.ts";

/** By the name of a member in the plan: whether its value waits for a later
 *  version. */
const WAITS: Readonly<Record<string, (value: unknown, at: string) => boolean>> = {
  tools: () => true,
  into: () => true,
  parent: () => true,
  meter: () => true,
  file: () => true,
  zone: (value) => value === "tabs",
  choose: (value) => value === "one",
  as: (value) => Array.isArray(value) && value.join() !== "rows" && value.join() !== "table",
  show: (value, at) =>
    value === "picture" ||
    (value === "secret" && !/\/then\/facts\/\d+\/show$/u.test(at)) ||
    (value === "markdown" && !/^\/pieces\/\w+\/text\/show$/u.test(at)),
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
    if (Object.hasOwn(WAITS, name) && WAITS[name]?.(one, here) === true) {
      yield here;
    } else {
      yield* waiting(one, here);
    }
  }
}
