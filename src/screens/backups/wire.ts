/**
 * wire.ts — what the page of the backups reads of the answers of storewire's
 * `backupapi`.
 * @module
 * @internal
 */

import { each, part, read, sent, type Of, type Shape } from "../../core/call/shape.js";

const RUN = {
  run: "text",
  made: "text",
  unchanged_since: "text",
  why: "text",
  by: "text",
  version: "text",
  refused: "text?",
  without: "texts?",
  missing: "texts?",
  asks: "texts?",
} as const satisfies Shape;
const RUNS = {
  same_disk: "yes",
  others_can_change: "yes?",
  others_can_read: "yes?",
} as const satisfies Shape;
const CHANGE = {
  asked: "text",
  ended: "text?",
  by: "text",
  wish: "text?",
  run: "text?",
  state: "text?",
  refused: "text?",
  file: "text?",
} as const satisfies Shape;
const STATE = {
  last_good: "text?",
  last_failed: "text?",
  running: "text?",
  conditions: "texts?",
  restart_note: "text?",
  time_zone: "text?",
} as const satisfies Shape;
const PAST = {
  state: "text",
  at: "text",
  until: "text",
  by: "text",
  files: "texts?",
  refused: "text?",
} as const satisfies Shape;
const FOLDER = { folder: "text", same_disk: "yes" } as const satisfies Shape;
const FOLDERS = { chosen: "text?", gone: "yes" } as const satisfies Shape;
const ATTEMPT = { ended: "text?", run: "text?", failed: "text?" } as const satisfies Shape;

/** How many of each thing, by the app's own names. */
export type Counts = Readonly<Record<string, number>>;
export type Run = Of<typeof RUN> & {
  readonly counts: Counts;
  /** The files of the app that are in it. */
  readonly files: readonly string[];
};
export type Runs = Of<typeof RUNS> & { readonly runs: readonly Run[] };
/** What a person wanted back last. */
export type Change = Of<typeof CHANGE>;
export type State = Of<typeof STATE> & { readonly counts: Counts; readonly change?: Change };
/** What an update, a restore, a way back or a reset has replaced. */
export type Past = Of<typeof PAST>;
export interface Replaced {
  readonly states: readonly Past[];
  /** There is one more that cannot be read. */
  readonly unread: boolean;
}
export type Folders = Of<typeof FOLDERS> & { readonly folders: readonly Of<typeof FOLDER>[] };
export type Attempt = Of<typeof ATTEMPT> & {
  /** The settings of a backup are saved, also where something after it failed. */
  readonly isSaved: boolean;
  /** Which of them the app does not take. */
  readonly fields: readonly string[];
};

const countsOf = (from: unknown): Counts =>
  Object.fromEntries(
    Object.entries(part(from, "counts") ?? {}).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number",
    ),
  );

export const readRuns = (from: unknown): Runs => ({
  ...read(RUNS, from),
  runs: each(sent(from, "runs"), (one) => ({
    ...read(RUN, one),
    counts: countsOf(one),
    files: each(sent(one, "files"), (file) => read({ file: "text" } as const, file).file),
  })),
});

export function readState(from: unknown): State {
  const change = part(from, "change");
  return {
    ...read(STATE, from),
    counts: countsOf(from),
    ...(change !== undefined && { change: read(CHANGE, change) }),
  };
}

export const readReplaced = (from: unknown): Replaced => ({
  ...read({ unread: "yes" } as const, from),
  states: each(sent(from, "states"), (one) => read(PAST, one)),
});

export const readFolders = (from: unknown): Folders => ({
  ...read(FOLDERS, from),
  folders: each(sent(from, "folders"), (one) => read(FOLDER, one)),
});

export const readAttempt = (from: unknown): Attempt => ({
  ...read(ATTEMPT, from),
  isSaved: part(from, "settings") !== undefined,
  fields: each(part(from, "fields"), (one) => read({ path: "text" } as const, one).path),
});
export const readBegun = (from: unknown): string =>
  read({ attempt: "text" } as const, from).attempt;
export const readAsked = (from: unknown): string => read({ asked: "text" } as const, from).asked;
