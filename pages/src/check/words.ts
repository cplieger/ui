/**
 * words.ts — an app's words, found by their key (`pages.library.title`), and
 * which of them its pages use.
 * @module
 */

import type { Type } from "./api.ts";
import { namesIn } from "./sentence.ts";
import { isObject, type Say } from "./shape.ts";
import { SHARED_WORDS } from "./shared-words.ts";

export interface Words {
  readonly has: (key: string) => boolean;
  /** Says when there is no word `key`, or when it has a name to fill in that
   *  is not among `filled`. Answers `key`. */
  readonly need: (key: string, at: string, say: Say, filled?: readonly string[]) => string;
  /** The names in the word `key` that choose between forms for a number. */
  readonly counted: (key: string) => readonly string[];
  /** The key under which each value of a fixed list has its word: `own`, where
   *  one of them has a word there, else the list's. */
  readonly needValues: (type: Type, own: string, at: string, say: Say) => string;
  /** The names that the word `key` has. */
  readonly namesOf: (key: string) => readonly string[];
  /** The last parts of the app's own keys that stand right below `part`, or with
   *  `isDeep` all that stands behind it in a key. */
  readonly under: (part: string, isDeep?: boolean) => readonly string[];
  /** The keys right below the word `key`: its words for one reason each. The
   *  package's are among them unless the app has the word `key` itself. */
  readonly reasonsOf: (key: string) => readonly string[];
  /** Every word that was needed, by its key. */
  readonly used: () => Readonly<Record<string, string>>;
  /** Says which words of the app nobody needed. */
  readonly sayLeftOver: (say: Say) => void;
}

interface Word {
  readonly text: string;
  readonly at: string;
}

/** The words of `file` by their key. A word that has others below it stands
 *  under the empty name: `{ "merge": { "": "Merge", "queue": "Queue" } }`. */
function wordsIn(file: unknown, say: Say): Map<string, Word> {
  const words = new Map<string, Word>();
  const read = (value: unknown, key: string, at: string): void => {
    if (isObject(value)) {
      for (const [name, below] of Object.entries(value)) {
        read(below, [key, name].filter((one) => one !== "").join("."), `${at}/${name}`);
      }
    } else if (typeof value !== "string") {
      say(at, "a word has to be a text");
    } else if (words.has(key)) {
      say(at, `there are two words "${key}"`);
    } else {
      words.set(key, { text: value, at });
    }
  };
  read(file, "", "");
  return words;
}

/** Holds the words in `file`, the content of `words/en.json`. What is wrong
 *  with the file itself is said by `say`. */
export function readWords(file: unknown, say: Say): Words {
  const own = wordsIn(file, say);
  const names = new Map<string, ReadonlyMap<string, boolean>>();
  for (const [key, { text, at }] of own) {
    const found = namesIn(text);
    if (typeof found === "string") {
      say(at, `"${key}": ${found}`);
    } else {
      names.set(key, found);
    }
  }
  const used = new Map<string, string>();
  const needed = new Set<string>();
  const textOf = (key: string): string | undefined => own.get(key)?.text ?? SHARED_WORDS.get(key);

  const need: Words["need"] = (key, at, sayHere, filled = []) => {
    const text = textOf(key);
    if (text === undefined) {
      sayHere(at, `no word "${key}"`);
      return key;
    }
    for (const name of names.get(key)?.keys() ?? []) {
      if (!filled.includes(name)) {
        sayHere(at, `"${key}" has {${name}}, and nothing fills it`);
      }
    }
    needed.add(key);
    used.set(key, text);
    return key;
  };

  const needValues: Words["needValues"] = ({ values = [], list }, ownKey, at, sayHere) => {
    const hasOwn = values.some((value) => own.has(`${ownKey}.${String(value)}`));
    if (!hasOwn && list === undefined) {
      sayHere(at, `the list of "${ownKey}" has no name in the API, so its words have no place`);
      return ownKey;
    }
    const listKey = `values.${list ?? ""}`;
    for (const value of values.map(String)) {
      const [ownWord, listWord] = [`${ownKey}.${value}`, `${listKey}.${value}`];
      const key = need(own.has(ownWord) ? ownWord : listWord, at, sayHere);
      if (hasOwn) {
        used.set(ownWord, textOf(key) ?? "");
      }
    }
    return hasOwn ? ownKey : listKey;
  };

  return {
    has: (key) => textOf(key) !== undefined,
    need,
    counted: (key) =>
      [...(names.get(key) ?? [])].flatMap(([name, isCounted]) => (isCounted ? [name] : [])),
    needValues,
    namesOf: (key) => [...(names.get(key)?.keys() ?? [])],
    under: (part, isDeep = false) =>
      [...own.keys()].flatMap((key) => {
        const last = key.slice(part.length + 1);
        return key.startsWith(`${part}.`) && (isDeep || !last.includes(".")) ? [last] : [];
      }),
    reasonsOf: (key) =>
      [...new Set([...own.keys(), ...(own.has(key) ? [] : SHARED_WORDS.keys())])].filter(
        (one) => one.startsWith(`${key}.`) && /^[^.]+$/u.test(one.slice(key.length + 1)),
      ),
    used: () => Object.fromEntries([...used].sort(([a], [b]) => (a < b ? -1 : 1))),
    sayLeftOver: (sayHere) => {
      for (const [key, { at }] of own) {
        if (!needed.has(key)) {
          sayHere(at, `nobody uses the word "${key}"`);
        }
      }
    },
  };
}
