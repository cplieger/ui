/**
 * steps.ts — how far a form in steps has come: what each step's test has
 * answered, kept with the values it was asked about. It holds as long as they
 * stand there.
 * @module
 */

import { fieldsOf, shapesOf, type Entry } from "./fields.js";
import { only, same, type Value, type Values } from "./model.js";

interface OneStep {
  readonly step: string;
  readonly fields?: readonly Entry[];
}

/** What each step has come to, from the first on. */
export type Answers = readonly { readonly of: Values; readonly is: Value }[];

interface Track {
  /** The place of the step a field or a group stands in; -1 without steps. */
  readonly placeOf: (entry: Entry) => number;
  /** How many steps, from the first on, have an answer that holds. */
  readonly passed: (answers: Answers, now: Values) => number;
  /** `answers` with one for step `i`. Those behind it were given to another
   *  one. */
  readonly take: (answers: Answers, i: number, now: Values, is: Value) => Answers;
  /** The same answers, for what stands there now. */
  readonly renew: (answers: Answers, now: Values) => Answers;
  /** The first `n` answers by the names of their steps. */
  readonly named: (answers: Answers, n: number) => Values;
}

export function trackOf(form: string, steps: readonly OneStep[]): Track {
  const upTo = steps.map((_, i) => steps.slice(0, i + 1).flatMap(({ fields = [] }) => fields));
  const shapes = upTo.map((entries) => shapesOf(fieldsOf(entries)));
  const taken = fieldsOf(upTo.at(-1) ?? []).map(({ name }) => name.split(".")[0]);
  for (const [i, { step }] of steps.entries()) {
    if (taken.includes(step) || steps.findIndex((other) => other.step === step) < i) {
      throw new TypeError(`form: a step of "${form}" and something else have the name "${step}"`);
    }
  }
  /** All an answer hangs on: its own step's values and those before it. */
  const standing = (i: number, now: Values): Values => only(shapes[i] ?? [], now, () => true);
  return {
    placeOf: (entry) => steps.findIndex(({ fields }) => fields?.includes(entry)),
    passed: (answers, now) => {
      const over = answers.findIndex(({ of }, i) => !same(of, standing(i, now), true));
      return over < 0 ? answers.length : over;
    },
    take: (answers, i, now, is) => [...answers.slice(0, i), { of: standing(i, now), is }],
    renew: (answers, now) => answers.map(({ is }, i) => ({ of: standing(i, now), is })),
    named: (answers, n) =>
      Object.fromEntries(answers.slice(0, n).map(({ is }, i) => [steps[i]?.step ?? "", is])),
  };
}
