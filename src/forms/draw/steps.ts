/**
 * steps.ts — how far a form in steps has come: what each step's test has
 * answered, kept with exactly the values it was asked about. It holds as long
 * as they stand there.
 * @module
 */

import { fieldsOf, shapesOf, spotsIn, type Entry } from "./fields.js";
import { only, same, type Value, type Values } from "./model.js";

interface OneStep {
  readonly step: string;
  readonly fields?: readonly Entry[];
}

/** What each step has come to, from the first on. */
export type Answers = readonly { readonly of: Values; readonly is: Value }[];

/** How many steps hold with some values, from the first on, and their answers
 *  by their names. */
interface Reach {
  readonly passed: number;
  readonly beside: Values;
}

interface Track {
  /** The fields of each step and of all before it. */
  readonly upTo: readonly (readonly Entry[])[];
  /** The place of the step a field or a group stands in; -1 without steps. */
  readonly placeOf: (entry: Entry) => number;
  readonly reach: (answers: Answers, values: Values) => Reach;
  /** `answers` with one for step `i`. Those behind it were given to another
   *  one. */
  readonly take: (answers: Answers, i: number, values: Values, is: Value) => Answers;
  /** The same answers, for these values. */
  readonly renew: (answers: Answers, values: Values) => Answers;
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
  /** What the test of step `i` is asked about. */
  const asked = (i: number, values: Values, beside: Values): Values => {
    const paths = new Set(spotsIn(upTo[i] ?? [], values, false, beside).map(({ path }) => path));
    return only(shapes[i] ?? [], values, (_, path) => paths.has(path));
  };
  const reach = (answers: Answers, values: Values): Reach => {
    let beside: Values = {};
    for (const [i, { of, is }] of answers.entries()) {
      if (!same(of, asked(i, values, beside), true)) {
        return { passed: i, beside };
      }
      beside = { ...beside, [steps[i]?.step ?? ""]: is };
    }
    return { passed: answers.length, beside };
  };
  const take = (answers: Answers, i: number, values: Values, is: Value): Answers => {
    const before = answers.slice(0, i);
    return [...before, { of: asked(i, values, reach(before, values).beside), is }];
  };
  return {
    upTo,
    placeOf: (entry) => steps.findIndex(({ fields }) => fields?.includes(entry)),
    reach,
    take,
    renew: (answers, values) =>
      answers.reduce((done: Answers, { is }, i) => take(done, i, values, is), []),
  };
}
