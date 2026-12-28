/**
 * model.ts — what a person has typed into a form, as plain values beside what
 * is stored: which fields are changed, what goes out, and what stays when
 * somebody else has saved meanwhile. No page in it.
 * @module
 */

export type Value =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly Value[]
  | { readonly [name: string]: Value };
export type Values = Readonly<Record<string, Value>>;

/** What the model has to know of a field. */
export interface Shape {
  /** Where its value stands, such as `connection.name`. In `rows` it begins
   *  at the thing. */
  readonly name: string;
  /** The fields of each thing in a list. */
  readonly rows?: readonly Shape[];
  /** The member of a thing that tells it apart from the others, such as its
   *  id. A list whose things have none is one value. */
  readonly key?: string;
  /** The order of a list counts. */
  readonly ordered?: boolean;
  /** Its value is a `Secret`. */
  readonly secret?: true;
}

/** What the server says of a secret it holds and never shows. */
export type SecretState = "set" | "not_set" | "unreadable";

/** A secret's value in a form: its state, and what a person wants of it. */
export interface Secret extends Values {
  readonly state: SecretState;
  /** Takes its place. An empty text is one that is still to be typed. */
  readonly text?: string | undefined;
  readonly clear?: true | undefined;
}

/** Whether a field is shown, given the values around it and where they stand. */
export type IsShown<S extends Shape> = (field: S, path: string) => boolean;

export interface Change {
  readonly path: string;
  readonly what: "changed" | "added" | "removed" | "moved";
}

// ---- paths

type Step = string | number;

/** `sites[2].api_key` as `["sites", 2, "api_key"]`. */
const stepsOf = (path: string): readonly Step[] =>
  [...path.matchAll(/\[(\d+)\]|[^.[\]]+/gu)].map(([name, place]) =>
    place === undefined ? name : Number(place),
  );

const isObject = (value: Value): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: Value): readonly Value[] =>
  Array.isArray(value) ? (value as readonly Value[]) : [];

/** The value at `path`, or `undefined` where nothing stands. */
export function at(values: Value, path: string): Value {
  let value: Value = values;
  for (const step of stepsOf(path)) {
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, step)) {
      return undefined;
    }
    value = (value as Readonly<Record<Step, Value>>)[step];
  }
  return value;
}

/** `values` with `value` at `path`. What lies beside the way stays the same
 *  object. */
export function set(values: Values, path: string, value: Value): Values {
  const put = (into: Value, [step, ...rest]: readonly Step[]): Value => {
    if (step === undefined) {
      return value;
    }
    if (typeof step === "number") {
      const list = [...listOf(into)];
      list[step] = put(list[step], rest);
      return list;
    }
    const around = isObject(into) ? into : {};
    return { ...around, [step]: put(around[step], rest) };
  };
  return put(values, stepsOf(path)) as Values;
}

const under = (base: string, name: string): string => (base === "" ? name : `${base}.${name}`);
const nth = (path: string, i: number): string => `${path}[${String(i)}]`;

// ---- the things of a list

/** A thing's own mark, from the moment it stands in a list, through every
 *  copy and move. A spread takes it along, and `JSON.stringify` leaves it
 *  out. */
const MARK = Symbol("mark");
type Thing = Values & { readonly [MARK]?: string };

let marks = 0;
/** The mark of a thing in a list. */
export const markOf = (thing: Value): string =>
  isObject(thing) ? ((thing as Thing)[MARK] ?? "") : "";

/** A new thing for a list. */
export const fresh = (values: Values = {}): Values => {
  marks += 1;
  return { ...values, [MARK]: `new ${String(marks)}` };
};

/** `values` as a form holds them: a mark on every thing, its id where it has
 *  one, and at each secret's place what `secrets` says of its path. */
export function marked(
  fields: readonly Shape[],
  values: Values,
  secrets: Readonly<Record<string, SecretState>> = {},
  base = "",
): Values {
  let out = values;
  for (const { name, rows, key, secret } of fields) {
    const path = under(base, name);
    if (secret === true) {
      out = set(out, name, { state: secrets[path] ?? "not_set" });
      continue;
    }
    const list = at(values, name);
    if (rows !== undefined && Array.isArray(list)) {
      out = set(
        out,
        name,
        listOf(list).map((thing, i) => {
          const inside = marked(rows, isObject(thing) ? thing : {}, secrets, nth(path, i));
          const id = key === undefined ? undefined : inside[key];
          if (isEmpty(id)) {
            return markOf(inside) === "" ? fresh(inside) : inside;
          }
          return { ...inside, [MARK]: `id ${JSON.stringify(id)}` };
        }),
      );
    }
  }
  return out;
}

const byMark = (list: Value): ReadonlyMap<string, Values> =>
  new Map(listOf(list).map((thing) => [markOf(thing), thing as Values]));

// ---- equal

