/**
 * entry.ts: how one thing the app sent is shown, in a list and on its own
 * page: its texts, its state, and its button.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { outside, type Outside } from "./address.js";
import { button, glyph, h, mark, type Child } from "./draw.js";
import type { Drawn } from "./icons.js";
import type { Page } from "./run.js";
import type { Answer, Shape, Tone } from "./screens.js";
import { inWindow } from "./window.js";
import type { Values } from "./words.js";

export type Row = Readonly<Record<string, unknown>>;

/** A text somebody else wrote, without the signs that turn the direction of
 *  writing round: they can make "gpj.exe" look like "exe.jpg". */
export const foreign = (text: string): string =>
  text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");

/** An entry's fields as values of a sentence, its known words in the
 *  person's language. */
export function valuesOf(
  page: Page,
  fields: Readonly<Record<string, Shape>>,
  row: Row,
): Record<string, string | number> {
  // A field that is not there must not leave a sentence unsaid.
  const none = page.say("page.nothing_said");
  const out: Record<string, string | number> = Object.fromEntries(
    Object.keys(fields).map((name) => [name, none]),
  );
  for (const [name, v] of Object.entries(row)) {
    const s = fields[name];
    if (typeof v === "boolean") {
      out[name] = page.say(v ? "set.yes" : "set.no");
    }
    if (typeof v === "number") {
      out[name] = v;
    } else if (typeof v === "string") {
      out[name] = s?.r === undefined ? foreign(v) : page.word(s.r, v);
    } else if (Array.isArray(v)) {
      out[name] = new Intl.ListFormat(page.lang, { type: "unit", style: "short" }).format(
        v.map((x) => page.word(s?.i?.r, foreign(String(x)))),
      );
    }
  }
  return out;
}

/** A sentence filled by the entry's fields; or one that a known word of the
 *  entry chooses and its own values fill, `Why.checks_failed`; or one for each
 *  thing in a list of the entry. */
export type Fact =
  | string
  | { readonly code: string; readonly values: string }
  | { readonly each: string; readonly word: string };
export function factsOf(
  page: Page,
  fields: Readonly<Record<string, Shape>>,
  facts: readonly Fact[] | undefined,
  row: Row,
): string[] {
  const values = valuesOf(page, fields, row);
  return (facts ?? [])
    .map((f) => {
      if (typeof f === "string") {
        return page.say(f, values);
      }
      if ("each" in f) {
        const all = row[f.each];
        const inner = page.shape(page.items(fields[f.each]));
        return new Intl.ListFormat(page.lang, { type: "unit" }).format(
          ((Array.isArray(all) ? all : []) as readonly Row[]).map((x) =>
            page.say(f.word, valuesOf(page, inner, x)),
          ),
        );
      }
      const { [f.code]: code, [f.values]: own } = row;
      const told = typeof own === "object" && own !== null ? (own as Row) : {};
      const type = fields[f.code]?.r;
      if (type === undefined || typeof code !== "string" || code === "") {
        return "";
      }
      try {
        return page.say(`${type}.${code}`, valuesOf(page, {}, told));
      } catch {
        return foreign(code); // a newer app says something this page has no words for
      }
    })
    .filter((x) => x !== "");
}

/** A question before something happens that one cannot take back. */
export interface Asked {
  readonly title: string;
  readonly lead: string;
  readonly danger?: true;
}
/** Something a person can have done to an entry. */
export interface Press {
  readonly word: string;
  readonly icon?: Drawn;
  readonly call: string;
  readonly with: Readonly<Record<string, string>>;
  readonly not?: Readonly<Record<string, readonly (string | boolean)[] | undefined>>;
  readonly ask?: Asked;
}
export interface EntryLook {
  readonly state?: {
    readonly field: string;
    readonly looks: Readonly<Record<string, Tone | "waiting">>;
  };
  readonly press?: Press | readonly Press[];
  /** The entry's page at the place it comes from. */
  readonly source?: { readonly word: string; readonly field: string };
}

/** The mark of how far an entry is. A state newer than this page is shown
 *  by its own name. */
export function stateOf(
  page: Page,
  fields: Readonly<Record<string, Shape>>,
  look: EntryLook,
  row: Row,
): Child {
  if (look.state === undefined) {
    return false;
  }
  const value = String(row[look.state.field]);
  return mark(look.state.looks[value] ?? "neutral", page.word(fields[look.state.field]?.r, value));
}

/** Stands in the place of the state while nobody knows whether a press
 *  arrived. */
export const unanswered = (page: Page): Child => mark("waiting", page.say("press.unanswered"));

/** What this person can have done to the entry as it is now, each with its
 *  place in the screen file. */
