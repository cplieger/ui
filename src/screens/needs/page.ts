/**
 * page.ts — the list of what waits for a person, for an app whose entries are
 * its conditions and what it adds to them.
 * @module
 */

import { draw, h, type Kid } from "../../core/draw/draw.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { enhancePill } from "../../core/pill/pill.js";
import { uid } from "../../core/tree/tree.js";
import { list, type List, type Shown, type Thing } from "../../data/list/list.js";
import { toast } from "../../feedback/toast/toast.js";
import type { NeedList, NeedRow } from "./calls.js";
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

const LOOKS = {
  problem: { icon: "circle-x", tone: "danger" },
  decision: { icon: "circle-help", tone: "accent" },
  warning: { icon: "triangle-alert", tone: "warning" },
} as const;
type Rows = Shown<NeedRow>;
const keyOf = ({ code, id }: NeedRow): string => JSON.stringify([code, id]);

const pages = instances();

/** Fills `host` with what waits. A second call on the same host replaces it,
 *  and the end of the sign-in empties it. */
export function mountNeeds(host: HTMLElement, options: NeedsPageOptions): void {
  const { needs, may, entries } = options;
  const { words, signal: signedIn, list: ask } = coreOf(needs);
  const own = options.signal === undefined ? [] : [options.signal];
  const signal = pages.replace(host, AbortSignal.any([signedIn, ...own]));
  if (signal === null) {
    return;
  }
  const name = uid("needs-view");
  let isMuted = false;
  /** How many pages of the list are open. */
  let open = 1;
  /** The entries that were new in this opening, by their marks. */
  const fresh = new Set<string>();
  /** The time of the first answer, until the server knows that it was seen. */
  let toSee: string | undefined;
  let isOpened = false;
  const unknown = new Set<string>();

  const markOf = (row: NeedRow): string => JSON.stringify([row.code, row.id, row.mark]);
  const note = (rows: readonly NeedRow[]): void => {
    for (const row of rows.filter((one) => one.new)) {
      fresh.add(markOf(row));
    }
  };
  const shownOf = (row: NeedRow): NeedShown => {
    const own = Object.hasOwn(entries, row.code) ? entries[row.code] : undefined;
    if (own === undefined && !unknown.has(row.code)) {
      unknown.add(row.code);
      reportError(new Error(`needs: no words for "${row.code}"`));
    }
    return own?.(row) ?? { text: row.code };
  };

  /** Tells the server what the person has seen, once for each opening. */
  const see = async (): Promise<void> => {
    const seen = toSee;
    toSee = undefined;
    if (seen !== undefined && !(await needs.seen(seen))) {
      toSee = seen;
    }
  };
  /** Reads all pages that are open, from the start: the place of a page counts
   *  rows, and those before it may have gone. */
  const readOpen = async (isAsked: boolean): Promise<Rows> => {
    const all = new Map<string, NeedRow>();
    const wasMuted = isMuted;
    let first: NeedList | undefined;
    let last: NeedList | undefined;
    for (let page = 0; page < open && (page === 0 || last?.next !== undefined); page += 1) {
      last = await ask({ muted: wasMuted, isAsked }, last?.next);
      if (wasMuted !== isMuted) {
        // It is of the other view, and that one is read next.
        return {};
      }
      if (last === undefined) {
        return { failed: words.unread };
      }
      first ??= last;
      note(last.items);
      for (const row of last.items) {
        all.set(keyOf(row), row);
      }
    }
    if (!isMuted && !isOpened && first !== undefined) {
      isOpened = true;
      if (first.next !== undefined) {
        // What came up on the pages behind it is marked before the person has
        // seen the list, since nothing is new after that.
        note((await ask({ fresh: true, isAsked }))?.items ?? []);
      }
      toSee = first.at;
    }
    return {
      items: [...all.values()],
      set: String(isMuted),
      more: last?.next !== undefined,
      ...(last !== undefined && { total: last.total }),
    };
  };
  let rows: List<NeedRow> | undefined;
  let reading: Promise<Rows> | undefined;
  /** Something moved since the list was asked for. */
  let isOld = false;
  /** The person has asked for the reading that comes. */
  let isWanted = false;
  /** One reading at a time. What moves meanwhile is read once more. */
  const read = (isAsked: boolean): Promise<Rows> => {
    isOld = true;
    isWanted ||= isAsked;
    reading ??= (async () => {
      let came: Rows = {};
      while (isOld && !signal.aborted) {
        const wasWanted = isWanted;
        isOld = isWanted = false;
        came = await readOpen(wasWanted);
      }
      reading = undefined;
      return came;
    })();
    return reading;
  };
  /** Further rows are on their way, and the list itself takes all that comes. */
  let isPaging = false;
  const refresh = async (isAsked = true): Promise<void> => {
    const came = await read(isAsked);
    if (!signal.aborted && !isPaging) {
      rows?.show(came);
      if (!isMuted) {
        void see();
      }
    }
  };

  const drawRows = (box: Element, until: AbortSignal): void => {
    const { acts, many } = needs.mutes<NeedRow>({
      may: may.mute,
      muted: isMuted,
      tell: (title) => {
        toast({ title, kind: "warning" });
      },
    });
    /** What somebody has muted is no news. */
    const isFresh = (row: NeedRow): boolean => !isMuted && fresh.has(markOf(row));
    const kindOf = ({ kind }: NeedRow): Thing =>
      isKind(kind) ? { state: words.kinds[kind], ...LOOKS[kind] } : { state: kind };
    rows = list<NeedRow>(box as HTMLElement, {
      name: words.name,
      key: keyOf,
      row: {
        title: (row) => {
          const { text, href } = shownOf(row);
          return href === undefined ? text : { text, href };
        },
        line: (row) => [shownOf(row).line, needs.mutedLine(row)].flat(),
        facts: ({ since, since_at_least: isOlder }) => {
          const when = since !== undefined && { at: Date.parse(since) };
          return when && isOlder === true ? [words.orEarlier(when)] : when;
        },
        state: (row) => [kindOf(row), isFresh(row) && { state: words.fresh, tone: "accent" }],
      },
      fresh: isFresh,
      acts,
      many,
      empty: isMuted ? words.nothingMuted : words.nothing,
      more: async () => {
        open += 1;
        isPaging = true;
        const came = await read(true);
        isPaging = false;
        if (came.failed !== undefined) {
          open -= 1;
        }
        return came;
      },
      retry: () => void refresh(),
      signal: AbortSignal.any([signal, until]),
    });
    // It says that it reads, until the first answer is there.
    rows.show({ set: String(isMuted) });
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
            open = 1;
            paint();
            void refresh();
          },
        },
      }),
      label,
    );
  const paint = (): void => {
    draw(
      host,
      h(
        "div",
        { key: name, class: "cp-stack" },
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
        // Its words for an empty list are those of the view.
        h("div", { key: `rows ${String(isMuted)}`, use: drawRows }),
      ),
    );
  };
  paint();
  needs.moved(() => refresh(false), signal);
  signedIn.addEventListener(
    "abort",
    () => {
      host.replaceChildren();
    },
    { signal: AbortSignal.any(own) },
  );
  void refresh();
}

const isKind = (kind: string): kind is keyof typeof LOOKS => Object.hasOwn(LOOKS, kind);
