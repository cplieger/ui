/**
 * plan.ts — what the checker hands the browser: an app's pages with everything
 * worked out that hangs on a type. The browser draws from it and needs no API
 * document. A word is named by its key in `words`, a field by its pointer, such
 * as `/item/title`.
 * @module
 */

/** Those of ui's lists. The part that Node.js runs is compiled without ui. */
type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

/** The addresses of what stands in front of an app with accounts. */
export const PLACES = ["/sign-in", "/setup", "/invite", "/register"] as const;

/** The pages that ui draws by itself, by their name, with their addresses. A
 *  password manager is sent to some below `/account`. */
export const OWN = {
  account: ["/account", "/account/:part*"],
  needs: ["/needs"],
  settings: ["/settings/:section?"],
} as const;
export type OwnName = keyof typeof OWN;

/** How something is shown. */
export type Show =
  | "word"
  | "ago"
  | "day"
  | "time"
  | "count"
  | "bytes"
  | "duration"
  | "percent"
  | "plain"
  | "code"
  | "short"
  | "markdown"
  | "picture"
  | "icon"
  | "secret";

/** Where a value comes from. */
export type From =
  /** A field of the row or the answer that is shown, or of the one that `of`
   *  names. */
  | { readonly from: "field"; readonly at: string; readonly of?: string }
  /** A part of the address, or what the page was opened with. */
  | { readonly from: "path"; readonly name: string }
  | {
      readonly from: "is";
      readonly value: string | number | boolean | readonly (string | number | boolean)[];
    }
  /** A value of the page, or one part of it. */
  | { readonly from: "value"; readonly name: string; readonly at?: string }
  /** The thing as it was read again before the act, the row's offer for it,
   *  and the act's answer. */
  | { readonly from: "read" | "offer" | "answer"; readonly at: string }
  /** What each chosen or each changed row sends. */
  | {
      readonly from: "chosen";
      readonly piece: string;
      readonly each: Readonly<Record<string, From>>;
    }
  | { readonly from: "changed"; readonly each: Readonly<Record<string, From>> };

export interface Test {
  readonly value: From;
  readonly is?: string | number | boolean;
  readonly in?: readonly (string | number | boolean)[];
  /** Whether anything stands there. */
  readonly has?: boolean;
  readonly over?: number;
}
/** All of them hold. */
export type When = readonly Test[];

/** A way to another page. */
export interface Go {
  readonly page: string;
  readonly with: Readonly<Record<string, From>>;
  /** The field that holds the search terms whole. */
  readonly terms?: string;
}

/** Something shown. */
export type Shown = {
  readonly when?: When;
  readonly else?: Shown;
  /** The key of its label. */
  readonly label?: string;
  readonly go?: Go;
  /** The field with an address outside. */
  readonly link?: string;
} & (
  | {
      readonly value: From;
      readonly show: Show;
      /** Of a value of a fixed list: where its words stand, by the value, and
       *  the name of the list in `looks`. */
      readonly words?: string;
      readonly looks?: string;
    }
  /** A sentence, or with `by` one for each value of that field: the key of the
   *  value stands behind `words`. */
  | {
      readonly words: string;
      readonly by?: From;
      readonly fill?: Readonly<Record<string, Shown>>;
    }
  /** A list inside the row. `self` where its items are plain texts. */
  | { readonly each: string; readonly of: Shown | "self"; readonly most?: number }
  | { readonly meter: Readonly<Record<string, string>>; readonly total: string }
);

/** A value for a call, with the way to its place in what the generated
 *  function takes: `["al_id"]`, `["body", "release_key"]`, `["ifMatch"]`. */
export interface Arg {
  readonly to: readonly string[];
  readonly value: From;
}
export interface Call {
  readonly call: string;
  readonly args: readonly Arg[];
}

/** A field a question asks for. */
export interface Asked {
  readonly name: string;
  readonly to: readonly string[];
  readonly label: string;
  readonly kind: "text" | "number" | "yes" | "choice";
  readonly needed: boolean;
  /** The call takes a number, and a choice is held as a text. */
  readonly number?: true;
  /** The choices of a fixed list, with the keys of their words. */
  readonly choices?: readonly { readonly value: string; readonly words: string }[];
  /** Choices from another call, by the pointers into each of its items. */
  readonly read?: Call & { readonly value: string; readonly text: string };
  /** Choices from the row's offer. */
  readonly offer?: string;
}

/** Such as a tick that has to be set first. It asks the values beside the
 *  field, as they stand in the form. */
