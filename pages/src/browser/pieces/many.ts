/**
 * many.ts — what can be done with several rows of a list at once.
 * @module
 */

import type { ListOptions } from "@cplieger/ui/list";

import type { Act } from "../../plan.ts";
import { argsOf, member, plain, type Here, type Picked } from "../values.ts";
import { standOf, type Site } from "./piece.ts";

type Many = NonNullable<ListOptions<unknown>["many"]>;

/** What the list knows of its rows. */
export interface Rows {
  readonly here: (row: unknown) => Here;
  /** What can be done with a single one. */
  readonly acts: (row: unknown) => readonly Act[];
  readonly title: (row: unknown) => string;
}

export const manyOf = (
  acts: readonly Act[],
  { here, acts: singles, title }: Rows,
  { piece, app, run }: Pick<Site, "piece" | "app" | "run">,
): Many =>
  acts.map((act) => {
    /** How a row stands to it, and to the act of a single row it is for. */
    const stands = (row: unknown): readonly (ReturnType<typeof standOf> | undefined)[] => {
      const own = [standOf(act, here(row), app)];
      if (act.one === undefined) {
        return own;
      }
      const one = singles(row).find(({ name }) => name === act.one);
      return [...own, one && standOf(one, here(row), app)];
    };
    const picked = (row: unknown): Picked => ({
      row,
      offer: stands(row).find((stand) => stand?.now.offer !== undefined)?.now.offer,
    });
    const chosen = (rows: readonly unknown[]): Pick<Here, "chosen" | "offer"> => {
      const picks = rows.map(picked);
      return { chosen: { [piece]: picks }, offer: shared(picks.map(({ offer }) => offer)) };
    };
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
      sends: (row) =>
        "args" in act.does
          ? JSON.stringify(argsOf(act.does.args, { ...here(row), ...chosen([row]) }))
          : "",
      run: (rows) =>
        run(
          act,
          { ...here(undefined), ...chosen(rows) },
          { others: acts, titles: rows.map(title) },
        ),
    };
  });

/** What every one of `offers` has: of a list in them, what stands in all. */
function shared([first, ...others]: readonly unknown[]): unknown {
  if (typeof first !== "object" || first === null) {
    return first;
  }
  return Object.fromEntries(
    Object.entries(first).map(([name, is]: [string, unknown]) => [
      name,
      Array.isArray(is)
        ? is.filter((one: unknown) =>
            others.every((offer) => {
              const theirs = member(offer, name);
              return Array.isArray(theirs) && theirs.map(plain).includes(plain(one));
            }),
          )
        : is,
    ]),
  );
}
