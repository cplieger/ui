/**
 * problems.ts: what is wrong right now: the sign in the app's bar, and the
 * page behind it. The same in every app.
 * @module
 */

import { place } from "./address.js";
import { glyph, h, link, mark } from "./draw.js";
import { at, foreign } from "./entry.js";
import type { Page, View } from "./run.js";
import { rows, sheet } from "./sheet.js";

interface Problem {
  readonly code: string;
  readonly id?: string;
  readonly grave: boolean;
  readonly since: string;
  readonly values?: Readonly<Record<string, string>>;
}
interface Problems {
  readonly items: readonly Problem[];
  readonly kinds: readonly {
    readonly code: string;
    readonly about: string;
    readonly where?: string;
  }[];
}
const PROBLEMS = "/settings/problems";

/** The page on which a call or a section of the settings is found. */
function repairAt(page: Page, where: string | undefined): string | undefined {
  if (where === undefined || where === "") {
    return undefined;
  }
  if (page.may(`settings.get_${where}`)) {
    return `/settings/app/${where}`;
  }
  const kin: Readonly<Record<string, string>> = {
    people: "people",
    keys: "keys",
    copies: "copies",
    copy: "copies",
    jobs: "jobs",
    sign_in_settings: "sign-in",
  };
  const to = page.may(where) ? kin[where.replace(/\..*$/, "")] : undefined;
  return to === undefined ? undefined : `/settings/${to}`;
}

export function problemsView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  const s = sheet(page, say("problem.title"), () => read());
  const read = async (): Promise<void> => {
    const a = await s.send("problems.list");
    if (signal.aborted) {
      return;
    }
    s.show([a], () => {
      const { items, kinds } = (a.ok ? a.value : undefined) as Problems;
      s.meta.textContent = say("problem.count", { count: items.length });
      return [
        items.length > 0 &&
          rows(items, (p) => {
            const kind = kinds.find((k) => k.code === p.code);
            const own = said.word("problem", p.code);
            const values = Object.values(p.values ?? {}).map(foreign);
            const to = place(repairAt(page, kind?.where) ?? "");
            return {
              title: own === p.code ? foreign(kind?.about ?? p.code) : own,
              facts: [...values, say("problem.since", { time: at(p.since, page.lang) })].join(
                " · ",
              ),
              end: mark(
                p.grave ? "danger" : "warning",
                say(p.grave ? "problem.grave" : "problem.minor"),
              ),
              act:
                to !== undefined &&
                link(
                  to,
                  { class: "cp-button", "data-size": "sm", "data-variant": undefined },
                  say("problem.repair"),
                ),
            };
          }),
      ];
    });
  };
  page.hear("problems.list", () => void read(), signal);
  void read();
  return { root: s.root, title: say("problem.title") };
}

/** Keeps the sign in the app's bar: there while something is wrong, for
 *  whoever may see it. */
export async function markProblems(page: Page, room: HTMLElement): Promise<void> {
  const to = place(PROBLEMS);
  const a = page.may("problems.list") ? await page.look("problems.list") : undefined;
  if (a?.ok === false) {
    return; // nobody knows whether it is over, so the sign stays
  }
  const items = a?.ok === true ? (a.value as Problems).items : [];
  room.hidden = to === undefined || items.length === 0;
  if (to === undefined || items.length === 0) {
    room.replaceChildren();
    return;
  }
  const words = page.said.say("problem.count", { count: items.length });
  room.replaceChildren(
    link(
      to,
      { class: "cp-button", "data-variant": "quiet", "aria-label": words, "data-cp-tip": words },
      glyph("triangle-alert"),
      h("span", { class: "cp-tabular" }, String(items.length)),
    ),
  );
}
