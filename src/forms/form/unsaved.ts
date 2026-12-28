/**
 * unsaved.ts — the unsaved-changes guard: what a form holds that its saved values do not, and
 * the saved values taken in. `./leaving` asks before the person leaves.
 * @module
 */

import { toggleId } from "../../core/aria-list/aria-list.js";
import {
  changesIn,
  controlsOf,
  holds,
  isTyped,
  resetSelection,
  resetValue,
  textDefault,
} from "./changed.js";
import { type Control, isControl } from "./field-error.js";
import {
  type Piece,
  type Values,
  commitPiece,
  nameless,
  pieceOf,
  piecesIn,
  resetPieces,
  sameValues,
  savedOf,
  watchPieces,
} from "./pieces.js";
import { type LeavingWords, guardLeaving } from "./leaving.js";
import { holdsFocus, refocus } from "./refocus.js";
import { setProp, uid } from "../../core/tree/tree.js";
import { isElement, isTag } from "../../core/realm/realm.js";

/** The guard's words. */
export interface UnsavedWords extends LeavingWords {
  /** The note under a field changed both here and in the latest values,
   *  given the latest value as shown: `""` when it is empty, `null` for a
   *  password. Default "Saved elsewhere as {value}", "Cleared elsewhere",
   *  "Changed elsewhere". */
  readonly elsewhere?: (value: string | null) => string;
}

/** One field's latest saved value: a string for a text field, a single
 *  select or a radio group (`""` for none checked); a boolean for a lone
 *  checkbox; a list for a multiple select, a group of checkboxes, several
 *  fields of one name, or a chips or rows field. */
export type FreshValue = string | boolean | readonly string[];

/** The latest saved values by field name. A name the form lacks is left
 *  out. */
export type FreshValues = Readonly<Record<string, FreshValue>>;

export interface GuardOptions {
  readonly words?: UnsavedWords;
  /** After each change to what waits, with the changed fields in page
   *  order. */
  readonly onChange?: (changes: readonly Element[]) => void;
  /** Whether `to` keeps this form on the page, such as another category of
   *  Settings that the app's router shows beside it: a link there asks
   *  nothing. Default: no address does. */
  readonly within?: (to: URL) => boolean;
  /** Ends the guard: its listeners, its question and its hold on the page's
   *  links. */
  readonly signal?: AbortSignal;
}

export interface Guard {
  /** The changes waiting: each changed field, a radio group once. */
  readonly count: number;
  /** The changed fields in page order: a control, a radio group's checked
   *  radio, or a chips or rows field's box. */
  changes(): readonly Element[];
  /** Counts again after a change no `input` or `change` event carried, such
   *  as a value set from script. */
  update(): void;
  /**
   * After a save: each value becomes its field's default, so Discard and the
   * count start from it. Given `values`, the saved values the answer holds,
   * each field they name takes its value as its default instead and keeps
   * what it holds, so a field changed during the save stays a change, with
   * no note; fields they do not name are left as they are. Throws a
   * `TypeError`, changing nothing, when a value does not fit its field.
   */
  saved(values?: FreshValues): void;
  /** Puts back every saved value, as the form's reset does; a reset that a
   *  listener cancels puts back nothing. */
  discard(): void;
  /**
   * Takes `fresh` as the saved values. A field the person changed keeps
   * their value; every other field takes the fresh one. A field changed
   * both here and in `fresh` also gets a note naming the fresh value, which
   * goes at `saved()` or a discard. Throws a `TypeError`, changing nothing,
   * when a value does not fit its field. Returns the count of changes kept.
   */
  rebase(fresh: FreshValues): number;
  /** Asks before the person leaves this form alone while changes wait;
   *  resolves true to go on, once the changes are discarded, or false to
   *  stay, as when they keep them or a listener cancels the reset. */
  leave(): Promise<boolean>;
}

const DEFAULTS = {
  elsewhere: (v: string | null): string =>
    v === null ? "Changed elsewhere" : v === "" ? "Cleared elsewhere" : `Saved elsewhere as ${v}`,
};

const NOTE = "data-cp-elsewhere";
const guarded = new WeakSet<HTMLFormElement>();

