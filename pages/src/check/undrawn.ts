/**
 * undrawn.ts — what a page can say and the browser does not draw yet. Without
 * this an app would miss a button and never hear why.
 * @module
 */

import type { Go, PagePlan, Plan } from "../plan.ts";
import { isReady } from "./go.ts";
import { fileOf, type Say } from "./shape.ts";

type Owner = Readonly<Record<string, unknown>>;
type Waits = Readonly<Record<string, (value: unknown, of: Owner, at: string) => boolean>>;

/** By the name of a member in the plan: whether its value waits for a later
 *  version. An app gives names of its own in the plan too, so the value and
 *  what it belongs to are looked at. */
const waitsFor = (isUis: (page: string) => boolean): Waits => ({
  tools: (_, { piece }) => typeof piece === "string",
  into: (_, { piece }) => typeof piece === "string",
  parent: (_, { piece }) => piece === "list",
  choose: (value, { piece }) => piece === "list" && value === "one",
  as: (value, { piece, columns }) =>
    piece === "list" && String(value) !== (columns === undefined ? "rows" : "table"),
  go: isWayTo(isUis),
  back: isWayTo(isUis),
  meter: (_, { total }) => typeof total === "string",
  file: (value, { call }) => value === true && typeof call === "string",
  zone: (value) => value === "tabs",
  show: (value, { value: from }, at) =>
    typeof from === "object" &&
    (value === "picture" ||
      (value === "secret" && !/\/then\/facts\/\d+\/show$/u.test(at)) ||
      (value === "markdown" && !/^\/pieces\/[^/]+\/text\/show$/u.test(at))),
});

const isWayTo =
  (isUis: (page: string) => boolean): Waits[string] =>
  (value) => {
    const { page } = value as Partial<Go>;
    return typeof page === "string" && isUis(page);
  };

/** Says it at each place of the plan, and notes what is left out without
 *  harm. */
export function sayUndrawn({ menu, pages }: Plan, sayIn: (file: string) => Say): void {
  const isUis = (name: string): boolean =>
    isReady(name) && !pages.some(({ page }) => page === name);
  const waits = waitsFor(isUis);
  menu.forEach(({ page }, i) => {
    if (isUis(page)) {
      sayIn("app.json")(`/menu/${String(i)}`, `"${page}" is a page of ui and cannot be drawn yet`);
    }
  });
  for (const page of pages) {
    const say = sayIn(fileOf(page.page));
    for (const at of [
      ...(["values", "acts"] as const).flatMap((name) => (page[name] ? [`/${name}`] : [])),
      ...Object.entries(page.data).flatMap(([name, { on }]) =>
        on === "press" ? [`/data/${name}/on`] : [],
      ),
      // One with an address opens as a whole page until then.
      ...(page.at === undefined ? ["/stands"] : []),
      ...filtersOf(page),
      ...waiting({ title: page.title }, "", waits),
      ...waiting(page.pieces, "/pieces", waits),
      ...waiting(page.zones, "/zones", waits),
    ]) {
      say(at, "this cannot be drawn yet");
    }
    sayLeftOut(page, say);
  }
}

/** The filters by a number or a time, and by texts that no answer counts. */
const filtersOf = ({ data, pieces }: PagePlan): readonly string[] =>
  Object.entries(pieces).flatMap(([name, piece]) =>
    piece.piece !== "filters"
      ? []
      : (data[piece.data]?.terms ?? [])
          .filter(
            ({ name: term, kind, choices }) =>
              piece.terms.includes(term) &&
              (["number", "time"].includes(kind) ||
                (kind === "choices" && choices === undefined && piece.counts === undefined)),
          )
          .map((term) => `/pieces/${name}/terms/${term.name}`),
  );

function* waiting(value: unknown, at: string, waits: Waits): Generator<string> {
  if (typeof value !== "object" || value === null) {
    return;
  }
  for (const [name, one] of Object.entries(value) as [string, unknown][]) {
    const here = `${at}/${name}`;
    if (Object.hasOwn(waits, name) && waits[name]?.(one, value as Owner, here) === true) {
      yield here;
    } else {
      yield* waiting(one, here, waits);
    }
  }
}

function sayLeftOut({ at, stands, data, pieces }: PagePlan, say: Say): void {
  if (stands !== undefined && at !== undefined) {
    say("/stands", "it opens as a whole page for now", true);
  }
  for (const [name, { slow }] of Object.entries(data)) {
    if (slow !== undefined) {
      say(`/data/${name}/slow`, "its words are not shown yet", true);
    }
  }
  for (const [name, piece] of Object.entries(pieces)) {
    if (piece.piece === "text" && piece.lines !== undefined) {
      say(`/pieces/${name}/lines`, "the whole text is shown for now", true);
    }
  }
}
