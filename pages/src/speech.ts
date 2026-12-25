/**
 * speech.ts: says the sentences of the word files in the person's language,
 * and what a refusal of the app means.
 * @module
 */

import type { Answer, FieldFault } from "./screens.js";
import { artificial, fill, plainText, type Part, type Values } from "./words.js";

export interface Speech {
  readonly lang: string;
  /** A sentence, filled. */
  readonly say: (key: string, values?: Values) => string;
  /** A sentence with its named places. */
  readonly parts: (key: string, values?: Values) => readonly Part[];
  /** The word for a known value of a field, or the value itself. */
  readonly word: (type: string | undefined, value: string) => string;
  /** A sentence with its places as they are written. */
  readonly source: (key: string) => string | undefined;
  /** What to tell a person about an answer that is no success. */
  readonly why: (a: Answer) => string;
}

type Lang = "en" | "en-XA" | "ar-XB";
/** The language of the page. `?lang=` asks for an artificial one, for as
 *  long as the tab is open: a link must not change it for good. */
export function langOf(): Lang {
  try {
    const asked =
      new URL(location.href).searchParams.get("lang") ?? sessionStorage.getItem("cp-lang");
    const lang = asked === "en-XA" || asked === "ar-XB" ? asked : "en";
    sessionStorage.setItem("cp-lang", lang);
    return lang;
  } catch {
    return "en"; // the browser keeps nothing for this page
  }
}

/** A limit as it is typed: 1450, and only from 10,000 on in groups. */
export const written = (n: number, lang: string): string =>
  new Intl.NumberFormat(lang, { useGrouping: "min2" }).format(n);

/** What is wrong with a field. A limit is one of a number, of the length of a
 *  text, or of how many are chosen. */
export function faultWords(said: Speech, f: FieldFault, of: "number" | "text" | "several"): string {
  const { code, min, max } = f;
  const limit = (n = 0): number | string => (of === "number" ? written(n, said.lang) : n);
  const values = { code, min: limit(min), max: limit(max) };
  let key = `fault.${code}`;
  if (code === "out_of_range") {
    key = {
      several: "fault.choose",
      text:
        min === undefined
          ? "fault.too_long"
          : max === undefined
            ? "fault.too_short"
            : "fault.length",
      number: min === undefined ? "fault.at_most" : max === undefined ? "fault.at_least" : key,
    }[of];
  }
  try {
    return said.say(key, values);
  } catch {
    return said.say("fault.other", values);
  }
}

export function speech(sentences: Readonly<Record<string, string>>, lang: Lang): Speech {
  const spoken = new Map<string, string>();
  const source = (key: string): string | undefined => {
    const text = Object.hasOwn(sentences, key) ? sentences[key] : undefined;
    if (text === undefined || lang === "en") {
      return text;
    }
    const said = spoken.get(key) ?? artificial(text, lang);
    spoken.set(key, said);
    return said;
  };
  const parts = (key: string, values: Values = {}): readonly Part[] => {
    const text = source(key);
    if (text === undefined) {
      throw new TypeError(`no sentence for ${key}`);
    }
    return fill(text, values, lang);
  };
  const say = (key: string, values?: Values): string => plainText(parts(key, values));
  return {
    lang,
    say,
    parts,
    source,
    word: (type, value) => source(`${type ?? ""}.${value}`) ?? value,
    why: (a) => {
      if (a.ok) {
        return "";
      }
      const values: Record<string, string | number> = {
        request_id: a.refusal?.request_id ?? "",
        path: a.path ?? "",
      };
      for (const [k, v] of Object.entries(a.refusal?.detail ?? {})) {
        if (typeof v === "string" || typeof v === "number") {
          values[k] = v;
        }
      }
      try {
        return say(`code.${a.code}`, values);
      } catch {
        return say("code.unknown", { code: a.code, request_id: values["request_id"] ?? "" });
      }
    },
  };
}
