/**
 * list.ts — the piece `list`, by ui's one list.
 * @module
 */

import { date } from "@cplieger/ui/format";
import { list as draw, type Column, type ListOptions, type Thing } from "@cplieger/ui/list";

import type { ListPlan, Shown, Term } from "../../plan.ts";
import type { Terms } from "../address.ts";
import { thingOf } from "../shown.ts";
import { at, holds, isMissing, type Here } from "../values.ts";
import { buttonsOf, thingsOf, type PieceMaker, type Site, type View } from "./piece.ts";

type Drawn = Parameters<ReturnType<typeof draw<unknown>>["show"]>[0];

export const list: PieceMaker<ListPlan> = (host, plan, site) => {
  const { app, read, set, signal, retry, name } = site;
  let view: View = { here: {}, title: "", terms: {} };
  /** Further rows are on their way, and the list itself takes them. */
  let isAdding = false;
  const here = (row: unknown): Here => ({ ...view.here, row });
  const one =
    (part: Shown | undefined) =>
    (row: unknown): Thing =>
      thingOf(part, here(row), app);
  const some =
    (parts: readonly Shown[] | undefined) =>
    (row: unknown): Thing =>
      thingsOf(parts, here(row), app);
  const { row, columns, go, mark, acts } = plan;
  const order = read.terms.find(({ kind }) => kind === "order");

  const options: ListOptions<unknown> = {
    name,
    signal,
    retry,
    key: (item) => JSON.stringify(plan.key.map((pointer) => at(item, pointer) ?? null)),
    empty: thingOf(plan.empty, {}, app),
    acts: (item) => buttonsOf(acts, here(item), site),
    ...(row && {
      row: {
        title: one(row.title),
        lead: one(row.lead),
        line: some(row.line),
        facts: some(row.facts),
        state: some(row.state),
        end: some(row.end),
      },
    }),
    ...(columns && {
      columns: columns.map(({ label, title, value, line, sort }): Column<unknown> => ({
        head: app.words[label] ?? "",
        value: one(title ?? value),
        ...(line && { line: some(line) }),
        ...(title !== undefined && { kind: "title" }),
        ...(isNumber(value) && { kind: "number" }),
        ...(sort !== undefined && { sort }),
      })),
    }),
    ...(go && { go: (item) => app.href(go, here(item)) }),
    ...(mark?.new && { fresh: (item) => holds(mark.new, here(item)) }),
    ...(mark?.old && { old: (item) => holds(mark.old, here(item)) }),
    ...(order && {
      order: ({ by, down }) => {
        set({ [order.name]: down ? `-${by}` : by }, false);
      },
    }),
    terms: (left) => {
      set(
        Object.fromEntries(
          unseen(site, view.terms)
            .filter((term) => !left.includes(term.name))
            .map((term) => [term.name, null]),
        ),
        false,
      );
    },
    more: async () => {
      isAdding = true;
      try {
        await view.more?.();
      } finally {
        isAdding = false;
      }
      return drawn();
    },
  };

  const drawn = (): Drawn => {
    const items = at(view.here.row, plan.rows);
    const total = at(view.here.row, "/total");
    const sorted = order && (view.terms[order.name] ?? order.choices?.[0]?.value);
    return {
      set: view.set ?? "",
      ...(Array.isArray(items) && { items: items as readonly unknown[] }),
      ...(typeof total === "number" && { total }),
      ...(view.failed !== undefined && {
        failed:
          view.asOf === undefined
            ? view.failed
            : `${view.failed} ${asOfWords(date(view.asOf, "near"))}`,
      }),
      ...(typeof sorted === "string" && {
        order: { by: sorted.replace(/^-/u, ""), down: sorted.startsWith("-") },
      }),
      more: view.more !== undefined,
      terms: unseen(site, view.terms).map((term) => ({
        name: term.name,
        text: wordsOf(term, view.terms[term.name], app.words),
      })),
    };
  };

  const made = draw(host, options);
  return {
    show: (next) => {
      view = next;
      if (!isAdding) {
        made.show(drawn());
      }
    },
  };
};

const asOfWords = (time: string): string => `What you see is as of ${time}.`;

/** Numbers stand at the end of a column. */
const isNumber = (shown: Shown | undefined): boolean =>
  shown !== undefined &&
  "show" in shown &&
  ["count", "bytes", "duration", "percent"].includes(shown.show);

/** The terms in force that nothing else on the page shows, so that nothing is
 *  left out of a list without a word. */
const unseen = ({ read, seen }: Site, terms: Terms): readonly Term[] =>
  read.terms.filter(
    ({ name, kind }) => kind !== "order" && !seen.includes(name) && !isMissing(terms[name]),
  );

/** A term in words, such as "Kind: TV, Film". */
function wordsOf(
  { label, choices = [] }: Term,
  value: Terms[string] | undefined,
  words: Readonly<Record<string, string>>,
): string {
  const name = words[label] ?? "";
  const word = (one: string): string => {
    const key = choices.find((choice) => choice.value === one)?.words;
    return (key === undefined ? undefined : words[key]) ?? one;
  };
  if (value === true) {
    return name;
  }
  const values = Array.isArray(value) ? value : [String(value)];
  return `${name}: ${values.map(word).join(", ")}`;
}
