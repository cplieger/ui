/**
 * parts.ts — the small pieces of a page: its head, facts, numbers, a text and
 * the filters of a list, by ui's parts.
 * @module
 */

import { textOf } from "@cplieger/ui/list";
import * as ui from "@cplieger/ui/parts";

import type { FactsPlan, FiguresPlan, FiltersPlan, HeadPlan, Term, TextPlan } from "../../plan.ts";
import type { Terms } from "../address.ts";
import { thingOf } from "../shown.ts";
import { at, holds, isMissing, member, plain, valueOf } from "../values.ts";
import { buttonsOf, thingsOf, type PieceMaker, type View } from "./piece.ts";

/** How the reading stands, in the words of ui's parts. Another set of terms is
 *  still the same thing. */
const come = <T>({ here, failed, asOf }: View, make: () => T): ui.Come<T> => ({
  of: JSON.stringify(here.path),
  is: here.row === undefined ? undefined : make(),
  failed,
  asOf,
});

export const head: PieceMaker<HeadPlan> = (host, plan, site) => {
  const { app, retry, signal } = site;
  const { back, state, line, acts } = plan;
  const part = ui.head(host, { retry, signal });
  return {
    show: (view) => {
      const { here, title } = view;
      const href = back && app.href(back, here);
      part.show(
        come(view, () => ({
          title,
          state: thingsOf(state, here, app),
          line: thingsOf(line, here, app),
          ...(back !== undefined &&
            href !== undefined && { back: { text: app.words[back.label] ?? "", href } }),
          acts: buttonsOf(acts, here, site),
        })),
      );
    },
  };
};

export const facts: PieceMaker<FactsPlan> = (host, { items }, { app, retry, signal }) => {
  const part = ui.facts(host, { retry, signal });
  return {
    show: (view) => {
      part.show(
        come(view, () =>
          items.map((item) => ({
            label: app.words[item.label ?? ""] ?? "",
            value: thingOf(item, view.here, app),
          })),
        ),
      );
    },
  };
};

export const text: PieceMaker<TextPlan> = (host, plan, { app, retry, signal }) => {
  const { text: shown, empty } = plan;
  const markdown = "show" in shown && shown.show === "markdown";
  const part = ui.text(host, { retry, signal, markdown });
  return {
    show: (view) => {
      part.show(
        come(view, () => {
          // Markdown is drawn by the part itself, with links that are looked at.
          const own =
            markdown && holds(shown.when, view.here) ? valueOf(shown.value, view.here) : undefined;
          const other = markdown ? shown.else : shown;
          const value = isMissing(own) ? textOf(thingOf(other, view.here, app)) : plain(own);
          return value === "" ? textOf(thingOf(empty, view.here, app)) : value;
        }),
      );
    },
  };
};

export const figures: PieceMaker<FiguresPlan> = (host, plan, site) => {
  const { app, name, retry, signal, set } = site;
  const part = ui.figures(host, { name, retry, signal });
  return {
    show: (view) => {
      const { here, terms } = view;
      part.show(
        come(view, () =>
          plan.items
            .filter(({ value }) => plan.above_zero !== true || isAboveZero(value, view))
            .map(({ label, value, reading, sets, go }) => {
              const href = go && app.href(go, here);
              const note = thingOf(reading, here, app);
              return {
                label: app.words[label] ?? "",
                value: textOf(thingOf(value, here, app)),
                ...(note !== undefined && { note }),
                ...(href !== undefined && { href }),
                ...(sets && {
                  on: Object.entries(sets).every(([term, is]) => isSet(terms[term], is)),
                  press: () => {
                    set(sets, false);
                  },
                }),
              };
            }),
        ),
      );
    },
  };
};

const isAboveZero = (shown: FiguresPlan["items"][number]["value"], { here }: View): boolean =>
  !("value" in shown) || Number(valueOf(shown.value, here)) > 0;
const isSet = (term: Terms[string] | undefined, is: Terms[string]): boolean =>
  JSON.stringify(term) === JSON.stringify(is);

export const filters: PieceMaker<FiltersPlan> = (host, plan, site) => {
  const { app, name, read, set, retry, signal } = site;
  const part = ui.filters(host, {
    name,
    retry,
    signal,
    onChange: (term, value, isTyping) => {
      set({ [term]: value ?? null }, isTyping);
    },
  });
  const terms = plan.terms.flatMap((one) => read.terms.filter((term) => term.name === one));
  return {
    show: (view) => {
      const { counts } = plan;
      const all = counts && at(member(view.here.data, counts.of), counts.at);
      // They can be set before anything is read.
      part.show({ is: terms.map((term) => filterOf(term, view.terms[term.name], all, app.words)) });
    },
  };
};

function filterOf(
  { name, label, kind, choices }: Term,
  value: Terms[string] | undefined,
  counts: unknown,
  words: Readonly<Record<string, string>>,
): ui.Filter {
  const numbers = member(counts, name);
  const own = { name, label: words[label] ?? "" };
  // Free texts, such as the names of people, are known from the answer alone.
  const known = choices?.map((one) => [one.value, words[one.words] ?? one.value] as const);
  const set = Array.isArray(value) ? (value as readonly string[]) : [];
  const found = [...new Set([...Object.keys(numbers ?? {}), ...set])];
  const all = (known ?? found.map((one) => [one, one] as const)).map(([is, text]) => {
    const count = member(numbers, is);
    return { value: is, text, ...(typeof count === "number" && { count }) };
  });
  const text = typeof value === "string" ? value : undefined;
  switch (kind) {
    case "search":
      return { ...own, kind, value: text };
    case "choices":
      return { ...own, kind, choices: all, value: Array.isArray(value) ? value : [] };
    case "choice":
      return { ...own, kind, choices: all, value: text };
    case "yes":
      return { ...own, kind, value: value === true };
    case "order":
      return { ...own, kind, choices: all, value: text ?? all[0]?.value ?? "" };
    case "number":
    case "time":
      throw new TypeError(`pages: a filter by ${kind} cannot be drawn yet`);
  }
}
