/**
 * settings.ts: the ready pages of an app behind one entry, /settings: a list
 * of those this app has and this person may see, and the one that is open.
 * @module
 */

import { place } from "./address.js";
import { h, link, wholePage, type Child } from "./draw.js";
import { peopleView, personView } from "./people.js";
import type { Page, View } from "./run.js";
import { copiesView, jobsView, keysView, logView } from "./upkeep.js";

interface Part {
  readonly name: string;
  /** The call without which there is nothing to see. */
  readonly needs: string;
  readonly words: string;
  readonly draw: (page: Page, signal: AbortSignal, id: string | undefined) => View;
}
const PARTS: readonly Part[] = [
  {
    name: "people",
    needs: "people.list",
    words: "people.title",
    draw: (page, signal, id) =>
      id === undefined ? peopleView(page, signal) : personView(page, id, signal),
  },
  { name: "keys", needs: "keys.list", words: "keys.title", draw: keysView },
  { name: "copies", needs: "copies.list", words: "copy.title", draw: copiesView },
  { name: "jobs", needs: "jobs.list", words: "job.title", draw: jobsView },
  { name: "log", needs: "log.list", words: "log.title", draw: logView },
];

/** The parts this app has and this person may see. */
export const partsOf = (page: Page): readonly Part[] => PARTS.filter((p) => page.may(p.needs));

export function settingsView(page: Page, url: URL, signal: AbortSignal): View {
  const { say } = page.said;
  const parts = partsOf(page);
  const [, , name, id, ...more] = url.pathname.split("/");
  const part = name === undefined || name === "" ? parts[0] : parts.find((p) => p.name === name);
  if (part === undefined || more.length > 0) {
    return { root: wholePage("search", say("page.nothing"), undefined), title: page.app.name };
  }
  const view = part.draw(page, signal, id === "" ? undefined : id);
  const items: Child[] = parts.map((p) => {
    const to = place(`/settings/${p.name}`);
    return (
      to !== undefined &&
      h(
        "li",
        {},
        link(
          to,
          { class: "cp-list-row", "aria-current": p === part ? "page" : undefined },
          h("span", { class: "cp-cell-stack" }, say(p.words)),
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
