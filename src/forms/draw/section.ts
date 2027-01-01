/**
 * section.ts — a section of an app's settings as a form: read, checked while
 * one types, saved whole under its tag, and laid over what somebody else has
 * saved. Its calls are those of storewire's `settingsapi`.
 * @module
 */

import type { EnvelopeRange } from "@cplieger/httpwire";
import type { ClientOpts, ClientResult } from "@cplieger/reactive/fetch";

import { draw, h, release, type Kid } from "../../core/draw/draw.js";
import type { Thing } from "../../core/shown/shown.js";
import { answered, fieldText, inside, tested, textFor } from "./answered.js";
import { fieldsOf, type Entry } from "./fields.js";
import {
  form,
  type Findings,
  type Form,
  type FormOptions,
  type FormShown,
  type Saving,
} from "./form.js";
import { at, type SecretState, type Values } from "./model.js";
import { wordsOf, type FormWords } from "./words.js";

/** A section as its calls answer it. */
export interface SectionView<V> {
  readonly value: V;
  readonly tag: string;
  readonly secrets: Readonly<Record<string, SecretState>>;
  /** What a backup or a file says of it, until somebody saves it. */
  readonly offered?: V;
  /** What is stored and not allowed any more. */
  readonly invalid?: readonly Fault[];
}
interface Fault {
  readonly path: string;
  readonly code: string;
  readonly range?: EnvelopeRange;
}

/** A section as a save sends it, whole. */
export interface SectionBody<V> {
  readonly value: V;
  readonly secrets?: Readonly<Record<string, string>>;
  readonly clear?: readonly string[];
}

/** What a save would refuse, what is closed, and what it warns of. */
export interface SectionFindings {
  readonly fields: Readonly<
    Record<
      string,
      {
        readonly code?: string;
        readonly range?: EnvelopeRange;
        readonly closed?: readonly { readonly value: string; readonly code: string }[];
      }
    >
  >;
  readonly warnings?: readonly {
    readonly code: string;
    readonly field?: string;
    /** The sentence for this one, in place of that of its code in `texts`. */
    readonly text?: string;
  }[];
}

/** The functions of the generated client. */
export interface SectionCalls<V> {
  get(opts?: ClientOpts): Promise<ClientResult<SectionView<V>, string>>;
  save(
    args: { readonly ifMatch: string; readonly body: SectionBody<V> },
    opts?: ClientOpts,
  ): Promise<ClientResult<SectionView<V>, string>>;
  check?(
    args: { readonly body: SectionBody<V> },
    opts?: ClientOpts,
  ): Promise<ClientResult<SectionFindings, string>>;
  /** Tries out what stands in the form, such as whether a server answers, with
   *  the secrets that are stored where none is typed. It gets a button "Test". Where
   *  its answer has a text `help`, that stands beside the button in place of "It
   *  works.", and behind it `said`, the other server's own words. */
  test?(
    args: { readonly body: SectionBody<V> },
    opts?: ClientOpts,
  ): Promise<ClientResult<unknown, string>>;
}

export interface SectionOptions<V> {
  /** The section's name, as a screen reader says it. */
  readonly name: string;
  readonly calls: SectionCalls<V>;
  /** By the names they have in the section's `value`, and a secret by its own. */
  readonly fields: readonly Entry[];
  /** A sentence for each code of the app's own rules, or for a code at one
   *  field: `pattern`, `host.pattern`. */
  readonly texts?: Readonly<Record<string, string>>;
  /** As a form's: a button "Test", with what it answered. */
  readonly test?: NonNullable<FormOptions["test"]>;
  /** As a form's: whether there is anything to test. */
  readonly testable?: NonNullable<FormOptions["testable"]>;
  /** As a form's: a yes or no and a choice are saved as soon as they are made. */
  readonly each?: boolean;
  /** As a form's: why this person can change nothing in it. */
  readonly closed?: string;
  /** As a form's: the button that always stands under it, in place of the bar
   *  that comes with the first change. */
  readonly submit?: string;
  /** As a form's: told once a press of that button has saved. */
  readonly onSaved?: () => Promise<void>;
  /** Whether `to` keeps the section on the page, so a link there asks nothing. */
  readonly within?: (to: URL) => boolean;
  /** Told how many changes wait, each time that is another number. */
  readonly onChange?: (waiting: number) => void;
  /** Told each time the section was read and is shown. */
  readonly onRead?: () => void;
  /** Told what is stored, each time the section comes to know it. */
  readonly onStored?: (value: V) => void;
  readonly words?: FormWords;
  readonly signal?: AbortSignal;
}

