/**
 * cast.ts — `enhancePollCast()` writes a poll's cast form: a radio row per
 * option, a reason, and one guarded button that stays pending until the
 * app's re-read holds the ballot, reading "Replace your ballot" while the
 * server takes a replace.
 * @module
 * @internal
 */

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { instances, until } from "../../core/lifetime/lifetime.js";
import { announce } from "../../feedback/announce/announce.js";
import { reportErrors, type ReportedError } from "../../forms/form/form.js";
import { enhanceTextarea } from "../../forms/textarea/textarea.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { focusOn } from "../list-row/row.js";
import { checkPoll, optionWords, type OptionWords, type ThreadPoll } from "./poll.js";
import { castFailed, wordsOf, type ThreadWords } from "./words.js";

/** What a cast sends. */
export interface Ballot {
  readonly choice: string;
  /** The reason as typed, "" for none. */
  readonly body: string;
  /** Whether it replaces the reader's live ballot. */
  readonly replace: boolean;
}

export interface PollCastOptions {
  /** Casts or replaces the ballot and reads the poll again, resolving with
   *  the re-read. Its signal aborts with the module's. */
  readonly cast: (ballot: Ballot, signal: AbortSignal) => Promise<ThreadPoll>;
  /** The reason's limit, as `measure` counts it, such as the server's
   *  body limit with `utf8Length`; with `max` its count shows. */
  readonly reason?: { readonly max?: number; readonly measure?: (text: string) => number };
  readonly option?: OptionWords;
  readonly words?: ThreadWords;
  /** Ends a cast under way and the form's wiring; what is written stays. */
  readonly signal?: AbortSignal;
}

const record = instances();
let seq = 0;

function danger(): HTMLDivElement {
  const notice = document.createElement("div");
  notice.className = "cp-notice";
  notice.dataset["tone"] = "danger";
  notice.hidden = true;
  const body = document.createElement("div");
  body.dataset["part"] = "body";
  notice.append(glyph("circle-x"), body);
  return notice;
}

function castIn(form: HTMLFormElement, w: Required<ThreadWords>): HTMLParagraphElement {
  const line = document.createElement("p");
  line.dataset["part"] = "cast";
  line.textContent = w.castIn;
  form.hidden = false;
  form.replaceChildren(line);
  return line;
}

/**
 * Writes the cast form into `form` for an open poll the reader may cast
 * in: a hidden notice and summary, a `fieldset.cp-choices` of `.cp-radio`
 * rows in declared order, a `textarea.cp-input` for the reason, with its
 * `.cp-textarea-count` given a `max`, and one primary submit button. The
 * form opens holding the reader's ballot. Once their ballot can no longer
 * be replaced it holds only `words.castIn`, and for a closed poll nothing,
 * hidden. A send with no choice, or a reason past `max`, shows its error
 * and casts nothing; one that fails, or whose re-read lacks the ballot,
 * shows `words.castFailed` in the notice. A second call rewrites the form
 * and ends the first's wiring.
 * @throws {TypeError} for an element that is not a form, or a TypeError or
 * RangeError for a poll `checkPoll` refuses, before any write.
 */