function commitControl(c: Control): void {
  if (isTag(c, "select")) {
    const now = [...c.options].map((o) => o.selected);
    for (const [i, o] of [...c.options].entries()) {
      setProp(o, "defaultSelected", now[i] === true);
    }
    for (const [i, o] of [...c.options].entries()) {
      o.selected = now[i] === true;
    }
  } else if (isTag(c, "input") && (c.type === "checkbox" || c.type === "radio")) {
    const now = c.checked;
    setProp(c, "defaultChecked", now);
    c.checked = now;
  } else if (isTag(c, "input") && c.type === "file") {
    // Saved files are sent, so the field empties, and a file list that
    // follows its change event, such as `./file`'s, empties with it.
    if ((c.files?.length ?? 0) > 0) {
      c.value = "";
      c.dispatchEvent(new Event("change", { bubbles: true }));
    }
  } else {
    setProp(c, "defaultValue", c.value);
  }
}

const isList = (v: unknown): v is readonly string[] =>
  Array.isArray(v) && v.every((s) => typeof s === "string");

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

const labelOf = (el: HTMLInputElement | HTMLOptionElement): string =>
  (isTag(el, "option") ? el.label : (el.labels?.[0]?.textContent ?? el.value)).trim();

interface Plan {
  /** The field the plan writes, where its note goes. */
  readonly anchor: Element;
  /** The controls its note describes. */
  readonly controls: readonly Element[];
  readonly apply: () => void;
  /** Takes the fresh value as the field's default, keeping its value. */
  readonly commit: () => void;
  /** The fresh value as shown, for a field changed both here and there;
   *  null for a password. Absent for no note. */
  readonly shown?: string | null;
}

function wrong(name: string, want: string): TypeError {
  return new TypeError(`${name} needs ${want}`);
}

function planRadios(
  name: string,
  anchor: HTMLInputElement,
  radios: HTMLInputElement[],
  v: FreshValue,
): Plan {
  if (typeof v !== "string") {
    throw wrong(name, "a string");
  }
  const mine = radios.find((r) => r.checked)?.value ?? "";
  const was = radios.find((r) => r.defaultChecked)?.value ?? "";
  const kept = mine !== was;
  const pick = radios.find((r) => r.value === v);
  if (pick === undefined && v !== "") {
    throw wrong(name, 'the value of one of its radios, or "" for none');
  }
  return {
    anchor,
    controls: radios,
    apply: () => {
      const checked = radios.find((r) => r.checked);
      for (const r of radios) {
        setProp(r, "defaultChecked", r === pick);
      }
      for (const r of radios) {
        r.checked = kept ? r === checked : r === pick;
      }
    },
    commit: () => {
      const checked = radios.find((r) => r.checked);
      for (const r of radios) {
        setProp(r, "defaultChecked", r === pick);
      }
      for (const r of radios) {
        r.checked = r === checked;
      }
    },
    ...(kept && v !== was && v !== mine ? { shown: pick === undefined ? "" : labelOf(pick) } : {}),
  };
}

function planChecks(
  name: string,
  anchor: HTMLInputElement,
  boxes: HTMLInputElement[],
  v: FreshValue,
): Plan {
  let on: (box: HTMLInputElement) => boolean;
  if (typeof v === "boolean" && boxes.length === 1) {
    on = () => v;
  } else if (isList(v)) {
    if (!v.every((x) => boxes.some((b) => b.value === x))) {
      throw wrong(name, "the values of its boxes");
    }
    on = (box) => v.includes(box.value);
  } else {
    throw wrong(name, boxes.length === 1 ? "a boolean or a list" : "a list");
  }
  // A box changed both here and in `v` changed the same way, so a box never
  // gets a note.
  return {
    anchor,
    controls: boxes,
    apply: () => {
      for (const b of boxes) {
        const mine = b.checked;
        const kept = mine !== b.defaultChecked;
        setProp(b, "defaultChecked", on(b));
        b.checked = kept ? mine : on(b);
      }
    },
    commit: () => {
      for (const b of boxes) {
        const mine = b.checked;
        setProp(b, "defaultChecked", on(b));
        b.checked = mine;
      }
    },
  };
}