interface Placed {
  readonly when?: When;
}
/** The `call` of choices that are the app's permissions: access's own client reads
 *  them, and the app's has no such function. */
export const PERMISSIONS = "auth.rights";

/** What a person can choose from: a fixed list, with the keys of its words, or
 *  what another call answers, by the pointers into each of its items. */
interface Chosen {
  readonly choices?: readonly { readonly value: string; readonly words: string }[];
  readonly read?: Call & { readonly value: string; readonly text: string };
}
/** A field of a form, drawn as the API's document says its type. */
export type FormField = Placed & {
  /** Its path in what the call takes, such as `limits.memory_bytes`. */
  readonly name: string;
  readonly label: string;
  readonly help?: string;
  readonly needed?: true;
  /** What goes out when nothing stands in it. Without it, it is left out. */
  readonly empty?: "" | false | null | readonly [];
} & (
    | {
        readonly kind: "text";
        readonly lines?: number;
        readonly format?: "url" | "email" | "code";
        readonly most?: number;
      }
    | { readonly kind: "yes" }
    | (Chosen & {
        readonly kind: "choice";
        /** The time zones the browser knows. */
        readonly zones?: true;
      })
    | (Chosen & { readonly kind: "choices" })
    | {
        readonly kind: "number";
        readonly min?: number;
        readonly max?: number;
        readonly unit?: string;
      }
    | {
        readonly kind: "amount";
        readonly of: "bytes" | "ms" | "milli";
        readonly unit: string;
        readonly min?: number;
        readonly max?: number;
      }
    | { readonly kind: "tokens"; readonly ordered?: true; readonly most?: number }
    | { readonly kind: "secret"; readonly long?: true }
    | {
        readonly kind: "rows";
        readonly fields: readonly FormField[];
        readonly key?: string;
        /** A new one is sent with an empty key, since the API wants one. */
        readonly keyed?: true;
        readonly ordered?: true;
        readonly most?: number;
        /** What one of them is called, and the button for another one. */
        readonly one: string;
        readonly add: string;
      }
  );
/** Fields under one heading. */
export type FormGroup = Placed & {
  readonly group: string;
  readonly help?: string;
  readonly folded?: true;
  readonly fields: readonly FormField[];
};
export type FormPart = FormField | FormGroup;

/** A section of the app's settings, with the calls `settings.<name>.get`,
 *  `.save` and, where they are set, `.save.check` and `.test`. */
export interface SectionPlan {
  readonly name: string;
  /** What its calls begin with, where that is not "settings". */
  readonly of?: "signin";
  readonly label: string;
  /** The heading it stands under, with those beside it that have the same. */
  readonly group?: string;
  readonly check?: true;
  /** With "to", it sends something to an address, which is asked for before. */
  readonly test?: true | "to";
  readonly fields: readonly FormPart[];
}

/** What stands in the settings under "Data". */
export interface DataPlan {
  /** The backups of the app, over the calls below `path`. */
  readonly backups?: {
    readonly path: string;
    /** What can be done, each with the right it asks for, where it asks for one. */
    readonly can: Readonly<
      Partial<Record<"see" | "make" | "restore" | "settings", { readonly right?: string }>>
    >;
    /** Their hour, and how many are kept. */
    readonly kept?: SectionPlan;
  };
  /** The API says who has changed which settings, by `settings.changes`. */
  readonly changes?: true;
}

/** What a new app asks of the person who sets it up. */
export interface FirstPlan {
  /** The sections of the settings, in their order. */
  readonly steps: readonly string[];
  /** For a step, the key of why the app cannot do without it. */
  readonly why: Readonly<Record<string, string>>;
  /** The key of what happens now, on the last page. */
  readonly end: string;
  /** The command on the server that prints the code of the setup. */
  readonly command?: string;
  /** The path of the calls that bring a backup back before there is an account,
   *  whether its settings can come back alone, and how a folder is mounted. */
  readonly backups?: { readonly path: string; readonly alone?: true; readonly mount?: string };
}

