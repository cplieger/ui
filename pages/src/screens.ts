/**
 * screens.ts: what a screen file may say, and nothing else: which view,
 * which call, which fields, which buttons, which words. Every name is
 * checked by the compiler against the app's calls and words.
 * @module
 */

import { formView } from "./form.js";
import type { Drawn } from "./icons.js";
import { listView } from "./list.js";
import type { Draw } from "./run.js";
import type { LibraryWords } from "./words.en.js";
import type { FilledBy, Holes, Sentences } from "./words.js";

// ---- the page code the api library writes, as far as it is used here ----

export interface Shape {
  k?: string;
  n?: 1;
  e?: readonly string[];
  i?: Shape;
  f?: Readonly<Record<string, Shape>>;
  r?: string;
}
export interface CallFacts {
  method: string;
  path: string;
  needs: string;
  query?: readonly string[];
  /** The call takes a body. */
  body?: 1;
  /** The kinds of change after which the call's answer is old. */
  shows?: readonly string[];
  out?: Shape;
}
export interface FieldFault {
  path: string;
  code: string;
  min?: number;
  max?: number;
}
export interface Refusal {
  code: string;
  message: string;
  request_id: string;
  fields?: FieldFault[];
  detail?: Record<string, unknown>;
}
export type Answer =
  | { ok: true; value: unknown; tag?: string }
  | { ok: false; code: string; refusal?: Refusal; path?: string };
/** What the stream `changes.watch` says: `ready` first and after every break,
 *  then what to read again. */
export interface Change {
  readonly what: string;
  readonly kind?: string;
  readonly id?: string;
  readonly app?: string;
}
export interface Api {
  readonly CALLS: Readonly<Record<string, CallFacts>>;
  readonly SHAPES: Readonly<Record<string, Shape>>;
  readonly WORDS: Readonly<Record<string, readonly string[]>>;
  readonly CODES: Readonly<Record<string, { readonly status: number }>>;
  readonly FIELD_CODES: Readonly<Record<string, string>>;
  readonly call: (
    name: never,
    input: never,
    options?: { signal?: AbortSignal; tag?: string },
  ) => Promise<unknown>;
  readonly watch: (
    name: never,
    input: never,
    each: (message: never) => void,
    options?: { broken?: () => void; ended?: (why: Answer) => void },
  ) => () => void;
}
export interface AnyCall {
  in: object;
  out: unknown;
}

// ---- small type tools ----

type Item<O> = O extends { items: readonly (infer I)[] } ? I : never;
type ListCalls<C> = {
  [N in keyof C & string]: C[N] extends { out: { items: readonly unknown[] } } ? N : never;
}[keyof C & string];
type Flat<I> = I extends { body: infer B } ? Omit<I, "body"> & B : I;
type Must<I> = { [K in keyof I as undefined extends I[K] ? never : K]: I[K] };
export type Str<T> = keyof T & string;
/** For each input a call must have, the name of a field that holds its type. */
export type Fill<Row, I> = {
  readonly [K in keyof Must<Flat<I>>]: {
    [F in Str<Row>]: Row[F] extends Must<Flat<I>>[K] ? F : never;
  }[Str<Row>];
};
/** The inputs of a call that take one of these words, and those that take
 *  several of them. */
type Takes<I, V> = {
  [K in Str<I>]-?: [V] extends [NonNullable<I[K]>] ? K : never;
}[Str<I>];
type WordsOf<K, T> = T extends keyof K ? (K[T] extends readonly (infer V)[] ? V : never) : never;
type KeysOf<T> = T extends unknown ? keyof T : never;
/** The fields of `Row` whose values are known words. */
export type Chosen<Row> = {
  [F in Str<Row>]: Row[F] extends string ? (string extends Row[F] ? never : F) : never;
}[Str<Row>];

export type Tone = "neutral" | "success" | "warning" | "danger";

/** A button: its words, its call, and where the call's input comes from.
 *  `while` names the states of the entry in which it is not offered. */
