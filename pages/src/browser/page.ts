/**
 * page.ts — one page: its pieces in their zones, what they show, and what a
 * person sets there.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { textOf } from "@cplieger/ui/list";

import type { PagePlan, PiecePlan, Zone } from "../plan.ts";
import type { Run } from "./acts.ts";
import type { Terms } from "./address.ts";
import type { ReadChoices } from "./choices.ts";
import type { Piece, PieceMaker, Site, View } from "./pieces/piece.ts";
import type { Depths, Reads } from "./reads.ts";
import { sheetOf, type Sheet } from "./sheet.ts";
import { thingOf, type App } from "./shown.ts";
import { holds, isMissing, type Here } from "./values.ts";

/** The makers of the pieces an app's pages name. */
export type Makers = {
  readonly [K in PiecePlan["piece"]]?: PieceMaker<Extract<PiecePlan, { readonly piece: K }>>;
};

interface PageOptions {
  readonly app: App;
  readonly makers: Makers;
  readonly run: Run;
  readonly choices: ReadChoices;
  /** `moved` is told which place of a table took that of one that was gone. */
  readonly reads: (changed: () => void, moved: (place: Terms) => void) => Reads;
  /** Puts the terms into the address, in place of the last ones or as a new
   *  step for Back. */
  readonly address: (terms: Terms, isNewStep: boolean) => void;
  /** Told the page's title, and whether all that was asked for has come:
   *  first, and whenever one of them changes. */
  readonly titled: (title: string, isReady: boolean) => void;
  readonly signal: AbortSignal;
}

export interface Page {
  /** Shows what the address names, with as many pages of rows as `depths`
   *  says. */
  go(path: Here["path"], terms: Terms, depths?: Depths): void;
  depths(): Depths;
}

/** How long a person has to stop typing before the address changes, in ms. */
const TYPING_MS = 250;

export function pageOf(host: HTMLElement, plan: PagePlan, options: PageOptions): Page {
  const { app, makers, run, choices, address, titled, signal } = options;
  let path: Here["path"] = {};
  let terms: Terms = {};
  let typing: ReturnType<typeof setTimeout> | undefined;

  /** The place of each table whose rows `some` is about: it is one of the last
   *  search alone. */
  const placesOf = (some: Terms): Terms =>
    Object.fromEntries(
      Object.values(plan.data).flatMap(({ turns, terms: own, same_as }) => {
        const all = same_as === undefined ? own : (plan.data[same_as]?.terms ?? own);
        return turns !== undefined && all.some(({ name }) => Object.hasOwn(some, name))
          ? [[turns, null]]
          : [];
      }),
    );
  /** Who waits for another page of a table, by its name in the address. */
  const turning = new Map<string, { readonly to: string; readonly over: (is: boolean) => void }>();
  const turn = async (data: string, to: string): Promise<boolean> => {
    const { turns } = plan.data[data] ?? {};
    // Other rows are on their way, and `to` is none of their pages.
    if (turns === undefined || isTyping || reads.state(data).isWaiting === true) {
      return false;
    }
    const ends = new Promise<boolean>((over) => {
      turning.set(turns, { to, over });
    });
    if (terms[turns] === to) {
      // It did not come the last time.
      await reads.now([data]);
      return reads.state(data).place === to;
    }
    set({ [turns]: to }, false);
    return ends;
  };
  let isTyping = false;
  const set = (some: Terms, isOpen: boolean): void => {
    // What is set stands there at once, and the address follows.
    terms = { ...terms, ...placesOf(some), ...some };
    draw();
    clearTimeout(typing);
    isTyping = isOpen;
    if (isTyping) {
      typing = setTimeout(() => {
        isTyping = false;
        address(terms, false);
      }, TYPING_MS);
    } else {
      address(terms, true);
    }
  };
  signal.addEventListener("abort", () => {
    clearTimeout(typing);
  });

  const reads = options.reads(
    () => {
      draw();
    },
    (place) => {
      // What is typed is another search, which begins at its first page.
      if (!isTyping) {
        terms = { ...terms, ...place };
        address(terms, false);
      }
    },
  );
  const here = (): Here => ({ path: path ?? {}, data: reads.data() });
  const title = (): string => textOf(thingOf(plan.title, here(), app));

  const pieces = new Map(
    Object.entries(plan.pieces).map(([name, piece]) => {
      const own = el("div");
      const heading = piece.title && el("h2");
      const root = el("section", { className: "cp-stack" }, ...(heading ? [heading] : []), own);
      const read = plan.data[piece.data] ?? { call: "", args: [], terms: [] };
      const site: Site = {
        piece: name,
        name: textOf(thingOf(piece.title ?? plan.title, here(), app)),
        app,
        run,
        choices,
        read,
        seen: seenOf(plan, piece),
        set,
        turn: (to) => turn(piece.data, to),
        retry: () => {
          reads.now([piece.data]).catch(reportError);
        },
        signal,
      };
      return [name, { piece, root, heading, made: make(makers, own, piece, site) }] as const;
    }),
  );
  /** The filters that are set, by the piece they stand in. */
  const setIn = (piece: PiecePlan): readonly string[] =>
    piece.piece !== "filters"
      ? []
      : (plan.data[piece.data]?.terms ?? [])
          .filter(({ name, kind }) => kind !== "order" && piece.terms.includes(name))
          .flatMap(({ name }) => (isMissing(terms[name]) ? [] : [name]));
  const sheets = new Map<string, Sheet>();
  const sheetFor = (name: string): Sheet | undefined => {
    const own = pieces.get(name);
    if (own?.piece.piece !== "filters") {
      return undefined;
    }
    const clear = (): void => {
      set(Object.fromEntries(setIn(own.piece).map((term) => [term, null])), false);
    };
    const sheet = sheetOf(own.root, clear, signal);
    sheets.set(name, sheet);
    return sheet;
  };
  // Without a head of its own, a page has its title as its heading.
  const top = Object.values(plan.pieces).some(({ piece }) => piece === "head")
    ? undefined
    : el("h1", { tabIndex: -1 });
  host.replaceChildren(
    el(
      "div",
      { className: "cp-stack" },
      ...(top === undefined ? [] : [top]),
      zoneOf(plan.zones, {
        rootOf: (name) => pieces.get(name)?.root,
        sheetOf: sheetFor,
      }),
    ),
  );

  let last = "";
  const draw = (): void => {
    for (const [name, { to, over }] of turning) {
      if (terms[name] !== to) {
        turning.delete(name);
        over(false);
      }
    }
    const around = here();
    const name = title();
    for (const [id, { piece, root, heading, made }] of pieces) {
      sheets.get(id)?.count(setIn(piece).length);
      const { is, account, failed, asOf, more, set: own, place } = reads.state(piece.data);
      const now: Here = { ...around, row: is, account };
      root.hidden = !holds(piece.when, now);
      if (heading !== undefined) {
        heading.textContent = textOf(thingOf(piece.title, now, app));
      }
      const view: View = {
        here: now,
        title: name,
        terms,
        set: own,
        place,
        failed,
        asOf,
        more: more ? () => reads.more(piece.data) : undefined,
      };
      made.show(view);
    }
    const isReady = Object.keys(plan.data).every((data) => {
      const { is, failed, isWaiting } = reads.state(data);
      return isWaiting !== true && (is !== undefined || failed !== undefined);
    });
    const now = `${String(isReady)} ${name}`;
    if (now !== last) {
      last = now;
      top?.replaceChildren(name);
      titled(name, isReady);
    }
  };

  return {
    go: (nextPath, nextTerms, depths) => {
      clearTimeout(typing);
      isTyping = false;
      path = nextPath;
      terms = nextTerms;
      last = "";
      reads.go(path, terms, depths);
      draw();
    },
    depths: () => reads.depths(),
  };
}

