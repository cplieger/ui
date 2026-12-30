/**
 * values.ts — where a value of a page comes from, whether a condition holds,
 * and what a call takes. No page in it.
 * @module
 */

import type { Arg, From, When } from "../plan.ts";

type Values = Readonly<Record<string, unknown>>;

/** One of several rows an act is for. */
export interface Picked {
  readonly row: unknown;
  /** What a person has changed in it, by the names of the fields. */
  readonly values?: Values;
}

/** What a value can be taken from at a place of a page. */
export interface Here {
  /** The row or the answer that is shown. */
  readonly row?: unknown;
  /** The page's answers by their names, as they are drawn. */
  readonly data?: Values;
  readonly path?: Values;
  readonly values?: Values;
  /** The thing as it was read again before an act, the row's offer for it, and
   *  the act's answer. */
  readonly read?: unknown;
  readonly offer?: unknown;
  readonly answer?: unknown;
  /** The account that was given what is shown. The server refuses an act for
   *  another one. */
  readonly account?: string | undefined;
  /** The chosen rows by the name of their list, and the changed ones. */
  readonly chosen?: Readonly<Record<string, readonly Picked[]>>;
  readonly changed?: readonly Picked[];
}

export const member = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null && Object.hasOwn(value, name)
    ? (value as Values)[name]
    : undefined;

/** What stands at `pointer` in an answer, such as `/item/title`. */
export const at = (value: unknown, pointer: string): unknown =>
  pointer.split("/").slice(1).reduce(member, value);

/** `value` with `is` at `pointer`. */
export function withAt(value: unknown, pointer: string, is: unknown): unknown {
  const [, name, ...rest] = pointer.split("/");
  return name === undefined
    ? is
    : { ...(value as Values), [name]: withAt(member(value, name), ["", ...rest].join("/"), is) };
}

export function valueOf(from: From, here: Here): unknown {
  switch (from.from) {
    case "is":
      return from.value;
    case "field":
      return at(from.of === undefined ? here.row : member(here.data, from.of), from.at);
    case "path":
      return member(here.path, from.name);
    case "value":
      return at(member(here.values, from.name), from.at ?? "");
    case "read":
    case "offer":
    case "answer":
      return at(here[from.from], from.at);
    case "chosen":
      return eachSends(here.chosen?.[from.piece], from.each, here);
    case "changed":
      return eachSends(here.changed, from.each, here);
  }
}

const eachSends = (
  rows: readonly Picked[] = [],
  each: Readonly<Record<string, From>>,
  here: Here,
): readonly Values[] =>
  rows.map(({ row, values }) => ({
    ...Object.fromEntries(
      Object.entries(each).map(([name, from]) => [name, valueOf(from, { ...here, row })]),
    ),
    ...values,
  }));

/** `value` as a text. */
export const plain = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value);

/** Whether nothing stands there. A person cannot tell an empty text or an empty
 *  list from none. */
export const isMissing = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

/** Whether all of `when` holds. */
export const holds = (when: When = [], here: Here): boolean =>
  when.every(({ value: from, is, in: among, has, over }) => {
    const value = valueOf(from, here);
    return (
      (is === undefined || value === is) &&
      (among === undefined || among.some((one) => one === value)) &&
      (has === undefined || isMissing(value) !== has) &&
      (over === undefined || (typeof value === "number" && value > over))
    );
  });

/** What the generated function of a call takes. A value nobody has is left
 *  out. */
export function argsOf(args: readonly Arg[], here: Here): Values {
  // Without a prototype, a name such as "__proto__" is a name like any other.
  const bare = (): Record<string, unknown> => Object.create(null) as Record<string, unknown>;
  const all = bare();
  for (const { to, value: from } of args) {
    const value = valueOf(from, here);
    const [last, ...before] = to.toReversed();
    if (value === undefined || last === undefined) {
      continue;
    }
    let into = all;
    for (const name of before.toReversed()) {
      into = (into[name] ??= bare()) as Record<string, unknown>;
    }
    into[last] = value;
  }
  return all;
}
