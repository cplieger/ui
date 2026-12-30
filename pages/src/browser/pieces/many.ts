/**
 * many.ts — what can be done with several rows of a list at once.
 * @module
 */

import type { ListOptions } from "@cplieger/ui/list";

import type { Act } from "../../plan.ts";
import { member, plain, valueOf, type Here } from "../values.ts";
import { standOf, type Site } from "./piece.ts";

type Many = NonNullable<ListOptions<unknown>["many"]>;

/** What the list knows of its rows. */
interface Rows {
  readonly here: (row: unknown) => Here;
  /** What stood round the oldest of these rows when it came. */
  readonly came: (rows: readonly unknown[]) => Here;
  /** What can be done with a single one. */
  readonly acts: (row: unknown) => readonly Act[];
  readonly title: (row: unknown) => string;
}

export const manyOf = (
  acts: readonly Act[],
  { here, came, acts: singles, title }: Rows,
  { piece, app, run }: Pick<Site, "piece" | "app" | "run">,
): Many =>
  acts.map((act) => {
    /** How a row stands to it, and to the act of a single row it is for. */
    const stands = (row: unknown): readonly (ReturnType<typeof standOf> | undefined)[] => {
      if (act.one === undefined) {
        return [standOf(act, here(row), app)];
      }
      const one = singles(row).find(({ name }) => name === act.one);
      const single = one && standOf(one, here(row), app);
      return [standOf(act, { ...here(row), offer: single?.now.offer }, app), single];
    };
    const offerOf = (row: unknown): unknown =>
      stands(row).find((stand) => stand?.now.offer !== undefined)?.now.offer;
    const chosen = (rows: readonly unknown[]): NonNullable<Here["chosen"]> => ({
      [piece]: rows.map((row) => ({ row })),
    });
    return {
      name: act.name,
      label: app.words[act.label] ?? "",
      danger: act.danger === true,
      closed: (row) => {
        const all = stands(row);
        return all.includes(undefined)
          ? ""
          : all.find((stand) => stand?.closed !== undefined)?.closed;
      },
      // What it sends of the row itself. A new version of the page alone does
      // not take the choice away.
      sends: (row) =>
        JSON.stringify(
          ("args" in act.does ? act.does.args : [])
            .filter(({ value }) => value.from === "chosen")
            .map(({ value }) => valueOf(value, { ...here(row), chosen: chosen([row]) })),
        ),
      run: (rows) =>
        run(
          act,
          {
            // One that is out of view was not looked at again since it came.
            ...came(rows),
            row: undefined,
            chosen: chosen(rows),
            offer: shared(rows.map(offerOf)),
          },
          { others: acts, titles: rows.map(title) },
        ),
    };
  });

/** What every one of `offers` says alike: of a list in them, what stands in
 *  all. */
function shared([first, ...others]: readonly unknown[]): unknown {
  if (Array.isArray(first)) {
    return first.filter((one: unknown) =>
      others.every((all) => Array.isArray(all) && all.map(plain).includes(plain(one))),
    );
  }
  if (typeof first !== "object" || first === null) {
    return others.every((one) => plain(one) === plain(first)) ? first : undefined;
  }
  return Object.fromEntries(
    Object.entries(first)
      .map(([name, is]: [string, unknown]) => [
        name,
        shared([is, ...others.map((offer) => member(offer, name))]),
      ])
      .filter(([, is]) => is !== undefined),
  );
}