function make(makers: Makers, host: HTMLElement, plan: PiecePlan, site: Site): Piece {
  const maker = makers[plan.piece] as PieceMaker<PiecePlan> | undefined;
  if (maker === undefined) {
    throw new TypeError(`pages: nothing draws "${plan.piece}"`);
  }
  return maker(host, plan, site);
}

/** The terms of what `piece` shows that stand in the page's filters. */
const seenOf = ({ pieces }: PagePlan, { data }: PiecePlan): readonly string[] =>
  Object.values(pieces).flatMap((one) =>
    one.piece === "filters" && one.data === data ? one.terms : [],
  );

interface Roots {
  readonly rootOf: (piece: string) => HTMLElement | undefined;
  readonly sheetOf: (piece: string) => Sheet | undefined;
}

function zoneOf(zone: Zone, roots: Roots): HTMLElement {
  if (typeof zone === "string") {
    const root = roots.rootOf(zone);
    if (root === undefined) {
      throw new TypeError(`pages: no piece "${zone}"`);
    }
    return root;
  }
  switch (zone.zone) {
    case "stack":
    case "grid":
      return el(
        "div",
        { className: `cp-${zone.zone}` },
        ...zone.of.map((one) => zoneOf(one, roots)),
      );
    case "aside": {
      const sheet = typeof zone.side === "string" ? roots.sheetOf(zone.side) : undefined;
      const main = zoneOf(zone.main, roots);
      const both =
        sheet === undefined
          ? [zoneOf(zone.side, roots), main]
          : [sheet.beside, el("div", { className: "cp-stack" }, sheet.above, main)];
      return el(
        "div",
        { className: "cp-side-main", ...(zone.at === "end" && { "data-side": "end" }) },
        ...(zone.at === "end" ? both.reverse() : both),
      );
    }
    case "tabs":
      throw new TypeError("pages: tabs cannot be drawn yet");
  }
}
