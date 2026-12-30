/**
 * shown.ts — something shown in the plan as the plain data ui's pieces take.
 * @module
 */

import { bytes, date, duration, number, percent } from "@cplieger/ui/format";
import { textOf, type Thing } from "@cplieger/ui/list";

import type { Go, Plan, Show, Shown } from "../plan.ts";
import { at, holds, isMissing, plain, valueOf, type Here } from "./values.ts";
import { joined, say } from "./words.ts";

/** What something shown needs of the app. */
export interface App {
  readonly words: Plan["words"];
  readonly looks: Plan["looks"];
  /** The address of another page, or `undefined` where there is none. */
  readonly href: (go: Go, here: Here) => string | undefined;
}

type Value = Extract<Shown, { show: unknown }>;
type Sentence = Extract<Shown, { by?: unknown; words: string }>;
type Each = Extract<Shown, { each: unknown }>;

/** `part`, or what stands there instead, with how it is shown. */
export function chosen(
  part: Shown | undefined,
  here: Here,
  app: App,
): { readonly part: Shown; readonly thing: Thing } | undefined {
  if (part === undefined) {
    return undefined;
  }
  const thing = holds(part.when, here) ? made(part, here, app) : undefined;
  return thing === undefined ? chosen(part.else, here, app) : { part, thing };
}

/** `shown` with what is `here`, or `undefined` where nothing is to be shown. */
export function thingOf(shown: Shown | undefined, here: Here, app: App): Thing {
  const is = chosen(shown, here, app);
  return is && leading(is.part, is.thing, here, app);
}

/** `thing` with the address `part` leads to, where there is one. */
function leading(part: Shown, thing: Thing, here: Here, app: App): Thing {
  const href = part.go && app.href(part.go, here);
  if (href !== undefined) {
    return { text: textOf(thing), href };
  }
  const out = part.link === undefined ? undefined : at(here.row, part.link);
  return isMissing(out) ? thing : { text: textOf(thing), out: plain(out) };
}

function made(part: Shown, here: Here, app: App): Thing {
  if ("each" in part) {
    return eachOf(part, here, app);
  }
  if ("meter" in part) {
    throw new TypeError("pages: a bar cannot be drawn yet");
  }
  if (!("value" in part)) {
    return sentenceOf(part, here, app);
  }
  const value = valueOf(part.value, here);
  if (isMissing(value)) {
    return undefined;
  }
  return part.words === undefined ? written(part.show, value) : wordOf(part, plain(value), app);
}

function eachOf({ each, of, most = Infinity }: Each, here: Here, app: App): Thing {
  const all = at(here.row, each);
  if (!Array.isArray(all)) {
    return undefined;
  }
  const things = all
    .map((one: unknown) => {
      if (of !== "self") {
        return thingOf(of, { ...here, row: one }, app);
      }
      return isMissing(one) ? undefined : plain(one);
    })
    .filter((one) => !isMissing(one));
  if (things.length === 0) {
    return undefined;
  }
  const more = things.length - most;
  return joined([
    ...things.slice(0, most).flatMap((one, i) => (i === 0 ? [one] : [", ", one])),
    ...(more > 0 ? [` +${number(more)}`] : []),
  ]);
}

function sentenceOf({ words, by, fill = {} }: Sentence, here: Here, app: App): Thing {
  const value = by && valueOf(by, here);
  if (by !== undefined && isMissing(value)) {
    return undefined;
  }
  const sentence = app.words[by === undefined ? words : `${words}.${plain(value)}`];
  const things: Record<string, Thing> = {};
  const numbers: Record<string, number> = {};
  for (const [name, part] of Object.entries(fill)) {
    const is = chosen(part, here, app);
    if (is === undefined) {
      continue;
    }
    things[name] = leading(is.part, is.thing, here, app);
    if ("value" in is.part) {
      numbers[name] = Number(valueOf(is.part.value, here));
    }
  }
  return sentence && say(sentence, things, numbers);
}

/** The word of a value of a fixed list, with its look. A value that came later
 *  than this page is written as it is. */
function wordOf({ words = "", looks = "", show }: Value, value: string, app: App): Thing {
  const text = app.words[`${words}.${value}`] ?? value;
  const { icon, tone } = app.looks[looks]?.[value] ?? {};
  const look = { ...(icon !== undefined && { icon }), ...(tone !== undefined && { tone }) };
  if (show === "icon") {
    return icon === undefined ? text : { ...look, icon };
  }
  return icon === undefined && tone === undefined ? text : { ...look, state: text };
}

/** `value` in the way of `show`. One that does not fit it is written as it
 *  is. */
function written(show: Show, value: unknown): Thing {
  const text = plain(value);
  switch (show) {
    case "count":
    case "bytes":
    case "duration":
    case "percent":
      return typeof value === "number" ? NUMBERS[show](value) : text;
    case "ago":
    case "day":
    case "time": {
      // A date alone is a day where the reader is, not midnight in Greenwich.
      const moment = Date.parse(/^\d{4}-\d\d-\d\d$/u.test(text) ? `${text}T00:00` : text);
      if (Number.isNaN(moment)) {
        return text;
      }
      return show === "ago" ? { at: moment } : date(moment, show === "day" ? "date" : "datetime");
    }
    case "code":
      return { code: text };
    case "short":
      return { code: text.slice(0, 7) };
    case "plain":
    case "word":
    case "icon":
    case "markdown": // the piece "text" draws it
      return text;
    case "picture":
    case "secret":
      throw new TypeError(`pages: "${show}" cannot be drawn yet`);
  }
}

const NUMBERS = { count: number, bytes, duration, percent } as const satisfies Partial<
  Record<Show, (n: number) => string>
>;
