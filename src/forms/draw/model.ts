/**
 * model.ts — what a person has typed into a form, as plain values beside what
 * is stored: which fields are changed, what goes out, and what stays when
 * somebody else has saved meanwhile. No page in it.
 * @module
 */

import { isFile } from "../../core/realm/realm.js";

export type Value =
  | string
  | number
  | boolean
  | null
  | undefined
  | File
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
export type SecretState = "not_set" | "usable" | "again";

/** A secret's value in a form: its state, and what a person wants of it. */
export interface Secret extends Values {
  readonly state: SecretState;
  /** Takes its place. An empty text is one that is still to be typed. */
  readonly text?: string | undefined;
  readonly clear?: true | undefined;
}

/** Whether a field is shown, given the values around it and where they stand. */
type IsShown<S extends Shape> = (field: S, path: string) => boolean;

interface Change {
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
  typeof value === "object" && value !== null && !Array.isArray(value) && !isFile(value);
export const listOf = (value: Value): readonly Value[] =>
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

/** Whether something stands at `path`, and be it nothing. */
export const has = (values: Values, path: string): boolean => {
  const steps = path.split(".");
  const last = steps.pop() ?? "";
  const around = steps.length === 0 ? values : at(values, steps.join("."));
  return isObject(around) && Object.hasOwn(around, last);
};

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

export const under = (base: string, name: string): string =>
  base === "" ? name : `${base}.${name}`;
export const nth = (path: string, i: number): string => `${path}[${String(i)}]`;

// ---- the things of a list

/** A thing's own mark, from the moment it stands in a list, through every
 *  copy and move. A spread takes it along, and `JSON.stringify` leaves it
 *  out. */
const MARK = Symbol("mark");
export type Thing = Values & { readonly [MARK]?: string };

let marks = 0;
/** The mark of a thing in a list, "" for what is none. */
export const markOf = (thing: Value): string =>
  isObject(thing) ? ((thing as Thing)[MARK] ?? "") : "";

/** A new thing for a list. */
export const fresh = (values: Values = {}): Values => {
  marks += 1;
  return { ...values, [MARK]: `new ${String(marks)}` };
};

/**
 * `values` as a form holds them: a mark on every thing, and at each secret's
 * place what `secrets` says of its path. A thing keeps the mark it has in
 * `like`, what the form has held until now: the one with its id, or without
 * one the one at its place. Two with one id are a `TypeError`.
 */
export function marked(
  fields: readonly Shape[],
  values: Values,
  secrets: Readonly<Record<string, SecretState>> = {},
  like: Value = {},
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
    if (rows === undefined || !Array.isArray(list)) {
      continue;
    }
    const idOf = (thing: Value): Value => (key === undefined ? undefined : at(thing, key));
    const ids = new Set<Value>();
    const were = listOf(at(like, name));
    const nameless = were.filter((one) => isEmpty(idOf(one)));
    out = set(
      out,
      name,
      listOf(list).map((thing, i) => {
        const id = idOf(thing);
        if (ids.has(id)) {
          throw new TypeError(`form: two rows of "${path}" have the key ${JSON.stringify(id)}`);
        }
        const old = isEmpty(id) ? nameless.shift() : were.find((one) => same(idOf(one), id));
        if (!isEmpty(id)) {
          ids.add(id);
        }
        const inside = marked(rows, isObject(thing) ? thing : {}, secrets, old, nth(path, i));
        const mark =
          markOf(old) || markOf(thing) || (isEmpty(id) ? "" : `id ${JSON.stringify(id)}`);
        return mark === "" ? fresh(inside) : { ...inside, [MARK]: mark };
      }),
    );
  }
  return out;
}

/**
 * `sent` with the ids the server has given to the new things in it, which are
 * those of `back` that `sent` does not know. Each is the one that is most like
 * it. Where several are, their order tells, if it counts or only one is left;
 * else they get none, since an id at the wrong thing would carry its changes to
 * another one.
 */
