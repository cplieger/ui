/**
 * plan.ts — which steps the first start has and which of them a person can
 * leave out, from what the server says is stored. Nothing is kept of a step.
 * @module
 * @internal
 */

/** What `settings.sections` answers, as far as it matters here. */
export interface Standing {
  readonly sections: readonly {
    readonly name: string;
    /** Left out while nobody has saved it. */
    readonly saved?: unknown;
    /** A person has to type a secret again, as after a restore. */
    readonly secret_missing?: boolean;
  }[];
  /** What the app cannot do without and does not have: one of each group. */
  readonly missing: readonly (readonly string[])[];
}

/** Whether the app lacks something that `name` would set. */
export const isMissing = (name: string, { missing }: Standing): boolean =>
  missing.some((group) => group.includes(name));

/** The steps to show. Right after the account that is all that is not set yet,
 *  later only what the app cannot do without. */
export function stepsOf(
  names: readonly string[],
  now: Standing,
  isNew: boolean,
): readonly string[] {
  const isSet = (name: string): boolean =>
    now.sections.some(
      (one) => one.name === name && one.saved !== undefined && one.secret_missing !== true,
    );
  return names.filter((name) => isMissing(name, now) || (isNew && !isSet(name)));
}

/** Whether the app can go on without `name`: it lacks nothing there, or a step
 *  of `later` can stand for it. */
export const canSkip = (name: string, later: readonly string[], { missing }: Standing): boolean =>
  missing.every((group) => !group.includes(name) || group.some((one) => later.includes(one)));
