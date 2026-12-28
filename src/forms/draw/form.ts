/**
 * form.ts — one form, drawn from its fields: what a person types stays theirs
 * whatever comes from the server meanwhile, each error stands at its field,
 * and nothing is lost by leaving.
 * @module
 */

import { withAsyncFeedback } from "@cplieger/reactive/dom";
import { announce } from "../../feedback/announce/announce.js";
import { draw, h, release, type Kid } from "../../core/draw/draw.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { isShown as isSaid, shown as said } from "../../core/shown/shown.js";
import { uid } from "../../core/tree/tree.js";
import { guardLeaving } from "../form/leaving.js";
import {
  fieldsOf,
  isGroup,
  shapesOf,
  shownIn,
  type Entry,
  type Field,
  type Group,
  type Kind,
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
  has,
  marked,
  merge,
  only,
  out,
  same,
  set,
  type Secret,
  type SecretState,
  type Sent,
  type Value,
  type Values,
} from "./model.js";
import { wordsOf, type FormWords } from "./words.js";

/** Why something is not taken: a field's, by the name the API gives it, or
 *  the whole form's. */
export interface FieldRefusal {
  readonly field?: string;
  readonly text: string;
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
  /** What one should know before saving. It stops nobody. */
  readonly warnings?: readonly FieldRefusal[];
}

/** What goes to the server, with the version of the data it was made from. */
export interface Saving extends Sent {
  readonly version: string | undefined;
}

export type SaveAnswer =
  /** What is stored now. */
  | { readonly saved: FormShown }
  | { readonly refused: readonly FieldRefusal[] }
  /** Nothing was saved, since somebody else was faster: what they stored. */
  | { readonly newer: FormShown };

export interface FormOptions {
  /** The form's name, as a screen reader says it. */
  readonly name: string;
  readonly fields: readonly Entry[];
  /** Saves. With no answer, what was sent counts as what is stored. */
  readonly save: (saving: Saving, signal: AbortSignal) => Promise<SaveAnswer | undefined>;
  /** Asks the server what is wrong or closed, and saves nothing. */
  readonly check?: (values: Values, signal: AbortSignal) => Promise<Findings>;
  /** A tick and a choice are saved as soon as they are made. If the server
   *  refuses one, it goes back and says why. */
  readonly each?: boolean;
  /** The button that always stands under the form, such as "Create". Without
   *  it a bar with "Save" and "Discard" comes with the first change. */
  readonly submit?: string;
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
}

export interface Form {
  show(shown: FormShown): void;
  /** Asks before what was typed is lost. True to go on. */
  leave(): Promise<boolean>;
}

