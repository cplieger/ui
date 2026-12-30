/**
 * page.ts — one page: what it reads, its values, its pieces, and that each of
 * them stands in one place.
 * @module
 */

import type { Act, PagePlan, Zone } from "../plan.ts";
import { actsOf } from "./acts.ts";
import type { ApiCall } from "./api.ts";
import type { ActFile, PageFile } from "./format.ts";
import { list } from "./format.ts";
import { fromAll, isReady, sayNoPage } from "./go.ts";
import { pieceOf } from "./piece.ts";
import { type Reads, readsOf } from "./reads.ts";
import type { App, Scope } from "./scope.ts";
import { namesUnder, trim, useRead } from "./scope.ts";
import type { Say } from "./shape.ts";
import { shownOf } from "./shown.ts";
import { partsOf, sourceOf } from "./sources.ts";

export function pageOf(page: PageFile, app: App, say: Say): PagePlan {
  const calls = new Map<string, ApiCall | undefined>(
    Object.entries(page.data ?? {}).map(([name, { call }]) => [
      name,
      useRead(app, call, `/data/${name}`, say),
    ]),
  );
  const answers = new Map([...calls].map(([name, call]) => [name, call?.answer]));
  const scope: Scope = { app, page, answers, unsure: unsureOf(page, calls), say };

  const data = readsOf(page, calls, scope);
  const stands = page.stands && standsOf(page, page.stands, scope);
  if (page.stands === undefined && page.at === undefined) {
    say("", "has neither an address nor a page it stands in");
  }
  const pieces = Object.entries(page.pieces).map(
    ([name, piece]) => [name, pieceOf(piece, data, `/pieces/${name}`, scope)] as const,
  );
  holdPlaces(page, scope);
  holdTabs(page.zones, page, "/zones", scope);
  sayUnshown(page, data, scope);
  return trim<PagePlan>({
    page: page.page,
    at: page.at,
    stands,
    title: shownOf(page.title, {}, "/title", scope, true),
    data,
    values: valuesOf(page, scope),
    pieces: Object.fromEntries(pieces),
    zones: page.zones,
    acts: page.acts && ownActs(page.acts, scope),
  });
}

/** The reads that may never be made: a part of the address they need can be
 *  missing, they wait for a press, or for the answer of one of these. */
function unsureOf(
  { at = "", data = {} }: PageFile,
  calls: ReadonlyMap<string, ApiCall | undefined>,
): ReadonlySet<string> {
  const optional = partsOf(at).flatMap(({ name, needed }) => (needed ? [] : [name]));
  const unsure = new Set<string>();
  const waits = (name: string): boolean =>
    data[name]?.on === "press" ||
    Object.entries(data[name]?.with ?? {}).some(
      ([arg, source]) =>
        calls.get(name)?.takes.get(arg)?.needed === true &&
        ([...namesUnder(source, "path")].some((part) => optional.includes(part)) ||
          [...namesUnder(source, "of")].some((other) => unsure.has(other))),
    );
  // One that waits for another is found in the round after it.
  for (let found = -1; found !== unsure.size;) {
    found = unsure.size;
    for (const name of Object.keys(data).filter(waits)) {
      unsure.add(name);
    }
  }
  return unsure;
}

function standsOf(
  page: PageFile,
  { in: around, as, with: given = {} }: NonNullable<PageFile["stands"]>,
  scope: Scope,
): NonNullable<PagePlan["stands"]> {
  const { app, say } = scope;
  const at = "/stands";
  const pages = list(around);
  for (const name of pages) {
    sayNoPage(app, name, at, say);
    if (isReady(name) !== (as === "part")) {
      say(at, 'a page stands as "part" in one of ui\'s ready pages, and only there');
    }
  }
  // Opened by its address, it has the first of them around it.
  const [first = ""] = pages;
  const outer = app.pages.get(first);
  for (const { name, needed } of page.at === undefined ? [] : partsOf(outer?.at ?? "")) {
    if (needed && !Object.hasOwn(given, name)) {
      say(
        at,
        `opened by its address, "${first}" around it needs "${name}": say with "with" where it comes from`,
      );
    }
  }
  return { in: pages, as, with: fromAll(given, {}, `${at}/with`, scope) };
}

