/**
 * upkeep.ts: the pages for whoever runs the app: everybody's keys, the
 * security log, background jobs and copies. The same in every app.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { place } from "./address.js";
import { h, link, mark, type Child } from "./draw.js";
import { at, foreign } from "./entry.js";
import { keyFacts, keyState, type Key } from "./keys.js";
import type { Person } from "./people.js";
import type { Page, View } from "./run.js";
import type { Tone } from "./screens.js";
import { copyHolds, mayAll, sectionsOf, type Copy } from "./sections.js";
import { every, permissionWords, rows, section, sheet, small } from "./sheet.js";
import { inWindow } from "./window.js";

/** The names of the people behind numbers, where one may see them. */
export async function names(page: Page): Promise<(id: number | undefined) => string> {
  const all = page.may("people.list")
    ? new Map(
        ((await every(page, "people.list")).items as readonly Person[]).map((p) => [
          p.id,
          foreign(p.name),
        ]),
      )
    : new Map<number, string>();
  const { say } = page.said;
  return (id) =>
    id === undefined
      ? say("log.server")
      : (all.get(id) ?? say(all.size === 0 ? "log.somebody" : "log.gone"));
}

export function keysView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  const read = async (): Promise<void> => {
    const [a, whose] = await Promise.all([every(page, "keys.list"), names(page)]);
    if (signal.aborted) {
      return;
    }
    s.show([a.answer], () => {
      const keys = a.items as readonly Key[];
      s.meta.textContent = say("keys.count", { count: keys.length });
      return [
        keys.length > 0 &&
          rows(keys, (k) => {
            const name = foreign(k.name);
            const to = place(`${page.settings}/keys/${String(k.id)}`);
            return {
              title:
                to === undefined
                  ? h("bdi", {}, name)
                  : link(to, { "data-open": "" }, h("bdi", {}, name)),
              facts: `${whose(k.person)} · ${keyFacts(said, k)}`,
              end: keyState(said, k, signal),
            };
          }),
      ];
    });
  };
  const s = sheet(page, say("keys.title"), read);
  page.hear("keys.list", () => void read(), signal);
  void read();
  return { root: s.root, title: say("keys.title") };
}

interface LogLine {
  readonly id: number;
  readonly when: string;
  readonly what: string;
  readonly by: { readonly person?: number; readonly key?: number };
  /** As they were called then. */
  readonly by_name?: string;
  readonly by_key?: string;
  /** Whose key it was before it was taken over. */
  readonly was_name?: string;
  /** What somebody or a key may do since then, and what no more. */
  readonly gained?: readonly string[];
  readonly lost?: readonly string[];
  readonly from?: string;
  readonly person?: number;
  readonly name?: string;
}
const PAGE = 100;
/** What a line of the log is worth a look for. */
const WARN = new Set([
  "sign_in.paused",
  "recovery_code.used",
  "code.made",
  "passkey.count_went_back",
  "sign_in.settings",
]);
export function logView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  let lines: LogLine[] = [];
  let next: string | null = null;
  let whose = (_: number | undefined): string => "";
  const fetch_ = async (from: string | null): Promise<void> => {
    const [a, who] = await Promise.all([
      s.send("log.list", { limit: PAGE, ...(from === null ? {} : { next: from }) }),
      from === null ? names(page) : whose,
    ]);
    if (signal.aborted) {
      return;
    }
    whose = who;
    s.show([a], () => {
      const got = (a.ok ? a.value : undefined) as { items: LogLine[]; next: string | null };
      lines = from === null ? got.items : [...lines, ...got.items];
      ({ next } = got);
      s.meta.textContent = say("log.lead");
      return [
        rows(lines, (l) => {
          const about = l.name === undefined ? "" : foreign(l.name);
          const known = said.word("log", l.what);
          const who = l.by.person === undefined ? whose(undefined) : foreign(l.by_name ?? "");
          // Whose key it became is the one who took it, and that is the news.
          const self =
            l.by.person === l.person && l.by.key === undefined && l.what !== "key.taken_over";
          const by = self
            ? ""
            : l.by_key === undefined || l.by_key === ""
              ? say("log.by", { who: who === "" ? whose(l.by.person) : who })
              : say("log.by_key", { who, key: foreign(l.by_key) });
          // Their words hold commas themselves.
          const rights = (all: readonly string[]): string =>
            all
              .map((x) =>
                x === "admin"
                  ? say("people.is_admin")
                  : permissionWords(said, { name: x, about: x }),
              )
              .join("; ");
          const { gained = [], lost = [] } = l;
          return {
            title: known === l.what ? foreign(l.what) : known,
            facts: [
              about,
              by,
              l.was_name === undefined ? "" : say("log.was", { name: foreign(l.was_name) }),
              foreign(l.from ?? ""),
              gained.length === 0 ? "" : say("log.gained", { what: rights(gained) }),
              lost.length === 0 ? "" : say("log.lost", { what: rights(lost) }),
            ]
              .filter((x) => x !== "")
              .join(" · "),
            end: h(
              "span",
              { class: "cp-cluster" },
              WARN.has(l.what) && mark("warning", say("log.look")),
              at(l.when, page.lang),
            ),
          };
        }),
        next !== null &&
          h(
            "div",
            {},
            s.press(say("log.older"), {}, () => fetch_(next)),
          ),
      ];
    });
  };
  const s = sheet(page, say("log.title"), () => fetch_(null));
  void fetch_(null);
  return { root: s.root, title: say("log.title") };
}

