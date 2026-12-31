/**
 * words.ts — fills a sentence: `{name}`, and one of several forms for a number,
 * `{n, plural, one {# job} other {# jobs}}`. The checker has read the sentence
 * before, so nothing in it is refused here.
 * @module
 */

import { number } from "@cplieger/ui/format";
import type { Thing } from "@cplieger/ui/list";

// Node has no document and takes the platform's language, as ui's numbers do.
const rules = (): Intl.PluralRules => {
  const { document } = globalThis as { readonly document?: Document };
  const lang = document?.documentElement.lang;
  return new Intl.PluralRules(lang === "" ? undefined : lang);
};

/** `things` as one thing: a text where they are nothing else. ui's parts put
 *  commas between the things of a list, and none within one of them. */
export const joined = (things: readonly Thing[]): Thing =>
  things.every((one) => typeof one === "string") ? things.join("") : [things];

/** `sentence` with what is shown at each name in `fill`, and the number that
 *  chooses the form in `numbers`. `missing` stands where there is neither. */
export function say(
  sentence: string,
  fill: Readonly<Record<string, Thing>> = {},
  numbers: Readonly<Record<string, number>> = {},
  missing?: Thing,
): Thing {
  let at = 0;
  const to = (sign: string): number => {
    const found = sentence.indexOf(sign, at);
    return found === -1 ? sentence.length : found;
  };
  /** What stands before `end`, which is passed over. */
  const upTo = (end: number): string => {
    const found = sentence.slice(at, end).trim();
    at = end + 1;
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
        put(Number.isNaN(n) ? missing : number(n));
      } else {
        at += 1;
      }
    }
    things.push(sentence.slice(begun, at));
    at += 1;
    return things.filter((one) => one !== "");
  };
  const filled = (): readonly Thing[] => {
    at += 1;
    const isPlain = to("}") < to(",");
    const name = upTo(Math.min(to("}"), to(",")));
    if (isPlain) {
      return [(Object.hasOwn(fill, name) ? fill[name] : undefined) ?? missing];
    }
    // The one kind of forms there is, "plural".
    upTo(to(","));
    const n = (Object.hasOwn(numbers, name) ? numbers[name] : undefined) ?? Number.NaN;
    const forms = new Map<string, readonly Thing[]>();
    while (to("{") < to("}")) {
      forms.set(upTo(to("{")), text(n));
    }
    upTo(to("}"));
    return forms.get(`=${String(n)}`) ?? forms.get(rules().select(n)) ?? forms.get("other") ?? [];
  };

  return joined(text());
}