export type Press<C extends Record<Str<C>, AnyCall>, W extends Sentences, Row> = {
  readonly [N in Str<C>]: {
    readonly word: Str<W>;
    readonly icon?: Drawn;
    readonly call: N;
    readonly with: Fill<Row, C[N]["in"]>;
    /** Not offered while a field has one of these values. */
    readonly not?: { readonly [F in Chosen<Row> | Yes<Row>]?: readonly Row[F][] };
    /** Asked before, for what one cannot take back: it names what will be
     *  done, and to what exactly. */
    readonly ask?: {
      readonly title: FilledBy<W, Row>;
      readonly lead: FilledBy<W, Row>;
      readonly danger?: true;
    };
  };
}[Str<C>];
/** One press, or several: the first is the button, the rest a menu. */
export type Presses<C extends Record<Str<C>, AnyCall>, W extends Sentences, Row> =
  Press<C, W, Row> | readonly [Press<C, W, Row>, ...Press<C, W, Row>[]];
/** A sentence filled by an entry's fields; or one that a known word of the
 *  entry chooses, such as `Why.checks_failed`, filled by its own values; or
 *  one for each thing in a list of the entry: "English 12 of 12, French 3 of
 *  12". */
export type Fact<W extends Sentences, Row> =
  | FilledBy<W, Row>
  | {
      [F in Str<Row>]: Row[F] extends readonly (infer I)[]
        ? I extends object
          ? { readonly each: F; readonly word: FilledBy<W, I> }
          : never
        : never;
    }[Str<Row>]
  | {
      readonly code: Chosen<Row>;
      readonly values: {
        [F in Str<Row>]: Row[F] extends Readonly<Record<string, unknown>>
          ? string extends keyof Row[F]
            ? F
            : never
          : never;
      }[Str<Row>];
    };
/** The entry's page at the place it comes from. */
export interface Source<W extends Sentences, Row> {
  readonly word: Str<W>;
  readonly field: Text<Row>;
}
/** Fields that hold free text, never one of a few known words. */
type Text<Row> = {
  [F in Str<Row>]-?: string extends NonNullable<Row[F]> ? F : never;
}[Str<Row>];
type Yes<Row> = { [F in Str<Row>]: Row[F] extends boolean ? F : never }[Str<Row>];
/** Something done to many entries with one call: it takes their numbers in a
 *  list and says which of them it refused. */
export type Several<C extends Record<Str<C>, AnyCall>, W extends Sentences, Row> = {
  readonly [N in Str<C>]: C[N] extends {
    in: { body: infer B };
    out: { done: number; refused: readonly unknown[] };
  }
    ? {
        readonly [I in Str<B>]: B[I] extends readonly (infer Id)[]
          ? {
              readonly word: Str<W>;
              readonly icon?: Drawn;
              readonly call: N;
              /** The list in the call, and the entry's field that goes into it. */
              readonly ids: I;
              readonly of: { [F in Str<Row>]: Row[F] extends Id ? F : never }[Str<Row>];
              /** How many the call takes at once. */
              readonly most: number;
              /** `count` is how many are chosen. */
              readonly ask?: {
                readonly title: FilledBy<W, { count: number }>;
                readonly lead: FilledBy<W, { count: number }>;
                readonly danger?: true;
              };
            } & (object extends Omit<B, I>
              ? { readonly and?: Omit<B, I> }
              : { readonly and: Omit<B, I> })
          : never;
      }[Str<B>]
    : never;
}[Str<C>];

/** How far an entry is: a field of known words, and what each looks like.
 *  "waiting" is for an entry on which something is under way. */
export type State<Row> = {
  readonly [F in Chosen<Row>]: {
    readonly field: F;
    readonly looks: Readonly<Record<Row[F] & string, Tone | "waiting">>;
  };
}[Chosen<Row>];

export interface ListOf<
  C extends Record<Str<C>, AnyCall>,
  W extends Sentences,
  N extends ListCalls<C>,
  K,
