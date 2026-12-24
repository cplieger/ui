/**
 * sections.ts: an app's settings: one page for each section, the settings of
 * the sign-in, and who changed what. The same in every app.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { reportErrors, type ReportedError } from "../../src/forms/form/form.js";
import { button, glyph, h, type Child } from "./draw.js";
import { at, foreign } from "./entry.js";
import type { Page, View } from "./run.js";
import { savingForm, type Saving } from "./saving.js";
import type { Answer, FieldFault, Shape } from "./screens.js";
import { settingFields, textOf, type SettingFields, type Told } from "./setting-fields.js";
import { rows, sheet, type Sheet } from "./sheet.js";
import { faultWords } from "./speech.js";

interface About {
  readonly name: string;
  readonly fields: readonly Told[];
}
interface Now {
  readonly value: Readonly<Record<string, unknown>>;
  readonly at: string;
  readonly by: string;
  readonly fixed: readonly string[];
}
type Value = Readonly<Record<string, unknown>>;

/** The names of the app's own sections, by the calls it has. */
export const sectionsOf = (page: Page): readonly string[] =>
  Object.keys(page.app.api.CALLS)
    .filter((c) => c.startsWith("settings.get_") && page.may(c))
    .map((c) => c.slice("settings.get_".length));

/** What a form of settings is made from, once it was read. */
interface Made {
  readonly fields: SettingFields;
  /** The tag its save sends. */
  readonly tag: string | undefined;
  readonly value: Value;
  /** Said under the fields, such as a network one is in. */
  readonly more?: readonly Child[];
}
interface Settings {
  readonly s: Sheet;
  readonly signal: AbortSignal;
  readonly save: string;
  readonly test: string | undefined;
  readonly restarts: readonly string[];
  readonly read: () => Promise<Made | Answer>;
}
/** The form, its save, its test and what a refusal of either means. */
function settingsForm(
  page: Page,
  spec: Settings,
): { draw: () => Promise<void>; saving: () => Saving | undefined } {
  const { said } = page;
  const { say } = said;
  const { s, signal } = spec;
  let saving: Saving | undefined;
  let life: AbortController | undefined;
  const wrong = (a: Answer, made: Made, form: HTMLFormElement, summary: HTMLElement): void => {
    const faults: readonly FieldFault[] = a.ok ? [] : (a.refusal?.fields ?? []);
    if (faults.length === 0) {
      s.complain(page.why(a));
      return;
    }
    for (const old of form.querySelectorAll("[data-fault]")) {
      old.remove();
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
  const draw = async (): Promise<void> => {
    if ((saving?.guard.count ?? 0) > 0) {
      return; // what is typed is not taken away; the save says when it is old
    }
    const made = await spec.read();
    if (signal.aborted) {
      return;
    }
    if ("ok" in made) {
      s.show([made], () => []);
      return;
    }
    life?.abort();
    life = new AbortController();
    const send = async (
      form: HTMLFormElement,
      summary: HTMLElement,
      tag: string | undefined,
    ): Promise<void> => {
      const sent = made.fields.read();
      const boxes = [...form.children].filter((x) => !x.classList.contains("cp-savebar"));
      for (const x of boxes) {
        x.toggleAttribute("inert", true); // what is typed now would not be sent
      }
      const a = await page.send(spec.save, { body: sent }, tag === undefined ? {} : { tag });
      for (const x of boxes) {
        x.removeAttribute("inert");
      }
      if (signal.aborted) {
        return;
      }
      if (a.ok) {
        const later = spec.restarts.some(
          (p) => JSON.stringify(sent[p]) !== JSON.stringify(made.value[p]),
        );
        saving = undefined;
        await draw();
        s.heading.focus({ preventScroll: true });
        announce(say(later ? "set.saved_restart" : "form.saved"));
        s.trouble.replaceChildren(...(later ? [notice("warning", say("set.saved_restart"))] : []));
        return;
      }
      if (a.code !== "changed") {
        wrong(a, made, form, summary);
        return;
      }
      // Somebody saved other values meanwhile: the person decides whose stay.
      const mine = button(say("set.keep_mine"));
      const theirs = button(say("set.take_theirs"));
      mine.addEventListener("click", () => {
        s.trouble.replaceChildren();
        void spec.read().then((now) => send(form, summary, "ok" in now ? tag : now.tag));
      });
      theirs.addEventListener("click", () => {
        s.trouble.replaceChildren();
        saving = undefined;
        void draw().then(() => {
          s.heading.focus({ preventScroll: true });
        });
      });
      s.trouble.replaceChildren(
        notice("warning", say("set.changed"), {
          action: h("div", { class: "cp-toolbar" }, theirs, mine),
        }),
      );
      announce(say("set.changed"), "assertive");
      theirs.focus();
    };
    s.show([], () => {
      saving = savingForm(
        said,
        AbortSignal.any([signal, life?.signal ?? signal]),
        [...made.fields.roots, ...(made.more ?? [])],
        (form, summary) => send(form, summary, made.tag),
        page.may(spec.save),
      );
      saving.form.className = "cp-page-sections";
      const { form, summary } = saving;
      const test = spec.test;
      s.tools.replaceChildren(
        ...(test !== undefined && page.may(test)
          ? [
              s.press(say("set.test"), {}, async () => {
                const a = await page.send(test, { body: made.fields.read() });
                if (a.ok) {
                  reportErrors(form, [], { summary, heading: () => "" });
                  s.trouble.replaceChildren(notice("success", say("set.test_good")));
                  announce(say("set.test_good"));
                } else {
                  wrong(a, made, form, summary);
                }
              }),
            ]
          : []),
      );
      return [form];
    });
  };
  return { draw, saving: () => saving };
}
/** The view of such a form: a question before what is typed is lost. */
const viewOf = (s: Sheet, title: string, saving: () => Saving | undefined): View => ({
  root: s.root,
  title,
  unsaved: () => (saving()?.guard.count ?? 0) > 0,
  leave: () => saving()?.guard.leave() ?? Promise.resolve(true),
});

/** One section of the app's settings. */
export function sectionView(page: Page, name: string, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  const title = titleOf(page, name);
  const get = `settings.get_${name}`;
  const s = sheet(page, title, () => form.draw());
  const { SHAPES, CALLS } = page.app.api;
  const out: Shape | undefined = SHAPES[CALLS[get]?.out?.r ?? ""];
  const restarts: string[] = [];
  const read = async (): Promise<Made | Answer> => {
    const [all, now] = await Promise.all([s.send("settings.sections"), s.send(get)]);
    if (!all.ok) {
      return all;
    }
    if (!now.ok) {
      return now;
    }
    const about = (all.value as { items: readonly About[] }).items.find((x) => x.name === name);
    const v = now.value as Now;
    const told = about?.fields ?? [];
    restarts.splice(
      0,
      restarts.length,
      ...told.filter((f) => f.restart === true).map((f) => f.path.replace(/[.[].*$/, "")),
    );
    s.meta.textContent =
      v.by === ""
        ? say("set.never")
        : say("set.by", { who: foreign(v.by), time: at(v.at, page.lang) });
    return {
      tag: now.tag,
      value: v.value,
      fields: settingFields(page, name, told, out?.f?.["value"], v.value, v.fixed, signal),
    };
  };
  const form = settingsForm(page, {
    s,
    signal,
    save: `settings.save_${name}`,
    test: `settings.try_${name}`,
    restarts,
    read,
  });
  page.hear(
    get,
    (id) => {
      if (id === undefined || id === name) {
        void form.draw();
      }
    },
    signal,
  );
  void form.draw();
  return viewOf(s, title, form.saving);
}
export const titleOf = (page: Page, name: string): string => {
  const own = page.said.word("set", name);
  return own === name ? name : own;
};

const SIGN_IN: readonly Told[] = [
  { path: "second_factor", kind: "switch" },
  { path: "networks", kind: "list" },
  { path: "fresh_there", kind: "minutes", min: 10, max: 1440 },
  { path: "fresh_elsewhere", kind: "minutes", min: 1, max: 60 },
  { path: "service", kind: "object" },
  { path: "service.on", kind: "switch" },
  { path: "service.name", kind: "text" },
  { path: "service.issuer", kind: "address" },
  { path: "service.client_id", kind: "text" },
  { path: "service.secret", kind: "secret" },
  { path: "service.only", kind: "switch" },
  { path: "service.new_people", kind: "switch" },
];
/** How people sign in: the settings of cplieger/access. */
export function signInSettingsView(page: Page, signal: AbortSignal): View {
  const { say } = page.said;
  const title = say("set.sign_in");
  const s = sheet(page, title, () => form.draw());
  const read = async (): Promise<Made | Answer> => {
    const a = await s.send("sign_in_settings.get");
    if (!a.ok) {
      return a;
    }
    const { tag, here, public_networks, ...value } = a.value as Value & {
      tag: string;
      here?: string;
      public_networks: readonly string[];
    };
    s.meta.textContent = say("set.sign_in_lead");
    const more: Child[] = [
      public_networks.length > 0 &&
        notice(
          "warning",
          say("set.public_networks", { networks: public_networks.map(foreign).join(", ") }),
        ),
    ];
    return {
      tag,
      value,
      more,
      fields: settingFields(
        page,
        "sign_in",
        page.admin() ? SIGN_IN : SIGN_IN.filter((f) => !f.path.startsWith("service")),
        page.app.api.SHAPES["SignInRules"],
        value,
        [],
        signal,
        here === undefined ? {} : { networks: say("set.here", { network: foreign(here) }) },
      ),
    };
  };
  const form = settingsForm(page, {
    s,
    signal,
    save: "sign_in_settings.save",
    test: page.admin() ? "sign_in_settings.test" : undefined,
    restarts: [],
    read,
  });
  void form.draw();
  return viewOf(s, title, form.saving);
}

interface Change {
  readonly path: string;
  readonly old?: unknown;
  readonly new?: unknown;
  readonly secret?: boolean;
}
interface Saved {
  readonly at: string;
  readonly by: string;
  readonly section: string;
  readonly changes: readonly Change[];
}
/** Who changed which setting, the newest first. */
export function changesView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  const shown = (v: unknown): string => {
    if (v === undefined || v === null || v === "") {
      return say("form.nothing");
    }
    if (typeof v === "boolean") {
      return say(v ? "set.yes" : "set.no");
    }
    if (Array.isArray(v)) {
      return v.length === 0 ? say("form.nothing") : v.map(shown).join(", ");
    }
    if (typeof v === "object") {
      const text = Object.entries(v as Value).find(
        ([k, x]) => k !== "id" && typeof x === "string",
      )?.[1];
      return typeof text === "string" ? foreign(text) : "…";
    }
    return foreign(textOf(v));
  };
  /** The words of a path: of each part that has some. */
  const named = (set: string, path: string): string => {
    const parts = path.replace(/\[[^\]]*\]|\{[^}]*\}/g, "").split(".");
    const words = parts.map((name, i) => {
      const key = [set, ...parts.slice(0, i + 1)].join(".");
      const own = said.word("set", key);
      return own === key ? name : own;
    });
    return [titleOf(page, set), ...words].join(" · ");
  };
  const s = sheet(page, say("set.history"), () => read());
  const read = async (): Promise<void> => {
    const a = await s.send("settings.history");
    if (signal.aborted) {
      return;
    }
    s.show([a], () => {
      const saves = ((a.ok ? a.value : undefined) as { items: readonly Saved[] }).items;
      s.meta.textContent = say(saves.length === 0 ? "set.never" : "set.history_lead");
      const lines = saves.flatMap((e) => e.changes.map((c) => ({ e, c })));
      return [
        lines.length > 0 &&
          rows(lines, ({ e, c }) => ({
            title: named(e.section, c.path),
            facts: [
              c.secret === true
                ? say("set.secret_changed")
                : say("set.from_to", { old: shown(c.old), now: shown(c.new) }),
              foreign(e.by),
            ].join(" · "),
            end: at(e.at, page.lang),
          })),
      ];
    });
  };
  page.hear("settings.history", () => void read(), signal);
  void read();
  return { root: s.root, title: say("set.history") };
}
