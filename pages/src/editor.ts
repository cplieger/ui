/**
 * editor.ts: a form that is saved as a whole, wherever it stands: it shows
 * what the app has, never takes away what is typed, says what a refusal
 * means at the field it is about, and brings two people's changes together.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { reportErrors, type ReportedError } from "../../src/forms/form/form.js";
import { button, glyph, h, type Child } from "./draw.js";
import { merge } from "./merge.js";
import type { Page, View } from "./run.js";
import { A_WHILE, savingForm, type Saving } from "./saving.js";
import type { Answer, FieldFault } from "./screens.js";
import type { Sheet } from "./sheet.js";
import { faultWords } from "./speech.js";

export type Value = Readonly<Record<string, unknown>>;
/** The fields of a form, as whoever made them knows them. */
export interface Fields {
  readonly roots: readonly HTMLElement[];
  readonly read: () => Value;
  /** The control of a fault's path, such as `sites[1].url`. */
  readonly at: (path: string) => HTMLElement | undefined;
}
/** What a form is made from, once it was read. */
export interface Made {
  readonly fields: Fields;
  /** The tag its save sends. */
  readonly tag: string | undefined;
  /** What the fields showed at first. */
  readonly value: Value;
  /** Writes what the head of the page says, when the form is shown. */
  readonly head?: () => void;
  /** Said under the fields. */
  readonly more?: readonly Child[];
  /** What stands under the form and is no part of it. */
  readonly after?: HTMLElement | false;
}
interface Edited {
  readonly s: Sheet;
  readonly signal: AbortSignal;
  readonly save: string;
  /** What the save takes beside its body. */
  readonly input?: object;
  /** The call that tries the values, and what a good try means. */
  readonly test?: { readonly call: string; readonly good: string };
  /** The paths of the fields that work only after a restart. */
  readonly restarts?: readonly string[];
  readonly read: () => Promise<Made | Answer>;
  /** Told what the save answered, before anything else is read. */
  readonly saved?: (value: unknown) => Promise<void>;
  /** One step of several: what its button says, and where it leads once all
   *  is saved and nothing needs to be read here first. */
  readonly step?: { readonly save: string; readonly next: () => void };
}
interface Editor {
  readonly draw: () => Promise<void>;
  /** Drops what is typed: the thing itself is gone. */
  readonly drop: () => void;
  readonly view: (title: string) => View;
}

/** All that a value holds at a path such as `sites[].url`: of a list or a map,
 *  what each of its entries holds. Nothing is nothing, however it is written. */
