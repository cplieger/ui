/**
 * page.ts — the list of what waits for a person, for an app whose entries are
 * its conditions and what it adds to them.
 * @module
 */

import { draw, h, type Kid } from "../../core/draw/draw.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { enhancePill } from "../../core/pill/pill.js";
import { uid } from "../../core/tree/tree.js";
import { list, type List, type Thing } from "../../data/list/list.js";
import type { NeedRow } from "./calls.js";
import { coreOf, type Needs } from "./state.js";

/** What is shown of an entry. */
export interface NeedShown {
  /** The sentence, such as "Sonarr refuses the API key.". */
  readonly text: string;
  /** Where it is put right, on a page of the app. */
  readonly href?: string;
  /** More about it, under the sentence. */
  readonly line?: Thing;
}

export interface NeedsPageOptions {
  /** What `whatWaits` keeps. */
  readonly needs: Needs;
  readonly may: { readonly mute: boolean };
  /** For each code what is shown, from the row as the server sent it. */
  readonly entries: Readonly<Record<string, (row: NeedRow) => NeedShown>>;
  readonly signal?: AbortSignal;
}

const LOOKS: Readonly<Record<string, Thing>> = {
  broken: { icon: "circle-x", tone: "danger" },
  decide: { icon: "circle-help", tone: "accent" },
  stale: { icon: "triangle-alert", tone: "warning" },
};
const keyOf = ({ code, id }: NeedRow): string => JSON.stringify([code, id]);

const pages = instances();

/** Fills `host` with what waits. A second call on the same host replaces it. */
export function mountNeeds(host: HTMLElement, options: NeedsPageOptions): void {
  const signal = pages.replace(host, options.signal);
  if (signal === null) {
    return;
  }
  const { needs, may, entries } = options;
  const core = coreOf(needs);
  const { words } = core;
  const name = uid("needs-view");
  let isMuted = false;
  let said: string | undefined;
  /** The entries that were new in this opening, by their marks. */
  const fresh = new Set<string>();
  let isSeen = false;
  let turn = 0;
  const unknown = new Set<string>();

  const markOf = (row: NeedRow): string => JSON.stringify([row.code, row.id, row.mark]);
  /** What somebody has muted is no news. */
  const isFresh = (row: NeedRow): boolean => !isMuted && fresh.has(markOf(row));
  const shownOf = (row: NeedRow): NeedShown => {
    const own = Object.hasOwn(entries, row.code) ? entries[row.code] : undefined;
    if (own === undefined && !unknown.has(row.code)) {
      unknown.add(row.code);
      reportError(new Error(`needs: no words for "${row.code}"`));
    }
    return own?.(row) ?? { text: row.code };
  };
  let rows: List<NeedRow> | undefined;
  let items: readonly NeedRow[] = [];
  let next: string | undefined;
  const read = async (cursor?: string, before: readonly NeedRow[] = []) => {
    turn += 1;
    const mine = turn;
    const came = await core.list(isMuted, cursor);
    if (signal.aborted || mine !== turn) {
      return undefined;
    }
    if (came === undefined) {
      return { failed: words.unread };
    }
    for (const row of came.items) {
      if (row.new) {
        fresh.add(markOf(row));
      }
    }
    if (!isMuted && !isSeen) {
      isSeen = true;
      void needs.seen(came.at);
    }
    next = came.next;
    return {
      items: [...before, ...came.items],
      set: String(isMuted),
      more: came.next !== undefined,
      total: came.total,
    };
  };
  const refresh = async (): Promise<void> => {
    const shown = await read();
    if (shown !== undefined) {
      items = shown.items ?? items;
      rows?.show(shown);
    }
  };
  const drawRows = (box: Element, until: AbortSignal): void => {
    const { acts, many } = needs.mutes<NeedRow>({
      may: may.mute,
      muted: isMuted,
      tell: (text) => {
        said = text;
        paint();
      },
    });
    rows = list<NeedRow>(box as HTMLElement, {
      name: words.name,
      key: keyOf,
      row: {
        lead: ({ level }) => LOOKS[level],
        title: (row) => {
          const { text, href } = shownOf(row);
          return href === undefined ? text : { text, href };
        },
        line: (row) => [shownOf(row).line, needs.mutedLine(row)].flat(),
        facts: ({ since }) => since !== undefined && { at: Date.parse(since) },
        state: (row) => isFresh(row) && { state: words.fresh, tone: "accent" },
      },
      fresh: isFresh,
      acts,
      many,
      empty: isMuted ? words.nothingMuted : words.nothing,
      more: async () => {
        const shown = await read(next, items);
        items = shown?.items ?? items;
        return shown ?? { failed: words.unread };
      },
      retry: () => void refresh(),
      signal: AbortSignal.any([signal, until]),
    });
  };
  const view = (value: boolean, label: string): Kid =>
    h(
      "label",
      null,
      h("input", {
        type: "radio",
        name,
        checked: isMuted === value,
        on: {
          change: () => {
            isMuted = value;
            said = undefined;
            items = [];
            paint();
            rows?.show({ set: String(isMuted) });
            void refresh();
          },
        },
      }),
      label,
    );
  const paint = (): void => {
    if (signal.aborted) {
      return;
    }
    draw(
      host,
      h(
        "div",
        { key: name, class: "cp-stack" },
        h(
          "div",
          { class: "cp-cluster" },
          h(
            "div",
            {
              class: "cp-segmented",
              role: "radiogroup",
              "aria-label": words.name,
              use: (el, until) => {
                enhancePill(el as HTMLElement, { signal: until });
              },
            },
            view(false, words.waiting),
            view(true, words.muted),
          ),
          h("p", { key: "said", role: "status", class: "cp-help" }, said),
        ),
        // Its words for an empty list are those of the view.
        h("div", { key: `rows ${String(isMuted)}`, use: drawRows }),
      ),
    );
  };
  paint();
  core.moved(() => void refresh(), signal);
  void refresh();
}