> {
  readonly path: string;
  readonly icon: Drawn;
  readonly heading: Str<W>;
  readonly call: N;
  readonly search?: Str<C[N]["in"]>;
  readonly search_word?: Str<W>;
  /** Which input takes the sorting, and its known words. */
  readonly sort?: {
    readonly [T in Str<K>]: {
      readonly by: Takes<C[N]["in"], WordsOf<K, T>>;
      readonly values: T;
    };
  }[Str<K>];
  /** Which input, the known words it takes, and its heading. Several can be
   *  ticked, so the input is a list. */
  readonly filters?: readonly {
    readonly [T in Str<K>]: {
      readonly by: Takes<C[N]["in"], WordsOf<K, T>[]>;
      readonly values: T;
      readonly heading: Str<W>;
    };
  }[Str<K>][];
  readonly id: Str<Item<C[N]["out"]>>;
  readonly title: Str<Item<C[N]["out"]>>;
  readonly facts?: readonly Fact<W, Item<C[N]["out"]>>[];
  readonly state?: State<Item<C[N]["out"]>>;
  readonly when?: Str<Item<C[N]["out"]>>;
  /** The screen an entry opens, and the field that holds its `:id`. */
  readonly opens?: { readonly screen: string; readonly id: Str<Item<C[N]["out"]>> };
  readonly press?: Presses<C, W, Item<C[N]["out"]>>;
  /** Ticks at the entries, and what can be done to all that are ticked. */
  readonly many?: readonly Several<C, W, Item<C[N]["out"]>>[];
  readonly source?: Source<W, Item<C[N]["out"]>>;
}

type BodyOf<C extends Record<Str<C>, AnyCall>, S extends Str<C>> = C[S]["in"] extends {
  body: infer B;
}
  ? B
  : never;
export interface FieldOf<
  C extends Record<Str<C>, AnyCall>,
  W extends Sentences,
  R extends Str<C>,
  S extends Str<C>,
> {
  readonly name: Str<BodyOf<C, S>> & Str<C[R]["out"]>;
  readonly word: Str<W>;
  readonly help?: Str<W>;
  readonly long?: true;
  /** For several short texts: a call that lists what there is, suggested
   *  while one types. */
  readonly suggest?: Suggested<C>;
}
type Suggested<C extends Record<Str<C>, AnyCall>> = {
  readonly [N in ListCalls<C>]: {
    readonly call: N;
    readonly value: Text<Item<C[N]["out"]>>;
    /** The input of that call that searches, where there are more than 200. */
    readonly search?: Str<C[N]["in"]>;
    /** Words nobody used yet may be added too. */
    readonly own?: true;
  };
}[ListCalls<C>];
/** Refuses what no field knows: a list that is read as it is written passes
 *  such a slip by itself. */
type NoOther<F, Known> = {
  readonly [I in keyof F]: Readonly<Record<Exclude<KeysOf<F[I]>, Known>, never>>;
};
/** What the save takes and the form does not show. Each must be named, and
 *  goes back as it was read; what was not read must be a field. */
type Unshown<C extends Record<Str<C>, AnyCall>, R extends Str<C>, S extends Str<C>, F> = {
  readonly [
    K in Exclude<Str<BodyOf<C, S>>, F extends readonly { readonly name: infer N }[] ? N : never>
  ]: K extends Str<C[R]["out"]> ? true : "it must be a field";
};
export type Keeps<
  C extends Record<Str<C>, AnyCall>,
  R extends Str<C>,
  S extends Str<C>,
  F,
> = keyof Unshown<C, R, S, F> extends never
  ? { readonly keeps?: never }
  : { readonly keeps: Unshown<C, R, S, F> };

export interface FormOf<
  C extends Record<Str<C>, AnyCall>,
  W extends Sentences,
  R extends Str<C>,
  S extends Str<C>,
  F = readonly FieldOf<C, W, R, S>[],
> {
  readonly path: string;
  /** The screen the way back leads to. */
  readonly back: string;
  readonly read: R;
  readonly save: S;
  readonly title: Str<C[R]["out"]>;
  readonly facts?: readonly Fact<W, C[R]["out"]>[];
  readonly state?: State<C[R]["out"]>;
  readonly fields: F;
  readonly press?: Press<C, W, C[R]["out"]>;
}

/** A screen as the runner reads it, its types spent. */
export type Screen =
  | ({ readonly view: "list" } & ListOf<never, never, never, never> & Loose)
  | ({ readonly view: "form" } & FormOf<never, never, never, never> & Loose)
  | ({ readonly view: "item"; readonly path: string } & Loose)
  | ({
      readonly view: "overview";
      readonly path: string;
      readonly icon: Drawn;
      readonly heading: never;
      readonly call: never;
    } & Loose);
