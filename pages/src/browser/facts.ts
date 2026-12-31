/**
 * facts.ts — the sentence of a problem, with the facts that the server gives.
 * @module
 */

import { bytes, date, duration, number } from "@cplieger/ui/format";
import { textOf, type Thing } from "@cplieger/ui/list";

import { isMissing, plain } from "./values.ts";
import { say } from "./words.ts";

/** `sentence` with the facts at their names. */
export function sentenceOf(sentence: string, facts: unknown): string {
  const all = Object.entries(typeof facts === "object" && facts !== null ? facts : {});
  return textOf(
    say(
      sentence,
      Object.fromEntries(all.map(([name, value]) => [name, factOf(name, value)])),
      Object.fromEntries(all.map(([name, value]) => [name, Number(value)])),
    ),
  );
}

/** A fact as a person reads it: its name ends with what it is. */
function factOf(name: string, value: unknown): Thing {
  if (isMissing(value)) {
    return "";
  }
  if (typeof value === "number") {
    return name.endsWith("_bytes")
      ? bytes(value)
      : name.endsWith("_ms")
        ? duration(value)
        : number(value);
  }
  const moment = name.endsWith("_at") ? Date.parse(plain(value)) : Number.NaN;
  return Number.isNaN(moment) ? plain(value) : date(moment, "near");
}
