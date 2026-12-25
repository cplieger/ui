/**
 * overview.ts: what the file of an item page or an overview may say: parts
 * of a page, each from the answer of one call. As in screens.ts, every name
 * is checked by the compiler against the app's calls and words.
 * @module
 */

import type { Drawn } from "./icons.js";
import { partsView } from "./parts.js";
import type {
  AnyCall,
  Chosen,
  Fact,
  Fill,
  Press,
  Presses,
  Screen,
  Source,
  State,
  Str,
} from "./screens.js";
import type { Sentences } from "./words.js";

// ---- the fields of a row, by what they hold ----

type Of<Row, V> = {
  [F in Str<Row>]-?: NonNullable<Row[F]> extends V ? F : never;
}[Str<Row>];
/** Free text or a moment, never one of a few known words. */
type Texts<Row> = {
  [F in Str<Row>]-?: string extends NonNullable<Row[F]> ? F : never;
}[Str<Row>];
type Numbers<Row> = Of<Row, number>;
type Plain<Row> = Of<Row, string | number | boolean | readonly string[]>;
type Lists<Row> = {
  [F in Str<Row>]-?: NonNullable<Row[F]> extends readonly (infer I)[]
    ? I extends object
      ? F
      : never
    : never;
}[Str<Row>];
type Things<Row> = {
  [F in Str<Row>]-?: NonNullable<Row[F]> extends readonly unknown[]
    ? never
    : NonNullable<Row[F]> extends object
      ? F
      : never;
}[Str<Row>];
type One<Row, F extends Str<Row>> =
  NonNullable<Row[F]> extends readonly (infer I)[] ? I : NonNullable<Row[F]>;

// ---- the parts of a page ----

/** Named values, one on each line. */
interface Facts<W extends Sentences, Row> {
  readonly kind: "facts";
  readonly heading: Str<W>;
  readonly rows: readonly {
    readonly word: Str<W>;
    /** Written as what it is: a time, a number, a known word, yes or no. */
    readonly field: Plain<Row>;
    /** An address of somebody else's, as a link. */
    readonly as?: "link";
  }[];
}
/** A long text as it was written, such as the end of a log. */
interface LongText<W extends Sentences, Row> {
  readonly kind: "text";
  readonly heading: Str<W>;
  readonly field: Texts<Row>;
  readonly none: Str<W>;
  /** Shows its headings, lists, links and code. Pictures stay links. */
  readonly as?: "markdown";
}
/** A video with its captions, and by how much they are moved. The app sends
 *  the captions as they were before anybody moved them, so that what one sees
 *  is what will be saved, also at the very beginning. */
type Captions<C extends Record<Str<C>, AnyCall>, W extends Sentences, Row> = {
  readonly [N in Str<C>]: C[N]["in"] extends { body: infer B }
    ? {
        readonly [S in Numbers<B>]: {
          readonly kind: "captions";
          readonly heading: Str<W>;
          /** Addresses of calls of the app that answer files. */
          readonly video: Texts<Row>;
          readonly captions: Texts<Row>;
          /** The language of the captions, as `fr`. */
          readonly lang: Str<Row>;
          /** By how many seconds they are moved. */
          readonly shift: Numbers<Row>;
          /** Said when there is no video to show. */
          readonly none: Str<W>;
          readonly save: {
            readonly call: N;
            readonly shift: S;
            readonly with: Fill<Row, Omit<C[N]["in"], "body"> & { body: Omit<B, S> }>;
          };
        };
      }[Numbers<B>]
    : never;
}[Str<C>];
/** How much of something is there, for each thing of a list: a name, a bar
 *  and "3 of 12". */
type Meters<W extends Sentences, Row> = {
  readonly [F in Lists<Row>]: {
    readonly kind: "meters";
    readonly heading: Str<W>;
    readonly of: F;
    readonly name: Str<One<Row, F>>;
    readonly have: Numbers<One<Row, F>>;
    readonly all: Numbers<One<Row, F>>;
    /** Said when there is none. */
    readonly none: Str<W>;
  };
}[Lists<Row>];
/** A few numbers, each saying what it counts. */
interface Figures<W extends Sentences, Row> {
  readonly kind: "figures";
  readonly heading: Str<W>;
  readonly figures: readonly {
    readonly word: Str<W>;
    /** What it means, for whoever asks. */
    readonly help: Str<W>;
    readonly field: Numbers<Row>;
    readonly opens?: Opens;
  }[];
}
/** A screen of the app, perhaps with a filter: `{ state: "gaps" }`. */
interface Opens {
  readonly screen: string;
  readonly with?: Readonly<Record<string, string>>;
}
/** Two things side by side, such as what there is and what could be. */
type Pair<W extends Sentences, Row> = {
  readonly [L in Things<Row>]: {
    readonly [R in Things<Row>]: {
      readonly kind: "pair";
      readonly heading: Str<W>;
      readonly left: { readonly field: L; readonly word: Str<W> };
      readonly right: { readonly field: R; readonly word: Str<W> };
      /** What both of them have. */
      readonly rows: readonly {
        readonly word: Str<W>;
        readonly field: Plain<One<Row, L>> & Plain<One<Row, R>>;
      }[];
    };
  }[Things<Row>];
}[Things<Row>];
/** A short list. */
type Rows<C extends Record<Str<C>, AnyCall>, W extends Sentences, Row> = {
  readonly [F in Lists<Row>]: {
    readonly kind: "rows";
    readonly heading: Str<W>;
    readonly of: F;
    /** Said when there is none. */
    readonly none: Str<W>;
    readonly id: Str<One<Row, F>>;
    readonly title: Str<One<Row, F>>;
    readonly facts?: readonly Fact<W, One<Row, F>>[];
    readonly state?: State<One<Row, F>>;
    readonly when?: Texts<One<Row, F>>;
    readonly opens?: { readonly screen: string; readonly id: Str<One<Row, F>> };
    readonly press?: Presses<C, W, One<Row, F>>;
    readonly source?: Source<W, One<Row, F>>;
    /** The whole list, where this is its beginning. */
    readonly all?: Opens;
  };
}[Lists<Row>];

