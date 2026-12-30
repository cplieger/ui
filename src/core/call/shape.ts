/**
 * shape.ts — reads the answers of a server field by field. What no shape names
 * may change on the server without the page, and a body that does not read as
 * said is no answer.
 * @module
 * @internal
 */

interface Kinds {
  readonly text: string;
  readonly number: number;
  readonly yes: boolean;
  readonly texts: readonly string[];
}
type Kind = keyof Kinds;
/** The fields of an object. With `?` a field may be missing. */
export type Shape = Readonly<Record<string, Kind | `${Kind}?`>>;
export type Of<S extends Shape> = {
  readonly [N in keyof S as S[N] extends Kind ? N : never]: Kinds[S[N] & Kind];
} & {
  readonly [N in keyof S as S[N] extends Kind ? never : N]?: S[N] extends `${infer K extends Kind}?`
    ? Kinds[K]
    : never;
};

const IS: { readonly [K in Kind]: (value: unknown) => value is Kinds[K] } = {
  text: (value) => typeof value === "string",
  number: (value): value is number => Number.isFinite(value),
  yes: (value) => typeof value === "boolean",
  texts: (value): value is string[] =>
    Array.isArray(value) && value.every((one) => typeof one === "string"),
};

/** A member of `from`, `undefined` when it is missing or `null`. */
export function part(from: unknown, name: string): unknown {
  if (typeof from !== "object" || from === null) {
    throw new TypeError("answer: no object");
  }
  return Object.hasOwn(from, name)
    ? ((from as Readonly<Record<string, unknown>>)[name] ?? undefined)
    : undefined;
}

export function read<S extends Shape>(shape: S, from: unknown): Of<S> {
  const out: Record<string, unknown> = {};
  for (const [name, said] of Object.entries(shape)) {
    const value = part(from, name);
    const kind = said.replace("?", "") as Kind;
    if (value === undefined ? kind === said : !IS[kind](value)) {
      throw new TypeError(`answer: ${name} is no ${kind}`);
    }
    if (value !== undefined) {
      out[name] = value;
    }
  }
  return out as Of<S>;
}

/** A member that is always sent, `undefined` when it is `null`. */
export function sent(from: unknown, name: string): unknown {
  const value = part(from, name);
  if (value === undefined && !Object.hasOwn(from as object, name)) {
    throw new TypeError(`answer: no ${name}`);
  }
  return value;
}

/** The things of a list. Go writes an empty one as `null` too. */
export function each<T>(from: unknown, one: (from: unknown) => T): readonly T[] {
  if (from !== undefined && !Array.isArray(from)) {
    throw new TypeError("answer: no list");
  }
  return (from ?? []).filter((value: unknown) => value !== null).map(one);
}

/** A text of a refusal's body, or empty. */
export function textOf(from: unknown, name: string): string {
  try {
    const value = part(from, name);
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

/** The names of a refusal's body, or `undefined`. */
export function namesOf(from: unknown, name: string): readonly string[] | undefined {
  const value = part(from, name);
  return IS.texts(value) ? value : undefined;
}