export function pressesOf(
  page: Page,
  look: EntryLook,
  row: Row,
): readonly { readonly press: Press; readonly nth: number }[] {
  const all = look.press === undefined ? [] : [look.press].flat();
  return all
    .map((press, nth) => ({ press, nth }))
    .filter(
      ({ press }) =>
        page.may(press.call) &&
        !Object.entries(press.not ?? {}).some(
          ([field, states]) => states?.some((x) => x === row[field]) === true,
        ),
    );
}

export function pressButton(
  page: Page,
  { press, nth }: { readonly press: Press; readonly nth: number },
  title: string,
  look: { readonly small: boolean; readonly runs: boolean },
): HTMLButtonElement {
  const words = page.say(press.word);
  return button(words, {
    small: look.small,
    icon: look.small ? undefined : press.icon,
    name: look.small ? `${words}: ${title}` : words,
    attrs: { "data-press": String(nth), "aria-disabled": look.runs ? "true" : undefined },
  });
}

/** A way to the entry's page elsewhere, or false when it names none that a
 *  link may lead to. */
export function sourceOf(page: Page, look: EntryLook, row: Row): HTMLAnchorElement | false {
  const { source } = look;
  const raw = source === undefined ? undefined : row[source.field];
  const to = typeof raw === "string" ? outside(raw) : undefined;
  return source !== undefined && to !== undefined && away(page, to, page.say(source.word));
}
/** A link out of the app. It opens beside it, and says so. */
export const away = (page: Page, to: Outside, words: string): HTMLAnchorElement => {
  const a = h(
    "a",
    { class: "cp-page-away", target: "_blank", rel: "noopener noreferrer" },
    h("bdi", {}, words),
    glyph("external-link"),
    h("span", { class: "cp-visually-hidden" }, ` (${page.say("page.beside")})`),
  );
  a.setAttribute("href", to);
  return a;
};

/** What a press sends for an entry: each input from the entry's field, and in
 *  the body what else is given. */
export function inputOf(
  page: Page,
  press: Pick<Press, "call" | "with">,
  row: Row,
  more: Readonly<Record<string, unknown>> = {},
): object {
  const input: Record<string, unknown> = {};
  const body: Record<string, unknown> = { ...more };
  const facts = page.app.api.CALLS[press.call];
  for (const [to, from] of Object.entries(press.with)) {
    const apart =
      facts?.body === undefined ||
      facts.path.includes(`{${to}}`) ||
      facts.query?.includes(to) === true;
    (apart ? input : body)[to] = row[from];
  }
  return facts?.body === undefined ? input : { ...input, body };
}

/** Sends the entry's press once, after its question. The entry is then read
 *  again, never taken from the answer: that may come after a newer reading.
 *  Done when the entry is shown as it is now, so its button takes no second
 *  press before that. */
export async function pressed(
  page: Page,
  press: Press,
  values: Values,
  row: Row,
  then: {
    readonly lost: () => void;
    readonly again: () => Promise<void>;
    readonly say: (words: string) => void;
  },
): Promise<void> {
  let a: Answer | undefined;
  const send = async (): Promise<string | undefined> => {
    a = await page.send(press.call, inputOf(page, press, row));
    return a.ok || a.code === "no_answer" ? undefined : page.why(a);
  };
  const { ask } = press;
  const wrong =
    ask === undefined
      ? await send()
      : (await inWindow(page.said, {
          title: page.say(ask.title, values),
          body: () => [h("p", {}, page.say(ask.lead, values))],
          go: page.say(press.word),
          danger: ask.danger === true,
          send, // what is refused is said in the window
        }),
        undefined);
  if (a === undefined) {
    return; // the question was closed
  }
  if (wrong !== undefined) {
    then.say(wrong);
  } else if (a.ok) {
    announce(page.say("press.waiting"));
  } else if (a.code === "no_answer") {
    announce(page.say("press.unanswered"));
    then.lost();
  }
  await then.again();
}

/** Says which sources an answer lacks, or "" when it is whole. */
export function lacking(page: Page, answer: object | undefined): string {
  const all = (answer ?? {}) as { readonly missing_sources?: unknown; readonly missing?: unknown };
  // The api library called it "missing" once; an app may mean something else by that.
  const told = all.missing_sources ?? all.missing;
  const missing = Array.isArray(told) ? told.map(String) : [];
  return missing.length === 0
    ? ""
    : page.say("list.missing", {
        sources: new Intl.ListFormat(page.lang).format(missing.map(foreign)),
      });
}

/** A clock time today, else a date. */
export const at = (iso: string, lang: string, exact = false): string => {
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(lang, {
    ...(today ? {} : { dateStyle: "medium" }),
    timeStyle: exact ? "medium" : "short",
  }).format(d);
};
/** A moment, or false for what is none. */
export const when = (iso: unknown): HTMLTimeElement | false =>
  typeof iso === "string" && !Number.isNaN(Date.parse(iso)) && h("time", { datetime: iso });