export function heldAt(value: unknown, path: string): readonly unknown[] {
  if (value === undefined || value === null || value === "") {
    return [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((x) => heldAt(x, path));
  }
  if (path === "") {
    return [value];
  }
  const [step = "", ...rest] = path.split(".");
  const own = (value as Value)[step.replace(/[[{].*$/, "")];
  const below = step.includes("{") ? Object.values((own ?? {}) as Value) : own;
  return heldAt(below, rest.join("."));
}

export function editor(page: Page, spec: Edited): Editor {
  const { said } = page;
  const { say } = said;
  const { s, signal, input = {}, restarts = [] } = spec;
  let saving: Saving | undefined;
  let life: AbortController | undefined;
  let turn = 0; // which reading counts: only the newest
  let sending = false;
  /** Until then it says "Saved.", also when the form is drawn once more for
   *  the change that the save itself was. */
  let saidTill = 0;
  /** The save under way: whether it went well, once that is known. */
  let sent: Promise<boolean> = Promise.resolve(true);
  const typed = (): boolean => (saving?.guard.count ?? 0) > 0;
  /** What stands there is the person's: nothing may take its place. */
  const taken = (): boolean => typed() || sending;
  const WRITTEN = "input:not([type=checkbox], [type=radio]), select, textarea";
  /** Whether somebody is in a field one writes in. A new field in the place of
   *  that one would lose the cursor and what is selected. */
  const entered = (): boolean => {
    const at = document.activeElement?.closest(WRITTEN);
    return at != null && saving?.form.contains(at) === true;
  };
  /** Something newer is there. It waits until nobody is at the form. */
  let owed = false;
  const held = (now: boolean): boolean => {
    const is = taken() || (!now && entered());
    owed ||= is;
    return is;
  };

  const wrong = (a: Answer, made: Made, form: HTMLFormElement, summary: HTMLElement): void => {
    const faults: readonly FieldFault[] = a.ok ? [] : (a.refusal?.fields ?? []);
    for (const old of form.querySelectorAll("[data-fault]")) {
      old.remove();
    }
    if (faults.length === 0) {
      s.complain(page.why(a));
      return;
    }
    const errors = faults.map((f): ReportedError => {
      const field = made.fields.at(f.path.replace(/^body\.?/, ""));
      const message = faultWords(
        said,
        f,
        field instanceof HTMLInputElement && field.inputMode === "numeric" ? "number" : "text",
      );
      if (
        field instanceof HTMLInputElement ||
        field instanceof HTMLSelectElement ||
        field instanceof HTMLTextAreaElement
      ) {
        return { field, message };
      }
      if (field === undefined) {
        return { message };
      }
      field.after(
        h("p", { class: "cp-field-error", "data-fault": "" }, glyph("circle-x"), message),
      );
      return { section: field, message };
    });
    reportErrors(form, errors, { summary, heading: (count) => say("form.wrong", { count }) });
  };

  const send = async (
    made: Made,
    form: HTMLFormElement,
    summary: HTMLElement,
    body: Value,
    tag: string | undefined,
    /** What the app held when these values were put together with it. */
    against: Value = made.value,
  ): Promise<void> => {
    const merged = against !== made.value;
    let answered: (good: boolean) => void = () => undefined;
    sent = new Promise((done) => {
      answered = done;
    });
    sending = true;
    const boxes = [...form.children].filter((x) => !x.classList.contains("cp-savebar"));
    for (const x of boxes) {
      x.toggleAttribute("inert", true); // what is typed now would not be sent
    }
    const a = await page.send(spec.save, { ...input, body }, tag === undefined ? {} : { tag });
    sending = false;
    answered(a.ok);
    if (!a.ok) {
      for (const x of boxes) {
        x.removeAttribute("inert"); // else the new form comes, and what is typed here would be lost
      }
    }
    if (a.ok) {
      await spec.saved?.(a.value); // first of all, and also when the page was left meanwhile
    }
    if (signal.aborted) {
      return;
    }
    if (a.ok) {
      const later = restarts.some(
        (p) => JSON.stringify(heldAt(body, p)) !== JSON.stringify(heldAt(against, p)),
      );
      const words = say(later ? "set.saved_restart" : "form.saved");
      saving = undefined;
      saidTill = later || merged ? 0 : performance.now() + A_WHILE;
      if (spec.step !== undefined && !later && !merged) {
        announce(words);
        spec.step.next();
        return;
      }
      await draw();
      s.heading.focus({ preventScroll: true });
      announce(words);
      s.trouble.replaceChildren(
        ...(merged ? [notice("warning", say("form.both_saved"))] : []),
        ...(later ? [notice("warning", words)] : []),
      );
      return;
    }
    if (a.code !== "changed") {
      wrong(a, made, form, summary);
      return;
    }
    // Somebody saved other values meanwhile: the person decides.
    const both = button(say("form.both"));
    const theirs = button(say("form.theirs"));
    const again = async (then: (now: Made) => Promise<void>): Promise<void> => {
      const now = await spec.read();
      if (signal.aborted) {
        return;
      }
      if ("ok" in now) {
        s.complain(page.why(now)); // what is typed stays until theirs can be shown
        return;
      }
      s.trouble.replaceChildren();
      await then(now);
    };
    both.addEventListener("click", () => {
      void again((now) =>
        send(
          made,
          form,
          summary,
          merge(made.value, made.fields.read(), now.value) as Value,
          now.tag,
          now.value,
        ),
      );
    });
    theirs.addEventListener("click", () => {
      void again(async (now) => {
        saving = undefined;
        await draw(now);
        s.heading.focus({ preventScroll: true });
      });
    });
    s.trouble.replaceChildren(
      notice("warning", say("form.changed"), {
        action: h("div", { class: "cp-toolbar" }, theirs, both),
      }),
    );
    announce(say("form.changed"), "assertive");
    both.focus();
  };

  /** `now` also while somebody is in a field: they gave up what was in it. */
  const draw = async (ready?: Made, now = ready !== undefined): Promise<void> => {
    if (held(now)) {
      return;
    }
    owed = false;
    const mine = ++turn;
    const made = ready ?? (await spec.read());
    // Asked again: somebody may have begun to type meanwhile.
    if (signal.aborted || mine !== turn || held(now)) {
      return;
    }
    if ("ok" in made) {
      life?.abort();
      saving = undefined;
      s.tools.replaceChildren();
      s.show([made], () => []);
      return;
    }
    // While something is pressed this waits, and is asked once more.
    const still = (): boolean => !signal.aborted && mine === turn && !held(now);
    s.show([], () => shown(made), still);
  };
  const shown = (made: Made): readonly (HTMLElement | false)[] => {
    life?.abort();
    life = new AbortController();
    const until = AbortSignal.any([signal, life.signal]);
    let gaveUp = false;
    const onward = (): void => {
      setTimeout(() => {
        // The browser has moved the focus by then.
        if (owed && !until.aborted) {
          void draw(undefined, gaveUp);
        }
        gaveUp = false;
      });
    };
    saving = savingForm(
      said,
      until,
      [...made.fields.roots, ...(made.more ?? [])],
      (form, summary) => send(made, form, summary, made.fields.read(), made.tag),
      page.may(spec.save),
      spec.step?.save,
      () => {
        onward();
      },
    );
    const { form, summary } = saving;
    form.className = "cp-page-sections";
    const rest = saidTill - performance.now();
    if (rest > 0) {
      saving.done(rest);
    }
    form.addEventListener("focusout", onward, { signal: until });
    form.addEventListener(
      "reset",
      () => {
        gaveUp = true;
      },
      { signal: until },
    );
    form.addEventListener(
      "input",
      () => {
        saidTill = 0;
      },
      { signal: until },
    );
    made.head?.();
    const { test } = spec;
    if (test !== undefined && page.may(test.call)) {
      s.tools.replaceChildren(
        s.press(say("set.test"), {}, async () => {
          const a = await page.send(test.call, { body: made.fields.read() });
          if (a.ok) {
            reportErrors(form, [], { summary, heading: () => "" });
            s.trouble.replaceChildren(notice("success", say(test.good)));
            announce(say(test.good));
          } else {
            wrong(a, made, form, summary);
          }
        }),
      );
    }
    return [form, made.after ?? false];
  };
  return {
    draw: () => draw(),
    drop: () => {
      saving = undefined;
    },
    view: (title) => ({
      root: s.root,
      title,
      unsaved: taken,
      leave: async () => {
        if (sending) {
          // What became of it decides: a step that was saved goes on by itself,
          // and what went wrong is said here.
          return (await sent) && spec.step === undefined;
        }
        return saving?.guard.leave() ?? true;
      },
    }),
  };
}