/** How long after the last change the server is asked, in ms. */
const CHECK_AFTER = 400;
/** What can be saved by itself: one press makes it whole. */
const AT_ONCE: ReadonlySet<Kind> = new Set<Kind>(["yes", "choice", "choices"]);
/** How often one save is sent, laid over what others stored meanwhile. */
const TRIES = 3;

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
  const { fields: entries } = options;
  const words = wordsOf(options.words);
  const fields = fieldsOf(entries);
  const shapes = shapesOf(fields);
  const secrets = shapes.filter(({ secret }) => secret === true);
  const byName = new Map(fields.map((field) => [field.name, field]));
  if (byName.size !== fields.length) {
    throw new TypeError(`form: two fields of "${options.name}" have one name`);
  }
  const base = uid("form");
  const idOf = ({ name }: Field): string => `${base}-${name.replaceAll(/[^\w-]/gu, "_")}`;
  const over = signal ?? new AbortController().signal;

  let before: Values | undefined;
  let now: Values = {};
  let of: string | undefined;
  let version: string | undefined;
  /** What was typed, where its value would be written otherwise. */
  const typed = new Map<string, string>();
  const wrong = new Map<string, Wrong>();
  /** What is wrong with no field that is shown. */
  let general: readonly string[] = [];
  const elsewhere = new Map<string, string>();
  const left = new Set<string>();
  /** A save was tried: what is missing is said from now on. */
  let tried = false;
  let findings: Findings = {};
  let unchecked = false;
  /** Rises with each change of the values. An answer is for one of them. */
  let turn = 0;
  let checkedTurn = -1;
  let asked: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = false;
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
  const owners = new Map<string, OwnControl>();

  // The values are never changed in place, so what was found for them holds.
  let shownFor: Values | undefined;
  let names: ReadonlySet<string> = new Set();
  const shownNow = (): ReadonlySet<string> => {
    if (shownFor !== now) {
      names = shownIn(entries, now);
      shownFor = now;
    }
    return names;
  };
  const shownOf = (values: Values): Values => {
    const names = values === now ? shownNow() : shownIn(entries, values);
    return only(shapes, values, ({ name }) => names.has(name));
  };
  /** How many changes wait for a save. */
  const changed = (): number => {
    const names = shownNow();
    return before === undefined
      ? 0
      : changes(shapes, before, now, ({ name }) => names.has(name) && !alone.has(name)).length;
  };
  const isChangedAt = (name: string): boolean =>
    before !== undefined &&
    changes(
      shapes.filter((shape) => shape.name === name),
      before,
      now,
    ).length > 0;
  const isChanged = ({ name }: Field): boolean => isChangedAt(name);

  // ---- what the form says of a field

  const wrongOf = (field: Field): string | undefined => {
    const found = wrong.get(field.name)?.text;
    if (found !== undefined) {
      return found;
    }
    // A check speaks of what a person has come to, and not of an empty form.
    return tried || left.has(field.name) || isChanged(field)
      ? findings.fields?.[field.name]?.text
      : undefined;
  };
  const judge = (field: Field): void => {
    const text = wrongWith(field, at(now, field.name), words);
    if (text !== undefined) {
      wrong.set(field.name, { text, own: true });
    } else if (wrong.get(field.name)?.own === true) {
      wrong.delete(field.name);
    }
  };
  /** Its value is another: what was said of the last one goes. */
  const judgeAnew = (field: Field): void => {
    if (wrong.get(field.name)?.own === true) {
      judge(field);
    } else {
      wrong.delete(field.name);
    }
  };

  // ---- typing

  const put = (field: Field, value: Value, text?: string): void => {
    const { name } = field;
    now = set(now, name, value);
    if (text === undefined) {
      typed.delete(name);
    } else {
      typed.set(name, text);
    }
    judgeAnew(field);
    elsewhere.delete(name);
    moved();
    if (options.each === true && AT_ONCE.has(field.kind)) {
      judge(field);
      if (!wrong.has(name) && isWhole(field, value)) {
        saveOne(field, value).catch(reportError);
      }
    }
    redraw();
  };
  /** Whether a field can be saved by itself. One that brings another that
   *  must be filled in first waits for it. */
  const isWhole = ({ name }: Field, value: Value): boolean => {
    const stored = before ?? {};
    const draft = set(stored, name, value);
    const were = shownIn(entries, stored);
    const names = shownIn(entries, draft);
    return fields.every(
      (one) =>
        !names.has(one.name) ||
        were.has(one.name) ||
        wrongWith(one, at(draft, one.name), words) === undefined,
    );
  };
  /** Makes values of what is typed and is none yet. */
  const settle = (): void => {
    for (const control of owners.values()) {
      control.settle();
    }
  };
  const leaveField = (field: Field): void => {
    const { name } = field;
    if (typeof at(now, name) === "number") {
      typed.delete(name);
    }
    // Whoever only came by is not told to fill it in.
    if (tried || isChanged(field)) {
      left.add(name);
      judge(field);
    }
    redraw();
  };

  // ---- the server's word while one types

  const moved = (): void => {
    turn += 1;
    asked?.abort();
    clearTimeout(timer);
    if (options.check !== undefined) {
      timer = setTimeout(() => {
        ask().catch(reportError);
      }, CHECK_AFTER);
    }
  };
  /** What a check is asked about: no secret, and nothing that is no value. */
  const asking = (): Values => {
    const names = shownNow();
    return only(shapes, now, ({ name, secret }) => {
      const field = byName.get(name);
      return (
        secret !== true && names.has(name) && field !== undefined && isRead(field, at(now, name))
      );
    });
  };
  const ask = async (): Promise<void> => {
    const mine = turn;
    const one = new AbortController();
    asked = one;
    try {
      const found = await options.check?.(asking(), AbortSignal.any([over, one.signal]));
      if (mine === turn && !over.aborted) {
        findings = found ?? {};
        checkedTurn = mine;
        unchecked = false;
        redraw();
      }
    } catch (error) {
      if (mine === turn && !over.aborted) {
        findings = {};
        unchecked = true;
        redraw();
        throw error;
      }
    }
  };

  // ---- saving

  /** What is said of a field where it does not stand. */
  const named = ({ field = "", text }: FieldRefusal): string => {
    const label = byName.get(field)?.label;
    return label === undefined ? text : `${label}: ${text}`;
  };
  /** Puts what is wrong at its field, and what has none above the form. */
  const refuse = (refusals: readonly FieldRefusal[]): void => {
    const names = shownNow();
    general = [];
    for (const refusal of refusals) {
      const { field, text } = refusal;
      if (field !== undefined && names.has(field)) {
        wrong.set(field, { text });
      } else {
        general = [...general, named(refusal)];
      }
    }
  };
  /** The shown fields with an error, in the order they stand. */
  const faults = (): readonly Field[] => {
    const names = shownNow();
    return fields.filter((field) => names.has(field.name) && wrongOf(field) !== undefined);
  };
  /** The list of errors is shown, though it may hold only one. */
  let listing = false;
  const toFault = (): void => {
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
  ): Promise<readonly FieldRefusal[] | "stopped" | undefined> => {
    const mine = era;
    saving = true;
    redraw();
    try {
      for (let tries = 0; tries < TRIES; tries += 1) {
        const kept = make();
        if (kept === undefined) {
          return "stopped";
        }
        const answer = await options.save({ ...out(shapes, kept), version }, over);
        if (over.aborted || mine !== era) {
          return undefined;
        }
        if (answer !== undefined && "refused" in answer) {
          // What was refused may have been put right meanwhile.
          const still = answer.refused.filter(
            ({ field }) =>
              field === undefined || !has(kept, field) || same(at(kept, field), at(now, field)),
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
        take({ ...answer.newer, of });
      }
      return [];
    } finally {
      if (mine === era) {
        saving = false;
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
  /** Whether it was saved. */
  const save = async (): Promise<boolean> => {
    if (before === undefined) {
      return false;
    }
    const mine = era;
    settle();
    tried = true;
    general = [];
    wrong.clear();
    const names = shownNow();
    for (const field of fields.filter(({ name }) => names.has(name))) {
      judge(field);
    }
    // The server has said it of exactly what stands here now.
    if (checkedTurn !== turn) {
      findings = { ...findings, fields: withoutTexts(findings.fields) };
    }
    if (faults().length > 0) {
      toFault();
      return false;
    }
    // As it stands at the press, whatever comes until it is its turn. What
    // is saved by itself already goes there alone.
    const was = before;
    const wanted = [...alone.keys()].reduce(
      (values, name) => set(values, name, at(was, name)),
      now,
    );
    const seen = others;
    const make = (): Values | undefined => {
      const { values, elsewhere: both } = merge(shapes, was, before ?? was, wanted);
      const shown = shownIn(entries, values);
      const sent = only(shapes, values, ({ name }) => shown.has(name));
      const isOver =
        [...both.keys()].some((name) => shown.has(name)) ||
        // Nobody can tell whether theirs has another secret too.
        (seen !== others && changes(secrets, {}, sent).length > 0);
      return isOver ? undefined : sent;
    };
    let done = false;
    pressed = true;
    try {
      await inLine(async () => {
        const answer = await deliver(make);
        if (mine !== era || over.aborted || answer === "stopped") {
          return;
        }
        if (answer === undefined) {
          tried = false;
          listing = false;
          done = true;
          announce(words.saved, "polite", { from: host });
        } else {
          refuse(answer.length > 0 ? answer : [{ text: words.failed }]);
          toFault();
        }
      });
    } catch (error) {
      if (over.aborted) {
        return false;
      }
      if (mine === era) {
        general = [words.failed];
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
  const saveOne = async (field: Field, value: Value): Promise<void> => {
    const { name } = field;
    const mine = era;
    alone.set(name, (alone.get(name) ?? 0) + 1);
    // Where it was changed again, the next one in the line has it.
    const make = (): Values | undefined =>
      before === undefined ||
      elsewhere.has(name) ||
      !same(value, at(now, name)) ||
      !isWhole(field, value)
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
          back(field, value, why);
        }
      });
    } catch (error) {
      if (over.aborted) {
        return;
      }
      if (mine === era) {
        back(field, value);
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
  const back = ({ name, label }: Field, value: Value, why = ""): void => {
    if (!same(value, at(now, name))) {
      return;
    }
    const text = why === "" ? words.failed : why;
    elsewhere.delete(name);
    now = set(now, name, at(before ?? {}, name));
    wrong.set(name, { text });
    moved();
    announce(`${label}: ${text}`, "assertive", { from: host });
  };
  /** Takes what is stored now after a save of `kept` that worked. */
  const saved = (kept: Values, stored: FormShown | undefined): void => {
    const old = before ?? {};
    let theirs = old;
    if (stored === undefined) {
      for (const { name, secret } of shapes) {
        if (has(kept, name)) {
          const value = at(kept, name);
          theirs = set(theirs, name, secret === true ? afterSave(value as Secret) : value);
        }
      }
    } else {
      theirs = marked(shapes, stored.data, stored.secrets);
      ({ version, of = of } = stored);
    }
    hold(merge(shapes, old, theirs, now, kept).values);
    before = theirs;
    for (const { name } of shapes) {
      // What was not sent and still waits keeps what is said of it.
      if (!isChangedAt(name)) {
        wrong.delete(name);
        elsewhere.delete(name);
        left.delete(name);
      }
    }
    general = [];
    forgetTyped();
    moved();
  };
  /** Takes values from outside. What was typed, and what was said of it, goes
   *  where one of them is another. */
  const hold = (values: Values): void => {
    const were = now;
    now = values;
    for (const field of fields) {
      const { name } = field;
      if (!same(at(were, name), at(now, name), true)) {
        typed.delete(name);
        judgeAnew(field);
      }
    }
  };
  /** What was typed is written as its value is, once it is saved and left. */
  const forgetTyped = (): void => {
    const held = focused()?.closest("[data-field]")?.getAttribute("data-field");
    for (const name of [...typed.keys()]) {
      if (name !== held) {
        const field = byName.get(name);
        if (field !== undefined && wrongWith(field, at(now, name), words) === undefined) {
          typed.delete(name);
        }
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
  };
  const take = (shown: FormShown): void => {
    news = undefined;
    const theirs = marked(shapes, shown.data, shown.secrets);
    const isOther = shown.version !== version;
    ({ version } = shown);
    if (before === undefined || shown.of !== of) {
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
      before = theirs;
      clean(theirs);
    } else {
      const merged = merge(shapes, before, theirs, now);
      hold(merged.values);
      before = theirs;
      const told: string[] = [];
      if (isOther) {
        others += 1;
        for (const { path } of changes(secrets, {}, now)) {
          elsewhere.set(path, words.unseen);
        }
      }
      for (const [name, value] of merged.elsewhere) {
        const field = byName.get(name);
        if (field !== undefined) {
          const text = words.elsewhere(sayValue(field, value, words));
          elsewhere.set(name, text);
          if (shownNow().has(name)) {
            told.push(`${field.label}: ${text}`);
          }
        }
      }
      if (told.length > 0) {
        announce(told.join(". "), "polite", { from: host });
      }
      for (const name of [...elsewhere.keys()]) {
        if (!isChangedAt(name)) {
          elsewhere.delete(name);
        }
      }
    }
    moved();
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

  const controlOf = (field: Field): HTMLElement | null => {
    const box = host.querySelector(`[data-field="${CSS.escape(field.name)}"]`);
    return (
      box?.querySelector<HTMLElement>(`#${CSS.escape(idOf(field))}`) ??
      box?.querySelector<HTMLElement>("input:checked:enabled") ??
      box?.querySelector<HTMLElement>(":is(input, button):enabled") ??
      null
    );
  };
  /** Whether the field has something that takes the focus. */
  const focusField = (field: Field): boolean => {
    const control = controlOf(field);
    const group = control?.closest("details");
    if (group !== null && group !== undefined) {
      group.open = true;
    }
    control?.focus();
    control?.scrollIntoView({ block: "nearest" });
    return control !== null && focused() === control;
  };

  const oneField = (field: Field, values: Values): Kid => {
    const { name, label, help } = field;
    const id = idOf(field);
    const text = wrongOf(field);
    const why = field.closed?.(values);
    const note = elsewhere.get(name);
    const described = [
      isSaid(help) && `${id}-help`,
      why !== undefined && `${id}-closed`,
      note !== undefined && `${id}-elsewhere`,
      text !== undefined && `${id}-error`,
    ].filter((one) => one !== false);
    const control = drawControl(field, {
      id,
      value: at(now, name),
      typed: typed.get(name),
      put: (value, was) => {
        put(field, value, was);
      },
      typing: () => {
        leaving.changed();
      },
      own: (one) => {
        owners.set(name, one);
        return () => {
          owners.delete(name);
        };
      },
      props: {
        "aria-invalid": text === undefined ? undefined : "true",
        "aria-required": field.needed === true ? "true" : undefined,
        "aria-describedby": described.length === 0 ? undefined : described.join(" "),
        disabled: why !== undefined,
      },
      closed: findings.fields?.[name]?.closed ?? [],
      words,
    });
    const names: Kid = [
      label,
      field.needed === true && [" ", h("span", { class: "cp-required" }, words.needed)],
    ];
    const under: Kid = [
      isSaid(help) && h("span", { key: "help", class: "cp-help", id: `${id}-help` }, said(help)),
      why !== undefined && h("span", { key: "closed", class: "cp-help", id: `${id}-closed` }, why),
      note !== undefined &&
        h("span", { key: "elsewhere", class: "cp-help", id: `${id}-elsewhere` }, note),
      text !== undefined &&
        h("span", { key: "error", class: "cp-field-error", id: `${id}-error` }, text),
    ];
    const box = {
      key: name,
      "data-field": name,
      on: {
        focusout: (event: Event) => {
          const to = (event as FocusEvent).relatedTarget;
          if (!(event.currentTarget as Element).contains(to as Node | null)) {
            leaveField(field);
          }
        },
      },
    };
    if (field.kind === "yes") {
      return h(
        "div",
        { ...box, class: "cp-field" },
        h("label", { class: "cp-list-row" }, control, h("span", { id: `${id}-label` }, names)),
        under,
      );
    }
    if (isSet(field)) {
      return h(
        "fieldset",
        { ...box, class: field.kind === "secret" ? "cp-field" : "cp-choices" },
        h("legend", { class: "cp-label", id: `${id}-label` }, names),
        control,
        under,
      );
    }
    return h(
      "div",
      { ...box, class: "cp-field" },
      h("label", { class: "cp-label", for: id, id: `${id}-label` }, names),
      control,
      under,
    );
  };

  const oneGroup = (group: Group, inside: readonly Kid[], open: boolean): Kid => {
    const key = `group ${group.group}`;
    const help = isSaid(group.help) && h("p", { class: "cp-help" }, said(group.help));
    return group.folded === true
      ? h(
          "details",
          {
            key,
            open: open ? true : undefined,
          },
          h("summary", null, group.group),
          h("div", { class: "cp-form" }, help, inside),
        )
      : h("fieldset", { key, class: "cp-form" }, h("legend", null, group.group), help, inside);
  };

  const frame = (): void => {
    const names = shownNow();
    const values = shownOf(now);
    const wrongs = faults();
    const listed = listing && wrongs.length + general.length > 0;
    const waiting = changed();
    const warnings = findings.warnings ?? [];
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
              const button = host.querySelector<HTMLButtonElement>("button[type=submit]");
              if (button !== null && !pressed) {
                // Only what was saved ends with the mark of it.
                const rest = new AbortController();
                const press = async (): Promise<void> => {
                  if (!(await save())) {
                    rest.abort();
                  }
                };
                withAsyncFeedback(button, press, {
                  signal: AbortSignal.any([over, rest.signal]),
                }).catch(reportError);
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
                wrongs.map((field) =>
                  h(
                    "li",
                    { key: field.name },
                    h(
                      "a",
                      {
                        href: `#${idOf(field)}`,
                        on: {
                          click: (event) => {
                            event.preventDefault();
                            focusField(field);
                          },
                        },
                      },
                      field.label,
                    ),
                  ),
                ),
              ),
            ),
          ),
        before !== undefined &&
          entries.map((entry) => {
            const inside = (isGroup(entry) ? entry.fields : [entry]).filter(({ name }) =>
              names.has(name),
            );
            const drawn = inside.map((field) => oneField(field, values));
            if (isGroup(entry) && inside.some((field) => wrongOf(field) !== undefined)) {
              opened.add(entry.group);
            }
            return isGroup(entry)
              ? inside.length > 0 && oneGroup(entry, drawn, opened.has(entry.group))
              : drawn;
          }),
        warnings.length > 0 &&
          h(
            "div",
            { key: "warnings", class: "cp-notice", "data-tone": "warning" },
            h("span", {
              class: "cp-icon",
              "data-cp-icon": "triangle-alert",
              "aria-hidden": "true",
            }),
            h(
              "div",
              { "data-part": "body" },
              warnings.map((warning) => h("p", null, named(warning))),
            ),
          ),
        unchecked && h("p", { key: "unchecked", class: "cp-help" }, words.unchecked),
        before !== undefined && foot(waiting),
      ),
    );
    for (const [name, control] of owners) {
      control.update(at(now, name));
    }
    leaving.changed();
  };
  const foot = (waiting: number): Kid => {
    const isOver = [...elsewhere.keys()].some((name) => shownNow().has(name));
    const submit = h(
      "button",
      {
        key: "save",
        class: "cp-button",
        type: "submit",
        "data-variant": "primary",
      },
      isOver ? words.over : (options.submit ?? words.save),
    );
    if (options.submit !== undefined) {
      return h("div", { key: "foot" }, submit);
    }
    return (
      (waiting > 0 || pressed) &&
      h(
        "div",
        { key: "foot", class: "cp-savebar", role: "group", "aria-label": words.unsaved },
        h("span", { "data-part": "count" }, words.changes(waiting)),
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
  const focused = (): Element | null => {
    const held = (host.getRootNode() as Document | ShadowRoot).activeElement;
    return host.contains(held) ? held : null;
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
    for (const [name, control] of owners) {
      if (!shownNow().has(name)) {
        control.settle();
      }
    }
    // While a control is being left, nothing in the form has the focus.
    const held = focused();
    const name = held?.closest("[data-field]")?.getAttribute("data-field");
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
    if (held !== null && focused() === null) {
      const field = byName.get(name ?? "");
      const control = field === undefined ? null : controlOf(field);
      (control ?? host.querySelector("form"))?.focus({ preventScroll: true });
    }
  };

  const leaving = guardLeaving(host, {
    waiting: () => {
      // What is typed and no value yet is a change nobody has counted.
      const pending = [...owners].filter(
        ([name, control]) => control.pending() && !isChangedAt(name),
      );
      return changed() + pending.length;
    },
    drop: discard,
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

/** What a secret is once the server has taken it. */
const afterSave = ({ state, text, clear }: Secret): Secret => ({
  state: clear === true ? "not_set" : text === undefined || text === "" ? state : "set",
});