/** The values a person tries out. Each is started once, taken somewhere and
 *  changed by a piece. */
function valuesOf(page: PageFile, scope: Scope): PagePlan["values"] {
  const { values, ...rest } = page;
  const taken = namesUnder(rest, "value");
  const changed = new Set(Object.values(page.pieces).map((piece) => piece.into));
  for (const name of changed) {
    if (name !== undefined && !Object.hasOwn(values ?? {}, name)) {
      scope.say("/pieces", `the page has no value "${name}" to change`);
    }
  }
  if (values === undefined) {
    return undefined;
  }
  const plans = Object.entries(values).map(([name, file]) => {
    const at = `/values/${name}`;
    if (!taken.has(name)) {
      scope.say(at, `nobody takes the value "${name}"`);
    }
    if (!changed.has(name)) {
      scope.say(at, `no piece changes the value "${name}": say "into" there`);
    }
    const start =
      file.start === undefined ? undefined : sourceOf(file.start, {}, `${at}/start`, scope).from;
    const unsaved = file.unsaved === true ? (true as const) : undefined;
    return [name, trim<NonNullable<PagePlan["values"]>[string]>({ start, unsaved })] as const;
  });
  return Object.fromEntries(plans);
}

function piecesIn(zone: Zone, at: string): readonly (readonly [name: string, at: string])[] {
  if (typeof zone === "string") {
    return [[zone, at]];
  }
  return zone.zone === "aside"
    ? [...piecesIn(zone.side, `${at}/side`), ...piecesIn(zone.main, `${at}/main`)]
    : zone.of.flatMap((one, i) => piecesIn(one, `${at}/of/${String(i)}`));
}

/** Holds that every piece stands in exactly one zone. */
function holdPlaces({ zones, pieces }: PageFile, { say }: Scope): void {
  const seen = new Set<string>();
  for (const [name, at] of piecesIn(zones, "/zones")) {
    if (!Object.hasOwn(pieces, name)) {
      say(at, `no piece "${name}"`);
    }
    if (seen.has(name)) {
      say(at, `"${name}" stands twice`);
    }
    seen.add(name);
  }
  for (const name of Object.keys(pieces).filter((one) => !seen.has(one))) {
    say(`/pieces/${name}`, "stands in no zone");
  }
}

/** A tab is named by the title of the piece in it. */
function holdTabs(zone: Zone, page: PageFile, at: string, scope: Scope): void {
  if (typeof zone === "string") {
    return;
  }
  if (zone.zone === "aside") {
    holdTabs(zone.side, page, `${at}/side`, scope);
    holdTabs(zone.main, page, `${at}/main`, scope);
    return;
  }
  for (const [i, one] of zone.of.entries()) {
    const place = `${at}/of/${String(i)}`;
    if (
      zone.zone === "tabs" &&
      (typeof one !== "string" || page.pieces[one]?.title === undefined)
    ) {
      scope.say(place, 'a tab holds one piece, and is named by its "title"');
    }
    holdTabs(one, page, place, scope);
  }
}

/** Tells of what is read and used nowhere. */
function sayUnshown(page: PageFile, reads: Reads, { say }: Scope): void {
  const used = new Set([
    ...Object.values(page.pieces).flatMap((piece) => [piece.data, piece.counts]),
    ...namesUnder(page, "of"),
  ]);
  for (const name of Object.keys(reads).filter((one) => !used.has(one))) {
    say(`/data/${name}`, "nobody shows it", true);
  }
}

/** The acts nobody presses. */
function ownActs(files: readonly ActFile[], scope: Scope): readonly Act[] {
  for (const [i, file] of files.entries()) {
    if (file.on === undefined) {
      scope.say(`/acts/${String(i)}`, 'happens on opening or on leaving: say which with "on"');
    }
  }
  return actsOf(files, {}, "/acts", scope) ?? [];
}