function planSelect(name: string, select: HTMLSelectElement, v: FreshValue): Plan {
  let next: boolean[];
  const options = [...select.options];
  const known = (x: string): boolean => options.some((o) => o.value === x);
  if (select.multiple && isList(v)) {
    if (!v.every(known)) {
      throw wrong(name, "the values of its options");
    }
    next = options.map((o) => v.includes(o.value));
  } else if (!select.multiple && typeof v === "string") {
    if (!known(v)) {
      throw wrong(name, "the value of one of its options");
    }
    next = options.map((o) => o.value === v);
  } else {
    throw wrong(name, select.multiple ? "a list" : "a string");
  }
  const want = resetSelection(select);
  const mine = options.map((o) => o.selected);
  const differs = (a: readonly boolean[], b: readonly boolean[]): boolean =>
    a.some((s, i) => s !== b[i]);
  const kept = differs(mine, want);
  return {
    anchor: select,
    controls: [select],
    apply: () => {
      for (const [i, o] of options.entries()) {
        setProp(o, "defaultSelected", next[i] === true);
      }
      for (const [i, o] of options.entries()) {
        o.selected = (kept ? mine : next)[i] === true;
      }
    },
    commit: () => {
      const now = options.map((o) => o.selected);
      for (const [i, o] of options.entries()) {
        setProp(o, "defaultSelected", next[i] === true);
      }
      for (const [i, o] of options.entries()) {
        o.selected = now[i] === true;
      }
    },
    ...(kept && differs(next, want) && differs(next, mine)
      ? {
          shown: options
            .filter((_, i) => next[i] === true)
            .map(labelOf)
            .join(", "),
        }
      : {}),
  };
}

function planTexts(
  name: string,
  fields: (HTMLInputElement | HTMLTextAreaElement)[],
  v: FreshValue,
): Plan[] {
  let at: (i: number) => string;
  if (typeof v === "string" && fields.length === 1) {
    at = () => v;
  } else if (isList(v)) {
    if (v.length > fields.length) {
      throw wrong(name, `at most ${String(fields.length)} values, one for each field`);
    }
    at = (i) => v[i] ?? "";
  } else {
    throw wrong(name, fields.length === 1 ? "a string" : "a list");
  }
  return fields.map((f, i) => {
    const next = at(i);
    if (isTag(f, "input") && !holds(f, next)) {
      throw wrong(name, `a value a ${f.type} field holds`);
    }
    const mine = f.value;
    const was = isTag(f, "textarea") ? textDefault(f) : resetValue(f);
    const kept = mine !== was;
    return {
      anchor: f,
      controls: [f],
      apply: () => {
        setProp(f, "defaultValue", next);
        f.value = kept ? mine : next;
      },
      commit: () => {
        const now = f.value;
        setProp(f, "defaultValue", next);
        f.value = now;
      },
      ...(kept && next !== was && next !== mine
        ? { shown: isTag(f, "input") && f.type === "password" ? null : next }
        : {}),
    };
  });
}

/** Takes `piece`'s fields with no name as saved, since an answer's values
 *  cannot name them: as `sent` holds them, else as they stand. A piece that
 *  holds a named field `values` leaves out is left whole, as it is. */
function commitNameless(piece: Piece, values: FreshValues, sent?: Values): void {
  const saved = savedOf(piece);
  const keys = [...Object.keys(piece.value()), ...Object.keys(saved)];
  if (keys.some((k) => !nameless(k) && !Object.hasOwn(values, k))) {
    return;
  }
  commitPiece(
    piece,
    Object.fromEntries([
      ...Object.entries(saved).filter(([k]) => !nameless(k)),
      ...Object.entries(sent ?? piece.value()).filter(([k]) => nameless(k)),
    ]),
  );
}

function planPiece(piece: Piece, fresh: FreshValues): Plan | null {
  const value = piece.value();
  const saved = savedOf(piece);
  const nextValue: Record<string, readonly string[]> = { ...value };
  const nextSaved: Record<string, readonly string[]> = { ...saved };
  const shown: string[] = [];
  let touched = false;
  // A rows field with every row removed holds no names, so its saved ones
  // count too.
  for (const name of new Set([...Object.keys(value), ...Object.keys(saved)])) {
    const mine = value[name] ?? [];
    const v = nameless(name) || !Object.hasOwn(fresh, name) ? undefined : fresh[name];
    if (v === undefined) {
      continue;
    }
    if (typeof v !== "string" && !isList(v)) {
      throw wrong(name, "a list");
    }
    const next = typeof v === "string" ? [v] : v;
    const was = saved[name] ?? [];
    touched = true;
    nextSaved[name] = next;
    if (sameList(mine, was)) {
      nextValue[name] = next;
    } else if (!sameList(next, was) && !sameList(next, mine)) {
      shown.push(next.join(", "));
    }
  }
  if (!touched) {
    return null;
  }
  const lost = piece.fits?.(nextSaved) ?? piece.fits?.(nextValue) ?? null;
  if (lost !== null) {
    throw new TypeError(lost);
  }
  return {
    anchor: piece.element,
    controls: [...piece.element.querySelectorAll("input:not([type='hidden']), select, textarea")],
    apply: () => {
      if (!sameValues(nextValue, value)) {
        piece.set(nextValue);
      }
      commitPiece(piece, nextSaved);
    },
    commit: () => {
      commitPiece(piece, nextSaved);
    },
    ...(shown.length > 0 ? { shown: shown.join("; ") } : {}),
  };
}

