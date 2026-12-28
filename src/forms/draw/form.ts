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
  isSet,
  sayValue,
  wrongWith,
  type ClosedValue,
  type OwnControl,
} from "./kinds.js";
import {
  at,
  changes,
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

export interface FormOptions {
  /** The form's name, as a screen reader says it. */
  readonly name: string;
  readonly fields: readonly Entry[];
  /**
   * Saves. It settles once `show` has brought what is stored, with nothing
   * for a save that worked, with the reasons for one that was refused, or
   * with `newer` where somebody else was faster: `show` has brought theirs
   * then, and the next save writes over it.
   */
  readonly save: (
    saving: Saving,
    signal: AbortSignal,
  ) => Promise<readonly FieldRefusal[] | { readonly newer: true } | undefined>;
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
  readonly of?: string;
  /** What is stored, or what a new thing begins with. */
  readonly data: Values;
  /** For each path of a secret what the server says of it. */
  readonly secrets?: Readonly<Record<string, SecretState>>;
  readonly version?: string;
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
  const byName = new Map(fields.map((field) => [field.name, field]));
  if (byName.size !== fields.length) {
    throw new TypeError(`form: two fields of "${options.name}" have one name`);
  }
  const base = uid("form");
  const idOf = ({ name }: Field): string => `${base}-${name.replaceAll(/[^\w-]/gu, "_")}`;
  const life = new AbortController();
  const over = AbortSignal.any(signal === undefined ? [life.signal] : [signal, life.signal]);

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
  /** News that came while a save was on its way. */
  let saving = false;
  /** Fields that are saved by themselves, while they are. */
  const alone = new Set<string>();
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
  const seen = (): Values => {
    const names = shownNow();
    return only(shapes, now, ({ name }) => names.has(name));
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

  // ---- typing

  const put = (field: Field, value: Value, text?: string): void => {
    const { name } = field;
    const were = shownNow();
    now = set(now, name, value);
    if (text === undefined) {
      typed.delete(name);
    } else {
      typed.set(name, text);
    }
    if ([...were].some((one) => one !== name && !shownNow().has(one))) {
      // What goes out of view keeps what was typed into it.
      settle(name);
    }
    if (wrong.get(name)?.own === true) {
      judge(field);
    } else {
      wrong.delete(name);
    }
    elsewhere.delete(name);
    moved();
    if (options.each === true && AT_ONCE.has(field.kind)) {
      saveOne(field).catch(reportError);
    }
    redraw();
  };
  const settle = (but?: string): void => {
    for (const [name, control] of owners) {
      if (name !== but) {
        control.settle();
      }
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
  const ask = async (): Promise<void> => {
    const mine = turn;
    const one = new AbortController();
    asked = one;
    try {
      const found = await options.check?.(
        out(shapes, seen()).values,
        AbortSignal.any([over, one.signal]),
      );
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

  /** Puts what is wrong at its field, and what has none above the form. */
  const refuse = (refusals: readonly FieldRefusal[]): void => {
    const names = shownNow();
    general = [];
    for (const { field, text } of refusals) {
      if (field !== undefined && names.has(field)) {
        wrong.set(field, { text });
      } else {
        const label = field === undefined ? undefined : byName.get(field)?.label;
        general = [...general, label === undefined ? text : `${label}: ${text}`];
      }
    }
  };
  /** The shown fields with an error, in the order they stand. */
  const faults = (): readonly Field[] => {
    const names = shownNow();
    return fields.filter((field) => names.has(field.name) && wrongOf(field) !== undefined);
  };
  const toFault = (): void => {
    redraw();
    const [first, second] = faults();
    if (first !== undefined && second === undefined && general.length === 0) {
      focusField(first);
    } else {
      host.querySelector<HTMLElement>("[data-part=summary]")?.focus();
    }
  };
  /** Sends `kept`, and takes what the server makes of it. Gives its reasons
   *  where it took nothing. */
  const deliver = async (kept: Values): Promise<readonly FieldRefusal[] | "newer" | undefined> => {
    saving = true;
    redraw();
    try {
      const answer = await options.save({ ...out(shapes, kept), version }, over);
      if (over.aborted) {
        return undefined;
      }
      const refusals = Array.isArray(answer) ? (answer as readonly FieldRefusal[]) : [];
      if (answer === undefined || (Array.isArray(answer) && refusals.length === 0)) {
        saved(kept);
        return undefined;
      }
      return refusals.length > 0 ? refusals : "newer";
    } finally {
      saving = false;
      take(news);
    }
  };
  /** One save at a time: the next begins with what the last has made true. */
  let line: Promise<unknown> = Promise.resolve();
  const inLine = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = line.then(work);
    line = mine.catch(() => undefined);
    return mine;
  };
  let pressed = false;
  const save = async (): Promise<void> => {
    if (pressed || before === undefined) {
      return;
    }
    pressed = true;
    try {
      await inLine(saveAll);
    } catch (error) {
      if (!over.aborted) {
        general = [words.failed];
        toFault();
        throw error;
      }
    } finally {
      pressed = false;
      redraw();
    }
  };
  const saveAll = async (): Promise<void> => {
    if (over.aborted) {
      return;
    }
    settle();
    tried = true;
    general = [];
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
      return;
    }
    const answer = await deliver(seen());
    if (answer === undefined) {
      tried = false;
    } else if (answer !== "newer") {
      refuse(answer);
      toFault();
    }
  };
  /** Saves one field by itself: what is stored, with this one as it is now. */
  const saveOne = async (field: Field): Promise<void> => {
    const { name } = field;
    alone.add(name);
    try {
      await inLine(async () => {
        const value = at(now, name);
        const once = async (): ReturnType<typeof deliver> => {
          if (over.aborted || before === undefined || same(value, at(before, name))) {
            return undefined;
          }
          const draft = set(before, name, value);
          const names = shownIn(entries, draft);
          return deliver(only(shapes, draft, (shape) => names.has(shape.name)));
        };
        let answer = await once();
        // Somebody was faster, with another field: this one is laid over theirs.
        answer = answer === "newer" ? await once() : answer;
        if (answer !== undefined) {
          back(field, answer === "newer" ? words.failed : answer.map((one) => one.text).join(" "));
        }
      });
    } catch (error) {
      if (!over.aborted) {
        back(field, words.failed);
        throw error;
      }
    } finally {
      alone.delete(name);
      redraw();
    }
  };
  /** Shows what is true again, and why. */
  const back = ({ name, label }: Field, text: string): void => {
    now = set(now, name, at(before ?? {}, name));
    wrong.set(name, { text });
    announce(`${label}: ${text}`, "assertive", { from: host });
  };
  /** Takes what is stored now after a save of `kept` that worked. */
  const saved = (kept: Values): void => {
    const stored = news;
    news = undefined;
    const old = before ?? {};
    let theirs = old;
    if (stored === undefined) {
      for (const { name, secret } of shapes) {
        const value = at(kept, name);
        if (value !== undefined) {
          theirs = set(theirs, name, secret === true ? afterSave(value as Secret) : value);
        }
      }
    } else {
      theirs = marked(shapes, stored.data, stored.secrets);
      ({ version } = stored);
    }
    now = merge(shapes, old, theirs, now, kept).values;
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
  /** What was typed no longer stands where a value came from elsewhere. */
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
  const take = (shown: FormShown | undefined): void => {
    news = undefined;
    if (shown === undefined) {
      return;
    }
    const theirs = marked(shapes, shown.data, shown.secrets);
    ({ version } = shown);
    if (before === undefined || shown.of !== of) {
      if (before === undefined) {
        host.replaceChildren();
      }
      ({ of } = shown);
      before = theirs;
      now = theirs;
      typed.clear();
      wrong.clear();
      elsewhere.clear();
      left.clear();
      general = [];
      findings = {};
      tried = false;
    } else {
      const merged = merge(shapes, before, theirs, now);
      for (const { name } of shapes) {
        if (at(merged.values, name) !== at(now, name)) {
          typed.delete(name);
        }
      }
      now = merged.values;
      before = theirs;
      for (const [name, value] of merged.elsewhere) {
        const field = byName.get(name);
        if (field !== undefined) {
          elsewhere.set(name, words.elsewhere(sayValue(field, value, words)));
        }
      }
      if (merged.elsewhere.size > 0) {
        announce(
          [...elsewhere]
            .map(([name, text]) => `${byName.get(name)?.label ?? name}: ${text}`)
            .join(". "),
          "polite",
          { from: host },
        );
      }
      for (const name of [...elsewhere.keys()]) {
        const field = byName.get(name);
        if (field === undefined || !isChanged(field)) {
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
    now = before;
    typed.clear();
    wrong.clear();
    elsewhere.clear();
    left.clear();
    general = [];
    tried = false;
    moved();
    redraw();
  };

  // ---- drawing

  const controlOf = (field: Field): HTMLElement | null => {
    const box = host.querySelector(`[data-field="${CSS.escape(field.name)}"]`);
    return (
      box?.querySelector<HTMLElement>(`#${CSS.escape(idOf(field))}`) ??
      box?.querySelector<HTMLElement>("input:checked, input, button") ??
      null
    );
  };
  const focusField = (field: Field): void => {
    const control = controlOf(field);
    const group = control?.closest("details");
    if (group !== null && group !== undefined) {
      group.open = true;
    }
    control?.focus();
    control?.scrollIntoView({ block: "nearest" });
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
            class: "cp-disclosure",
            // Opened for an error, and never closed under a person's hands.
            open: open ? true : undefined,
          },
          h("summary", null, group.group),
          h("div", { class: "cp-form" }, help, inside),
        )
      : h("fieldset", { key, class: "cp-form" }, h("legend", null, group.group), help, inside);
  };

  const frame = (): void => {
    const names = shownNow();
    const values = only(shapes, now, ({ name }) => names.has(name));
    const wrongs = faults();
    const listed = tried && (wrongs.length > 1 || general.length > 0);
    const waiting = changed();
    const warnings = findings.warnings ?? [];
    draw(
      host,
      h(
        "form",
        {
          class: "cp-form",
          novalidate: true,
          "aria-label": options.name,
          on: {
            submit: (event) => {
              event.preventDefault();
              const button = host.querySelector<HTMLButtonElement>("button[type=submit]");
              if (button !== null && !pressed) {
                withAsyncFeedback(button, save, { signal: over }).catch(reportError);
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
            return isGroup(entry)
              ? inside.length > 0 &&
                  oneGroup(
                    entry,
                    drawn,
                    inside.some((field) => wrongOf(field) !== undefined),
                  )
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
              warnings.map(({ text }) => h("p", null, text)),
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
    const submit = h(
      "button",
      {
        key: "save",
        class: "cp-button",
        type: "submit",
        "data-variant": "primary",
      },
      elsewhere.size > 0 ? words.over : (options.submit ?? words.save),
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
            on: {
              click: discard,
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
      const first = fields.find((one) => shownNow().has(one.name));
      const to = field !== undefined && shownNow().has(field.name) ? field : first;
      if (to !== undefined) {
        controlOf(to)?.focus();
      }
    }
  };

  const leaving = guardLeaving(host, {
    waiting: () => {
      settle();
      return changed();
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
      if (saving) {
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
