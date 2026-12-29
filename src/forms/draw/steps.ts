/**
 * steps.ts — how far a form in steps has come: what each step's test has
 * answered, kept with exactly the values it was asked about. It holds as long
 * as they stand there.
 * @module
 */

import { fieldsOf, shapesOf, spotsIn, type Entry, type Spot } from "./fields.js";
import { only, same, type Value, type Values } from "./model.js";

interface OneStep {
  readonly step: string;
  readonly fields?: readonly Entry[];
}

/** What each step has come to, from the first on. */
export type Answers = readonly { readonly of: Values; readonly is: Value }[];

/** How far some values have come. */
interface Reach {
  /** How many steps hold, from the first on. */
  readonly passed: number;
  /** Their answers, by their names. */
  readonly beside: Values;
  /** The fields that are shown in them and in the one after them. Each sees
   *  its own step and those before it, so a later one cannot take back what a
   *  test was asked about. */
  readonly spots: readonly Spot[];
}

interface Track {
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
  const shapes = shapesOf(fieldsOf(upTo.at(-1) ?? []));
  const taken = shapes.map(({ name }) => name.split(".")[0]);
  for (const [i, { step }] of steps.entries()) {
    if (taken.includes(step) || steps.findIndex((other) => other.step === step) < i) {
      throw new TypeError(`form: a step of "${form}" and something else have the name "${step}"`);
    }
  }
  const placeOf = (entry: Entry): number =>
    steps.findIndex(({ fields }) => fields?.includes(entry));
  /** What a test of the last of `spots`' steps is asked about. */
  const asked = (values: Values, spots: readonly Spot[]): Values => {
    const paths = new Set(spots.map(({ path }) => path));
    return only(shapes, values, (_, path) => paths.has(path));
  };
  const reach = (answers: Answers, values: Values): Reach => {
    let beside: Values = {};
    let spots: readonly Spot[] = [];
    for (let i = 0; ; i += 1) {
      const here = spotsIn(upTo[i] ?? [], values, false, beside);
      spots = [...spots, ...here.filter(({ entry }) => placeOf(entry) === i)];
      const answer = answers[i];
      if (answer === undefined || !same(answer.of, asked(values, spots), true)) {
        return { passed: i, beside, spots };
      }
      beside = { ...beside, [steps[i]?.step ?? ""]: answer.is };
    }
  };
  const take = (answers: Answers, i: number, values: Values, is: Value): Answers => {
    const before = answers.slice(0, i);
    return [...before, { of: asked(values, reach(before, values).spots), is }];
  };
  return {
    placeOf,
    reach,
    take,
    renew: (answers, values) =>
      answers.reduce((done: Answers, { is }, i) => take(done, i, values, is), []),
  };
}
