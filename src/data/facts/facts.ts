/**
 * facts.ts — facts about one thing, each a label and what it says, described.
 * @module
 */

import { h, type Kid } from "../../core/draw/draw.js";
import { isShown, shown, type Thing } from "../../core/shown/shown.js";

export interface Fact {
  readonly label: string;
  readonly value: Thing;
}

/** Those of `facts` that say something. `kept` mutes what is old. */
export function factsOf(facts: readonly Fact[], kept = false): Kid {
  const said = facts.filter(({ value }) => isShown(value));
  return (
    said.length > 0 &&
    h(
      "dl",
      { class: "cp-facts", "data-kept": kept },
      said.map(({ label, value }) => [h("dt", null, label), h("dd", null, shown(value, ", "))]),
    )
  );
}
