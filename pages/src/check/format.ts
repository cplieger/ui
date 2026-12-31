/**
 * format.ts — what stands in an app's files, as types: a page, and `app.json`.
 * `shapes.ts` holds what was read against them.
 * @module
 */

import type { Look, Show, Zone } from "../plan.ts";
import type { PieceName } from "./pieces.ts";

export type Fixed = string | number | boolean;
export type Many<T> = T | readonly T[];

/** Where a value comes from. A text is a field. */
export type SourceFile =
  | string
  | {
      readonly field?: string;
      readonly of?: string;
      readonly path?: string;
      readonly is?: Fixed;
      readonly value?: string;
      readonly chosen?: string;
      readonly each?: Sources;
      readonly changed?: Sources;
      readonly read?: string;
      readonly offer?: string;
      readonly answer?: string;
    };
export type Sources = Readonly<Record<string, SourceFile>>;

export interface TestFile {
  readonly field: SourceFile;
  readonly is?: Fixed;
  readonly in?: readonly Fixed[];
  readonly has?: boolean;
  readonly over?: number;
}
export type WhenFile = TestFile | { readonly all: readonly TestFile[] };

export interface GoFile {
  readonly page: string;
  readonly with?: Sources;
  readonly terms?: string;
}

/** Something shown. A text is a field. */
export type ShownFile = string | ShownObject;
export interface ShownObject {
  readonly field?: string;
  /** Of a field the answer it is in, of a meter its whole. */
  readonly of?: string;
  readonly path?: string;
  readonly is?: Fixed;
  readonly value?: string;
  readonly read?: string;
  readonly offer?: string;
  readonly answer?: string;
  readonly show?: Exclude<Show, "word">;
  readonly else?: ShownFile;
  readonly when?: WhenFile;
  readonly each?: string;
  readonly most?: number;
  readonly meter?: Readonly<Record<string, string>>;
  readonly go?: GoFile;
  readonly link?: string;
  readonly words?: string;
  readonly with?: Readonly<Record<string, ShownFile>>;
  readonly by?: string;
  readonly label?: string;
}

export interface CallFile {
  readonly call: string;
  readonly with?: Sources;
}

export interface ChoicesFile extends Partial<CallFile> {
  readonly value?: string;
  readonly label?: string;
  readonly offer?: string;
}
export interface AskedFile {
  readonly name: string;
  readonly from?: ChoicesFile;
}
export interface AskFile {
  readonly words: string;
  readonly with?: Readonly<Record<string, ShownFile>>;
  readonly facts?: Many<ShownFile>;
  readonly fields?: Many<string | AskedFile>;
  readonly danger?: boolean;
}
export interface ThenFile {
  readonly words?: string;
  readonly with?: Readonly<Record<string, ShownFile>>;
  readonly facts?: Many<ShownFile>;
  readonly go?: GoFile;
}
export interface ActFile {
  readonly call?: string;
  readonly go?: GoFile;
  readonly copy?: string;
  readonly as?: string;
  readonly with?: Sources;
  readonly read?: CallFile;
  readonly when?: WhenFile;
  readonly ask?: AskFile;
  readonly then?: ThenFile;
  readonly undo?: string;
  readonly first?: boolean;
  readonly one?: string;
  readonly on?: "open" | "leave";
}

export interface RowFile {
  readonly lead?: ShownFile;
  readonly title?: ShownFile;
  readonly line?: Many<ShownFile>;
  readonly facts?: Many<ShownFile>;
  readonly state?: Many<ShownFile>;
  readonly end?: Many<ShownFile>;
}
export interface ColumnObject {
  readonly title?: ShownFile;
  readonly value?: ShownFile;
  readonly line?: Many<ShownFile>;
  readonly label?: string;
}
export type ColumnFile = ShownFile | ColumnObject;
export const isColumn = (column: unknown): column is ColumnObject =>
  typeof column === "object" && column !== null && ("title" in column || "value" in column);
export interface GroupFile {
  readonly field: string;
  readonly title?: ShownFile;
  readonly facts?: Many<ShownFile>;
  readonly state?: Many<ShownFile>;
  readonly count?: { readonly field: string; readonly words: string };
}
export interface KindFile {
  readonly row?: RowFile;
  readonly acts?: readonly ActFile[];
  readonly go?: GoFile;
}
/** The kinds of rows by the value of the field `by`. */
export type KindsFile = { readonly by: string } & Readonly<Record<string, KindFile | string>>;
export interface EditedFile {
  readonly field: string;
  readonly from?: ChoicesFile;
  readonly closed?: { readonly when: WhenFile; readonly words: string };
}
export interface EditFile extends CallFile {
  readonly fields: Many<string | EditedFile>;
  readonly ask?: AskFile;
  readonly then?: ThenFile;
}
export interface FigureFile {
  readonly label?: string;
  readonly value: ShownFile;
  readonly reading?: ShownFile;
  readonly sets?: Readonly<Record<string, string>>;
  readonly go?: GoFile;
}

