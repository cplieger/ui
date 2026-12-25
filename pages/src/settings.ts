/**
 * settings.ts: the ready pages of an app behind one entry, /settings: a list
 * of those this app has and this person may see, and the one that is open.
 * @module
 */

import { place } from "./address.js";
import { h, link, wholePage, type Child } from "./draw.js";
import { firstView } from "./first.js";
import { keyView } from "./keys.js";
import { peopleView, personView } from "./people.js";
import { problemsView } from "./problems.js";
import type { Page, View } from "./run.js";
import { changesView, sectionsOf, sectionView, signInSettingsView, titleOf } from "./sections.js";
import { copiesView, jobsView, keysView, logView, names } from "./upkeep.js";

interface Part {
  readonly name: string;
  /** The call without which there is nothing to see. */
  readonly needs: string;
  readonly words: string;
  readonly draw: (page: Page, signal: AbortSignal, id: string | undefined) => View;
}
const PARTS: readonly Part[] = [
  { name: "problems", needs: "problems.list", words: "problem.title", draw: problemsView },
  {
    name: "people",
    needs: "people.list",
    words: "people.title",
    draw: (page, signal, id) =>
      id === undefined ? peopleView(page, signal) : personView(page, id, signal),
  },
  {
    name: "keys",
    needs: "keys.list",
    words: "keys.title",
    draw: (page, signal, id) =>
      id === undefined
        ? keysView(page, signal)
        : keyView(
            page,
            id,
            {
              call: "keys.list",
              back: `${page.settings}/keys`,
              names: () => names(page),
            },
            signal,
          ),
  },
  {
    name: "sign-in",
    needs: "sign_in_settings.get",
    words: "set.sign_in",
    draw: signInSettingsView,
  },
  { name: "copies", needs: "copies.list", words: "copy.title", draw: copiesView },
  { name: "jobs", needs: "jobs.list", words: "job.title", draw: jobsView },
  { name: "changes", needs: "settings.history", words: "set.history", draw: changesView },
  { name: "log", needs: "log.list", words: "log.title", draw: logView },
];

interface Way {
  readonly path: string;
  readonly title: string;
  readonly draw: Part["draw"];
}
/** The parts this app has and this person may see: the app's own settings
 *  first, then what is the same everywhere. */
export function partsOf(page: Page): readonly Way[] {
  const own = sectionsOf(page);
  return [
    ...own.map((name) => ({
      path: `app/${name}`,
      title: titleOf(page, name),
      draw: (p: Page, signal: AbortSignal) => sectionView(p, name, signal),
    })),
    ...PARTS.filter(
      // Everybody may ask for the history, and sees that of their sections.
      (p) => page.may(p.needs) && (p.needs !== "settings.history" || own.length > 0),
    ).map((p) => ({ path: p.name, title: page.said.say(p.words), draw: p.draw })),
  ];
}

export function settingsView(page: Page, url: URL, signal: AbortSignal): View {
  const first = firstView(page, url, signal);
  if (first !== undefined) {
    return first;
  }
  const { say } = page.said;
  const parts = partsOf(page);
  const asked = url.pathname.slice(page.settings.length + 1).replace(/\/$/, "");
  const part =
    asked === "" ? parts[0] : parts.find((p) => asked === p.path || asked.startsWith(`${p.path}/`));
  const [id, ...more] = asked.slice((part?.path.length ?? 0) + 1).split("/");
  if (part === undefined || more.length > 0) {
    return { root: wholePage("search", say("page.nothing"), undefined), title: page.app.name };
  }
  const view = part.draw(page, signal, id === "" ? undefined : id);
  const items: Child[] = parts.map((p) => {
    const to = place(`${page.settings}/${p.path}`);
    return (
      to !== undefined &&
      h(
        "li",
        {},
        link(
          to,
          { class: "cp-list-row", "aria-current": p === part ? "page" : undefined },
          h("span", { class: "cp-cell-stack" }, p.title),
        ),
      )
    );
  });
  const nav = h(
    "nav",
    { class: "cp-settings-nav", "aria-label": say("settings.title") },
    h(
      "ul",
      {
        class: "cp-list",
        role: "list",
        "data-surface": "plain",
        "data-divider": "none",
        "data-density": "control",
      },
      ...items,
    ),
  );
  return { ...view, root: h("div", { class: "cp-settings" }, nav, view.root) };
}
