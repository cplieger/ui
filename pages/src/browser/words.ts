/**
 * words.ts — fills a sentence: `{name}`, and one of several forms for a number,
 * `{n, plural, one {# job} other {# jobs}}`. The checker has read the sentence
 * before, so nothing in it is refused here.
 * @module
 */

import { number } from "@cplieger/ui/format";
import type { Thing } from "@cplieger/ui/list";

const NAME = /\{(\w+)(?:,\s*plural\s*,)?/uy;
const FORM = /\s*(=\d+|\w+)\s*\{/uy;
const SPACE = /\s*/uy;

// Node has no document and takes the platform's language, as ui's numbers do.
const rules = (): Intl.PluralRules => {
  const { document } = globalThis as { readonly document?: Document };
  const lang = document?.documentElement.lang;
  return new Intl.PluralRules(lang === "" ? undefined : lang);
};

/** `things` as one text where they are nothing else. */
const joined = (things: readonly Thing[]): Thing =>
  things.every((one) => typeof one === "string") ? things.join("") : things;

/** `sentence` with what is shown at each name in `fill`, and the number that
 *  chooses the form in `numbers`. */
export function say(
  sentence: string,
  fill: Readonly<Record<string, Thing>> = {},
  numbers: Readonly<Record<string, number>> = {},
): Thing {
  let at = 0;
  const next = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(sentence);
    at = found === null ? at : pattern.lastIndex;
    return found;
  };

  /** Up to the bracket that ends this text. In a form, `#` is its number. */
  const text = (n?: number): readonly Thing[] => {
    const things: Thing[] = [];
    let begun = at;
    const put = (...more: readonly Thing[]): void => {
      things.push(...more);
      begun = at;
    };
    while (at < sentence.length && sentence[at] !== "}") {
      const sign = sentence[at];
      if (sign === "{") {
        things.push(sentence.slice(begun, at));
        put(...filled());
      } else if (sign === "#" && n !== undefined) {
        things.push(sentence.slice(begun, at));
        at += 1;
        put(number(n));
      } else {
        at += 1;
      }
    }
    things.push(sentence.slice(begun, at));
    at += 1;
    return things.filter((one) => one !== "");
  };
  const filled = (): readonly Thing[] => {
    const name = next(NAME)?.[1] ?? "";
    const n = numbers[name] ?? Number.NaN;
    const forms = new Map<string, readonly Thing[]>();
    for (let form = next(FORM); form !== null; form = next(FORM)) {
      forms.set(form[1] ?? "", text(n));
    }
    next(SPACE);
    at += 1;
    return forms.size === 0
      ? [fill[name]]
      : (forms.get(`=${String(n)}`) ?? forms.get(rules().select(n)) ?? forms.get("other") ?? []);
  };

  return joined(text());
}