export function named(fields: readonly Shape[], sent: Values, back: Values): Values {
  let out = sent;
  for (const { name, rows, key, ordered } of fields) {
    if (rows === undefined || key === undefined || !has(sent, name)) {
      continue;
    }
    const [went, came] = [listOf(at(sent, name)), listOf(at(back, name))];
    const twins = new Map<Value, Value>(
      went.map((one) => [one, came.find((other) => same(at(other, key), at(one, key)))]),
    );
    const known = new Set(twins.values());
    let news = came.filter((one) => !known.has(one));
    let nameless = went.filter((one) => isEmpty(at(one, key)));
    const seen = rows.filter((row) => row.secret !== true && row.rows === undefined);
    /** In how many fields two say the same. */
    const alike = (one: Value, other: Value): number =>
      seen.filter(({ name, ordered }) => same(at(one, name), at(other, name), ordered)).length;
    for (let most = seen.length; most > 0; most -= 1) {
      for (const one of nameless) {
        const [first, second] = news.filter((other) => alike(one, other) === most);
        // Two that are the same in all are the same to everybody.
        if (first !== undefined && (second === undefined || most === seen.length)) {
          twins.set(one, first);
          news = news.filter((other) => other !== first);
        }
      }
      nameless = nameless.filter((one) => twins.get(one) === undefined);
    }
    if (nameless.length === news.length && (ordered === true || nameless.length === 1)) {
      nameless.forEach((one, i) => twins.set(one, news[i]));
    }
    out = set(
      out,
      name,
      went.map((one) => {
        const other = twins.get(one);
        return isObject(one) && isObject(other)
          ? { ...named(rows, one, other), [key]: at(other, key) }
          : one;
      }),
    );
  }
  return out;
}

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

// ---- what is changed, what goes out

const secretAt = (values: Values, name: string): Secret =>
  (at(values, name) as Secret | undefined) ?? { state: "not_set" };
/** Whether a person wants a secret to be another. */
export const wants = ({ text, clear }: Secret): boolean => text !== undefined || clear === true;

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
    if (field.rows === undefined) {
      return same(was, is, field.ordered) ? [] : [{ path, what: "changed" }];
    }
    if (field.key === undefined) {
      const [olds, news] = [listOf(was), listOf(is)];
      const isSame = (thing: Value, i: number): boolean =>
        changes(
          field.rows as readonly S[],
          olds[i] as Values,
          thing as Values,
          isShown,
          nth(path, i),
        ).length === 0;
      return olds.length === news.length && news.every(isSame) ? [] : [{ path, what: "changed" }];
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
    if (!isShown(field, path)) {
      continue;
    }
    // One that was emptied stands in it too, as nothing.
    values = set(
      values,
      name,
      rows === undefined || !Array.isArray(value)
        ? value
        : listOf(value).map((thing, i) => ({
            ...(key !== undefined && !isEmpty(at(thing, key)) && { [key]: at(thing, key) }),
            ...only(rows as readonly S[], thing as Values, isShown, nth(path, i)),
            [MARK]: markOf(thing),
          })),
    );
  }
  return values;
}

/** `old` with what was sent laid over it, thing by thing: what was not sent
 *  stays, such as a field that was hidden. */
export function laid(fields: readonly Shape[], old: Values, sent: Values): Values {
  let values = old;
  for (const { name, rows, key } of fields) {
    if (!has(sent, name)) {
      continue;
    }
    const value = at(sent, name);
    const olds = byMark(at(old, name));
    values = set(
      values,
      name,
      rows === undefined || !Array.isArray(value)
        ? value
        : listOf(value).map((thing) => {
            const mark = markOf(thing);
            const own = { ...(key !== undefined && { [key]: at(thing, key) }), [MARK]: mark };
            return laid(rows, { ...olds.get(mark), ...own }, thing as Values);
          }),
    );
  }
  return values;
}

/** What is stored with `sent` laid over it, for a server that takes a thing
 *  whole. What was emptied is `null` in it, and no secret stands in it. */
export const whole = (fields: readonly Shape[], old: Values, sent: Values): Values =>
  bare(fields, laid(fields, old, sent));