export interface Act {
  /** The call with its `as`: `pulls.merge.queue`. */
  readonly name: string;
  readonly label: string;
  readonly when?: When;
  /** The call by which a row offers it. Without it the row says nothing. */
  readonly offer?: string;
  readonly first?: true;
  readonly danger?: true;
  /** The act of a single row that one for several stands for. */
  readonly one?: string;
  readonly undo?: string;
  readonly on?: "open" | "leave";
  readonly read?: Call;
  readonly ask?: {
    readonly title: string;
    readonly text?: string;
    readonly press: string;
    readonly fill?: Readonly<Record<string, Shown>>;
    readonly facts: readonly Shown[];
    readonly fields: readonly Asked[];
  };
  readonly then?: {
    readonly words?: string;
    readonly fill?: Readonly<Record<string, Shown>>;
    readonly facts?: readonly Shown[];
    readonly go?: Go;
  };
  readonly does:
    (Call & { readonly file?: true }) | { readonly go: Go } | { readonly copy: string };
}

export interface Row {
  readonly lead?: Shown;
  readonly title: Shown;
  readonly line?: readonly Shown[];
  readonly facts?: readonly Shown[];
  readonly state?: readonly Shown[];
  readonly end?: readonly Shown[];
}
export interface Column {
  readonly label: string;
  /** One column has it: it names the row. */
  readonly title?: Shown;
  readonly value?: Shown;
  readonly line?: readonly Shown[];
  /** What the list is sorted by when its head is pressed. */
  readonly sort?: string;
}

interface Every {
  readonly data: string;
  readonly title?: Shown;
  readonly when?: When;
  readonly tools?: readonly Act[];
  /** The value of the page that it changes. */
  readonly into?: string;
}
export interface HeadPlan extends Every {
  readonly piece: "head";
  readonly back?: Go & { readonly label: string };
  readonly line?: readonly Shown[];
  readonly state?: readonly Shown[];
  readonly acts?: readonly Act[];
}
export interface ListPlan extends Every {
  readonly piece: "list";
  readonly as: readonly ("rows" | "table" | "board" | "tree")[];
  readonly rows: string;
  readonly key: readonly string[];
  readonly row?: Row;
  readonly columns?: readonly Column[];
  readonly by?: {
    readonly at: string;
    /** The values in their order, where they are a fixed list, and where its
     *  words stand. */
    readonly order?: readonly string[];
    readonly words?: string;
    readonly title?: Shown;
    readonly facts?: readonly Shown[];
    readonly state?: readonly Shown[];
    readonly count?: { readonly at: string; readonly words: string };
  };
  readonly parent?: string;
  readonly kinds?: {
    readonly at: string;
    readonly of: Readonly<
      Record<string, { readonly row?: Row; readonly acts?: readonly Act[]; readonly go?: Go }>
    >;
  };
  readonly go?: Go;
  readonly acts?: readonly Act[];
  readonly many?: readonly Act[];
  readonly choose?: "one" | "many";
  readonly edit?: {
    readonly save: Act;
    readonly fields: readonly {
      readonly at: string;
      readonly name: string;
      readonly kind: "yes" | "choice";
      readonly number?: true;
      readonly choices?: Asked["choices"];
      readonly read?: Asked["read"];
      readonly closed?: { readonly when: When; readonly words: string };
    }[];
  };
  readonly mark?: { readonly new?: When; readonly old?: When };
  readonly empty: Shown;
}
/** A search term of a read. */
export interface Term {
  readonly name: string;
  readonly label: string;
  readonly kind: "search" | "choices" | "choice" | "yes" | "order" | "number" | "time";
  readonly choices?: readonly { readonly value: string; readonly words: string }[];
}
export interface FiltersPlan extends Every {
  readonly piece: "filters";
  /** Those of the read's terms that stand here, in their order. */
  readonly terms: readonly string[];
  /** The read whose answer has the numbers, by the pointer to them. */
  readonly counts?: { readonly of: string; readonly at: string };
}
export interface FiguresPlan extends Every {
  readonly piece: "figures";
  readonly items: readonly {
    readonly label: string;
    readonly value: Shown;
    readonly reading?: Shown;
    /** The terms a press sets, as the address holds them. */
    readonly sets?: Readonly<Record<string, string | readonly string[] | boolean>>;
    readonly go?: Go;
  }[];
  readonly above_zero?: true;
}
export interface FactsPlan extends Every {
  readonly piece: "facts";
  readonly items: readonly Shown[];
}
export interface TextPlan extends Every {
  readonly piece: "text";
  readonly text: Shown;
  readonly lines?: number;
  readonly empty?: Shown;
}
export type PiecePlan = HeadPlan | ListPlan | FiltersPlan | FiguresPlan | FactsPlan | TextPlan;

