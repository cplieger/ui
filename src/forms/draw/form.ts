/**
 * form.ts — one form, drawn from its fields: what a person types stays theirs
 * whatever comes from the server meanwhile, each error stands at its field,
 * and nothing is lost by leaving.
 * @module
 */

import { withAsyncFeedback } from "@cplieger/reactive/dom";
import { factsOf, type Fact } from "../../data/facts/facts.js";
import { enhanceReorder } from "../../data/reorder/reorder.js";
import { announce } from "../../feedback/announce/announce.js";
import { draw, h, release, type Kid } from "../../core/draw/draw.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { isShown as isSaid, shown as said, textOf, type Thing } from "../../core/shown/shown.js";
import { installTipsFor } from "../../overlays/tooltip/tooltip.js";
import { uid } from "../../core/tree/tree.js";
import { guardLeaving } from "../form/leaving.js";
import { reads, type Known } from "./choices.js";
import {
  fieldsOf,
  isGroup,
  isOrdered,
  labelAt,
  shapesOf,
  spotsIn,
  verify,
  type Choice,
  type Entry,
  type Field,
  type FieldOf,
  type Group,
  type Kind,
  type Spot,
} from "./fields.js";
import {
  drawControl,
  isRead,
  isSet,
  sayValue,
  wrongWith,
  type ClosedValue,
  type OwnControl,
} from "./kinds.js";
import {
  at,
  changes,
  fresh,
  has,
  isEmpty,
  laid,
  listOf,
  marked,
  markOf,
  merge,
  named,
  only,
  out,
  same,
  set,
  standOf,
  taken,
  wants,
  type Secret,
  type SecretState,
  type Sent,
  type Value,
  type Values,
  whole,
} from "./model.js";
import { trackOf, type Answers } from "./steps.js";
import { wordsOf, type FormWords } from "./words.js";

/** Why something is not taken: a field's, by the name the API gives it, such
 *  as `sites[2].address`, or the whole form's. */
export interface FieldRefusal {
  readonly field?: string;
  readonly text: string;
  /** The step whose test has to be done again, such as one that gave a ticket
   *  which is over by now. */
  readonly step?: string;
}

/** What a check found while one types. */
export interface Findings {
  readonly fields?: Readonly<
    Record<
      string,
      {
        /** What is wrong. It stops the save. */
        readonly text?: string;
        /** Choices that cannot be taken now. */
        readonly closed?: readonly ClosedValue[];
      }
    >
  >;
  /** What one should know before saving. A save stops once for one that the
   *  page has not said yet. */
  readonly warnings?: readonly FieldRefusal[];
}

/** What goes to the server, with the version of the data it was made from. */
export interface Saving extends Sent {
  readonly version: string | undefined;
  /** All that is stored in that version, also what no field shows, with
   *  `values` laid over it. For a server that takes a thing whole: what was
   *  emptied is `null` in it, and no secret stands in it. */
  readonly whole: Values;
  /** What the tests of the steps have answered, by the names of the steps. */
  readonly answers: Values;
}

export type SaveAnswer =
  /** What is stored now. */
  | { readonly saved: FormShown }
  | { readonly refused: readonly FieldRefusal[] }
  /** What is stored now, since somebody else was faster and nothing was saved.
   *  `unsure` where that is not known, as after a lost answer, and `half` where
   *  it can be stored while the app does not go by it yet: it is sent again. */
  | { readonly newer: FormShown; readonly unsure?: true; readonly half?: true };

/** What came of a test. */
export type Tested<A = unknown> =
  | {
      readonly answer: A;
      /** What it tried out did not work, and the answer says what helps. */
      readonly failed?: true;
    }
  | { readonly refused: readonly FieldRefusal[] };
/** Tries out what stands in the form and changes nothing. `signal` ends when
 *  one of the values is another. Nothing comes of one that the person has called
 *  off. */
type Test<A = unknown> = (asked: Saving, signal: AbortSignal) => Promise<Tested<A> | undefined>;

/** A part of a form that has to hold before the next one opens. */
export interface Step {
  /** Its name. What its test has answered stands under it, in what `when`,
   *  `closed` and `read` of the fields behind it are given, and in `answers`. */
  readonly step: string;
  readonly title: string;
  /** Explains it, behind the small "i" beside its title. */
  readonly help?: string;
  /** What the steps before it have found, above its fields. */
  readonly facts?: (answers: Values) => readonly Fact[];
  readonly fields?: readonly Entry[];
  /** What its fields begin with, once the step before it is done. What a
   *  person has typed there stays. */
  readonly start?: (answers: Values) => Values;
  /** Has to answer before the next step opens. The last step has none: it is
   *  saved. */
  readonly test?: Test;
  /** What it has come to, in one line. Default: its values, never a secret. */
  readonly line?: (answers: Values) => Thing;
}
const isStep = (part: Entry | Step): part is Step => !("kind" in part || "group" in part);

export interface FormOptions {
  /** The form's name, as a screen reader says it. */
  readonly name: string;
  /** In steps, one is open at a time, once those before it hold. */
  readonly fields: readonly Entry[] | readonly Step[];
  /** Saves. With no answer, what was sent counts as what is stored. `again` is
   *  to be called when it is sent once more, so the form can say so. */
  readonly save: (
    saving: Saving,
    signal: AbortSignal,
    again: () => void,
  ) => Promise<SaveAnswer | undefined>;
  /** Asks the server what is wrong or closed, and saves nothing. */
  readonly check?: (asked: Saving, signal: AbortSignal) => Promise<Findings>;
  /** A tick and a choice are saved as soon as they are made. If the server
   *  refuses one, it goes back and says why. */
  readonly each?: boolean;
  /** A button "Test" under the fields, with what it answered. A form in steps
   *  has a test in each. */
  readonly test?: Test<Thing>;
  /** Whether there is anything to test, such as a server that is switched on.
   *  The button is not there while it says no. */
  readonly testable?: (now: Values) => boolean;
  /** Why nothing in it can be changed, such as a right that a person lacks. It
   *  stands above the fields, and nothing is checked, tested or saved. */
  readonly closed?: string;
  /** The button that always stands under the form, such as "Create". Without
   *  it a bar with "Save" and "Discard" comes with the first change, and the
   *  last step has "Save". */
  readonly submit?: string;
  /** What that button does cannot be taken back, so it is drawn in red. */
  readonly danger?: boolean;
  /** Told once a press of that button has saved, whoever's answer said so. The
   *  form is busy until it has settled, and it must not reject. */
  readonly onSaved?: () => Promise<void>;
  /** Whether `to` keeps the form on the page, so a link there asks nothing. */
  readonly within?: (to: URL) => boolean;
  /** Told how many changes wait, each time that is another number. */
  readonly onChange?: (waiting: number) => void;
  readonly words?: FormWords;
  readonly signal?: AbortSignal;
}

export interface FormShown {
  /** Names the thing, such as its id. Another name begins the form anew; the
   *  same name is news about what one is changing. */
  readonly of?: string | undefined;
  /** What is stored, or what a new thing begins with. */
  readonly data: Values;
  /** For each path of a secret what the server says of it. */
  readonly secrets?: Readonly<Record<string, SecretState>> | undefined;
  readonly version?: string | undefined;
  /** What is stored and not allowed any more. */
  readonly wrong?: readonly FieldRefusal[] | undefined;
}

export interface Form {
  show(shown: FormShown): void;
  /** Fills in these values, or what is made of those that stand there now, as
   *  if a person had. */
  fill(values: Values | ((now: Values) => Values)): void;
  /** Goes to a field by its name and lights it up for a moment. False where
   *  it is not shown, as before the first `show`. */
  point(name: string): boolean;
  /** Asks before what was typed is lost. True to go on. */
  leave(): Promise<boolean>;
}

/** How long after the last change the server is asked, in ms. */
const CHECK_AFTER = 400;
/** How long a save waits for the word of the server, in ms. */
const CHECK_WITHIN = 5000;
const OPEN: readonly never[] = [];
/** What can be saved by itself: one press makes it whole. */
const AT_ONCE: ReadonlySet<Kind> = new Set<Kind>(["yes", "choice", "choices", "shape"]);
/** How often one save is sent, laid over what others stored meanwhile. */
const TRIES = 3;

/** A refusal of a save, with the stand of its field, whatever its row's place
 *  is by now. */
interface Refused extends FieldRefusal {
  readonly stand?: string | undefined;
}

