/**
 * form.ts: the form view: one thing the app has, its state, its button,
 * and its fields to change and save.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { reportErrors, type FreshValue, type ReportedError } from "../../src/forms/form/form.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { place } from "./address.js";
import {
  button,
  chipsField,
  chipsOf,
  choiceField,
  failure,
  glyph,
  h,
  offer,
  severalField,
  textField,
  yesField,
  type Field,
} from "./draw.js";
import {
  factsOf,
  foreign,
  pressed,
  pressButton,
  pressesOf,
  sourceOf,
  stateOf,
  unanswered,
  valuesOf,
  type EntryLook,
  type Fact,
  type Row,
} from "./entry.js";
import type { Suggest } from "./chips.js";
import type { Tokens } from "../../src/forms/tokens/tokens.js";
import type { Draw } from "./run.js";
import { savingForm, type Saving } from "./saving.js";
import { keepFocus } from "./sheet.js";
import type { Screen } from "./screens.js";
import { faultWords } from "./speech.js";

const textsOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const linesOf = (v: unknown): string => (Array.isArray(v) ? v.map(String).join("\n") : "");

interface Spec extends EntryLook {
  readonly back: string;
  readonly read: string;
  readonly save: string;
  readonly title: string;
  readonly facts?: readonly Fact[];
  readonly fields: readonly {
    readonly name: string;
    readonly word: string;
    readonly help?: string;
    readonly long?: true;
    readonly suggest?: Suggest;
  }[];
  /** What the save takes beside them: it goes back as it was read. */
  readonly keeps?: Readonly<Record<string, true>>;
}