/** A series of a chart: its field and its name. */
interface Series<W extends Sentences, Row> {
  readonly field: Numbers<Row>;
  readonly word: Str<W>;
}
/** One to three: with more colours nobody can tell them apart at a glance. */
type UpToThree<X> = readonly [X] | readonly [X, X] | readonly [X, X, X];
interface Drawing<W extends Sentences> {
  readonly heading: Str<W>;
  /** What it shows and how to read it, in a sentence. */
  readonly about: Str<W>;
  /** What is counted, in its plural forms alone: `{count, plural, one
   *  {search} other {searches}}`. */
  readonly unit: Str<W>;
  /** Said when there is nothing to draw. */
  readonly none: Str<W>;
}
type Charts<W extends Sentences, Row> = {
  readonly [F in Lists<Row>]:
    | (Drawing<W> & {
        /** So many in each day or hour. A day nobody counted is null, not 0. */
        readonly kind: "columns";
        readonly of: F;
        /** The start of the hour, or of the day by the app's own clock: its
         *  date is shown as the app wrote it, wherever the reader is. */
        readonly at: Texts<One<Row, F>>;
        readonly every: "day" | "hour";
        readonly values: UpToThree<Series<W, One<Row, F>>>;
      })
    | (Drawing<W> & {
        /** How something moved. `steps`: it stays until it changes. */
        readonly kind: "line";
        readonly of: F;
        readonly at: Texts<One<Row, F>>;
        readonly steps?: true;
        readonly values: UpToThree<Series<W, One<Row, F>>>;
      })
    | (Drawing<W> & {
        /** The largest first, each with its bar. */
        readonly kind: "bars";
        readonly of: F;
        readonly name: Str<One<Row, F>>;
        readonly value: Series<W, One<Row, F>>;
        readonly opens?: { readonly screen: string; readonly id: Str<One<Row, F>> };
      })
    | (Drawing<W> & {
        /** The parts of a whole. */
        readonly kind: "share";
        readonly of: F;
        readonly name: Str<One<Row, F>>;
        readonly value: Series<W, One<Row, F>>;
      });
}[Lists<Row>];

export type Part<C extends Record<Str<C>, AnyCall>, W extends Sentences, Row> =
  | Facts<W, Row>
  | LongText<W, Row>
  | Figures<W, Row>
  | Pair<W, Row>
  | Captions<C, W, Row>
  | Meters<W, Row>
  | Rows<C, W, Row>
  | Charts<W, Row>;

/** The input of a call, where `":id"` stands for the page's own number. */
type Given<I> = { readonly [K in keyof I]: I[K] | ":id" };
/** Parts from the answer of a call of their own. */
export interface From {
  readonly call: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly parts: readonly object[];
}

/** Binds the makers of item pages and overviews to an app's calls and words. */
export function pagesFor<C extends Record<Str<C>, AnyCall>, W extends Sentences>(): {
  readonly from: <N extends Str<C>>(
    call: N,
    input: Given<C[N]["in"]>,
    ...parts: readonly Part<C, W, C[N]["out"]>[]
  ) => From;
  readonly item: <R extends Str<C>>(s: {
    readonly path: string;
    readonly back: string;
    readonly read: R;
    readonly title: Str<C[R]["out"]>;
    readonly facts?: readonly Fact<W, C[R]["out"]>[];
    readonly state?: State<C[R]["out"]>;
    readonly press?: readonly Press<C, W, C[R]["out"]>[];
    readonly source?: Source<W, C[R]["out"]>;
    /** The form that changes it. */
    readonly edit?: { readonly screen: string; readonly word: Str<W> };
    readonly parts: readonly Part<C, W, C[R]["out"]>[];
    readonly more?: readonly From[];
  }) => Screen;
  readonly overview: (s: {
    readonly path: string;
    readonly icon: Drawn;
    readonly heading: Str<W>;
    readonly parts: readonly [From, ...From[]];
  }) => Screen;
} {
  return {
    from: (call, input, ...parts) => ({ call, input: input, parts }),
    item: (s) => ({ view: "item", draw: partsView, ...s }) as unknown as Screen,
    // The first call says who may see the page.
    overview: (s) =>
      ({ view: "overview", draw: partsView, call: s.parts[0].call, ...s }) as unknown as Screen,
  };
}
export type { Chosen };
