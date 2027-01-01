/**
 * shown.ts — what a piece can show, as plain data: a text, a link, a time, a
 * state in its tone, an icon, or several of them. Whoever fills a piece says
 * what it is, and never how it is written.
 * @module
 */

import { gate } from "../../content/link/link.js";
import { enhanceRelativeTime } from "../../data/relative-time/relative-time.js";
import { h, type Kid } from "../draw/draw.js";
import { date, number } from "../format/format.js";
import { markHidden } from "../format/hidden.js";
import { safeHref } from "../href/href.js";

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

/** A text that leads somewhere. */
export interface LinkThing {
  readonly text: string;
  /** An address of the app's own, from its table of pages. */
  readonly href?: string;
  /** An address from outside. One that `gate` refuses is shown as text. */
  readonly out?: string;
}
/** A moment, as "3 hours ago", kept current. */
export interface TimeThing {
  readonly at: Date | number;
}
/** A short word in its tone, after the tone's glyph or the one named. */
export interface StateThing {
  readonly state: string;
  readonly tone?: Tone;
  readonly icon?: string;
}
export interface IconThing {
  readonly icon: string;
  readonly tone?: Tone;
}
/** An id, a path or a command. */
export interface CodeThing {
  readonly code: string;
}

export type Thing =
  | string
  | number
  | false
  | null
  | undefined
  | LinkThing
  | TimeThing
  | StateThing
  | IconThing
  | CodeThing
  | readonly Thing[];

const GLYPH: Readonly<Record<Tone, string | undefined>> = {
  neutral: undefined,
  accent: "circle-dot",
  success: "circle-check",
  warning: "triangle-alert",
  danger: "circle-x",
};

const isList = (thing: Thing): thing is readonly Thing[] => Array.isArray(thing);

/** Whether `thing` shows anything. */
export function isShown(thing: Thing): boolean {
  if (isList(thing)) {
    return thing.some(isShown);
  }
  return thing !== undefined && thing !== null && thing !== false && thing !== "";
}

const glyph = (icon: string, tone?: Tone): Kid =>
  h("span", { class: "cp-icon", "data-cp-icon": icon, "data-tone": tone, "aria-hidden": "true" });

const link = ({ text, href, out }: LinkThing): Kid => {
  const own = safeHref(href);
  if (own !== undefined) {
    return h("a", { href: own }, text);
  }
  const outside = out === undefined ? null : gate(out);
  return outside === null
    ? text
    : h("a", { href: outside.url.href, rel: "external noreferrer" }, text);
};

const time = ({ at }: TimeThing, nth: number): Kid => {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const iso = date.toISOString();
  return h("time", {
    // Another moment is another element: its words are kept current by a
    // clock of its own.
    key: `${String(nth)} ${iso}`,
    datetime: iso,
    use: (el, signal) => {
      enhanceRelativeTime(el as HTMLTimeElement, { signal });
    },
  });
};

/** The words of `thing`, for a name that holds no more than text. `between`
 *  stands between several of them. */
export function textOf(thing: Thing, between = ""): string {
  if (isList(thing)) {
    return thing
      .filter(isShown)
      .map((one) => textOf(one))
      .join(between);
  }
  if (typeof thing === "object" && thing !== null) {
    if ("at" in thing) {
      return Number.isNaN(new Date(thing.at).getTime()) ? "" : date(thing.at);
    }
    const { text, state, code } = thing as Partial<LinkThing & StateThing & CodeThing>;
    return text ?? state ?? code ?? "";
  }
  return thing === false || thing === null || thing === undefined ? "" : String(thing);
}

/** Whether `thing` holds something that leads somewhere. */
export function leads(thing: Thing): boolean {
  return isList(thing)
    ? thing.some(leads)
    : typeof thing === "object" && thing !== null && "text" in thing;
}

/** `thing` with its links as plain texts, for what is a link itself. */
export function unlinked(thing: Thing): Thing {
  if (isList(thing)) {
    return thing.map(unlinked);
  }
  return typeof thing === "object" && thing !== null && "text" in thing ? thing.text : thing;
}

/** `thing` with what one cannot see in its words written out. */
export function marked(thing: Thing): Thing {
  if (isList(thing)) {
    return thing.map(marked);
  }
  if (typeof thing !== "object" || thing === null) {
    return typeof thing === "string" ? markHidden(thing) : thing;
  }
  return "text" in thing
    ? { ...thing, text: markHidden(thing.text) }
    : "code" in thing
      ? { code: markHidden(thing.code) }
      : "state" in thing
        ? { ...thing, state: markHidden(thing.state) }
        : thing;
}

/** Describes `thing`. `between` stands between several of them. */
export function shown(thing: Thing, between = ""): Kid {
  return described(thing, between, { times: 0 });
}

function described(thing: Thing, between: string, seen: { times: number }): Kid {
  if (isList(thing)) {
    return thing.filter(isShown).flatMap((one, i) => [i > 0 && between, described(one, "", seen)]);
  }
  if (typeof thing === "number") {
    return number(thing);
  }
  if (typeof thing !== "object" || thing === null) {
    return thing;
  }
  if ("text" in thing) {
    return link(thing);
  }
  if ("at" in thing) {
    seen.times += 1;
    return time(thing, seen.times);
  }
  if ("code" in thing) {
    return h("code", null, thing.code);
  }
  const { icon, tone = "neutral" } = thing;
  if ("state" in thing) {
    const mark = icon ?? GLYPH[tone];
    return h(
      "span",
      { class: "cp-state", "data-tone": tone },
      mark !== undefined && glyph(mark),
      thing.state,
    );
  }
  return icon === undefined ? null : glyph(icon, thing.tone);
}