function bare(fields: readonly Shape[], held: Values): Values {
  let values = held;
  for (const { name, rows, secret } of fields) {
    const value = at(held, name);
    if (secret === true) {
      values = set(values, name, undefined);
    } else if (value === undefined && has(held, name)) {
      values = set(values, name, null);
    } else if (rows !== undefined && Array.isArray(value)) {
      values = set(
        values,
        name,
        listOf(value).map((thing) => bare(rows, thing as Values)),
      );
    }
  }
  return values;
}

/** `kept` once the server has taken it: each secret is what was sent, and a
 *  file has arrived, so it is not sent once more. */
export function taken(fields: readonly Shape[], kept: Values): Values {
  let values = kept;
  for (const { name, rows, secret } of fields) {
    if (!has(kept, name)) {
      continue;
    }
    const value = at(kept, name);
    if (secret === true) {
      const { state, text, clear } = value as Secret;
      const is = clear === true ? "not_set" : text === undefined || text === "" ? state : "usable";
      values = set(values, name, { state: is });
    } else if ([value].flat().some(isFile)) {
      values = set(values, name, undefined);
    } else if (rows !== undefined) {
      values = set(
        values,
        name,
        listOf(value).map((thing) => taken(rows, thing as Values)),
      );
    }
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
    } else if (rows !== undefined && Array.isArray(value)) {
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

interface Merged {
  readonly values: Values;
  /** What stands elsewhere now, by the path of a field both have changed.
   *  `undefined` for a thing that is gone there. */
  readonly elsewhere: ReadonlyMap<string, Value>;
}

/**
 * What a form holds once `theirs` is stored: what a person has not touched
 * since `before` becomes theirs, what they have touched stays `mine`. After a
 * save of the person's own, `before` is what was sent (`laid`).
 */
export function merge(
  fields: readonly Shape[],
  before: Values,
  theirs: Values,
  mine: Values,
  base = "",
): Merged {
  let values = theirs;
  const elsewhere = new Map<string, Value>();
  for (const { name, rows, key, ordered, secret } of fields) {
    const path = under(base, name);
    if (secret === true) {
      const { text, clear } = secretAt(mine, name);
      const went = secretAt(before, name);
      // One that was sent as it stands here is wanted no more.
      if (went.text !== text || went.clear !== clear) {
        values = set(values, name, { ...secretAt(theirs, name), text, clear });
      }
      continue;
    }
    const [there, here] = [at(theirs, name), at(mine, name)];
    const was = at(before, name);
    if (rows === undefined || key === undefined) {
      if (!same(was, here, ordered)) {
        values = set(values, name, here);
        if (!same(there, was, ordered) && !same(there, here, ordered)) {
          elsewhere.set(path, there);
        }
      }
      continue;
    }
    const [olds, others, own] = [byMark(was), byMark(there), byMark(here)];
    if (ordered === true && isMoved(olds, own) && isMoved(olds, others) && isMoved(others, own)) {
      elsewhere.set(path, there);
    }
    const list: Values[] = [];
    for (const mark of placed(olds, others, own, ordered)) {
      const [old, other, mineNow] = [olds.get(mark), others.get(mark), own.get(mark)];
      const place = nth(path, list.length);
      if (other === undefined || mineNow === undefined) {
        const isGone = mineNow !== undefined && old !== undefined;
        list.push(isGone ? alone(rows, key, mineNow) : (mineNow ?? other ?? {}));
        if (isGone) {
          elsewhere.set(place, undefined);
        }
        continue;
      }
      const inside = merge(rows, old ?? {}, other, mineNow, place);
      list.push(inside.values);
      for (const [where, value] of inside.elsewhere) {
        elsewhere.set(where, value);
      }
    }
    values = set(values, name, list);
  }
  return { values, elsewhere };
}

/** A thing that is stored no more: a new one, whose secrets went with it. One
 *  whose key a person sees and types keeps that. */
function alone(rows: readonly Shape[], key: string, thing: Values): Values {
  const nameless = rows.some(({ name }) => name === key) ? thing : set(thing, key, undefined);
  return rows.reduce(
    (values, { name, secret }) =>
      secret === true ? set(values, name, { ...secretAt(values, name), state: "not_set" }) : values,
    nameless,
  );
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
