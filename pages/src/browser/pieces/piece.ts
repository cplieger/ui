/**
 * piece.ts — what every piece of a page is given, and what it is told.
 * @module
 */

import type { Act as Button } from "@cplieger/ui/list";

import type { Act, Read, Shown } from "../../plan.ts";
import type { Run } from "../acts.ts";
import type { Terms } from "../address.ts";
import type { ReadChoices } from "../choices.ts";
import { thingOf, type App } from "../shown.ts";
import { at, holds, isMissing, plain, type Here } from "../values.ts";

/** What a piece keeps for as long as it stands. */
export interface Site {
  /** Its name in the page. */
  readonly piece: string;
  /** What it is called, as a screen reader says it. */
  readonly name: string;
  readonly app: App;
  readonly run: Run;
  readonly choices: ReadChoices;
  /** The read whose answer it shows. */
  readonly read: Read;
  /** The terms that another piece of the page shows. */
  readonly seen: readonly string[];
  /** Puts terms into the address. `isTyping` while the person may go on. */
  readonly set: (terms: Terms, isTyping: boolean) => void;
  /** Goes to the page of rows that begins at `to`. `false` once it is certain
   *  that it does not come. */
  readonly turn: (to: string) => Promise<boolean>;
  readonly retry: () => void;
  readonly signal: AbortSignal;
}

/** What a piece shows now. */
export interface View {
  /** The page's values, with the answer in `row`. */
  readonly here: Here;
  /** The title of the page. */
  readonly title: string;
  readonly terms: Terms;
  /** What the rows were asked for with. While others are on their way, those
   *  that stand there are still the last ones. */
  readonly set?: string | undefined;
  /** Where the page of rows begins that stands there, for a table. */
  readonly place?: string | undefined;
  /** Why the last reading failed. What stood there stays. */
  readonly failed?: string | undefined;
  /** When it was true, once nobody can say that it still is. */
  readonly asOf?: number | undefined;
  /** Reads further rows. Before it ends, the piece is shown with them. It
   *  rejects when they did not come. */
  readonly more?: (() => Promise<void>) | undefined;
}

export interface Piece {
  show(view: View): void;
}
export type PieceMaker<P> = (host: HTMLElement, plan: P, site: Site) => Piece;

export const thingsOf = (
  parts: readonly Shown[] = [],
  here: Here,
  app: App,
): ReturnType<typeof thingOf>[] => parts.map((part) => thingOf(part, here, app));

/** The offer of `call` that a row makes. */
const offerOf = (row: unknown, call: string): unknown => {
  const offers = at(row, "/offers");
  return Array.isArray(offers) ? offers.find((one) => at(one, "/call") === call) : undefined;
};

/** How `act` stands for what is `here`: with the row's offer for it and why it
 *  cannot be done now, or `undefined` where it is no act of that row. */
export function standOf(
  act: Act,
  here: Here,
  app: App,
): { readonly now: Here; readonly closed?: string } | undefined {
  const offer = act.offer === undefined ? here.offer : offerOf(here.row, act.offer);
  const now = { ...here, offer };
  if ((act.offer !== undefined && offer === undefined) || !holds(act.when, now)) {
    return undefined;
  }
  const blocked = at(offer, "/blocked");
  return {
    now,
    ...(!isMissing(blocked) && { closed: app.words[`errors.${plain(blocked)}`] ?? "" }),
  };
}

/** Those of `acts` that can be done with what is `here`, as buttons. */
export const buttonsOf = (
  acts: readonly Act[] = [],
  here: Here,
  { app, run }: Pick<Site, "app" | "run">,
): readonly Button[] =>
  acts.flatMap((act) => {
    const stand = standOf(act, here, app);
    if (stand === undefined) {
      return [];
    }
    const { now, closed } = stand;
    return [
      {
        name: act.name,
        label: app.words[act.label] ?? "",
        run: () => run(act, now, { others: acts }),
        first: act.first === true,
        danger: act.danger === true,
        ...(closed !== undefined && { closed }),
      },
    ];
  });