interface Job {
  readonly id: string;
  readonly kind: string;
  readonly target?: string;
  readonly state: string;
  readonly phase?: string;
  readonly code?: string;
  readonly done: number;
  readonly total: number;
  readonly asked: string;
  readonly started?: string;
  readonly ended?: string;
}
const GOES = new Set(["waiting", "running", "stopping", "saving"]);
const LOOKS: Readonly<Record<string, Tone>> = {
  done: "success",
  partly: "warning",
  failed: "danger",
  interrupted: "warning",
};
export function jobsView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  /** What a job does, in the app's words. */
  const what = (j: { readonly kind: string; readonly target?: string }): string =>
    [said.word("job", j.kind), foreign(j.target ?? "")].filter((x) => x !== "").join(": ");
  const row = (j: Job): ReturnType<Parameters<typeof rows<Job>>[1]> => {
    const name = what(j);
    const goes = GOES.has(j.state);
    const state = said.word("job.state", j.state);
    const why = j.code === undefined || j.code === "" ? "" : said.word("job.code", j.code);
    return {
      title: name,
      facts: [
        goes && j.phase !== undefined && j.phase !== "" ? said.word("job.phase", j.phase) : "",
        goes && j.total > 0 ? say("job.progress", { done: j.done, total: j.total }) : "",
        why,
        j.ended === undefined ? "" : at(j.ended, page.lang),
      ]
        .filter((x) => x !== "")
        .join(" · "),
      end: mark(goes ? "waiting" : (LOOKS[j.state] ?? "neutral"), state),
      act:
        goes &&
        j.state !== "stopping" &&
        j.state !== "saving" &&
        page.may("jobs.cancel") &&
        s.press(say("job.cancel"), small(name, say("job.cancel")), () =>
          s.change("jobs.cancel", { id: j.id }, say("job.cancelling")),
        ),
    };
  };
  const read = async (): Promise<void> => {
    const a = await s.send("jobs.list");
    if (signal.aborted) {
      return;
    }
    s.show([a], () => {
      const { items, schedule } = (a.ok ? a.value : undefined) as {
        items: readonly Job[];
        schedule: readonly { kind: string; target?: string; next: string }[];
      };
      const now = items.filter((j) => GOES.has(j.state));
      const ended = items.filter((j) => !GOES.has(j.state));
      s.meta.textContent = say("job.now", { count: now.length });
      return [
        now.length > 0 && section(say("job.running"), undefined, rows(now, row)),
        schedule.length > 0 &&
          section(
            say("job.next"),
            undefined,
            rows(schedule, (p) => ({ title: what(p), facts: at(p.next, page.lang) })),
          ),
        ended.length > 0 && section(say("job.ended"), undefined, rows(ended, row)),
      ];
    });
  };
  const s = sheet(page, say("job.title"), read);
  page.hear("jobs.list", () => void read(), signal);
  void read();
  return { root: s.root, title: say("job.title") };
}

