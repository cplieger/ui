/**
 * sentence.ts — reads a sentence of the words: plain text with `{name}`, and
 * for numbers `{n, plural, one {# job} other {# jobs}}`, the part of ICU's
 * MessageFormat they may use.
 * @module
 */

const NAME = /\{(\w+)(\}|,\s*plural\s*,)/uy;
const CASE = /\s*(=\d+|zero|one|two|few|many|other)\s*\{/uy;
const END = /\s*\}/uy;

/** The names that have to be filled in, each with whether it is counted, or
 *  what is wrong with the sentence. */
export function namesIn(sentence: string): ReadonlyMap<string, boolean> | string {
  const names = new Map<string, boolean>();
  let at = 0;
  const next = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(sentence);
    at = found === null ? at : pattern.lastIndex;
    return found;
  };

  /** Reads up to the bracket that ends this text, or to the end of all. */
  const text = (inside: boolean): string | undefined => {
    while (at < sentence.length) {
      if (sentence[at] === "{") {
        const wrong = filled();
        if (wrong !== undefined) {
          return wrong;
        }
      } else if (sentence[at] === "}") {
        at += 1;
        return inside ? undefined : "a bracket is closed that was never opened";
      } else {
        at += 1;
      }
    }
    return inside ? "a bracket is left open" : undefined;
  };
  const filled = (): string | undefined => {
    const [, name = "", then] = next(NAME) ?? [];
    if (then === undefined) {
      const open = !sentence.slice(at).includes("}");
      return open ? "a bracket is left open" : "only {name} and {n, plural, …} can be filled in";
    }
    names.set(name, names.get(name) === true || then !== "}");
    return then === "}" ? undefined : cases();
  };
  const cases = (): string | undefined => {
    const seen = new Set<string>();
    for (let one = next(CASE); one !== null; one = next(CASE)) {
      seen.add(one[1] ?? "");
      const wrong = text(true);
      if (wrong !== undefined) {
        return wrong;
      }
    }
    if (!seen.has("other")) {
      return 'a plural needs "other"';
    }
    return next(END) === null ? "a bracket is left open" : undefined;
  };

  return text(false) ?? names;
}
