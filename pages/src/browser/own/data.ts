/**
 * data.ts — "Data" in the settings: the backups of the app, when they are made
 * and how many are kept, and who has changed which settings.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { mountBackups } from "@cplieger/ui/backups";
import { list, type Shown } from "@cplieger/ui/list";
import type { OwnSection, Part } from "@cplieger/ui/settings";

import type { DataPlan, FormPart } from "../../plan.ts";
import { mayWith, type Door } from "../door.ts";
import { at } from "../values.ts";
import {
  fieldIn,
  formIn,
  formOf,
  hasSecrets,
  lacking,
  seesData,
  type SectionsSite,
} from "./sections.ts";

const WORDS = {
  changes: "Changes to the settings",
  what: "What",
  by: "By",
  when: "When",
  none: "Nobody has changed a setting yet.",
  failed: "The changes cannot be read right now.",
};
/** What a store with accounts calls its file of them, in every app. */
const ACCOUNTS = "accounts";

interface DataSite {
  readonly site: SectionsSite;
  readonly plan: DataPlan;
  readonly door: Door | undefined;
  /** Told once other settings are there. */
  readonly settled: () => void;
}

export function dataIn(
  { site, plan, door, settled }: DataSite,
  box: HTMLElement,
  open: Parameters<OwnSection["open"]>[1],
): Part {
  const { backups } = plan;
  const { signal } = open;
  const sees = seesData(plan, site, door);
  box.className = "cp-stack";
  const kept = sees.kept ? backups?.kept && formOf(backups.kept, site, door) : undefined;
  let form: ReturnType<typeof formIn> | undefined;
  /** The field to go to once it is there. */
  let due: string | undefined;
  if (sees.backups && backups !== undefined) {
    const { make, restore, settings } = backups.can;
    const may = (what: typeof make): boolean => what !== undefined && mayWith(door, what.right);
    const send = site.plain(backups.path);
    const host = el("div");
    box.append(host);
    mountBackups(host, {
      send: door === undefined ? send : door.confirmed(send),
      may: {
        make: may(make),
        restore: may(restore),
        // Who may not make one is not told how it went.
        settings: may(settings) && may(make),
      },
      words: namesIn(site),
      level: 3,
      ...(kept !== undefined && { settings: "/settings/data?item=hour" }),
      ...(site.plan.accounts !== undefined && { accounts: ACCOUNTS }),
      ...(hasSecrets(site) && { again: () => lacking(site, signal) }),
      settled,
      signal,
    });
    if (kept !== undefined) {
      box.append(el("h3", {}, kept.label));
      form = formIn(kept, box, open, () => {
        if (due !== undefined && form?.point(due) === true) {
          due = undefined;
        }
      });
    }
  }
  const changes = sees.changes ? changesIn(site, plan, box, signal) : undefined;
  return {
    point: (item) => {
      due = kept && fieldIn(kept, item);
      if (due !== undefined && form?.point(due) === true) {
        due = undefined;
      }
    },
    changed: () => {
      form?.reload().catch(reportError);
      changes?.();
    },
  };
}

/** The app's names for what a backup counts and lacks. */
const namesIn = ({ words }: SectionsSite): Readonly<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(words).flatMap(([key, text]) =>
      key.startsWith("backups.") ? [[key.slice("backups.".length), text]] : [],
    ),
  );

interface Change {
  readonly id: string;
  readonly at: string;
  readonly by: string;
  readonly section: string;
  readonly fields: readonly string[] | null;
}

/** The labels of the fields of each section, by their names. */
function labelsOf(
  { plan: { sections = [] }, words }: SectionsSite,
  { backups }: DataPlan,
): ReadonlyMap<string, { readonly label: string; readonly fields: ReadonlyMap<string, string> }> {
  const inside = (parts: readonly FormPart[]): readonly (readonly [string, string])[] =>
    parts.flatMap((part) =>
      "group" in part ? inside(part.fields) : [[part.name, words[part.label] ?? part.name]],
    );
  return new Map(
    [...sections, ...(backups?.kept === undefined ? [] : [backups.kept])].map((one) => [
      one.name,
      { label: words[one.label] ?? one.name, fields: new Map(inside(one.fields)) },
    ]),
  );
}

/** Draws who has changed what, the newest first. Answers what reads it anew. */
function changesIn(
  site: SectionsSite,
  plan: DataPlan,
  box: HTMLElement,
  signal: AbortSignal,
): () => void {
  const labels = labelsOf(site, plan);
  const host = el("div");
  box.append(el("h3", {}, WORDS.changes), host);
  /** Those that are read, the newest first. */
  let items: readonly Change[] | undefined;
  let next: string | undefined;
  let total = 0;
  /** Counts the readings from the top. A page behind an older one has a gap
   *  before it. */
  let turn = 0;
  /** What failed last is what another try asks for. */
  let last: string | undefined;
  const now = (): Shown<Change> =>
    items === undefined ? {} : { items, more: next !== undefined, total };
  /** The reading from the top that is on its way. */
  let top: Promise<Shown<Change>> | undefined;
  const readFrom = async (cursor?: string): Promise<Shown<Change>> => {
    const mine = turn;
    const args = cursor === undefined ? {} : { cursor };
    const answer = await site.send("settings.changes", args, { signal });
    if (mine !== turn) {
      return now();
    }
    if (answer?.ok !== true) {
      const isOver = answer !== undefined && "code" in answer && answer.code === "cursor_invalid";
      last = isOver ? undefined : cursor;
      return { ...now(), failed: WORDS.failed };
    }
    const came = (at(answer.data, "/items") ?? []) as readonly Change[];
    items = [...(cursor === undefined ? [] : (items ?? [])), ...came];
    next = at(answer.data, "/next_cursor") as string | undefined;
    total = Number(at(answer.data, "/total"));
    return now();
  };
  const read = (cursor?: string): Promise<Shown<Change>> => {
    if (cursor === undefined) {
      turn += 1;
      const mine = (top = readFrom().finally(() => {
        top = top === mine ? undefined : top;
      }));
      return mine;
    }
    // The page behind an older one would not follow on the new first one.
    return top ?? readFrom(cursor);
  };
  const shown = list<Change>(host, {
    name: WORDS.changes,
    key: ({ id }) => id,
    columns: [
      {
        head: WORDS.what,
        kind: "title",
        value: ({ section }) => labels.get(section)?.label ?? section,
        line: ({ section, fields }) =>
          [...new Set((fields ?? []).map((one) => nameOf(one, labels.get(section)?.fields)))].join(
            ", ",
          ),
      },
      { head: WORDS.by, value: ({ by }) => by },
      { head: WORDS.when, value: (one) => ({ at: Date.parse(one.at) }) },
    ],
    empty: WORDS.none,
    more: () => read(next),
    retry: () => {
      show(last);
    },
    signal,
  });
  const show = (cursor?: string): void => {
    read(cursor)
      .then((all) => {
        if (!signal.aborted) {
          shown.show(all);
        }
      })
      .catch(reportError);
  };
  shown.show({});
  show();
  return () => {
    show();
  };
}

/** What a field of the history is called: a secret stands there as
 *  `secrets.password`, and one that went on with another address with `(kept)`
 *  behind it. */
function nameOf(field: string, labels: ReadonlyMap<string, string> | undefined): string {
  const [, path = field, kept = ""] = /^(?:secrets\.)?(.*?)( \(kept\))?$/u.exec(field) ?? [];
  const label = labels?.get(path) ?? labels?.get(path.replace(/\[.*$/u, "")) ?? path;
  return `${label}${kept}`;
}