interface Loose {
  /** Draws it: a page carries only the kinds of screens it has. */
  readonly draw: Draw<Screen>;
}

/** The words of the change stream, of the sign-in and of jobs are the library's own. */
type ValueWords<K> = {
  [T in Str<K>]: T extends "ChangeWord" | "SignInNeed" | "JobState" | "HowStarted"
    ? never
    : K[T] extends readonly (infer V extends string)[]
      ? Exclude<`${T}.${V}`, keyof LibraryWords>
      : never;
}[Str<K>];
type OwnCodes<Codes> = Exclude<`code.${Str<Codes>}`, keyof LibraryWords>;
/** Faults no person can cause with a form: when one comes, the page itself
 *  is wrong, and `fault.other` says so. */
type PageFaults =
  | "no_body_taken"
  | "not_array"
  | "not_object"
  | "not_string"
  | "null"
  | "repeated"
  | "text_after_json"
  | "unknown"
  | "is_grave"
  | "is_not_grave"
  | "not_wanted"
  | "stands_alone";
type OwnFaults<F> = Exclude<`fault.${Exclude<Str<F>, PageFaults>}`, keyof LibraryWords>;
/** The words of an app's settings: one for each section, `set.search`, one
 *  for each field, `set.search.sites.url`, and one for the button that adds an
 *  entry to a list, `set.search.sites.add`. */
type SetWords<C> = {
  [N in Str<C>]: N extends `settings.get_${infer S}`
    ? C[N] extends { out: { value: infer V } }
      ? `set.${S}` | SetFields<V, `set.${S}`>
      : never
    : never;
}[Str<C>];
type SetFields<T, P extends string> = {
  [K in Str<T>]-?: K extends "id" ? never : `${P}.${K}` | SetBelow<NonNullable<T[K]>, `${P}.${K}`>;
}[Str<T>];
type SetBelow<V, P extends string> = V extends readonly (infer I)[]
  ? I extends object
    ? `${P}.add` | SetFields<I, P>
    : never
  : V extends { set?: boolean; clear?: boolean }
    ? never
    : V extends object
      ? string extends keyof V
        ? never
        : SetFields<V, P>
      : never;
/** The words an app's calls make necessary: one for each known word of a
 *  field, one for each refusal of its own, and one for each fault of a field
 *  the library has no words for, and those of its settings. */
export type Needed<K, Codes, Faults = object, C = object> = Readonly<
  Record<ValueWords<K> | OwnCodes<Codes> | OwnFaults<Faults> | SetWords<C>, string>
>;

/** The links beside settings: each word that ends in `.get` has an address. */
type Links<W> = Readonly<Record<Extract<Str<W>, `set.${string}.get`>, `https://${string}`>>;
/** The parts of an app's settings somebody can save, by their names. */
type Settable<C> = { [N in Str<C>]: N extends `settings.save_${infer S}` ? S : never }[Str<C>];

/** Binds the makers of screens to an app's calls and words. */
export function screensFor<C extends Record<Str<C>, AnyCall>, K, W extends Sentences>(): {
  list: <N extends ListCalls<C>>(s: ListOf<C, W, N, K>) => Screen;
  form: <R extends Str<C>, S extends Str<C>, const F extends readonly FieldOf<C, W, R, S>[]>(
    s: FormOf<C, W, R, S, F> &
      Keeps<C, R, S, F> & { readonly fields: NoOther<F, keyof FieldOf<C, W, R, S>> },
  ) => Screen;
  /** The parts of the settings a new app begins with, for `start`. */
  first: (...parts: readonly Settable<C>[]) => readonly string[];
  /** The addresses of the links beside settings, for `start`. */
  links: (all: Links<W>) => Readonly<Record<string, string>>;
} {
  return {
    list: (s) => ({ view: "list", draw: listView, ...s }) as unknown as Screen,
    form: (s) => ({ view: "form", draw: formView, ...s }) as unknown as Screen,
    first: (...parts) => parts,
    links: (all) => all,
  };
}
export type { Holes };