export function enhancePollCast(
  form: HTMLFormElement,
  poll: ThreadPoll,
  options: PollCastOptions,
): void {
  if (!(form instanceof HTMLFormElement)) {
    throw new TypeError("thread: the cast form is not a <form>");
  }
  checkPoll(poll);
  const life = record.replace(form, options.signal);
  if (life === null) {
    return;
  }
  const w = wordsOf(options.words);
  const { mine } = poll;
  if (poll.state === "closed") {
    form.hidden = true;
    form.replaceChildren();
    return;
  }
  if (mine !== undefined && mine.replaceBy === undefined) {
    castIn(form, w);
    return;
  }
  const id = `cp-poll-${String(++seq)}`;
  const notice = danger();
  const summary = danger();
  const set = document.createElement("fieldset");
  set.className = "cp-choices";
  const legend = document.createElement("legend");
  legend.className = "cp-label";
  legend.textContent = w.choose;
  set.append(legend);
  const radios = poll.options.map(({ option }) => {
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.className = "cp-radio";
    radio.name = id;
    radio.value = option;
    radio.defaultChecked = option === mine?.choice;
    const words = document.createElement("span");
    words.textContent = optionWords(options.option, option);
    const row = document.createElement("label");
    row.className = "cp-list-row";
    row.append(radio, words);
    set.append(row);
    return radio;
  });
  const field = document.createElement("div");
  field.className = "cp-field";
  const label = document.createElement("label");
  label.className = "cp-label";
  label.htmlFor = `${id}-reason`;
  label.textContent = w.reason;
  const area = document.createElement("textarea");
  area.className = "cp-input";
  area.id = `${id}-reason`;
  area.name = "body";
  area.defaultValue = mine?.body ?? "";
  field.append(label, area);
  const { max, measure = (text: string) => text.length } = options.reason ?? {};
  let count: HTMLSpanElement | undefined;
  if (max !== undefined) {
    count = document.createElement("span");
    count.className = "cp-textarea-count";
    count.id = `${id}-count`;
    field.append(count);
  }
  const button = document.createElement("button");
  button.type = "submit";
  button.className = "cp-button";
  button.dataset["variant"] = "primary";
  const roll = document.createElement("span");
  roll.className = "cp-roll";
  let replace = mine !== undefined;
  roll.textContent = replace ? w.replace : w.cast;
  button.append(glyph("spinner-arc", "busy"), roll);
  const send = document.createElement("div");
  send.append(button);
  form.noValidate = true;
  form.hidden = false;
  form.replaceChildren(notice, summary, set, field, send);
  enhanceTextarea(area, {
    measure,
    submitOnModEnter: true,
    signal: life,
    ...(max === undefined ? {} : { max }),
    ...(count === undefined ? {} : { count }),
  });
  const cycle = enhanceConfirm(button, { busy: w.castBusy, done: false, signal: life });
  const report = (errors: readonly ReportedError[]): void => {
    reportErrors(form, errors, { summary, notice, heading: w.castFix });
  };
  const landed = (next: ThreadPoll): void => {
    if (next.state === "open" && next.mine?.replaceBy !== undefined) {
      replace = true;
      for (const radio of radios) {
        radio.defaultChecked = radio.value === next.mine.choice;
        radio.checked = radio.defaultChecked;
      }
      area.defaultValue = area.value;
      cycle.setRest(w.replace);
      announce(w.castIn);
      return;
    }
    const focused = form.contains(document.activeElement);
    const line = castIn(form, w);
    if (focused) {
      focusOn(line);
    } else {
      announce(w.castIn);
    }
  };
  let busy = false;
  form.addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      if (busy) {
        return;
      }
      const chosen = radios.find((r) => r.checked);
      const errors: ReportedError[] = [];
      const [first] = radios;
      if (chosen === undefined && first !== undefined) {
        errors.push({ field: first, message: w.chooseOne });
      }
      if (max !== undefined && measure(area.value) > max) {
        errors.push({ field: area, message: w.reasonLong });
      }
      report(errors);
      if (chosen === undefined || errors.length > 0) {
        return;
      }
      const ballot: Ballot = { choice: chosen.value, body: area.value, replace };
      let next: ThreadPoll | undefined;
      busy = true;
      void cycle
        .run(async () => {
          next = checkPoll(await options.cast(ballot, life));
        })
        .then(
          (ran) => {
            if (!ran || life.aborted || next === undefined) {
              return;
            }
            if (next.mine?.choice === ballot.choice) {
              landed(next);
            } else {
              report([{ message: castFailed(w.castFailed, undefined) }]);
            }
          },
          (err: unknown) => {
            if (!life.aborted) {
              report([{ message: castFailed(w.castFailed, err) }]);
            }
          },
        )
        .finally(() => {
          busy = false;
        });
    },
    until(life),
  );
}