/** Whether `value` is nothing: a person cannot tell an empty text from none. */
export const isEmpty = (value: Value): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

/** Whether two values say the same. The order of a list counts where it is
 *  `ordered` or holds more than texts and numbers. */
export function same(a: Value, b: Value, ordered = false): boolean {
  if (isEmpty(a) || isEmpty(b)) {
    return isEmpty(a) && isEmpty(b);
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const [x, y] = [listOf(a), listOf(b)];
    const plain = !ordered && [...x, ...y].every((one) => typeof one !== "object");
    return (
      x.length === y.length &&
      (plain
        ? x.every((one) => y.includes(one)) && y.every((one) => x.includes(one))
        : x.every((one, i) => same(one, y[i], ordered)))
    );
  }
  if (isObject(a) && isObject(b)) {
    const names = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...names].every((name) => same(a[name], b[name], ordered));
  }
  return a === b;
}

/** Whether the things both lists hold stand in another order. */
const isMoved = (a: ReadonlyMap<string, Values>, b: ReadonlyMap<string, Values>): boolean => {
  const inBoth = [...b.keys()].filter((mark) => a.has(mark));
  return [...a.keys()].filter((mark) => b.has(mark)).some((mark, i) => mark !== inBoth[i]);
};

// ---- where a field stands, whatever its place

/** `path` with the marks of the things it goes through in place of their
 *  numbers. What is said of a field hangs on it, so it goes along when the
 *  thing is moved. */
export function standOf(values: Values, path: string): string {
  let stand = "";
  let here = "";
  for (const step of stepsOf(path)) {
    if (typeof step === "number") {
      here = nth(here, step);
      stand += `<${markOf(at(values, here))}>`;
    } else {
      here = under(here, step);
      stand = under(stand, step);
    }
  }
  return stand;
}

// ---- what is changed, what goes out

const secretAt = (values: Values, name: string): Secret =>
  (at(values, name) as Secret | undefined) ?? { state: "not_set" };
const wants = ({ text, clear }: Secret): boolean => text !== undefined || clear === true;

/** What a person has changed in the fields that are shown. */
export function changes<S extends Shape>(
  fields: readonly S[],
  saved: Values,
  now: Values,
  isShown: IsShown<S> = () => true,
  base = "",
): readonly Change[] {
  return fields.flatMap((field): readonly Change[] => {
    const path = under(base, field.name);
    if (!isShown(field, path)) {
      return [];
    }
    const [was, is] = [at(saved, field.name), at(now, field.name)];
    if (field.secret === true) {
      return wants(secretAt(now, field.name)) ? [{ path, what: "changed" }] : [];
    }
    if (field.rows === undefined || field.key === undefined) {
      return same(was, is, field.ordered) ? [] : [{ path, what: "changed" }];
    }
    const [before, after] = [byMark(was), byMark(is)];
    return [
      ...[...after].flatMap(([mark, thing], i): readonly Change[] => {
        const old = before.get(mark);
        return old === undefined
          ? [{ path: nth(path, i), what: "added" }]
          : changes(field.rows as readonly S[], old, thing, isShown, nth(path, i));
      }),
      ...[...before.keys()]
        .filter((mark) => !after.has(mark))
        .map((): Change => ({ path, what: "removed" })),
      ...(field.ordered === true && isMoved(before, after)
        ? [{ path, what: "moved" } as const]
        : []),
    ];
  });
}

/** What stands in the fields that are shown, as the form holds it. */
export function only<S extends Shape>(
  fields: readonly S[],
  now: Values,
  isShown: IsShown<S>,
  base = "",
): Values {
  let values: Values = {};
  for (const field of fields) {
    const { name, rows, key } = field;
    const path = under(base, name);
    const value = at(now, name);
    if (value === undefined || !isShown(field, path)) {
      continue;
    }
    values = set(
      values,
      name,
      rows === undefined
        ? value
        : listOf(value).map((thing, i) => ({
            ...(key !== undefined && { [key]: at(thing, key) }),
            ...only(rows as readonly S[], thing as Values, isShown, nth(path, i)),
            [MARK]: markOf(thing),
          })),
    );
  }
  return values;
}

export interface Sent {
  readonly values: Values;
  /** The paths of the secrets to be removed. */
  readonly clear: readonly string[];
}

/** `held` as it goes to the server: a secret only when it is to be another. */
export function out(fields: readonly Shape[], held: Values, base = ""): Sent {
  let values = held;
  const clear: string[] = [];
  for (const { name, rows, secret } of fields) {
    const path = under(base, name);
    const value = at(held, name);
    if (value === undefined) {
      continue;
    }
    if (secret === true) {
      const want = value as Secret;
      if (want.clear === true) {
        clear.push(path);
      }
      values = set(values, name, want.clear === true || want.text === "" ? undefined : want.text);
    } else if (rows !== undefined) {
      const things = listOf(value).map((thing, i) => out(rows, thing as Values, nth(path, i)));
      clear.push(...things.flatMap((thing) => thing.clear));
      values = set(
        values,
        name,
        things.map((thing) => thing.values),
      );
    }
  }
  return { values, clear };
}

