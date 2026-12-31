/**
 * missing.ts — what an app cannot do without and does not have.
 * @module
 */

import { at } from "./values.ts";

/** The groups of sections of which one has to be set, from the answer of
 *  `settings.sections`. One that none of `steps` can set is left out, since the
 *  first start could not end then: the app says by itself what it lacks. */
export const missingOf = (
  answer: unknown,
  steps: readonly string[],
): readonly (readonly string[])[] => {
  const groups = at(answer, "/missing");
  return Array.isArray(groups)
    ? (groups as readonly (readonly string[])[]).filter((group) =>
        group.some((name) => steps.includes(name)),
      )
    : [];
};
