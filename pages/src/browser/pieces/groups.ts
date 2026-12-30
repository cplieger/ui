/**
 * groups.ts — the groups of a list, and the words over each.
 * @module
 */

import { number } from "@cplieger/ui/format";
import type { ListOptions, Thing } from "@cplieger/ui/list";

import type { ListPlan } from "../../plan.ts";
import { thingOf, type App } from "../shown.ts";
import { at, isMissing, plain, type Here } from "../values.ts";
import { say } from "../words.ts";
import { thingsOf } from "./piece.ts";

export function groupsOf(
  { at: pointer, order, words, title, facts, state, count }: NonNullable<ListPlan["by"]>,
  edit: ListPlan["edit"],
  here: (row: unknown) => Here,
  app: App,
): NonNullable<ListOptions<unknown>["by"]> {
  const edited = edit?.fields.find((field) => field.at === count?.at)?.name;
  return {
    of: (row) => {
      const is = at(row, pointer);
      return isMissing(is) ? "" : plain(is);
    },
    ...(order && { order }),
    head: (name, rows, now) => {
      const first = here(rows[0]);
      const own = title && thingOf(title, first, app);
      const word = words === undefined ? name : (app.words[`${words}.${name}`] ?? name);
      const n = rows.filter(
        (row) => (edited === undefined ? at(row, count?.at ?? "") : now(row)[edited]) === true,
      ).length;
      const counted =
        count &&
        say(
          app.words[count.words] ?? "",
          { n: number(n), all: number(rows.length) },
          { n, all: rows.length },
        );
      const beside: readonly Thing[] = [
        ...thingsOf(facts, first, app),
        counted,
        ...thingsOf(state, first, app),
      ];
      return [
        own ?? word,
        ...beside.filter((one) => !isMissing(one)).flatMap((one): readonly Thing[] => [" · ", one]),
      ];
    },
  };
}