// ---- somebody else has saved

export interface Merged {
  readonly values: Values;
  /** What stands elsewhere now, by the path of a field both have changed.
   *  `undefined` for a thing that is gone there. */
  readonly elsewhere: ReadonlyMap<string, Value>;
}

/**
 * What a form holds once `theirs` is stored: what a person has not touched
 * since `before` becomes theirs, what they have touched stays `mine`. With
 * `sent`, `theirs` is the answer to the person's own save: what the server
 * has made of it is no news of somebody else, and a secret that was sent is
 * wanted no more.
 */
export function merge(
  fields: readonly Shape[],
  before: Values,
  theirs: Values,
  mine: Values,
  sent?: Values,
  base = "",
): Merged {
  let values = theirs;
  const elsewhere = new Map<string, Value>();
  for (const { name, rows, key, ordered, secret } of fields) {
    const path = under(base, name);
    if (secret === true) {
      const { text, clear } = secretAt(mine, name);
      const went = sent === undefined ? undefined : secretAt(sent, name);
      if (went === undefined || went.text !== text || went.clear !== clear) {
        values = set(values, name, { ...secretAt(theirs, name), text, clear });
      }
      continue;
    }
    const [there, here] = [at(theirs, name), at(mine, name)];
    const went = sent === undefined ? undefined : at(sent, name);
    const was = went ?? at(before, name);
    if (rows === undefined || key === undefined) {
      if (!same(was, here, ordered)) {
        values = set(values, name, here);
        if (went === undefined && !same(there, was, ordered) && !same(there, here, ordered)) {
          elsewhere.set(path, there);
        }
      }
      continue;
    }
    const [olds, others, own] = [byMark(was), byMark(there), byMark(here)];
    const list: Values[] = [];
    for (const mark of placed(olds, others, own, ordered)) {
      const [old, other, mineNow] = [olds.get(mark), others.get(mark), own.get(mark)];
      const place = nth(path, list.length);
      if (other === undefined || mineNow === undefined) {
        list.push(mineNow ?? other ?? {});
        if (mineNow !== undefined && old !== undefined) {
          elsewhere.set(place, undefined);
        }
        continue;
      }
      const inside = merge(
        rows,
        old ?? {},
        other,
        mineNow,
        went === undefined ? undefined : old,
        place,
      );
      list.push(inside.values);
      for (const [where, value] of inside.elsewhere) {
        elsewhere.set(where, value);
      }
    }
    values = set(values, name, list);
  }
  return { values, elsewhere };
}

/** The things that stay in a list and where they stand: mine where a person
 *  has moved some, else theirs with what the person has added after the one
 *  it stood after. */
function* placed(
  olds: ReadonlyMap<string, Values>,
  others: ReadonlyMap<string, Values>,
  own: ReadonlyMap<string, Values>,
  ordered = false,
): Generator<string> {
  const stays = (mark: string): boolean => {
    if (own.has(mark)) {
      // They have removed it: it stays only where the person has changed it.
      return others.has(mark) || !olds.has(mark) || !same(olds.get(mark), own.get(mark), ordered);
    }
    return others.has(mark) && !olds.has(mark);
  };
  const lead = ordered && isMoved(olds, own) ? own : others;
  const follow = lead === own ? others : own;
  const order = [...lead.keys()];
  let last = -1;
  for (const mark of follow.keys()) {
    const here = order.indexOf(mark);
    if (here >= 0) {
      last = here;
    } else {
      last += 1;
      order.splice(last, 0, mark);
    }
  }
  yield* order.filter(stays);
}

/**
 * Takes the ids a server has given to new things: those of `sent` that had
 * none, in the order they were sent, are the ones of `back` that `sent` does
 * not know. Gives `values` with the same ids and marks.
 */
export function named(
  fields: readonly Shape[],
  sent: Values,
  back: Values,
  values: Values,
): Values {
  let known = values;
  for (const { name, rows, key } of fields) {
    if (rows === undefined || key === undefined) {
      continue;
    }
    const [went, came] = [byMark(at(sent, name)), byMark(at(back, name))];
    const news = [...came].filter(([mark]) => !went.has(mark)).map(([, thing]) => thing);
    const nameless = [...went.keys()].filter((mark) => !mark.startsWith("id "));
    if (news.length !== nameless.length) {
      continue;
    }
    const ids = new Map(nameless.map((mark, i) => [mark, news[i]]));
    known = set(
      known,
      name,
      listOf(at(known, name)).map((thing) => {
        const now = ids.get(markOf(thing));
        return now === undefined
          ? thing
          : ({ ...(thing as Values), [key]: now[key], [MARK]: markOf(now) } as Values);
      }),
    );
  }
  return known;
}
