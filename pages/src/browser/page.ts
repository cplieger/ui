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
import type { Piece, PieceMaker, Site, View } from "./pieces/piece.ts";
import type { Reads } from "./reads.ts";
import { thingOf, type App } from "./shown.ts";
import { holds, type Here } from "./values.ts";

/** The makers of the pieces an app's pages name. */
export type Makers = {
  readonly [K in PiecePlan["piece"]]?: PieceMaker<Extract<PiecePlan, { readonly piece: K }>>;
};

export interface PageOptions {
  readonly app: App;
  readonly makers: Makers;
  readonly run: Run;
  readonly reads: (changed: () => void) => Reads;
  /** Puts the terms into the address, in place of the last ones or as a new
   *  step for Back. */
  readonly address: (terms: Terms, isNewStep: boolean) => void;
  readonly signal: AbortSignal;
}

export interface Page {
  /** Shows what the address names. */
  go(path: Here["path"], terms: Terms): void;
  /** The page's title with what is read by now. */
  title(): string;
}

/** How long a person has to stop typing before the address changes, in ms. */
const TYPING_MS = 250;

export function pageOf(host: HTMLElement, plan: PagePlan, options: PageOptions): Page {
  const { app, makers, run, address, signal } = options;
  let path: Here["path"] = {};
  let terms: Terms = {};
  let typing: ReturnType<typeof setTimeout> | undefined;

  const set = (some: Terms, isTyping: boolean): void => {
    // What is set stands there at once, and the address follows.
    terms = { ...terms, ...some };
    draw();
    clearTimeout(typing);
    if (isTyping) {
      typing = setTimeout(() => {
        address(terms, false);
      }, TYPING_MS);
    } else {
      address(terms, true);
    }
  };
  signal.addEventListener("abort", () => {
    clearTimeout(typing);
  });

  const reads = options.reads(() => {
    draw();
  });
  const here = (): Here => ({ path: path ?? {}, data: reads.data() });
  const title = (): string => textOf(thingOf(plan.title, here(), app));

  const pieces = new Map(
    Object.entries(plan.pieces).map(([name, piece]) => {
      const own = el("div");
      const heading = piece.title && el("h2");
      const root = el("section", { className: "cp-stack" }, ...(heading ? [heading] : []), own);
      const read = plan.data[piece.data] ?? { call: "", args: [], terms: [] };
      const site: Site = {
        name: textOf(thingOf(piece.title ?? plan.title, here(), app)),
        app,
        run,
        read,
        seen: seenOf(plan, piece),
        set,
        retry: () => {
          reads.now([piece.data]).catch(reportError);
        },
        signal,
      };
      return [name, { piece, root, heading, made: make(makers, own, piece, site) }] as const;
    }),
  );
  host.replaceChildren(zoneOf(plan.zones, (name) => pieces.get(name)?.root));

  const draw = (): void => {
    const around = here();
    for (const { piece, root, heading, made } of pieces.values()) {
      const { is, account, failed, asOf, more } = reads.state(piece.data);
      const now: Here = { ...around, row: is, account };
      root.hidden = !holds(piece.when, now);
      if (heading !== undefined) {
        heading.textContent = textOf(thingOf(piece.title, now, app));
      }
      const view: View = {
        here: now,
        title: title(),
        terms,
        failed,
        asOf,
        more: more ? () => reads.more(piece.data) : undefined,
      };
      made.show(view);
    }
  };

  return {
    go: (nextPath, nextTerms) => {
      clearTimeout(typing);
      path = nextPath;
      terms = nextTerms;
      reads.go(path, terms);
      draw();
    },
    title,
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

function zoneOf(zone: Zone, rootOf: (name: string) => HTMLElement | undefined): HTMLElement {
  if (typeof zone === "string") {
    const root = rootOf(zone);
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
        ...zone.of.map((one) => zoneOf(one, rootOf)),
      );
    case "aside": {
      const both = [zoneOf(zone.side, rootOf), zoneOf(zone.main, rootOf)];
      return el(
        "div",
        { className: "cp-side-main" },
        ...(zone.at === "end" ? both.reverse() : both),
      );
    }
    case "tabs":
      throw new TypeError("pages: tabs cannot be drawn yet");
  }
}
