/**
 * facts.ts — the sentence of a problem, with the facts that the server gives.
 * @module
 */

import { bytes, date, duration, number, percent } from "@cplieger/ui/format";
import { textOf, type Thing } from "@cplieger/ui/list";

import { at, isMissing, plain } from "./values.ts";
import { say } from "./words.ts";

/** What stands in place of a fact that the server has left out. */
const MISSING = "—";

/** `sentence` with the facts at their names. */
export function sentenceOf(sentence: string, facts: unknown): string {
  const all = Object.entries(typeof facts === "object" && facts !== null ? facts : {});
  return textOf(
    say(
      sentence,
      Object.fromEntries(all.map(([name, value]) => [name, factOf(name, value)])),
      // Only a number chooses the form: "1" can be the name of something.
      Object.fromEntries(all.filter((one): one is [string, number] => typeof one[1] === "number")),
      MISSING,
    ),
  );
}

/** The word `key` for what has these facts: the one for its `reason`, where the
 *  app has one, such as `conditions.key_file_unusable.damaged`. */
export function wordOf(
  words: Readonly<Record<string, string>>,
  key: string,
  facts: unknown,
): string | undefined {
  return words[`${key}.${plain(at(facts, "/reason") ?? "")}`] ?? words[key];
}

/** A fact as a person reads it: its name ends with what it is. */
export function factOf(name: string, value: unknown): Thing {
  if (isMissing(value)) {
    return MISSING;
  }
  if (typeof value === "number") {
    return name.endsWith("_bytes")
      ? bytes(value)
      : name.endsWith("_ms")
        ? duration(value)
        : name.endsWith("_ratio")
          ? percent(value)
          : number(value);
  }
  const moment = name.endsWith("_at") ? Date.parse(plain(value)) : Number.NaN;
  return Number.isNaN(moment) ? plain(value) : date(moment, "near");
}