interface CopyList {
  readonly items: readonly Copy[];
  readonly failed?: string | null;
  readonly last_restore?: {
    readonly state: string;
    readonly copy: string;
    readonly placed: string;
    readonly ended?: string | null;
  } | null;
}
export function copiesView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  const size = (bytes: number): string => {
    const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;
    const step = Math.min(units.length - 1, Math.floor(Math.log10(Math.max(bytes, 1)) / 3));
    return new Intl.NumberFormat(page.lang, {
      style: "unit",
      unit: units[step] ?? "byte",
      unitDisplay: "short",
      maximumSignificantDigits: 3,
    }).format(bytes / 1000 ** step);
  };
  /** The app ends and comes back with the copy: said until it is there. */
  let placed: string | undefined;
  const restore = async (c: Copy): Promise<void> => {
    const time = at(c.made, page.lang, true); // two may be of one minute
    const why = say("copy.restore_why", { time });
    const some = page.may("settings.from_copy") && mayAll(page) && copyHolds(c, sectionsOf(page));
    const alone = h("input", { class: "cp-radio", type: "radio", name: "what" });
    alone.checked = some;
    const choice = (box: HTMLInputElement, words: string, more: string): HTMLElement =>
      h(
        "label",
        { class: "cp-list-row" },
        box,
        h("span", { class: "cp-cell-stack" }, h("span", {}, words), h("small", {}, more)),
      );
    let changes: number | undefined;
    const did = await inWindow(said, {
      title: say("copy.restore_ask", { time }),
      body: () => [
        some
          ? h(
              "fieldset",
              { class: "cp-choices" },
              h("legend", {}, say("copy.what")),
              choice(alone, say("copy.settings"), say("copy.settings_why")),
              choice(
                h("input", { class: "cp-radio", type: "radio", name: "what" }),
                say("copy.all"),
                why,
              ),
            )
          : h("p", {}, why),
        h("p", {}, say("copy.restore_not")),
      ],
      go: say("copy.restore"),
      danger: true,
      send: async () => {
        if (alone.checked) {
          const back = await s.send("settings.from_copy", { name: c.name });
          if (!back.ok) {
            return page.why(back);
          }
          changes = (back.value as { changes: readonly unknown[] }).changes.length;
          return undefined;
        }
        const a = await s.send("copies.restore", { name: c.name });
        if (!a.ok) {
          return page.why(a);
        }
        placed = (a.value as { until: string }).until;
        return undefined;
      },
    });
    if (did && changes !== undefined) {
      const words = say("copy.settings_back", { count: changes });
      const to = page.may("settings.history") ? place(`${page.settings}/changes`) : undefined;
      announce(words);
      s.trouble.replaceChildren(
        notice(
          "success",
          words,
          to === undefined
            ? {}
            : { action: link(to, { class: "cp-button" }, say("copy.settings_see")) },
        ),
      );
    } else if (did) {
      announce(say("copy.restarts"));
      s.room.replaceChildren(notice("warning", say("copy.restarts")));
    }
  };
  const read = async (): Promise<void> => {
    const a = await s.send("copies.list");
    if (signal.aborted) {
      return;
    }
    if (!a.ok && placed !== undefined && Date.parse(placed) > Date.now()) {
      setTimeout(() => void read(), 2000); // it is just restarting
      return;
    }
    placed = undefined;
    s.show([a], () => {
      const { items, failed, last_restore: last } = (a.ok ? a.value : undefined) as CopyList;
      const newest = items[0];
      s.meta.textContent =
        newest === undefined
          ? say("copy.none")
          : say("copy.newest", { time: at(newest.made, page.lang) });
      const told: Child[] = [];
      if (failed != null) {
        told.push(notice("danger", say("copy.failed", { time: at(failed, page.lang) })));
      }
      if (last != null) {
        const tone =
          last.state === "done" ? "success" : last.state === "waiting" ? "neutral" : "danger";
        const time = at(last.ended ?? last.placed, page.lang);
        const words = `${said.word("copy.state", last.state)} ${time}`;
        const back = s.press(say("copy.take_back"), { small: true }, () =>
          s.change("copies.take_back", {}, say("copy.taken_back")),
        );
        told.push(
          notice(
            tone,
            words,
            last.state === "waiting" && page.may("copies.take_back") ? { action: back } : {},
          ),
        );
      }
      return [
        told.length > 0 && h("div", { class: "cp-stack", "data-gap": "tight" }, ...told),
        items.length > 0 &&
          rows(items, (c) => {
            const time = at(c.made, page.lang, true); // two may be of one minute
            return {
              title: time,
              facts: [
                say("page.version", { version: foreign(c.version) }),
                size(c.files.reduce((n, f) => n + f.size, 0)),
              ].join(" · "),
              act: h(
                "div",
                { class: "cp-toolbar" },
                page.may("copies.check") &&
                  s.press(say("copy.check"), small(time, say("copy.check")), () =>
                    s.change("copies.check", { name: c.name }, say("copy.good")),
                  ),
                // One at a time: another would be refused while a copy waits.
                last?.state !== "waiting" &&
                  page.may("copies.restore") &&
                  s.press(say("copy.restore"), small(time, say("copy.restore")), () => restore(c)),
              ),
            };
          }),
      ];
    });
  };
  const s = sheet(page, say("copy.title"), read);
  if (page.may("copy.start")) {
    s.tools.append(
      s.press(say("copy.make"), { icon: "save" }, () =>
        s.change("copy.start", {}, say("copy.making")),
      ),
    );
  }
  page.hear("copies.list", () => void read(), signal);
  // A copy is made by a job: when one ends there may be a new one.
  page.hear("jobs.list", () => void read(), signal);
  void read();
  return { root: s.root, title: say("copy.title") };
}