export const formView: Draw<Screen> = (page, screen, _url, id, signal) => {
  const spec = screen as unknown as Spec;
  const shapes = page.fields(spec.read);
  let row: Row = {};
  let tag: string | undefined;
  let guard: Saving["guard"] | undefined;
  let done: Saving["done"] | undefined;
  let form: HTMLFormElement | undefined;
  let parts = new Map<string, Field>();
  let lost = false; // a press got no answer, and nothing was read since
  let pressing = false;
  let turn = 0; // which reading counts: only the newest
  let reading = false;
  let sending = false;
  let owed = false; // something changed while it was saved, so read after it

  const back = place(page.app.screens[spec.back]?.path ?? "/");
  const heading = h("h1", { tabindex: "-1" }, page.say("list.loading"));
  const facts = h("p", { class: "cp-meta" });
  const act = h("div", { class: "cp-toolbar" });
  const said = h("div", { class: "cp-stack", "data-gap": "tight" });
  const room = h("div", {});
  const root = h(
    "div",
    { class: "cp-stack cp-page-form" },
    back !== undefined && h("div", {}, page.back(back, glyph("arrow-left"), page.say("page.back"))),
    h("div", { class: "cp-heading-row" }, h("div", {}, heading, facts), act),
    said,
    room,
  );

  const complain = (words: string): void => {
    said.replaceChildren(notice("danger", words));
    announce(words, "assertive");
  };
  /** The fields of chips, once they are live. */
  const live = new Map<string, Tokens>();
  /** The head of the page, drawn again whenever the thing was read again. */
  const head = (): void => {
    const title = foreign(String(row[spec.title]));
    heading.replaceChildren(h("bdi", {}, title));
    document.title = `${title} · ${page.app.name}`;
    const values = valuesOf(page, shapes, row);
    facts.textContent = factsOf(page, shapes, spec.facts, row).join(" · ");
    const offered = lost ? [] : pressesOf(page, spec, row);
    const buttons = offered.map((x) =>
      pressButton(page, x, title, { small: false, runs: pressing }),
    );
    const state = lost ? unanswered(page) : stateOf(page, shapes, spec, row);
    keepFocus(act, () => {
      act.replaceChildren(
        ...[state, ...buttons, sourceOf(page, spec, row)].filter((x) => typeof x === "object"),
      );
    });
    buttons.forEach((b, i) => {
      b.addEventListener("click", () => {
        const press = offered[i]?.press;
        if (pressing || press === undefined) {
          return;
        }
        pressing = true; // one press, one call, however often this is drawn
        head();
        void pressed(page, press, values, row, {
          lost: () => {
            lost = true;
            head();
          },
          again: read,
          say: complain,
        }).finally(() => {
          pressing = false;
          head();
        });
      });
    });
  };

  const control = (f: Spec["fields"][number], v: unknown): Field => {
    const s = shapes[f.name];
    const words = page.say(f.word);
    const help = f.help === undefined ? undefined : page.say(f.help);
    /** The known words of a field, and what it holds, should a newer app
     *  have sent another one: saving must not lose it. */
    const known = (type: string): readonly string[] => [
      ...new Set([...(page.app.api.WORDS[type] ?? []), ...[v ?? []].flat().map(String)]),
    ];
    if (s?.k === "boolean") {
      return yesField(f.name, words, help, v === true);
    }
    if (s?.k === "integer" || s?.k === "number") {
      return textField(f.name, words, help, String(v), "number");
    }
    if (s?.k === "array" && s.i?.r !== undefined) {
      const type = s.i.r;
      const on = new Set((Array.isArray(v) ? v : []).map(String));
      return severalField(
        f.name,
        words,
        help,
        known(type).map((x) => ({ value: x, words: page.word(type, x), on: on.has(x) })),
      );
    }
    if (s?.r !== undefined) {
      const type = s.r;
      return choiceField(
        f.name,
        words,
        help,
        String(v),
        known(type).map((x) => ({ value: x, words: page.word(type, x) })),
      );
    }
    const { suggest } = f;
    if (s?.k === "array" && suggest !== undefined) {
      const { box, list, ...field } = chipsField(words, help, textsOf(v));
      const life = signal;
      void import("./chips.js").then(
        (m) => {
          if (!life.aborted && box.isConnected) {
            // What the app has now: it may have been read again since.
            for (const old of box.querySelectorAll(".cp-token")) {
              old.remove();
            }
            box.prepend(...chipsOf(textsOf(row[f.name])));
            live.set(f.name, m.chips(page, box, list, f.name, suggest, life));
          }
        },
        () => undefined, // it stays as it is, and is saved as it was
      );
      return field;
    }
    if (s?.k === "array") {
      // Several short texts: one on each line.
      const lines = page.said.say("set.one_per_line");
      const more = help === undefined ? lines : `${help} ${lines}`;
      return textField(f.name, words, more, linesOf(v), "long");
    }
    return textField(
      f.name,
      words,
      help,
      typeof v === "string" ? v : "",
      f.long === true ? "long" : "text",
    );
  };
  /** The form's values in the types the call takes. */
  const body = (from: HTMLFormElement): Record<string, unknown> => {
    const data = new FormData(from);
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(spec.keeps ?? {})) {
      out[k] = row[k];
    }
    for (const f of spec.fields) {
      const s = shapes[f.name];
      const typed = data.get(f.name);
      const text = typeof typed === "string" ? typed : "";
      if (s?.k === "boolean") {
        out[f.name] = data.has(f.name);
      } else if (s?.k === "integer" || s?.k === "number") {
        out[f.name] =
          text.trim() === "" ? undefined : Number.isFinite(Number(text)) ? Number(text) : text;
      } else if (s?.k === "array" && f.suggest !== undefined) {
        out[f.name] = live.get(f.name)?.values ?? textsOf(row[f.name]);
      } else if (s?.k === "array") {
        out[f.name] =
          s.i?.r === undefined
            ? text
                .split("\n")
                .map((x) => x.trim())
                .filter((x) => x !== "")
            : data.getAll(f.name);
      } else {
        out[f.name] = text === "" && s?.n === 1 ? null : text;
      }
    }
    return out;
  };
  const freshOf = (r: Row): Record<string, FreshValue> =>
    Object.fromEntries(
      spec.fields.map((f) => {
        const v = r[f.name];
        return [
          f.name,
          typeof v === "boolean"
            ? v
            : Array.isArray(v)
              ? shapes[f.name]?.i?.r === undefined && f.suggest === undefined
                ? linesOf(v)
                : v.map(String)
              : v == null
                ? ""
                : typeof v === "string"
                  ? v
                  : JSON.stringify(v),
        ];
      }),
    );
  /** The saved values as the form takes them, each of them offered. */
  const saved = (): Record<string, FreshValue> => {
    for (const f of spec.fields) {
      const s = shapes[f.name];
      const type = s?.r ?? s?.i?.r;
      const part = parts.get(f.name);
      if (type !== undefined && part !== undefined) {
        for (const v of [row[f.name]].flat()) {
          offer(part, f.name, { value: String(v), words: page.word(type, foreign(String(v))) });
        }
      }
    }
    return freshOf(row);
  };
  const drawForm = (): void => {
    const mayPress = page.may(spec.save);
    parts = new Map(spec.fields.map((f) => [f.name, control(f, row[f.name])]));
    const made = savingForm(
      page.said,
      signal,
      [h("div", { class: "cp-panel" }, ...[...parts.values()].map((p) => p.root))],
      async (from, summary) => {
        sending = true;
        owed ||= reading;
        turn += 1; // what is being read now is older than this save
        reading = false;
        await send(from, summary);
        sending = false;
        if (owed) {
          owed = false;
          void read();
        }
      },
      mayPress,
    );
    form = made.form;
    ({ guard, done } = made);
    const next = made.form;
    room.replaceChildren(next);
  };

  const send = async (from: HTMLFormElement, summary: HTMLElement): Promise<void> => {
    const sent = body(from);
    for (const old of from.querySelectorAll("[data-fault]")) {
      old.remove();
    }
    const a = await page.send(spec.save, { id, body: sent }, tag === undefined ? {} : { tag });
    if (signal.aborted) {
      return;
    }
    if (a.ok) {
      const pressed_ = from.querySelector(".cp-savebar")?.contains(document.activeElement) === true;
      row = a.value as Row;
      tag = a.tag ?? tag;
      if (JSON.stringify(body(from)) === JSON.stringify(sent)) {
        // Nothing was typed meanwhile: each field shows what the app made of
        // it, such as a name without the blanks around it.
        guard?.saved();
        guard?.rebase(saved());
      } else {
        guard?.saved(saved());
      }
      reportErrors(from, [], { summary, heading: () => "" });
      said.replaceChildren();
      head();
      done?.();
      if (pressed_) {
        heading.focus({ preventScroll: true }); // the button is gone
      }
      announce(page.say("form.saved"));
      return;
    }
    if (a.refusal === undefined) {
      // Nobody knows whether it was saved, so it is read again: what the app
      // has now is what was sent, or the changes are still to be saved.
      const now = await page.send(spec.read, { id });
      if (now.ok) {
        row = now.value as Row;
        tag = now.tag;
        guard?.rebase(saved());
        head();
        if (guard?.count === 0) {
          said.replaceChildren();
          done?.();
          announce(page.say("form.saved"));
          return;
        }
      }
      complain(`${page.why(a)} ${page.say("form.not_saved")}`);
      return;
    }
    if (a.code === "changed") {
      const now = await page.send(spec.read, { id });
      if (!now.ok) {
        complain(page.why(now));
        return;
      }
      row = now.value as Row;
      tag = now.tag;
      guard?.rebase(saved());
      head();
      said.replaceChildren(notice("warning", page.say("form.elsewhere")));
      announce(page.say("form.elsewhere"), "assertive");
      return;
    }
    const faults = a.refusal.fields ?? [];
    if (faults.length === 0) {
      complain(page.why(a));
      return;
    }
    const errors: ReportedError[] = faults.map((f) => {
      const name = f.path.replace(/^body\./, "").replace(/[.[].*$/, "");
      const part = parts.get(name);
      const k = shapes[name]?.k;
      const words = faultWords(
        page.said,
        f,
        k === "array" ? "several" : k === "integer" || k === "number" ? "number" : "text",
      );
      const c = part?.control;
      const field =
        c instanceof HTMLInputElement ||
        c instanceof HTMLSelectElement ||
        c instanceof HTMLTextAreaElement
          ? c
          : undefined;
      if (field !== undefined) {
        return { field, message: words };
      }
      if (c === undefined) {
        return { message: words };
      }
      // A group of ticks: said at the group too, as a field's fault is.
      c.append(h("p", { class: "cp-field-error", "data-fault": "" }, glyph("circle-x"), words));
      return { section: c, message: words };
    });
    reportErrors(from, errors, { summary, heading: (n) => page.say("form.wrong", { count: n }) });
  };

  const read = async (): Promise<void> => {
    if (sending) {
      owed = true;
      return;
    }
    const mine = ++turn;
    reading = true;
    const a = await page.send(spec.read, { id }, { signal });
    if (signal.aborted || mine !== turn) {
      return;
    }
    reading = false;
    if (!a.ok) {
      if (form !== undefined) {
        complain(page.why(a));
        return;
      }
      if (a.refusal !== undefined && page.status(a.code) < 500) {
        // Asking again would bring the same answer: the page says it and
        // the way back stands above.
        heading.textContent = page.why(a);
        room.replaceChildren();
        announce(page.why(a));
        return;
      }
      const again = button(page.say("page.again"), { icon: "refresh-cw" });
      again.addEventListener("click", () => void read());
      heading.textContent = page.say("page.not_loaded");
      room.replaceChildren(failure(page.say("page.failed"), page.why(a), again));
      announce(`${page.say("page.failed")} ${page.why(a)}`);
      return;
    }
    const old = row;
    row = a.value as Row;
    lost = false;
    if (form === undefined || guard === undefined) {
      tag = a.tag;
      head();
      drawForm();
      return;
    }
    head();
    if (a.tag === tag) {
      return;
    } // only its state moved, not what a person saved
    tag = a.tag;
    const mineToo = guard.count > 0;
    guard.rebase(saved());
    if (mineToo && JSON.stringify(freshOf(old)) !== JSON.stringify(freshOf(row))) {
      said.replaceChildren(notice("warning", page.say("form.elsewhere")));
    }
  };
  page.hear(
    spec.read,
    (changed) => {
      if (changed === undefined || changed === id) {
        void read();
      }
    },
    signal,
  );
  void read();

  return {
    root,
    title: page.app.name,
    unsaved: () => (guard?.count ?? 0) > 0,
    leave: () => guard?.leave() ?? Promise.resolve(true),
  };
};