/** The form's controls of `name` that a value can be written to, disabled
 *  ones included, outside any piece. */
function named(form: HTMLFormElement, name: string): Control[] {
  return [...form.elements].filter(
    (el): el is Control =>
      isControl(el) &&
      isTyped(el) &&
      el.type !== "file" &&
      el.name === name &&
      pieceOf(el) === undefined,
  );
}

function plansFor(form: HTMLFormElement, name: string, v: FreshValue): Plan[] {
  const controls = named(form, name);
  const [first] = controls;
  if (first === undefined) {
    return [];
  }
  const inputs = controls.filter((c): c is HTMLInputElement => isTag(c, "input"));
  if (isTag(first, "input") && inputs.length === controls.length) {
    if (inputs.every((c) => c.type === "radio")) {
      return [planRadios(name, first, inputs, v)];
    }
    if (inputs.every((c) => c.type === "checkbox")) {
      return [planChecks(name, first, inputs, v)];
    }
  }
  if (controls.length === 1 && isTag(first, "select")) {
    return [planSelect(name, first, v)];
  }
  const texts = controls.filter(
    (c): c is HTMLInputElement | HTMLTextAreaElement =>
      isTag(c, "textarea") || (isTag(c, "input") && c.type !== "checkbox" && c.type !== "radio"),
  );
  if (texts.length !== controls.length) {
    throw new TypeError(`${name} names fields of different kinds`);
  }
  return planTexts(name, texts, v);
}

/** Plans the writes of `fresh` into `form`, checking every value first so a
 *  value that does not fit throws before anything changes. */
function plan(form: HTMLFormElement, fresh: FreshValues, verb: string): Plan[] {
  const raw: unknown = fresh;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new TypeError(`${verb} needs an object of values by field name`);
  }
  try {
    const plans: Plan[] = [];
    for (const [name, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v !== "string" && typeof v !== "boolean" && !isList(v)) {
        throw wrong(name, "a string, a boolean or a list of strings");
      }
      plans.push(...plansFor(form, name, v));
    }
    for (const p of piecesIn(form)) {
      const piece = planPiece(p, fresh);
      if (piece !== null) {
        plans.push(piece);
      }
    }
    return plans;
  } catch (e) {
    throw e instanceof TypeError ? new TypeError(`${verb}: ${e.message}`) : e;
  }
}

/** Where a field's note goes: its setting's words, its `.cp-field` or its
 *  fieldset, else after the field or the label around it. */
function placeNote(anchor: Element, note: HTMLElement): void {
  const host = anchor.closest(".cp-field, fieldset, .cp-setting");
  if (host === null) {
    (anchor.closest("label") ?? anchor).after(note);
  } else if (host.matches(".cp-setting")) {
    (host.firstElementChild ?? host).append(note);
  } else {
    host.append(note);
  }
}

/**
 * Guards `form`'s unsaved changes, each field whose value differs from what
 * a reset puts back, so the form's saved values are its defaults. While one
 * waits, a link that leaves the page asks first and a reload gets the
 * browser's prompt; in a `.cp-dialog`, so do Escape, a close command and a
 * close request. Throws a `TypeError` for a form that has a guard already.
 */
