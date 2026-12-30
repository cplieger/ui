/**
 * shape.ts — holds a value read from JSON against the shape it has to have,
 * and names each key that nobody knows, each that is missing and each value of
 * the wrong kind.
 * @module
 */

/** Names one thing that does not fit, by the place in its file. */
export type Say = (at: string, why: string, note?: true) => void;

/** The file of a page, as a fault names it. */
export const fileOf = (page: string): string => `pages/${page}.json`;

/** Whether `value` has the right kind, down to its last part. A key nobody
 *  knows is named and does not count: the rest can be read all the same. */
export type Shape = (value: unknown, at: string, say: Say) => boolean;

const kind =
  (right: (value: unknown) => boolean, name: string): Shape =>
  (value, at, say) => {
    const fits = right(value);
    if (!fits) {
      say(at, `has to be ${name}`);
    }
    return fits;
  };

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const text = kind((value) => typeof value === "string", "a text");
export const number = kind((value) => typeof value === "number", "a number");
export const yes = kind((value) => typeof value === "boolean", "true or false");
export const fixed = kind(
  (value) => ["string", "number", "boolean"].includes(typeof value),
  "a text, a number, true or false",
);

/** One of a few names. `none` begins the sentence for another one, which is
 *  named and does not count, as an unknown key. */
export const oneOf =
  (names: readonly string[], none: string): Shape =>
  (value, at, say) => {
    if (typeof value !== "string") {
      return text(value, at, say);
    }
    if (!names.includes(value)) {
      say(at, `${none} "${value}"; there is ${names.join(", ")}`);
    }
    return true;
  };

/** `every`, without stopping at the first that fails, so each is named. */
const all = <T>(items: readonly T[], fits: (item: T, i: number) => boolean): boolean =>
  items.map(fits).every(Boolean);

export const listOf =
  (item: Shape): Shape =>
  (value, at, say) => {
    if (!Array.isArray(value)) {
      say(at, "has to be a list");
      return false;
    }
    return all(value as unknown[], (one, i) => item(one, `${at}/${String(i)}`, say));
  };

export const oneOrMore =
  (item: Shape): Shape =>
  (value, at, say) =>
    (Array.isArray(value) ? listOf(item) : item)(value, at, say);

export const mapOf =
  (item: Shape): Shape =>
  (value, at, say) => {
    if (!isObject(value)) {
      say(at, "has to be an object");
      return false;
    }
    return all(Object.entries(value), ([key, one]) => item(one, `${at}/${key}`, say));
  };

/** An object with these keys, called `what` in a sentence. `T` keeps the keys
 *  the same as those of its type. */
export const object =
  <T>(
    what: string,
    keys: Readonly<Record<keyof T & string, Shape>>,
    needed: readonly (keyof T & string)[] = [],
  ): Shape =>
  (value, at, say) => {
    if (!isObject(value)) {
      say(at, `has to be ${what}`);
      return false;
    }
    for (const key of needed) {
      if (value[key] === undefined) {
        say(at, `${what} needs "${key}"`);
      }
    }
    const right = all(Object.entries(value), ([key, one]) => {
      if (!Object.hasOwn(keys, key)) {
        say(`${at}/${key}`, `${what} has no "${key}"; it has ${Object.keys(keys).join(", ")}`);
        return true;
      }
      return keys[key as keyof typeof keys](one, `${at}/${key}`, say);
    });
    return right && needed.every((key) => value[key] !== undefined);
  };

/** A text in place of the object it is short for. */
export const orText =
  (shape: Shape): Shape =>
  (value, at, say) =>
    typeof value === "string" || shape(value, at, say);

/** For a shape that holds itself. */
export const later =
  (shape: () => Shape): Shape =>
  (value, at, say) =>
    shape()(value, at, say);