export type Zone =
  | string
  | { readonly zone: "stack" | "tabs" | "grid"; readonly of: readonly Zone[] }
  | {
      readonly zone: "aside";
      readonly side: Zone;
      readonly main: Zone;
      readonly at?: "end";
    };

export interface Read extends Call {
  /** The terms that stand in the page's address. */
  readonly terms: readonly Term[];
  /** Takes the terms of this read. */
  readonly same_as?: string;
  /** The name under which the address holds where the page of rows begins, for
   *  one that a table shows a page at a time. */
  readonly turns?: string;
  readonly on?: "press";
  /** The key of the words that stand there when it takes longer. */
  readonly slow?: string;
}
export interface PagePlan {
  readonly page: string;
  /** Such as `/entry/:al_id`. Without it the page only opens from another. */
  readonly at?: string;
  readonly stands?: {
    readonly in: readonly string[];
    readonly as: "beside" | "window" | "row" | "part";
    readonly with?: Readonly<Record<string, From>>;
  };
  readonly title: Shown;
  readonly data: Readonly<Record<string, Read>>;
  readonly values?: Readonly<Record<string, { readonly start?: From; readonly unsaved?: true }>>;
  readonly pieces: Readonly<Record<string, PiecePlan>>;
  readonly zones: Zone;
  readonly acts?: readonly Act[];
}

/** What the browser has to know of a call. */
export interface CallPlan {
  /** The function of the generated client: `libraryGet`. */
  readonly run: string;
  /** Whether it only reads. */
  readonly reads: boolean;
  /** The server says when its answer has changed. */
  readonly live?: true;
  /** It takes a body also when nothing stands in it. */
  readonly body?: true;
  /** Who may call it, as the API's document says it, and the right it asks. */
  readonly access?: { readonly class: string; readonly right?: string };
}
export interface Look {
  readonly tone?: Tone;
  readonly icon?: string;
}
export interface Plan {
  readonly name: string;
  /** Another program stands at `/`. */
  readonly home?: true;
  /** The path access's calls lie below, such as `/api/auth`, in an app that has
   *  accounts. */
  readonly accounts?: string;
  /** Where the server says which lists have changed: the paths of its
   *  `lists.live` and `lists.now`. */
  readonly lists?: { readonly live: string; readonly now: string };
  /** The version of the app's API. */
  readonly wire: string;
  /** Where the server says what waits for a person: the path of `needs.list`, the
   *  page that shows it, and who may mute there, where somebody may. */
  readonly needs?: {
    readonly path: string;
    /** ui's own, or the one of the app in its place. */
    readonly page: string;
    readonly mute?: { readonly right?: string };
  };
  /** The pages of ui's own that the app has. */
  readonly own: readonly OwnName[];
  /** The app's own sections of the settings, in their order. */
  readonly sections?: readonly SectionPlan[];
  readonly data?: DataPlan;
  readonly first?: FirstPlan;
  /** The app waits until somebody has looked at what it does by itself. */
  readonly confirms?: true;
  /** The forms under "Security": access's own settings of the sign-in, and
   *  storewire's of the way into the app. */
  readonly signin?: readonly SectionPlan[];
  /** The path of the call that says the app's version. */
  readonly version?: string;
  readonly menu: readonly {
    readonly page: string;
    readonly icon: string;
    readonly label: string;
    readonly count?: Call & { readonly at: string };
  }[];
  readonly pages: readonly PagePlan[];
  /** Each call its pages name, by the API's name. */
  readonly calls: Readonly<Record<string, CallPlan>>;
  /** The looks of the values of a fixed list, by the list and the value. */
  readonly looks: Readonly<Record<string, Readonly<Record<string, Look>>>>;
  /** The call by which the server says what is wrong in the app, where it has
   *  one. */
  readonly status?: Call;
  /** By the code of a condition: where it is put right, and whether nobody may
   *  miss it. Its sentence is the word `conditions.<code>`. */
  readonly conditions: Readonly<Record<string, { readonly go?: Go; readonly urgent?: true }>>;
  /** Codes that mean that somebody was faster. */
  readonly again: readonly string[];
  /** The sentence of each code its calls can answer, and every other word the
   *  pages use, by its key. */
  readonly words: Readonly<Record<string, string>>;
}

/** One thing that does not fit. */
export interface Fault {
  /** The file in `web/`, and the place in it: `/pieces/table/row/title`. */
  readonly file: string;
  readonly at: string;
  /** What is wrong, and what would be right. */
  readonly why: string;
  /** A note stops nothing. */
  readonly note?: true;
}