export function guardChanges(form: HTMLFormElement, options: GuardOptions = {}): Guard {
  if (guarded.has(form)) {
    throw new TypeError("guardChanges: the form already has a guard");
  }
  const { signal, onChange } = options;
  const words = { ...DEFAULTS, ...options.words };
  const notes = new Map<Element, { note: HTMLElement; controls: readonly Element[] }>();
  let last: readonly Element[] = changesIn(form);
  // Each piece as the last submit sent it, so an edit made while that save
  // is busy stays a change once `saved(values)` takes its nameless fields.
  let sent = new WeakMap<Piece, Values>();
  let stopped = signal?.aborted === true;

  // A discard or a rebase writes many fields; the count follows once, after
  // the last.
  let writing = false;
  const recount = (): void => {
    if (writing) {
      return;
    }
    const now = changesIn(form);
    leaving.changed();
    const moved = now.length !== last.length || now.some((el, i) => el !== last[i]);
    const before = last;
    last = now;
    if (moved) {
      const held = document.activeElement;
      const holding = form.contains(held) && holdsFocus(held);
      onChange?.(now);
      if (holding) {
        refocus(form, held, [...before, ...now]);
      }
    }
  };
  const unnote = (anchor: Element): void => {
    const n = notes.get(anchor);
    if (n !== undefined) {
      for (const c of n.controls) {
        toggleId(c, "aria-describedby", n.note.id, false);
      }
      n.note.remove();
      notes.delete(anchor);
    }
  };
  const clearNotes = (): void => {
    for (const anchor of [...notes.keys()]) {
      unnote(anchor);
    }
  };
  const note = (p: Plan, shown: string | null): void => {
    const el = document.createElement("span");
    el.className = "cp-help";
    el.setAttribute(NOTE, "");
    el.id = uid("elsewhere");
    el.textContent = words.elsewhere(shown);
    placeNote(p.anchor, el);
    for (const control of p.controls) {
      toggleId(control, "aria-describedby", el.id, true);
    }
    notes.set(p.anchor, { note: el, controls: p.controls });
  };

  const discard = (): void => {
    writing = true;
    const seen: { reset?: Event } = {};
    const listening = new AbortController();
    form.addEventListener(
      "reset",
      (e) => {
        seen.reset = e;
      },
      { capture: true, signal: listening.signal },
    );
    // A control named "reset" would shadow the form's own method.
    HTMLFormElement.prototype.reset.call(form);
    listening.abort();
    // Read once the reset's listeners have all run, any of which may cancel it.
    const done = seen.reset !== undefined && !seen.reset.defaultPrevented;
    if (done) {
      resetPieces(form);
      sent = new WeakMap();
    }
    writing = false;
    if (done) {
      clearNotes();
    }
    recount();
  };
  const saved = (values?: FreshValues): void => {
    if (values === undefined) {
      for (const c of controlsOf(form)) {
        commitControl(c);
      }
      for (const p of piecesIn(form)) {
        commitPiece(p);
      }
    } else {
      const plans = plan(form, values, "saved");
      writing = true;
      for (const p of plans) {
        p.commit();
      }
      for (const p of piecesIn(form)) {
        commitNameless(p, values, sent.get(p));
      }
      writing = false;
    }
    sent = new WeakMap();
    clearNotes();
    recount();
  };
  const rebase = (fresh: FreshValues): number => {
    const plans = plan(form, fresh, "rebase");
    writing = true;
    for (const p of plans) {
      unnote(p.anchor);
      p.apply();
      if (p.shown !== undefined) {
        note(p, p.shown);
      }
    }
    writing = false;
    recount();
    return last.length;
  };
  const leaving = guardLeaving(form, {
    waiting: () => changesIn(form).length,
    drop: discard,
    words,
    ...(options.within !== undefined && { within: options.within }),
    ...(signal !== undefined && { signal }),
  });

  const guard: Guard = {
    get count() {
      return changesIn(form).length;
    },
    changes: () => changesIn(form),
    update: recount,
    saved,
    discard,
    rebase,
    leave: () => leaving.leave(),
  };
  if (stopped) {
    return guard;
  }

  guarded.add(form);
  const on = signal === undefined ? {} : { signal };
  form.addEventListener("input", recount, on);
  form.addEventListener("change", recount, on);
  // Captured, so it reads the pieces before a submit listener the page sets on the form does.
  form.addEventListener(
    "submit",
    () => {
      for (const p of piecesIn(form)) {
        sent.set(p, p.value());
      }
    },
    { ...on, capture: true },
  );
  // A field joined by `form=` sends its edits through its own ancestors, not
  // the form's, so they are heard at the document.
  const root = form.ownerDocument;
  const joined = (e: Event): void => {
    const t = e.target;
    if (isElement(t) && isControl(t) && t.form === form && !form.contains(t)) {
      recount();
    }
  };
  root.addEventListener("input", joined, { ...on, capture: true });
  root.addEventListener("change", joined, { ...on, capture: true });
  // A reset fires no input event, so the count follows it a task later, as
  // the pieces it puts back do.
  form.addEventListener(
    "reset",
    (e) => {
      setTimeout(() => {
        if (!e.defaultPrevented && !stopped) {
          clearNotes();
          recount();
        }
      });
    },
    on,
  );
  watchPieces((box) => {
    if (form.contains(box)) {
      recount();
    }
  }, signal);
  signal?.addEventListener(
    "abort",
    () => {
      stopped = true;
      guarded.delete(form);
    },
    { once: true },
  );
  return guard;
}