/** The fields as they stand with some values. */
interface Spots {
  readonly list: readonly Spot[];
  readonly byStand: ReadonlyMap<string, Spot>;
  readonly paths: ReadonlySet<string>;
  /** Those of each row, by its stand; "" for the form's own. */
  readonly byBase: ReadonlyMap<string, readonly Spot[]>;
}
const spotsOf = (list: readonly Spot[]): Spots => ({
  list,
  byStand: new Map(list.map((spot) => [spot.stand, spot])),
  paths: new Set(list.map(({ path }) => path)),
  byBase: Map.groupBy(list, ({ base }) => base),
});

interface Wrong {
  readonly text: string;
  /** Found by the form itself, so it goes as soon as the value is right. */
  readonly own?: true;
}

const forms = instances();

/**
 * Draws a form into `host`, which shows what it held until the first `show`.
 * A second call on the same host takes the place of the first.
 */
export function form(host: HTMLElement, options: FormOptions): Form {
  const signal = forms.replace(host, options.signal) ?? options.signal;
  const parts: readonly (Entry | Step)[] = options.fields;
  const steps = parts.filter(isStep);
  const entries = parts.flatMap((part) => (isStep(part) ? (part.fields ?? []) : [part]));
  const words = wordsOf(options.words);
  const track = trackOf(options.name, steps);
  verify(
    options.name,
    entries,
    true,
    steps.map(({ step }) => step),
  );
  if (steps.length > 0 && (options.each ?? options.test ?? steps.at(-1)?.test) !== undefined) {
    throw new TypeError(
      `form: "${options.name}" is saved once, at its last step, and each step before that has a test of its own`,
    );
  }
  const shapes = shapesOf(fieldsOf(entries));
  const base = uid("form");
  const ids = new Map<string, string>();
  const idOf = ({ stand }: Spot): string => {
    const id = ids.get(stand) ?? `${base}-${stand.replaceAll(/\W/gu, "_")}-${String(ids.size)}`;
    ids.set(stand, id);
    return id;
  };
  const over = signal ?? new AbortController().signal;
  installTipsFor(host, { signal: over });

  let before: Values | undefined;
  let now: Values = {};
  let of: string | undefined;
  let version: string | undefined;
  // What is said of a field hangs on its stand, so it goes along with its row.
  /** What was typed, where its value would be written otherwise. */
  const typed = new Map<string, string>();
  const wrong = new Map<string, Wrong>();
  /** What is wrong with no field that is shown. */
  let general: readonly string[] = [];
  const elsewhere = new Map<string, string>();
  const left = new Set<string>();
  /** A save was tried: what is missing is said from now on. */
  let tried = false;
  /** What the last check found, its fields by their stands. */
  let findings: Findings = {};
  let unchecked = false;
  /** The turn in which a save stopped for a warning that was new. */
  let stoppedAt: number | undefined;
  /** Rises with each change of the values. An answer is for one of them. */
  let turn = 0;
  let checkedTurn = -1;
  let asked: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = false;
  /** The save on its way had no answer and is sent again. */
  let resending = false;
  /** Fields that are saved by themselves, while they are. */
  const alone = new Map<string, number>();
  /** Rises when another thing is shown. What was begun for the last one is
   *  none of this one's. */
  let era = 0;
  /** Rises when somebody else has stored something. */
  let others = 0;
  /** Groups that were opened for an error. They stay open. */
  const opened = new Set<string>();
  /** What `show` brought while a save was on its way. */
  let news: FormShown | undefined;
  /** What the steps have come to. */
  let answers: Answers = [];
  /** The step before that a person has gone back to. */
  let reopened: number | undefined;
  /** What the steps have filled in by themselves. */
  let started: Values = {};
  /** A test that is on its way, and what the form's own has answered, each
   *  with the values it was asked about. */
  let trying: { readonly of: Values; readonly ends: AbortController } | undefined;
  let outcome: { readonly of: Values; readonly says: Thing } | undefined;
  const owners = new Map<string, OwnControl>();

  // The values are never changed in place, so what was found for them holds.
  const kept = <T>(find: (now: Values, before: Values | undefined) => T): (() => T) => {
    let found: { now: Values; before: Values | undefined; answers: Answers; is: T } | undefined;
    return () => {
      if (found?.now !== now || found.before !== before || found.answers !== answers) {
        found = { now, before, answers, is: find(now, before) };
      }
      return found.is;
    };
  };
  const reachNow = kept((now) => track.reach(answers, now));
  const passed = (): number => reachNow().passed;
  /** The fields that `values` show. Nobody asks for those of a step that is
   *  still to come, whose `when` waits for an answer. */
  const spotsWith = (values: Values, all = false): readonly Spot[] =>
    !all && steps.length > 0
      ? track.reach(answers, values).spots
      : spotsIn(entries, values, all, reachNow().beside);
  const openStep = (): number => Math.min(reopened ?? Infinity, passed());
  /** Whether it stands in the open step or one before it. */
  const isReached = ({ entry }: Spot): boolean => track.placeOf(entry) <= openStep();
  const isDrawn = ({ entry }: Spot): boolean =>
    steps.length === 0 || track.placeOf(entry) === openStep();
  const shownNow = kept((now) => spotsOf(spotsWith(now)));
  /** Every field that has a place, shown or not. */
  const allNow = kept((now): Spots => {
    const all = spotsOf(spotsWith(now, true));
    // Of two shapes' fields with one name, the one that is shown is meant.
    return { ...all, byStand: new Map([...all.byStand, ...shownNow().byStand]) };
  });
  /** The same of what is stored. */
  const allBefore = kept((_, before) => spotsOf(spotsWith(before ?? {}, true)));
  const shownOf = (values: Values): Values => {
    const { paths } = values === now ? shownNow() : spotsOf(spotsWith(values));
    return only(shapes, values, (_, path) => paths.has(path));
  };
  const valueAt = (stand: string, spots = allNow(), values = now): Value => {
    const path = spots.byStand.get(stand)?.path;
    return path === undefined ? undefined : at(values, path);
  };
  /** How many changes wait for a save. */
  const changed = (): number => {
    if (before === undefined) {
      return 0;
    }
    // What was typed behind the open step waits too.
    const behind = allNow().list.filter(({ entry }) => track.placeOf(entry) > passed());
    const paths = new Set([...shownNow().list, ...behind].map(({ path }) => path));
    return changes(shapes, before, now, (_, path) => paths.has(path) && !alone.has(path)).length;
  };
  const storedAt = (stand: string): Value => valueAt(stand, allBefore(), before ?? {});
  /** Whether a person has changed it. In a new row that is what is filled in. */
  const isChanged = ({ field, path, stand }: Spot): boolean => {
    const value = at(now, path);
    return field.kind === "secret"
      ? wants((value as Secret | undefined) ?? NONE)
      : before !== undefined && !same(storedAt(stand), value, isOrdered(field));
  };
  const isChangedAt = (stand: string): boolean => {
    const spot = allNow().byStand.get(stand);
    return spot !== undefined && isChanged(spot);
  };
  /** The secrets that are to be others. */
  const wanted = (values: Values, { list }: Spots): readonly Spot[] =>
    list.filter(
      ({ field, path }) =>
        field.kind === "secret" && wants((at(values, path) as Secret | undefined) ?? NONE),
    );

  // ---- what the form says of a field

  const wrongOf = (spot: Spot): string | undefined => {
    const { stand } = spot;
    const found = wrong.get(stand)?.text;
    if (found !== undefined) {
      return found;
    }
    // A check speaks of what a person has come to, and not of an empty form.
    return tried || left.has(stand) || isChanged(spot) ? findings.fields?.[stand]?.text : undefined;
  };
  const judge = ({ field, path, stand }: Spot): void => {
    const text = owners.get(stand)?.wrong?.() ?? wrongWith(field, at(now, path), words);
    if (text !== undefined) {
      wrong.set(stand, { text, own: true });
    } else if (wrong.get(stand)?.own === true) {
      wrong.delete(stand);
    }
  };
  /** Its value is another: what was said of the last one goes. */
  const judgeAnew = (spot: Spot): void => {
    if (wrong.get(spot.stand)?.own === true) {
      judge(spot);
    } else {
      wrong.delete(spot.stand);
    }
  };

  // ---- typing

  const put = (stand: string, value: Value, text?: string): void => {
    const spot = allNow().byStand.get(stand);
    if (spot === undefined) {
      return;
    }
    const { field, path } = spot;
    const [were, spots] = [now, allNow()];
    now = set(now, path, value);
    if (field.kind === "shape") {
      fit((stand) => valueAt(stand, spots, were));
    }
    if (text === undefined) {
      typed.delete(stand);
    } else {
      typed.set(stand, text);
    }
    judgeAnew(spot);
    elsewhere.delete(stand);
    moved();
    if (options.each === true && AT_ONCE.has(field.kind) && spot.base === "") {
      judge(spot);
      if (!wrong.has(stand) && isWhole(spot, value)) {
        saveOne(spot, value).catch(reportError);
      }
    }
    redraw();
  };
  /** A secret belongs to the shape it was typed or stored for, and so does
   *  what was said of a shape's fields. `was` gives what stood in a field
   *  until now. */
  const fit = (was: (stand: string) => Value): void => {
    for (const { field, path, stand } of allNow().byStand.values()) {
      if (field.kind !== "shape") {
        continue;
      }
      const isNew = !same(was(stand), at(now, path));
      const isStored = same(storedAt(stand), at(now, path));
      if (!isNew && isStored) {
        continue;
      }
      const beside = (text: string, name: string): string =>
        text.slice(0, text.length - field.name.length) + name;
      for (const { name, kind } of fieldsOf(field.choices.flatMap(({ fields }) => fields))) {
        const [inner, place] = [beside(stand, name), beside(path, name)];
        if (isNew) {
          for (const said of [typed, wrong, elsewhere, left]) {
            said.delete(inner);
          }
        }
        if (kind === "secret") {
          const mine = isNew ? undefined : (at(now, place) as Secret | undefined);
          const theirs = isStored ? (storedAt(inner) as Secret | undefined) : undefined;
          now = set(now, place, { ...mine, state: (theirs ?? NONE).state });
        }
      }
    }
  };
  /** Whether a field can be saved by itself. One that brings another that
   *  must be filled in first waits for it, and a shape for its secret. */
  const isWhole = ({ field, path }: Spot, value: Value): boolean => {
    const brings = field.kind === "shape" ? field.choices.find((one) => one.value === value) : null;
    if (brings?.fields.some(({ kind }) => kind === "secret") === true) {
      return false;
    }
    const stored = before ?? {};
    const draft = set(stored, path, value);
    const were = spotsOf(spotsWith(stored)).byStand;
    return spotsWith(draft).every(
      (one) =>
        were.has(one.stand) || wrongWith(one.field, at(draft, one.path), words) === undefined,
    );
  };

  // ---- the rows of a list

  type RowsSpot = Spot & { readonly field: FieldOf<"rows"> };
  const rowStand = (list: string, row: Value): string => `${list}<${markOf(row)}>`;
  const rowBox = (stand: string): Element | null =>
    host.querySelector(`[data-row="${CSS.escape(stand)}"]`);
  const editRows = (stand: string, edit: (rows: readonly Value[]) => readonly Value[]): void => {
    put(stand, edit(listOf(valueAt(stand))));
  };
  const add = ({ field, stand }: RowsSpot): void => {
    const row = fresh(marked(shapesOf(fieldsOf(field.fields)), field.start ?? {}));
    editRows(stand, (rows) => [...rows, row]);
    rowBox(rowStand(stand, row))
      ?.querySelector<HTMLElement>(
        ":scope > [data-part=fields] :is(input, select, textarea, button:not(.cp-info)):enabled",
      )
      ?.focus();
  };
  const drop = (spot: RowsSpot, stand: string, title: string): void => {
    const rows = listOf(valueAt(spot.stand)).map((row) => rowStand(spot.stand, row));
    const place = rows.indexOf(stand);
    editRows(spot.stand, (all) => all.filter((row) => rowStand(spot.stand, row) !== stand));
    // The next one's button is where the pressed one was. Without a next one
    // the drawing gives the focus to the button that adds one.
    const next = rows[place + 1] ?? rows[place - 1];
    rowBox(next ?? "")
      ?.querySelector<HTMLElement>(":scope > [data-part=head] [data-part=remove]")
      ?.focus();
    announce(words.dropped(title), "polite", { from: host });
  };

  /** Makes values of what is typed and is none yet. */
  const settle = (): void => {
    for (const control of owners.values()) {
      control.settle();
    }
  };
  const leaveField = (stand: string): void => {
    const spot = allNow().byStand.get(stand);
    if (spot === undefined) {
      return;
    }
    if (typeof at(now, spot.path) === "number") {
      typed.delete(stand);
    }
    const control = owners.get(stand);
    if (control?.wrong !== undefined) {
      control.settle();
    }
    // Whoever only came by is not told to fill it in.
    if (tried || isChanged(spot) || control?.wrong?.() !== undefined) {
      left.add(stand);
      judge(spot);
    }
    redraw();
  };

  // ---- the server's word while one types

  const stopTest = (): void => {
    trying?.ends.abort();
    trying = undefined;
    outcome = undefined;
  };
  const moved = (): void => {
    turn += 1;
    asked?.abort();
    // News that changes nothing here leaves a test and its answer alone.
    if (trying !== undefined && !same(trying.of, shownOf(now), true)) {
      stopTest();
    }
    if (outcome !== undefined && !same(outcome.of, shownOf(now), true)) {
      outcome = undefined;
    }
    clearTimeout(timer);
    if (options.check !== undefined && options.closed === undefined) {
      timer = setTimeout(() => {
        ask().catch(reportError);
      }, CHECK_AFTER);
    }
  };
  /** What goes out of `values`: the fields of `spots`. */
  const sending = (values: Values, spots: readonly Spot[]): Saving => {
    const paths = new Set(spots.map(({ path }) => path));
    const held = only(shapes, values, (_, path) => paths.has(path));
    return {
      ...out(shapes, held),
      whole: whole(shapes, before ?? {}, held),
      version,
      answers: track.reach(answers, values).beside,
    };
  };
  /** What is said of one entry of a list that is one field stands at that field,
   *  with the entry it is about. */
  const ofEntry = <Said extends { readonly field?: string; readonly text?: string }>(
    said: Said,
    values: Values,
  ): Said => {
    const [, name, place] = /^(.+)\[(\d+)\]$/u.exec(said.field ?? "") ?? [];
    // In a row of a list, it is the field of that row.
    let field: Field | undefined;
    for (const step of name?.split(/\[\d+\]\.?/u) ?? []) {
      const near =
        field === undefined ? fieldsOf(entries) : field.kind === "rows" ? field.fields : [];
      field = near.find((one) => one.name === step);
    }
    const entry = name === undefined ? undefined : listOf(at(values, name))[Number(place)];
    return field === undefined || field.kind === "rows" || typeof entry !== "string"
      ? said
      : { ...said, field: name, text: `${entry}: ${said.text ?? ""}` };
  };
  /** What a check is asked about: nothing that is no value yet. */
  const asking = (): Saving =>
    sending(
      now,
      shownNow().list.filter(({ field, path }) => isRead(field, at(now, path))),
    );
  const ask = async (): Promise<Findings | undefined> => {
    const mine = turn;
    const one = new AbortController();
    asked = one;
    try {
      const found = await options.check?.(asking(), AbortSignal.any([over, one.signal]));
      if (mine === turn && !over.aborted) {
        findings = {
          ...found,
          fields: Object.fromEntries(
            Object.entries(found?.fields ?? {}).map(([field, said]) => {
              const { field: path, ...rest } = ofEntry({ ...said, field }, now);
              return [standOf(now, path), rest];
            }),
          ),
        };
        checkedTurn = mine;
        unchecked = false;
        redraw();
      }
      return found;
    } catch (error) {
      if (mine === turn && !over.aborted) {
        findings = {};
        unchecked = true;
        redraw();
        throw error;
      }
      return undefined;
    }
  };

  // ---- saving

  /** Asks once more at the press, since there may be no answer yet, and what a
   *  save costs can have changed since the last one. Whether it says what the
   *  page did not say: then the save stops, once, for somebody to read it. */
  const isNews = async (): Promise<boolean> => {
    if (options.check === undefined) {
      return false;
    }
    const wasUnchecked = unchecked;
    const said = new Set((findings.warnings ?? []).map(inWords));
    clearTimeout(timer);
    asked?.abort();
    const mine = turn;
    const late = new Promise<never>((_, no) => {
      setTimeout(() => {
        no(new Error("form: the check takes too long"));
      }, CHECK_WITHIN);
    });
    try {
      const found = await Promise.race([ask(), late]);
      return (found?.warnings ?? []).some((one) => !said.has(inWords(one)));
    } catch (error) {
      if (mine === turn && !over.aborted) {
        unchecked = true;
      }
      reportError(error);
      return !wasUnchecked;
    }
  };

  /** What is said of a field where it does not stand. */
  const inWords = ({ field = "", text }: FieldRefusal): string => {
    const label = labelAt(entries, field);
    return label === undefined ? text : `${label}: ${text}`;
  };
  /** Puts what is wrong at its field, and what has none above the form. */
  const refuse = (refusals: readonly Refused[]): void => {
    const { byStand } = shownNow();
    general = [];
    const said = new Map<string, string>();
    for (const refusal of refusals) {
      const { stand = "", text } = refusal;
      if (byStand.has(stand)) {
        const all = [said.get(stand), text].filter(Boolean).join(" ");
        said.set(stand, all);
        wrong.set(stand, { text: all });
      } else {
        general = [...general, inWords(refusal)];
      }
    }
  };
  /** The shown fields with an error, in the order they stand. */
  const faults = (): readonly Spot[] =>
    shownNow().list.filter((spot) => isReached(spot) && wrongOf(spot) !== undefined);
  /** The list of errors is shown, though it may hold only one. */
  let listing = false;
  const toFault = (): void => {
    const [worst] = faults();
    if (worst !== undefined && !isDrawn(worst)) {
      reopened = track.placeOf(worst.entry);
    }
    const [first, second] = faults();
    listing = first === undefined || second !== undefined || general.length > 0;
    redraw();
    if (!listing && first !== undefined && !focusField(first)) {
      // Nothing in the field can take the focus.
      listing = true;
      redraw();
    }
    if (listing) {
      host.querySelector<HTMLElement>("[data-part=summary]")?.focus();
    }
  };
  /**
   * Sends what `make` gives, and takes what the server makes of it. Where
   * somebody else was faster, it is made anew over theirs. Gives the reasons
   * where nothing was taken, and `stopped` where the form shows them already or
   * something newer stands there.
   */
  const deliver = async (
    make: () => Values | undefined,
  ): Promise<readonly Refused[] | "stopped" | undefined> => {
    const mine = era;
    saving = true;
    redraw();
    let isUnsure = false;
    /** It is stored, and the app may not go by it before it is sent once more. */
    let isHalf = false;
    try {
      for (let tries = 0; ; tries += 1) {
        const kept = make();
        if (kept === undefined) {
          return "stopped";
        }
        // It was saved though its answer was lost, or somebody else has saved
        // the same.
        if (tries > 0 && !isHalf && isStored(kept)) {
          saved(kept, undefined);
          return undefined;
        }
        if (tries === TRIES) {
          return isUnsure ? [{ text: words.unknown }] : [];
        }
        const sent = sending(kept, spotsWith(kept));
        const answer = await options.save(sent, over, () => {
          if (mine === era && saving && !over.aborted) {
            resending = true;
            announce(words.resending, "polite", { from: host });
            redraw();
          }
        });
        if (over.aborted || mine !== era) {
          return undefined;
        }
        if (answer !== undefined && "refused" in answer) {
          // What was refused may have been put right meanwhile.
          const still = answer.refused
            .map((one) => ofEntry(one, kept))
            .map((one): Refused => ({
              ...one,
              stand: one.field === undefined ? undefined : standOf(kept, one.field),
            }))
            .filter(
              ({ field = "", stand }) =>
                stand === undefined || !has(kept, field) || same(at(kept, field), valueAt(stand)),
            );
          return still.length < answer.refused.length && still.length === 0 ? "stopped" : still;
        }
        // It was read before this save, so the answer is the newer one.
        if (news?.version === version) {
          news = undefined;
        }
        if (answer === undefined || "saved" in answer) {
          saved(kept, answer?.saved);
          return undefined;
        }
        isUnsure = answer.unsure === true;
        isHalf = answer.half === true;
        take({ ...answer.newer, of });
        // What is gone is not typed into any more.
        redraw();
      }
    } finally {
      if (mine === era) {
        saving = false;
        resending = false;
        if (news !== undefined) {
          take(news);
        }
      }
    }
  };
  /** One save at a time: the next begins with what the last has made true.
   *  What waits for another thing than the one that is shown is dropped. */
  let line: Promise<unknown> = Promise.resolve();
  const inLine = (work: () => Promise<void>): Promise<void> => {
    const mine = era;
    const turned = line.then(() => (mine === era && !over.aborted ? work() : undefined));
    line = turned.catch(() => undefined);
    return turned;
  };
  let pressed = false;
  /** Judges what stands in the form, up to the open step. What has to be put
   *  right first is shown. */
  const isRight = (): boolean => {
    settle();
    tried = true;
    general = [];
    const { byStand } = allNow();
    for (const stand of [...wrong.keys()]) {
      const spot = byStand.get(stand);
      if (spot === undefined || isReached(spot)) {
        wrong.delete(stand);
      }
    }
    for (const spot of shownNow().list) {
      if (isReached(spot)) {
        judge(spot);
      }
    }
    // The server has said it of exactly what stands here now.
    if (checkedTurn !== turn) {
      findings = { ...findings, fields: withoutTexts(findings.fields) };
    }
    if (faults().length > 0) {
      toFault();
      return false;
    }
    return true;
  };
  /** Whether it was saved. */
  const save = async (): Promise<boolean> => {
    if (before === undefined || !isRight()) {
      return false;
    }
    const mine = era;
    // As it stands at the press, whatever comes until it is its turn. What
    // is saved by itself already goes there alone.
    const was = before;
    const typedNow = [...alone.keys()].reduce(
      (values, name) => set(values, name, at(was, name)),
      now,
    );
    const seen = others;
    pressed = true;
    const isGone = (): boolean => mine !== era || over.aborted;
    if (await isNews()) {
      if (!isGone()) {
        pressed = false;
        stoppedAt = turn;
        redraw();
        const all = [
          ...(findings.warnings ?? []).map(inWords),
          ...(unchecked ? [words.unchecked] : []),
        ];
        announce([...all, words.warned].join(" "), "assertive", { from: host });
      }
      return false;
    }
    if (isGone()) {
      return false;
    }
    if (faults().length > 0) {
      pressed = false;
      toFault();
      return false;
    }
    const make = (): Values | undefined => {
      const { values, elsewhere: both } = merge(shapes, was, before ?? was, typedNow);
      // Somebody else has changed what a test was asked about.
      if (track.reach(answers, values).passed < steps.length - 1) {
        return undefined;
      }
      const shown = spotsOf(spotsWith(values));
      const isOver =
        [...both.keys()].some((path) => shown.paths.has(listAt(path))) ||
        // Nobody can tell whether theirs has another secret too.
        (seen !== others && wanted(values, shown).length > 0);
      return isOver ? undefined : only(shapes, values, (_, path) => shown.paths.has(path));
    };
    let done = false;
    try {
      await inLine(async () => {
        const answer = await deliver(make);
        if (mine !== era || over.aborted) {
          return;
        }
        if (answer === "stopped") {
          toElsewhere();
          return;
        }
        if (answer === undefined) {
          tried = false;
          listing = false;
          done = true;
          announce(words.saved, "polite", { from: host });
        } else {
          const over = steps.findIndex(({ step }) => answer.some((one) => one.step === step));
          if (over >= 0) {
            answers = answers.slice(0, over);
          }
          refuse(answer.length > 0 ? answer : [{ text: words.failed }]);
          toFault();
        }
      });
      if (done as boolean) {
        await options.onSaved?.();
      }
    } catch (error) {
      if (over.aborted) {
        return false;
      }
      if (mine === era) {
        general = [words.unknown];
        toFault();
      }
      throw error;
    } finally {
      if (mine === era) {
        pressed = false;
        redraw();
      }
    }
    return done;
  };
  /** Saves one field by itself: what is stored, with this one laid over it. */
  const saveOne = async (spot: Spot, value: Value): Promise<void> => {
    const { path: name } = spot;
    const mine = era;
    alone.set(name, (alone.get(name) ?? 0) + 1);
    // Where it was changed again, the next one in the line has it.
    const make = (): Values | undefined =>
      before === undefined ||
      elsewhere.has(name) ||
      !same(value, at(now, name)) ||
      !isWhole(spot, value)
        ? undefined
        : shownOf(set(before, name, value));
    try {
      await inLine(async () => {
        if (same(value, at(before, name))) {
          return;
        }
        const answer = await deliver(make);
        const why =
          answer === "stopped" ? elsewhere.get(name) : answer?.map((one) => one.text).join(" ");
        if (why !== undefined && mine === era) {
          back(spot, value, why);
        }
      });
    } catch (error) {
      if (over.aborted) {
        return;
      }
      if (mine === era) {
        back(spot, value, words.unknown);
      }
      throw error;
    } finally {
      if (mine === era) {
        const left = (alone.get(name) ?? 1) - 1;
        if (left > 0) {
          alone.set(name, left);
        } else {
          alone.delete(name);
        }
        redraw();
      }
    }
  };
  /** Shows what is true again, and why, unless a newer one waits its turn. */
  const back = ({ field, path: name }: Spot, value: Value, why = ""): void => {
    if (!same(value, at(now, name))) {
      return;
    }
    const text = why === "" ? words.failed : why;
    elsewhere.delete(name);
    now = set(now, name, at(before ?? {}, name));
    wrong.set(name, { text });
    moved();
    announce(`${field.label}: ${text}`, "assertive", { from: host });
  };

  // ---- tests and steps

  /** Asks `test` about all up to the open step. What it refuses is shown. */
  const tryOut = async <A>(
    test: Test<A>,
  ): Promise<{ readonly answer: A; readonly failed?: true } | undefined> => {
    const one = { of: shownOf(now), ends: new AbortController() };
    trying = one;
    const asked = now;
    // What the last one said is over.
    redraw();
    const signal = AbortSignal.any([over, one.ends.signal]);
    // Whatever the test makes of its signal, nobody waits for it any more.
    const ended = new Promise<undefined>((end) => {
      signal.addEventListener("abort", () => {
        end(undefined);
      });
    });
    try {
      const found = await Promise.race([ended, test(sending(asked, shownNow().list), signal)]);
      if (found === undefined) {
        return undefined;
      }
      if ("answer" in found) {
        return found;
      }
      refuse(
        found.refused.length === 0
          ? [{ text: words.untested }]
          : found.refused.map((refusal) => ({
              ...refusal,
              stand: refusal.field === undefined ? undefined : standOf(asked, refusal.field),
            })),
      );
      toFault();
      return undefined;
    } catch (error) {
      general = [words.untested];
      toFault();
      throw error;
    } finally {
      if (trying === one) {
        trying = undefined;
      }
    }
  };
  /** Whether the form's own test has answered. */
  const test = async (): Promise<boolean> => {
    outcome = undefined;
    const found = options.test === undefined || !isRight() ? undefined : await tryOut(options.test);
    if (found === undefined) {
      return false;
    }
    outcome = { of: shownOf(now), says: found.answer };
    listing = false;
    announce(textOf(found.answer, " "), "polite", { from: host });
    redraw();
    return found.failed !== true;
  };
  const toStep = (i: number | undefined): void => {
    reopened = i;
    tried = false;
    listing = false;
    stopTest();
    moved();
    redraw();
    host.querySelector<HTMLElement>("legend[data-part=title]")?.focus();
  };
  /** Shows what has stopped a save: why an earlier step is open again, or what
   *  stands otherwise elsewhere, also in a step before. */
  const toElsewhere = (): void => {
    const other = shownNow().list.find(({ stand }) => elsewhere.has(stand));
    if (general.length > 0) {
      toFault();
    } else if (other !== undefined && !isDrawn(other)) {
      toStep(track.placeOf(other.entry));
      focusField(other);
    }
  };
  /** Goes on to the first step that does not hold yet. */
  const next = async (): Promise<boolean> => {
    if (before === undefined || !isRight()) {
      return false;
    }
    const i = openStep();
    if (i === passed()) {
      const { test } = steps[i] ?? {};
      const found = test === undefined ? { answer: undefined } : await tryOut(test);
      if (found === undefined) {
        return false;
      }
      answers = track.take(answers, i, now, found.answer as Value);
      begin(steps[i + 1]?.start?.(reachNow().beside) ?? {});
    }
    toStep(undefined);
    return true;
  };
  /** The fields that `values` fill in, and what puts one of them into others.
   *  A secret comes from a person alone. */
  const given = (values: Values) => {
    const held = marked(shapes, values, undefined, now);
    const filled = shapes.filter(({ name, secret }) => secret !== true && has(held, name));
    return {
      names: filled.map(({ name }) => name),
      lay: (into: Values, name: string): Values => set(into, name, at(held, name)),
    };
  };
  /** Fills in what a step begins with, where nothing stands but what it has
   *  filled in before. */
  const begin = (values: Values): void => {
    const { names, lay } = given(values);
    const free = names.filter((name) =>
      has(started, name) ? same(at(now, name), at(started, name), true) : isEmpty(at(now, name)),
    );
    started = free.reduce(lay, started);
    hold(free.reduce(lay, now), before ?? {});
  };

  /** Whether all of `values`, what a save has sent, stands there. */
  const isStored = (values: Values): boolean => {
    const { paths } = spotsOf(spotsWith(values));
    return changes(shapes, before ?? {}, values, (_, path) => paths.has(path)).length === 0;
  };
  /** Takes what is stored now after a save of `kept` that worked. */
  const saved = (kept: Values, stored: FormShown | undefined): void => {
    const old = before ?? {};
    let sent = laid(shapes, old, kept);
    let theirs = taken(shapes, sent);
    if (stored !== undefined) {
      // New rows have the ids now that the server gave them, and stay the same.
      sent = named(shapes, sent, stored.data);
      theirs = marked(shapes, stored.data, stored.secrets, sent);
      ({ version, of = of } = stored);
    }
    const held = answers.slice(0, passed());
    hold(merge(shapes, sent, theirs, now).values, theirs);
    // A secret is stored now and no text any more. Nothing has to be tested
    // again for it.
    answers = track.renew(held, now);
    if (outcome !== undefined) {
      outcome = { ...outcome, of: shownOf(now) };
    }
    for (const said of [wrong, elsewhere, left]) {
      for (const stand of [...said.keys()]) {
        // What was not sent and still waits keeps what is said of it.
        if (!isChangedAt(stand)) {
          said.delete(stand);
        }
      }
    }
    general = [];
    forgetTyped();
    moved();
  };
  /** Takes values from outside, and what is stored now. What was typed, and
   *  what was said of it, goes where one of them is another. */
  const hold = (values: Values, stored: Values): void => {
    const [were, spots] = [now, allNow()];
    now = values;
    before = stored;
    fit((stand) => valueAt(stand, spots, were));
    // Rows without a key are one value: what one of them hides is no change.
    const { paths } = shownNow();
    const waiting = changes(shapes, stored, now, (_, path) => paths.has(path));
    for (const { field, path, stand } of shownNow().list) {
      if (
        field.kind === "rows" &&
        field.key === undefined &&
        !waiting.some((one) => path.startsWith(one.path))
      ) {
        now = set(now, path, storedAt(stand));
      }
    }
    for (const spot of allNow().byStand.values()) {
      const { stand, path } = spot;
      if (!same(valueAt(stand, spots, were), at(now, path), true)) {
        typed.delete(stand);
        judgeAnew(spot);
      }
    }
  };
  /** What was typed is written as its value is, once it is saved and left. */
  const forgetTyped = (): void => {
    const held = focused()?.closest("[data-field]")?.getAttribute("data-field");
    for (const stand of [...typed.keys()]) {
      const spot = allNow().byStand.get(stand);
      if (
        spot === undefined ||
        (stand !== held && wrongWith(spot.field, at(now, spot.path), words) === undefined)
      ) {
        typed.delete(stand);
      }
    }
  };
  /** Holds `values` as if nobody had typed or tried anything. */
  const clean = (values: Values): void => {
    now = values;
    for (const control of owners.values()) {
      control.drop();
    }
    typed.clear();
    wrong.clear();
    elsewhere.clear();
    left.clear();
    general = [];
    tried = false;
    listing = false;
    answers = [];
    started = {};
    stopTest();
  };
  const take = (shown: FormShown): void => {
    news = undefined;
    const last = shown.of === of ? before : undefined;
    const theirs = marked(shapes, shown.data, shown.secrets, last);
    const isOther = shown.version !== version;
    const wasOpen = openStep();
    ({ version } = shown);
    if (last === undefined) {
      if (before === undefined) {
        host.replaceChildren();
      }
      ({ of } = shown);
      era += 1;
      saving = false;
      pressed = false;
      line = Promise.resolve();
      alone.clear();
      opened.clear();
      findings = {};
      unchecked = false;
      // The same questions can have other answers for another thing.
      sources.only(new Set());
      before = theirs;
      clean(theirs);
    } else {
      const merged = merge(shapes, last, theirs, now);
      hold(merged.values, theirs);
      const told: string[] = [];
      if (isOther) {
        others += 1;
        // Nobody can tell whether theirs has another secret than was tested.
        const isStored = (one: Secret | undefined): boolean =>
          one !== undefined && one.state !== "not_set" && !wants(one);
        if (
          allNow().list.some(
            ({ field, path }) =>
              field.kind === "secret" && isStored(at(now, path) as Secret | undefined),
          )
        ) {
          stopTest();
        }
        for (const { stand } of wanted(now, allNow())) {
          elsewhere.set(stand, words.unseen);
        }
      }
      for (const [path, value] of merged.elsewhere) {
        const stand = standOf(now, path);
        const spot = allNow().byStand.get(stand);
        // Without a field it is a whole row, which is gone there.
        const text =
          spot === undefined
            ? words.gone
            : spot.field.kind === "rows"
              ? words.others
              : words.elsewhere(sayValue(known(spot).field, value, words));
        elsewhere.set(stand, text);
        if (shownNow().paths.has(listAt(path))) {
          told.push(`${spot?.called ?? labelAt(entries, path) ?? ""}: ${text}`);
        }
      }
      if (told.length > 0) {
        announce(told.join(". "), "polite", { from: host });
      }
      for (const stand of [...elsewhere.keys()]) {
        const isRow = !allNow().byStand.has(stand);
        // A row that is there again says so no more.
        if (isRow ? allBefore().byBase.has(stand) : !isChangedAt(stand)) {
          elsewhere.delete(stand);
        }
      }
    }
    moved();
    if (shown.wrong !== undefined) {
      general = [];
    }
    for (const { field, text } of (shown.wrong ?? []).map((one) => ofEntry(one, now))) {
      const stand = standOf(now, field ?? "");
      if (!shownNow().byStand.has(stand)) {
        listing = true;
        general = [
          ...new Set([...general, inWords({ ...(field !== undefined && { field }), text })]),
        ];
      } else if (!isChangedAt(stand)) {
        wrong.set(stand, { text });
      }
    }
    if (last !== undefined && openStep() < wasOpen) {
      listing = true;
      general = [words.retest];
      announce(words.retest, "polite", { from: host });
    }
  };
  const discard = (): void => {
    if (before === undefined) {
      return;
    }
    // What is saved by itself is on its way already.
    clean([...alone.keys()].reduce((values, name) => set(values, name, at(now, name)), before));
    moved();
    redraw();
  };

  // ---- drawing

  const controlOf = (spot: Spot): HTMLElement | null => {
    const box = host.querySelector(`[data-field="${CSS.escape(spot.stand)}"]`);
    return (
      box?.querySelector<HTMLElement>(`#${CSS.escape(idOf(spot))}`) ??
      box?.querySelector<HTMLElement>("input:checked:enabled") ??
      box?.querySelector<HTMLElement>(":is(input, button:not(.cp-info)):enabled") ??
      null
    );
  };
  /** Whether the field has something that takes the focus. */
  const focusField = (spot: Spot): boolean => {
    const control = controlOf(spot);
    const group = control?.closest("details");
    if (group !== null && group !== undefined) {
      group.open = true;
    }
    control?.focus();
    control?.scrollIntoView({ block: "nearest" });
    return control !== null && focused() === control;
  };

  /** What stands in the place of choices that are read. */
  const sources = reads(
    (failed) => {
      redraw();
      const spot = shownNow().byStand.get(failed ?? "");
      if (spot !== undefined) {
        announce(`${spot.called}: ${words.unread}`, "polite", { from: host });
      }
    },
    CHECK_AFTER,
    over,
  );
  const known = ({ field, stand, near }: Spot): { readonly field: Field } & Partial<Known> => {
    if ((field.kind !== "choice" && field.kind !== "choices") || !("read" in field.choices)) {
      return { field };
    }
    const { choices, ...more } = sources.of(stand, field.choices, ...near);
    return { field: { ...field, choices }, ...more };
  };
  /** What is chosen and no choice any more: it stays in view. */
  const lostOf = (field: Field, value: Value): readonly Choice[] => {
    if (!("choices" in field) || "read" in field.choices) {
      return [];
    }
    const { choices } = field;
    return ((Array.isArray(value) ? value : [value]) as readonly (string | number)[])
      .filter((one) => !isEmpty(one) && !choices.some(({ value }) => value === String(one)))
      .map((one) => ({ value: String(one), text: String(one), help: words.noChoice }));
  };

  /** The rows of a list that cannot be changed are being drawn. Each button in
   *  them is closed with it, so what explains their fields stands in sight. */
  let isLocked = false;
  /** The small "i" that explains what is called `about`, inside the element with
   *  its words. */
  const info = (about: string, help: string | undefined): Kid =>
    isSaid(help) &&
    !isLocked &&
    h(
      "button",
      {
        key: "info",
        class: "cp-info",
        type: "button",
        "data-cp-tip": help,
        "data-cp-tip-toggle": "",
      },
      h("span", { class: "cp-visually-hidden" }, words.about(about)),
    );

  const oneField = (spot: Spot): Kid => {
    const { path, stand, near } = spot;
    const { field, state, again } = known(spot);
    const { label, help, note: remark } = field;
    const id = idOf(spot);
    const text = wrongOf(spot);
    const why = options.closed === undefined ? field.closed?.(...near) : "";
    const note = elsewhere.get(stand);
    const described = [
      isSaid(help) && `${id}-help`,
      isSaid(remark) && `${id}-note`,
      isSaid(why) && `${id}-closed`,
      note !== undefined && `${id}-elsewhere`,
      text !== undefined && `${id}-error`,
    ].filter((one) => one !== false);
    const props = {
      "aria-invalid": text === undefined ? undefined : "true",
      "aria-required": field.needed === true ? "true" : undefined,
      "aria-describedby": described.length === 0 ? undefined : described.join(" "),
      disabled: why !== undefined,
    };
    const explained = info(label, help);
    const wasLocked = isLocked;
    isLocked ||= field.kind === "rows" && why !== undefined;
    const control =
      field.kind === "rows"
        ? theRows({ ...spot, field }, props)
        : drawControl(field, {
            id,
            value: at(now, path),
            typed: typed.get(stand),
            put: (value, was) => {
              put(stand, value, was);
            },
            isIn: focused()?.id === id,
            passed: () => {
              // What is no value stays as it was typed.
              if (typeof at(now, path) !== "string") {
                typed.delete(stand);
              }
              redraw();
            },
            typing: () => {
              if (wrong.get(stand)?.own === true) {
                judge(spot);
                redraw();
              }
              recount();
            },
            own: (one) => {
              owners.set(stand, one);
              return () => {
                if (owners.get(stand) === one) {
                  owners.delete(stand);
                }
              };
            },
            props,
            closed: findings.fields?.[stand]?.closed ?? OPEN,
            atOnce: options.each === true && spot.base === "",
            lost: state === undefined ? lostOf(field, at(now, path)) : [],
            isRead: state === undefined,
            words,
          });
    isLocked = wasLocked;
    const names: Kid = [
      label,
      field.needed === true && [" ", h("span", { class: "cp-required" }, words.needed)],
    ];
    const under: Kid = [
      state !== undefined &&
        h(
          "div",
          { key: "read", class: "cp-cluster", "data-part": "read" },
          h(
            "span",
            { class: "cp-help" },
            isEmpty(at(now, path)) ? "" : `${sayValue(field, at(now, path), words)}. `,
            state === "failed" ? words.unread : words.reading,
          ),
          (state === "failed" || again === true) &&
            h(
              "button",
              {
                "aria-disabled": state === "failed" ? undefined : "true",
                class: "cp-button",
                type: "button",
                "data-size": "sm",
                on: {
                  click: () => {
                    if (state === "failed") {
                      sources.again(stand);
                    }
                  },
                },
              },
              words.again,
            ),
        ),
      // A screen reader hears it with the field, without a way to the glyph.
      isSaid(help) &&
        h(
          "span",
          { key: "help", class: "cp-help", id: `${id}-help`, hidden: explained !== false },
          help,
        ),
      isSaid(remark) &&
        h("span", { key: "note", class: "cp-help", id: `${id}-note` }, said(remark)),
      isSaid(why) && h("span", { key: "closed", class: "cp-help", id: `${id}-closed` }, why),
      note !== undefined &&
        h("span", { key: "elsewhere", class: "cp-help", id: `${id}-elsewhere` }, note),
      text !== undefined &&
        h("span", { key: "error", class: "cp-field-error", id: `${id}-error` }, text),
    ];
    const box = {
      // Another shape's field of the same name is another field.
      key: `${stand} ${spot.shape ?? ""}`,
      "data-field": stand,
      on: {
        focusout: (event: Event) => {
          const to = (event as FocusEvent).relatedTarget;
          if (!(event.currentTarget as Element).contains(to as Node | null)) {
            leaveField(stand);
          }
        },
      },
    };
    if (field.kind === "yes") {
      const row = h(
        "label",
        { key: "row", class: "cp-list-row" },
        control,
        h("span", { id: `${id}-label` }, names),
      );
      return h(
        "div",
        { ...box, class: "cp-field" },
        explained === false ? row : h("div", { "data-part": "named" }, row, explained),
        under,
      );
    }
    if (isSet(field)) {
      return h(
        "fieldset",
        {
          ...box,
          class:
            field.kind === "secret" ? "cp-field" : field.kind === "rows" ? "cp-form" : "cp-choices",
          // It closes all that stands in it, the fields of the rows too.
          disabled: field.kind === "rows" && why !== undefined,
          // The name of the glyph is none of the group's.
          "aria-labelledby": explained === false ? undefined : `${id}-label`,
          ...((field.kind === "choice" || field.kind === "shape") && {
            role: "radiogroup",
            "aria-invalid": props["aria-invalid"],
            "aria-required": props["aria-required"],
          }),
        },
        h("legend", { class: "cp-label" }, h("span", { id: `${id}-label` }, names), explained),
        control,
        under,
      );
    }
    const name = h("label", { key: "name", class: "cp-label", for: id, id: `${id}-label` }, names);
    return h(
      "div",
      { ...box, class: "cp-field" },
      explained === false ? name : h("div", null, name, explained),
      control,
      under,
    );
  };

  /** Runs what a button does. It is busy meanwhile, and only what has worked
   *  ends with the mark of it. */
  const press = (button: HTMLButtonElement, work: () => Promise<boolean>): void => {
    const rest = new AbortController();
    const run = async (): Promise<void> => {
      if (!(await work())) {
        rest.abort();
      }
    };
    withAsyncFeedback(button, run, {
      signal: AbortSignal.any([over, rest.signal]),
    }).catch(reportError);
  };

  const iconButton = (label: string, glyph: string, props: Parameters<typeof h>[1]): Kid =>
    h(
      "button",
      {
        key: glyph,
        class: "cp-button",
        type: "button",
        "data-variant": "quiet",
        "data-size": "sm",
        "aria-label": label,
        ...props,
      },
      h("span", { class: "cp-icon", "data-cp-icon": glyph, "aria-hidden": "true" }),
    );
  /** The rows of a list, each with its fields, and the button for another. */
  const theRows = (
    spot: RowsSpot,
    props: { readonly "aria-describedby": string | undefined },
  ): Kid => {
    const { field, path, stand } = spot;
    const rows = listOf(at(now, path));
    const moving = (list: Element, signal: AbortSignal): void => {
      enhanceReorder(list as HTMLOListElement, {
        signal,
        words: words.place,
        onChange: (items) => {
          const places = items.map((item) => item.dataset["row"]);
          const placeOf = (row: Value): number => places.indexOf(rowStand(stand, row));
          editRows(stand, (all) => [...all].sort((a, b) => placeOf(a) - placeOf(b)));
        },
      });
    };
    return [
      rows.length > 0 &&
        h(
          "ol",
          {
            key: "rows",
            class: "cp-reorder cp-stack",
            role: "list",
            ...(field.ordered === true && { use: moving }),
          },
          rows.map((row, i) => {
            const own = rowStand(stand, row);
            const title = titled(field, row, i);
            const note = elsewhere.get(own);
            return h(
              "li",
              { key: own, class: "cp-panel", "data-row": own, "data-name": title },
              h(
                "div",
                { class: "cp-cluster", "data-part": "head" },
                h("strong", null, title),
                h(
                  "span",
                  { "data-part": "move" },
                  field.ordered === true && [
                    iconButton(words.up(title), "chevron-up", { "data-move": "up" }),
                    iconButton(words.down(title), "chevron-down", { "data-move": "down" }),
                  ],
                  iconButton(words.drop(title), "trash-2", {
                    "data-part": "remove",
                    on: {
                      click: () => {
                        drop(spot, own, title);
                      },
                    },
                  }),
                ),
              ),
              note !== undefined && h("p", { class: "cp-help" }, note),
              h(
                "div",
                { class: "cp-form", "data-part": "fields", role: "group", "aria-label": title },
                shownNow().byBase.get(own)?.map(oneField),
              ),
            );
          }),
        ),
      h(
        "div",
        { key: "add" },
        h(
          "button",
          {
            "aria-describedby": props["aria-describedby"],
            id: idOf(spot),
            class: "cp-button",
            type: "button",
            disabled: rows.length >= (field.most ?? Infinity),
            on: {
              click: () => {
                add(spot);
              },
            },
          },
          h("span", { class: "cp-icon", "data-cp-icon": "plus", "aria-hidden": "true" }),
          field.add,
        ),
      ),
    ];
  };

  const oneGroup = (group: Group, inside: readonly Kid[], open: boolean): Kid => {
    const key = `group ${group.group}`;
    return group.folded === true
      ? h(
          "details",
          {
            key,
            open: open ? true : undefined,
          },
          h("summary", null, group.group),
          h(
            "div",
            { class: "cp-form" },
            isSaid(group.help) && h("p", { class: "cp-help" }, group.help),
            inside,
          ),
        )
      : h(
          "fieldset",
          { key, class: "cp-form", "aria-label": isSaid(group.help) ? group.group : undefined },
          h("legend", null, group.group, info(group.group, group.help)),
          inside,
        );
  };

  /** What a step has come to, in words. */
  const lineOf = ({ line }: Step, i: number): Thing =>
    line !== undefined
      ? line(reachNow().beside)
      : (shownNow().byBase.get("") ?? [])
          .filter(({ entry, field, path }) => {
            const value = at(now, path);
            const says = field.kind === "yes" ? value === true : !isEmpty(value);
            return says && field.kind !== "secret" && track.placeOf(entry) === i;
          })
          .map((spot) => {
            const { field } = known(spot);
            // Without its label a yes would say nothing.
            return field.kind === "yes" ? field.label : sayValue(field, at(now, spot.path), words);
          })
          .join(", ");
  /** All steps by their titles: those before with what they have come to, the
   *  open one with `inside`. */
  const theSteps = (inside: (entries: readonly Entry[]) => Kid): Kid => {
    const open = openStep();
    const hidden = (text: string): Kid => h("span", { class: "cp-visually-hidden" }, text);
    const oneStep = (step: Step, i: number): Kid => {
      const { title, help, facts, fields = [] } = step;
      const key = step.step;
      if (i > open) {
        return h("li", { key, "data-state": "todo" }, title, hidden(words.stepToCome));
      }
      if (i < open) {
        const others = shownNow().list.filter(
          ({ entry, stand }) => track.placeOf(entry) === i && elsewhere.has(stand),
        );
        return h(
          "li",
          { key, "data-state": "done" },
          h(
            "div",
            { class: "cp-stack", "data-gap": "tight" },
            h(
              "div",
              { class: "cp-cluster" },
              h("strong", null, title, hidden(words.stepDone)),
              h("span", { "data-part": "line" }, said(lineOf(step, i))),
              h(
                "button",
                {
                  class: "cp-button",
                  type: "button",
                  "data-size": "sm",
                  "aria-label": words.changeStep(title),
                  disabled: pressed,
                  on: {
                    click: () => {
                      toStep(i);
                    },
                  },
                },
                words.change,
              ),
            ),
            others.map(({ called, stand }) =>
              h("p", { class: "cp-help" }, `${called}: ${elsewhere.get(stand) ?? ""}`),
            ),
          ),
        );
      }
      const place = words.stepOf(i + 1, steps.length);
      return h(
        "li",
        { key, "data-state": "current", "aria-current": "step" },
        h(
          "fieldset",
          { class: "cp-form", "aria-label": isSaid(help) ? `${place}${title}` : undefined },
          h(
            "legend",
            { "data-part": "title", tabindex: "-1" },
            hidden(place),
            title,
            info(title, help),
          ),
          factsOf(facts?.(reachNow().beside) ?? []),
          inside(fields),
        ),
      );
    };
    return h(
      "ol",
      { key: "steps", class: "cp-steps", "data-variant": "down", role: "list" },
      steps.map(oneStep),
    );
  };

  const frame = (): void => {
    const spots = shownNow().byBase.get("") ?? [];
    const wrongs = faults();
    const listed = listing && wrongs.length + general.length > 0;
    const waiting = unsaved();
    const warnings = findings.warnings ?? [];
    const inside = (entries: readonly Entry[]): Kid => [
      entries.map((entry) => {
        const drawn = spots.filter((spot) => spot.entry === entry).map(oneField);
        if (isGroup(entry) && wrongs.some((spot) => spot.entry === entry)) {
          opened.add(entry.group);
        }
        return isGroup(entry)
          ? drawn.length > 0 && oneGroup(entry, drawn, opened.has(entry.group))
          : drawn;
      }),
      warnings.length > 0 &&
        h(
          "div",
          { key: "warnings", class: "cp-notice", "data-tone": "warning" },
          h("span", { class: "cp-icon", "data-cp-icon": "triangle-alert", "aria-hidden": "true" }),
          h(
            "div",
            { "data-part": "body" },
            warnings.map((warning) => h("p", null, inWords(warning))),
          ),
        ),
      unchecked && h("p", { key: "unchecked", class: "cp-help" }, words.unchecked),
      stoppedAt === turn && h("p", { key: "warned" }, words.warned),
      options.test !== undefined &&
        options.closed === undefined &&
        options.testable?.(now) !== false &&
        h(
          "div",
          { key: "test", class: "cp-cluster", "data-part": "test" },
          h(
            "button",
            {
              class: "cp-button",
              type: "button",
              on: {
                click: (event) => {
                  press(event.currentTarget as HTMLButtonElement, test);
                },
              },
            },
            words.test,
          ),
          isSaid(outcome?.says) && h("span", null, said(outcome?.says, " ")),
        ),
      foot(waiting),
    ];
    draw(
      host,
      h(
        "form",
        {
          // Another thing's form is another one, so nothing of the last stays.
          key: String(era),
          class: "cp-form",
          tabindex: "-1",
          novalidate: true,
          "aria-label": options.name,
          on: {
            submit: (event) => {
              event.preventDefault();
              // On a phone the focus stays in the field when the button is pressed, and
              // what the field does when one leaves it has to come before the save.
              const at = document.activeElement;
              if (at?.matches("input[type=url]") === true && host.contains(at)) {
                at.dispatchEvent(new Event("change", { bubbles: true }));
              }
              const button = host.querySelector<HTMLButtonElement>("button[type=submit]");
              const goesOn = openStep() < steps.length - 1;
              if (button !== null && !pressed) {
                press(button, goesOn ? next : save);
              }
            },
          },
        },
        listed &&
          h(
            "div",
            {
              key: "summary",
              class: "cp-notice",
              "data-tone": "danger",
              "data-part": "summary",
              role: "group",
              tabindex: "-1",
              "aria-labelledby": `${base}-wrong`,
            },
            h("span", { class: "cp-icon", "data-cp-icon": "circle-x", "aria-hidden": "true" }),
            h(
              "div",
              { "data-part": "body" },
              h("p", { id: `${base}-wrong` }, words.wrong(wrongs.length + general.length)),
              h(
                "ul",
                null,
                general.map((text) => h("li", null, text)),
                wrongs.map((spot) =>
                  h(
                    "li",
                    { key: spot.stand },
                    h(
                      "a",
                      {
                        href: `#${idOf(spot)}`,
                        on: {
                          click: (event) => {
                            event.preventDefault();
                            focusField(spot);
                          },
                        },
                      },
                      spot.called,
                    ),
                  ),
                ),
              ),
            ),
          ),
        options.closed !== undefined && h("p", { key: "closed", class: "cp-help" }, options.closed),
        before !== undefined && (steps.length > 0 ? theSteps(inside) : inside(entries)),
      ),
    );
    sources.only(new Set(shownNow().byStand.keys()));
    for (const [stand, control] of owners) {
      control.update(valueAt(stand));
    }
    recount();
  };
  const foot = (waiting: number): Kid => {
    const { byStand, byBase } = shownNow();
    const isOver = [...elsewhere.keys()].some((stand) => byStand.has(stand) || byBase.has(stand));
    const goesOn = openStep() < steps.length - 1;
    const submit = h(
      "button",
      {
        key: "save",
        class: "cp-button",
        type: "submit",
        "data-variant": "primary",
        "data-tone": options.danger === true ? "danger" : undefined,
      },
      goesOn ? words.next : isOver ? words.over : (options.submit ?? words.save),
    );
    if (options.closed !== undefined) {
      return false;
    }
    if (options.submit !== undefined || steps.length > 0) {
      return h(
        "div",
        { key: "foot" },
        submit,
        resending && h("p", { class: "cp-help" }, words.resending),
      );
    }
    return (
      (waiting > 0 || pressed) &&
      h(
        "div",
        { key: "foot", class: "cp-savebar", role: "group", "aria-label": words.unsaved },
        h("span", { "data-part": "count" }, resending ? words.resending : words.changes(waiting)),
        h(
          "button",
          {
            key: "discard",
            class: "cp-button",
            type: "button",
            disabled: pressed,
            on: {
              click: () => {
                discard();
                announce(words.discarded, "polite", { from: host });
              },
            },
          },
          words.discard,
        ),
        submit,
      )
    );
  };
  /** Draws, and gives the focus to what is nearest where it stood. */
  let drawing = false;
  let again = false;
  /** The field that had the focus and has nothing now that takes it. */
  let waits: string | undefined;
  const focused = (): Element | null => {
    const held = (host.getRootNode() as Document | ShadowRoot).activeElement;
    return host.contains(held) ? held : null;
  };
  /** What is typed and no value yet is a change too. */
  const unsaved = (): number =>
    changed() +
    [...owners].filter(([stand, control]) => control.pending() && !isChangedAt(stand)).length;
  let told = 0;
  /** Another number of changes may wait now. */
  const recount = (): void => {
    leaving.changed();
    const waiting = unsaved();
    if (waiting !== told) {
      told = waiting;
      options.onChange?.(waiting);
    }
  };
  const redraw = (): void => {
    if (over.aborted) {
      return;
    }
    // A control that is drawn away is left, which may ask for a drawing.
    if (drawing) {
      again = true;
      return;
    }
    // What goes out of view keeps what was typed into it.
    for (const [stand, control] of owners) {
      const spot = shownNow().byStand.get(stand);
      if (spot === undefined || !isDrawn(spot)) {
        control.settle();
      }
    }
    // While a control is being left, nothing in the form has the focus.
    const held = focused();
    const stand = held?.closest("[data-field]")?.getAttribute("data-field");
    drawing = true;
    again = false;
    try {
      frame();
      if (again as boolean) {
        frame();
      }
    } finally {
      drawing = false;
    }
    // A dialog that opens gives the focus to its first control, which would be
    // the glyph beside its name.
    const dialog = host.closest("dialog:not([open])");
    if (dialog?.querySelector("[autofocus]") === null) {
      host
        .querySelector(":is(input, select, textarea, button:not(.cp-info)):enabled")
        ?.setAttribute("autofocus", "");
    }
    const lost = held !== null && focused() === null ? stand : undefined;
    // Its choices were on their way, and nobody has gone elsewhere since.
    const back = lost ?? (focused() === host.querySelector("form") ? waits : undefined);
    waits = undefined;
    if (back !== undefined || (held !== null && focused() === null)) {
      const spot = shownNow().byStand.get(back ?? "");
      const control = spot === undefined ? null : controlOf(spot);
      (control ?? host.querySelector("form"))?.focus({ preventScroll: true });
      if (control === null) {
        waits = back ?? undefined;
      }
    }
  };

  const leaving = guardLeaving(host, {
    waiting: unsaved,
    drop: discard,
    ...(options.within !== undefined && { within: options.within }),
    words: words.leaving,
    signal: over,
  });
  over.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
      asked?.abort();
      release(host);
      // Nobody hears it any more, and the browser would leave the page.
      host.querySelector("form")?.addEventListener("submit", (event) => {
        event.preventDefault();
      });
    },
    { once: true },
  );

  return {
    show: (shown) => {
      if (over.aborted) {
        return;
      }
      if (saving && shown.of === of) {
        news = shown;
        return;
      }
      take(shown);
      redraw();
    },
    fill: (values) => {
      if (before === undefined || over.aborted) {
        return;
      }
      const { names, lay } = given(typeof values === "function" ? values(now) : values);
      hold(names.reduce(lay, now), before);
      moved();
      redraw();
    },
    point: (name) => {
      const spot = shownNow().list.find(({ path }) => path === name);
      if (before === undefined || spot === undefined) {
        return false;
      }
      if (!isDrawn(spot)) {
        toStep(track.placeOf(spot.entry));
      }
      const box = host.querySelector(`[data-field="${CSS.escape(spot.stand)}"]`);
      if (controlOf(spot) === null) {
        // Its choices are on their way: it gets the focus with them.
        host.querySelector("form")?.focus({ preventScroll: true });
        box?.scrollIntoView({ block: "nearest" });
        waits = spot.stand;
      } else {
        focusField(spot);
      }
      box?.animate(
        [{ backgroundColor: "var(--cp-selected)" }, { backgroundColor: "transparent" }],
        {
          duration: 2000,
          easing: "ease-in",
        },
      );
      return true;
    },
    leave: () => leaving.leave(),
  };
}

const withoutTexts = (found: Findings["fields"]): NonNullable<Findings["fields"]> =>
  Object.fromEntries(
    Object.entries(found ?? {}).map(([name, { closed }]) => [
      name,
      closed === undefined ? {} : { closed },
    ]),
  );

/** What a row is called: by its own name, or by its place. */
const titled = ({ title, one }: FieldOf<"rows">, row: Value, i: number): string => {
  const own = title?.(row as Values) ?? "";
  return own === "" ? `${one} ${String(i + 1)}` : own;
};

/** No secret, and none wanted. */
const NONE: Secret = { state: "not_set" };

/** The list a path of a whole row belongs to; any other path as it is. */
const listAt = (path: string): string => path.replace(/\[\d+\]$/u, "");