export interface Section {
  /** Reads it again, as after somebody else has saved it. What is typed stays. */
  reload(): Promise<void>;
  /** Goes to a field by its name, as a form's `point`. False where it is not
   *  shown, or not read yet. */
  point(name: string): boolean;
  /** Puts values into the fields, or what is made of those that stand there now,
   *  as if a person had typed them: nothing is saved by it. */
  fill(values: Values | ((now: Values) => Values)): void;
  /** Asks before what was typed is lost. True to go on. */
  leave(): Promise<boolean>;
}

const MEMBERS = ["value", "secrets"];

/** What a test that was answered says has to be done, or nothing. */
const wrongIn = (answer: unknown): string => {
  const { help = "", said = "" } = Object(answer) as { help?: unknown; said?: unknown };
  return typeof help !== "string" || help === ""
    ? ""
    : typeof said === "string" && said !== ""
      ? `${help} “${said}”`
      : help;
};

const hasSecret = (entries: readonly Entry[]): boolean =>
  fieldsOf(entries).some(
    (field) => field.kind === "secret" || (field.kind === "rows" && hasSecret(field.fields)),
  );

export function section<V extends object>(host: HTMLElement, options: SectionOptions<V>): Section {
  const { name, calls, texts = {} } = options;
  const words = wordsOf(options.words);
  const signal = options.signal ?? new AbortController().signal;
  const fields = fieldsOf(options.fields);
  if (fields.some((field) => field.kind === "rows" && hasSecret(field.fields))) {
    throw new TypeError(
      `section: "${name}" has a secret in a row. Such a list has calls of its own`,
    );
  }
  let view: SectionView<V> | undefined;
  let hasFailed = false;
  let turn = 0;
  /** Rises when a save begins and when it is over. */
  let saves = 0;
  let made: Form | undefined;

  const saidOf = ({ path, code, range }: Fault): string =>
    textFor(texts, fieldOf(path), code) ??
    fieldText({ path, code, message: words.notAllowed, ...(range && { range }) }, words);
  /** The form's name of a path, without the member it stands in. */
  const fieldOf = (path: string): string => inside(path, MEMBERS) ?? path;
  const take = (now: SectionView<V>, isNewest = true): FormShown => {
    if (isNewest) {
      view = now;
      options.onStored?.(now.value);
    }
    hasFailed = false;
    render();
    return {
      of: name,
      data: now.value as Values,
      secrets: now.secrets,
      version: now.tag,
      wrong: (now.invalid ?? []).map((fault) => ({
        field: fieldOf(fault.path),
        text: saidOf(fault),
      })),
    };
  };
  /** The section is sent whole, and its secrets in a member of their own. */
  const bodyOf = ({ values, whole, clear }: Saving): SectionBody<V> => {
    const secrets: Record<string, string> = {};
    for (const { name: path, kind } of fields) {
      const now = at(values, path);
      if (kind === "secret" && typeof now === "string") {
        secrets[path] = now;
      }
    }
    return {
      value: whole as V,
      ...(Object.keys(secrets).length > 0 && { secrets }),
      ...(clear.length > 0 && { clear }),
    };
  };
  const check = async (asked: Saving, ends: AbortSignal): Promise<Findings> => {
    const result = await calls.check?.({ body: bodyOf(asked) }, { signal: ends });
    if (result?.ok !== true) {
      throw new Error(`section: "${name}" could not be checked`);
    }
    const { fields: found, warnings = [] } = result.data;
    return {
      fields: Object.fromEntries(
        Object.entries(found).map(([path, { code, range, closed = [] }]) => [
          fieldOf(path),
          {
            ...(code !== undefined && { text: saidOf({ path, code, ...(range && { range }) }) }),
            closed: closed.map((one) => ({
              value: one.value,
              text: saidOf({ path, code: one.code }),
            })),
          },
        ]),
      ),
      warnings: warnings.map(({ code, field, text }) => ({
        ...(field !== undefined && { field: fieldOf(field) }),
        text: text ?? saidOf({ path: field ?? "", code }),
      })),
    };
  };
  const tryOut = calls.test?.bind(calls);
  const test: FormOptions["test"] =
    options.test ??
    (tryOut &&
      (async (asked, ends) => {
        const result = await tryOut({ body: bodyOf(asked) }, { signal: ends });
        if (!result.ok && result.failure === "cancelled" && !result.mayHaveRun) {
          return undefined;
        }
        const wrong = result.ok ? wrongIn(result.data) : "";
        return wrong === ""
          ? tested(Promise.resolve(result), {
              at: MEMBERS,
              texts,
              words,
              answer: (): Thing => words.works,
            })
          : { failed: true, answer: [{ icon: "triangle-alert", tone: "warning" }, wrong] };
      }));
  const reload = async (): Promise<void> => {
    turn += 1;
    const mine = turn;
    const had = saves;
    const result = await calls.get({ signal });
    if (mine !== turn || signal.aborted) {
      return;
    }
    if (had !== saves) {
      // It can be older than what that save has stored.
      await reload();
      return;
    }
    if (result.ok) {
      made?.show(take(result.data));
      options.onRead?.();
    } else {
      hasFailed = true;
      render();
    }
  };

  const notice = (key: string, tone: string, text: string, action: string, run: () => void): Kid =>
    h(
      "div",
      { key, class: "cp-notice", "data-tone": tone, role: tone === "danger" ? "alert" : undefined },
      h("span", { class: "cp-icon", "data-cp-icon": "triangle-alert", "aria-hidden": "true" }),
      h("div", { "data-part": "body" }, h("p", null, text)),
      h(
        "button",
        { class: "cp-button", type: "button", "data-size": "sm", on: { click: run } },
        action,
      ),
    );
  const render = (): void => {
    const offered = view?.offered;
    draw(
      host,
      h(
        "div",
        { class: "cp-stack" },
        hasFailed &&
          notice("failed", "danger", words.unopened(name), words.again, () => {
            reload().catch(reportError);
          }),
        view === undefined &&
          !hasFailed &&
          h("p", { key: "reading", class: "cp-help" }, words.loading),
        offered !== undefined &&
          options.closed === undefined &&
          notice("offered", "accent", words.offered, words.fill, () => {
            made?.fill(offered as Values);
          }),
        h("div", {
          key: "form",
          use: (box) => {
            made = form(box as HTMLElement, {
              name,
              fields: options.fields,
              save: (saving, ends, again) => {
                const mine = turn;
                saves += 1;
                return answered(
                  calls.save(
                    { ifMatch: saving.version ?? "", body: bodyOf(saving) },
                    { signal: ends, onAgain: again },
                  ),
                  {
                    // What was read meanwhile is newer than its answer.
                    stored: (now) => take(now, mine === turn),
                    read: () => calls.get({ signal: ends }),
                    at: MEMBERS,
                    texts,
                    words,
                  },
                ).finally(() => {
                  saves += 1;
                });
              },
              ...(calls.check !== undefined && { check }),
              ...(test !== undefined && { test }),
              ...(options.each !== undefined && { each: options.each }),
              ...(options.closed !== undefined && { closed: options.closed }),
              ...(options.testable !== undefined && { testable: options.testable }),
              ...(options.submit !== undefined && { submit: options.submit }),
              ...(options.onSaved !== undefined && { onSaved: options.onSaved }),
              ...(options.within !== undefined && { within: options.within }),
              ...(options.onChange !== undefined && { onChange: options.onChange }),
              words,
              signal,
            });
          },
        }),
      ),
    );
  };
  signal.addEventListener(
    "abort",
    () => {
      release(host);
    },
    { once: true },
  );
  render();
  reload().catch(reportError);
  return {
    reload,
    point: (field) => made?.point(field) ?? false,
    fill: (values) => {
      made?.fill(values);
    },
    leave: () => made?.leave() ?? Promise.resolve(true),
  };
}
