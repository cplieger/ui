/**
 * entry.ts: how one thing the app sent is shown, in a list and on its own
 * page: its texts, its state, and its button.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { button, h, mark, type Child } from "./draw.js";
import type { Drawn } from "./icons.js";
import type { Page } from "./run.js";
import type { Shape, Tone } from "./screens.js";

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
  const out: Record<string, string | number> = {};
  for (const [name, v] of Object.entries(row)) {
    const s = fields[name];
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

export interface EntryLook {
  readonly state?: {
    readonly field: string;
    readonly looks: Readonly<Record<string, Tone | "waiting">>;
  };
  readonly press?: {
    readonly word: string;
    readonly icon?: Drawn;
    readonly call: string;
    readonly with: Readonly<Record<string, string>>;
    readonly not?: Readonly<Record<string, readonly string[] | undefined>>;
  };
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

/** The entry's button, or false when the person may not press it or the
 *  entry's state does not offer it. */
export function pressOf(
  page: Page,
  look: EntryLook,
  row: Row,
  title: string,
  small: boolean,
  runs: boolean,
): HTMLButtonElement | false {
  const { press } = look;
  if (press === undefined || !page.may(press.call)) {
    return false;
  }
  for (const [field, states] of Object.entries(press.not ?? {})) {
    if (states?.includes(String(row[field])) === true) {
      return false;
    }
  }
  const words = page.say(press.word);
  return button(words, {
    small,
    icon: small ? undefined : press.icon,
    name: small ? `${words}: ${title}` : words,
    attrs: { "data-press": "", "aria-disabled": runs ? "true" : undefined },
  });
}

/** Sends the entry's press once. The entry is then read again, never taken
 *  from the answer: that may come after a newer reading. Done when the entry
 *  is shown as it is now, so its button takes no second press before that. */
export async function pressed(
  page: Page,
  look: EntryLook,
  row: Row,
  then: {
    readonly lost: () => void;
    readonly again: () => Promise<void>;
    readonly say: (words: string) => void;
  },
): Promise<void> {
  const { press } = look;
  if (press === undefined) {
    return;
  }
  const input: Record<string, unknown> = {};
  const body: Record<string, unknown> = {};
  const facts = page.app.api.CALLS[press.call];
  for (const [to, from] of Object.entries(press.with)) {
    const outside =
      facts?.body === undefined ||
      facts.path.includes(`{${to}}`) ||
      facts.query?.includes(to) === true;
    (outside ? input : body)[to] = row[from];
  }
  if (facts?.body !== undefined) {
    input["body"] = body;
  }
  const a = await page.send(press.call, input);
  if (a.ok) {
    announce(page.say("press.waiting"));
  } else if (a.code === "no_answer") {
    announce(page.say("press.unanswered"));
    then.lost();
  } else {
    then.say(page.why(a));
  }
  await then.again();
}

/** Says which sources an answer lacks, or "" when it is whole. */
export function lacking(page: Page, answer: object | undefined): string {
  const { missing } = (answer ?? {}) as { readonly missing?: readonly string[] | null };
  return missing == null || missing.length === 0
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