/** Every option any piece has. Which piece has which stands in `pieces.ts`. */
export interface PieceFile {
  readonly piece: PieceName;
  readonly data: string;
  readonly title?: ShownFile;
  readonly when?: WhenFile;
  readonly tools?: readonly ActFile[];
  /** The value of the page that it changes. */
  readonly into?: string;
  readonly back?: GoFile;
  readonly line?: Many<ShownFile>;
  readonly state?: Many<ShownFile>;
  readonly acts?: readonly ActFile[];
  readonly as?: Many<"rows" | "table" | "board" | "tree">;
  readonly rows?: string;
  readonly key?: Many<string>;
  readonly row?: RowFile;
  readonly columns?: readonly ColumnFile[];
  readonly by?: string | GroupFile;
  readonly parent?: string;
  readonly kinds?: KindsFile;
  readonly go?: GoFile;
  readonly many?: readonly ActFile[];
  readonly choose?: "one" | "many";
  readonly edit?: EditFile;
  readonly mark?: { readonly new?: WhenFile; readonly old?: WhenFile };
  readonly empty?: ShownFile;
  readonly terms?: readonly string[];
  readonly counts?: string;
  readonly items?: readonly (ShownFile | FigureFile)[];
  readonly above_zero?: boolean;
  readonly text?: ShownFile;
  readonly lines?: number;
}

export interface ReadFile extends CallFile {
  readonly address?: readonly string[];
  readonly same_as?: string;
  readonly on?: "press";
  readonly slow?: { readonly words: string };
}
export interface ValueFile {
  readonly start?: SourceFile;
  readonly unsaved?: boolean;
}
export interface PageFile {
  readonly page: string;
  readonly at?: string;
  readonly stands?: {
    readonly in: Many<string>;
    readonly as: "beside" | "window" | "row" | "part";
    readonly with?: Sources;
  };
  readonly title: ShownFile;
  readonly data?: Readonly<Record<string, ReadFile>>;
  readonly values?: Readonly<Record<string, ValueFile>>;
  readonly pieces: Readonly<Record<string, PieceFile>>;
  readonly zones: Zone;
  readonly acts?: readonly ActFile[];
}

/** A field of a form: its name in what the call takes, with what its type
 *  cannot say. */
export interface FormFieldFile {
  readonly name: string;
  readonly when?: WhenFile;
  readonly from?: ChoicesFile;
  /** A box of this many lines. */
  readonly lines?: number;
  readonly as?: "code";
  /** The unit beside an amount, and of a number alone in it. */
  readonly unit?: string;
  /** Of each thing in a list. */
  readonly fields?: readonly (string | FormFieldFile)[];
}
export interface FormGroupFile {
  readonly group: string;
  readonly when?: WhenFile;
  readonly folded?: boolean;
  readonly fields: readonly (string | FormFieldFile)[];
}
export type FormPartFile = string | FormFieldFile | FormGroupFile;
/** A section of the settings. */
export interface SectionFile {
  readonly group?: string;
  /** Every field of the section in its order. Without it, that of the API's
   *  document. */
  readonly fields?: readonly FormPartFile[];
}

/** The first start: the sections it asks for, in their order. */
export interface FirstFile {
  readonly steps: readonly string[];
  readonly command?: string;
  readonly mount?: string;
}

export interface MenuFile {
  readonly page: string;
  readonly icon: string;
  /** Another word than the title of the page. */
  readonly words?: string;
  readonly count?: CallFile & { readonly field: string };
}
/** A program of its own at `/`, in place of a described page. */
export interface HomeFile {
  /** A module of a package that is installed. It exports `start(root, options)`. */
  readonly module: string;
  /** The fonts of its stylesheet that its page asks for ahead, by their names. */
  readonly ahead?: readonly string[];
  /** The one theme it is drawn in. Without it, the device chooses. */
  readonly theme?: "light" | "dark";
  /** The areas of the API whose calls it makes, such as `terminals`: the first
   *  word of a call's name. */
  readonly calls?: readonly string[];
  /** The options of `start`, beside the name of the app. */
  readonly with?: Readonly<Record<string, unknown>>;
}
export interface AppFile {
  /** The number of the format the pages are written in. */
  readonly format: number;
  readonly name: string;
  readonly logo?: string;
  readonly colours?: string;
  readonly home?: string | HomeFile;
  readonly menu: readonly MenuFile[];
  /** By the list and the value. `words` has those of a page's own words, by
   *  their key. */
  readonly looks?: Readonly<Record<string, Readonly<Record<string, Look>>>>;
  /** The app's own sections of the settings, in their order. One that is not
   *  named here comes after them. */
  readonly settings?: Readonly<Record<string, SectionFile>>;
  readonly first_start?: FirstFile;
  /** By the code of a condition that the server names in `status.get`: the way
   *  to where it is put right, and whether it stands above every page. */
  readonly conditions?: Readonly<
    Record<string, { readonly go?: GoFile; readonly urgent?: boolean }>
  >;
  /** By the code: the page that helps, and whether somebody was faster. */
  readonly errors?: Readonly<Record<string, { readonly go?: string; readonly again?: boolean }>>;
}

/** `list(undefined)` is empty. */
export const list = <T>(many: Many<T> | undefined): readonly T[] =>
  many === undefined ? [] : Array.isArray(many) ? (many as readonly T[]) : [many as T];
