/**
 * sections.ts: an app's settings: one page for each section, the settings of
 * the sign-in, and who changed what. The same in every app.
 * @module
 */

import { notice } from "../../src/feedback/notice/notice.js";
import { type Child } from "./draw.js";
import { editor, type Made, type Value } from "./editor.js";
import { at, foreign } from "./entry.js";
import type { Page, View } from "./run.js";
import type { Answer, Shape } from "./screens.js";
import { settingFields, textOf, type Told } from "./setting-fields.js";
import { permissionWords, rows, sheet, type Permission } from "./sheet.js";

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
/** The names of the app's own sections, by the calls it has. */
export const sectionsOf = (page: Page): readonly string[] =>
  Object.keys(page.app.api.CALLS)
    .filter((c) => c.startsWith("settings.get_") && page.may(c))
    .map((c) => c.slice("settings.get_".length));

/** What a copy says of itself, as far as the pages read it. */
export interface Copy {
  readonly name: string;
  readonly version: string;
  readonly made: string;
  readonly files: readonly {
    readonly size: number;
    readonly store?: {
      readonly tables: readonly { readonly id: string; readonly records: number }[];
    } | null;
  }[];
}
/** Whether one of these sections was ever saved in what was copied. The
 *  tables of an app's settings share a name, `library.settings.search`, and
 *  the one that ends in `.history` stands beside them. */
export const copyHolds = (copy: Copy, sections: readonly string[]): boolean =>
  copy.files.some((f) => {
    const tables = f.store?.tables ?? [];
    return tables
      .filter((t) => t.id.endsWith(".history"))
      .map((t) => t.id.slice(0, -"history".length))
      .some((of) => tables.some((t) => t.records > 0 && sections.some((x) => t.id === of + x)));
  });
/** Whether the person may change every part of the app's settings, also one
 *  they do not see. */
export const mayAll = (page: Page): boolean =>
  Object.keys(page.app.api.CALLS)
    .filter((c) => c.startsWith("settings.save_"))
    .every((c) => page.may(c));

/** What is other where a section is one step of several. */
interface Step {
  readonly title: string;
  /** On the button that saves. */
  readonly save: string;
  /** Goes on, once it is saved. */
  readonly next: () => void;
}
/** One section of the app's settings. */
export function sectionView(page: Page, name: string, signal: AbortSignal, step?: Step): View {
  const { said } = page;
  const { say } = said;
  const title = step?.title ?? titleOf(page, name);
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
      ...told.filter((f) => f.restart === true).map((f) => f.path),
    );
    return {
      head: () => {
        s.meta.textContent =
          v.by === ""
            ? say("set.never")
            : say("set.by", { who: foreign(v.by), time: at(v.at, page.lang) });
      },
      tag: now.tag,
      value: v.value,
      fields: settingFields(page, {
        set: name,
        told,
        shape: out?.f?.["value"],
        value: v.value,
        fixed: v.fixed,
        edit: page.may(`settings.save_${name}`),
        signal,
      }),
    };
  };
  const form = editor(page, {
    s,
    signal,
    save: `settings.save_${name}`,
    test: { call: `settings.try_${name}`, good: "set.test_good" },
    restarts,
    read,
    ...(step === undefined ? {} : { step }),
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
  return form.view(title);
}
export const titleOf = (page: Page, name: string): string => {
  const own = page.said.word("set", name);
  return own === name ? name : own;
};

const SIGN_IN: readonly Told[] = [
  { path: "second_factor", kind: "switch" },
  { path: "networks", kind: "list" },
  { path: "idle_there", kind: "minutes", min: 10, max: 10_080 },
  { path: "idle_elsewhere", kind: "minutes", min: 5, max: 1440 },
  { path: "longest_days", kind: "days", min: 1, max: 90 },
  { path: "service", kind: "object" },
  { path: "service.on", kind: "switch" },
  { path: "service.name", kind: "text" },
  { path: "service.issuer", kind: "address" },
  { path: "service.client_id", kind: "text" },
  { path: "service.secret", kind: "secret", for: ["issuer"] },
  { path: "service.only", kind: "switch" },
  { path: "service.new_people", kind: "switch" },
  { path: "service.group", kind: "text" },
];
/** How people sign in: the settings of cplieger/access. */
export function signInSettingsView(page: Page, signal: AbortSignal): View {
  const { say } = page.said;
  const title = say("set.sign_in");
  const s = sheet(page, title, () => form.draw());
  const read = async (): Promise<Made | Answer> => {
    const [a, all] = await Promise.all([
      s.send("sign_in_settings.get"),
      s.send("permissions.list"),
    ]);
    if (!a.ok) {
      return a;
    }
    const hold: Told = {
      path: "service.new_people_hold",
      kind: "choices",
      options: (all.ok ? (all.value as { items: readonly Permission[] }).items : [])
        .filter((p) => !p.grave && p.give_people)
        .map((p) => ({ value: p.name, words: permissionWords(page.said, p) })),
    };
    const { tag, here, public_networks, ...value } = a.value as Value & {
      tag: string;
      here?: string;
      public_networks: readonly string[];
    };
    const more: Child[] = [
      public_networks.length > 0 &&
        notice(
          "warning",
          say("set.public_networks", { networks: public_networks.map(foreign).join(", ") }),
        ),
    ];
    return {
      head: () => {
        s.meta.textContent = say("set.sign_in_lead");
      },
      tag,
      value,
      more,
      fields: settingFields(page, {
        set: "sign_in",
        told: page.admin()
          ? [...SIGN_IN, hold]
          : SIGN_IN.filter((f) => !f.path.startsWith("service")),
        shape: page.app.api.SHAPES["SignInRules"],
        value,
        edit: page.may("sign_in_settings.save"),
        signal,
        notes: {
          networks:
            here === undefined
              ? say("set.here_unseen")
              : say("set.here", { network: foreign(here) }),
        },
      }),
    };
  };
  const form = editor(page, {
    s,
    signal,
    save: "sign_in_settings.save",
    ...(page.admin() ? { test: { call: "sign_in_settings.test", good: "set.test_sign_in" } } : {}),
    read,
  });
  void form.draw();
  return form.view(title);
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
