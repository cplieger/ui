/**
 * words.ts — the sentences of the page of the backups.
 * @module
 * @internal
 */

import { date, number } from "../../core/format/format.js";
import type { AloneEnding } from "./alone.js";
import type { Refusal } from "./calls.js";
import type { Known, Note } from "./state.js";
import type { Attempt, Change, Counts, Folders, Past, Run } from "./wire.js";
import type { Ending } from "./wish.js";

/** The app's own names for what it counts and leaves out. */
export type Names = Readonly<Record<string, string>>;

/** One thing that is so now. */
export interface Line {
  readonly key: string;
  readonly text: string;
  readonly tone?: "success" | "warning" | "danger";
}

/** A moment of the server as the reader's own clock says it. */
export const moment = (at: string): string => date(Date.parse(at), "near");

/** `a`, `a and b`, or `a, b and c`. */
const listed = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

const from = (table: Readonly<Record<string, string>>, key: string, other: string): string =>
  Object.hasOwn(table, key) ? (table[key] ?? other) : other;

/** What no backup holds of the libraries that every app uses, by the names of
 *  their tables. An empty one is of no use to a person. */
const SHARED: Names = {
  access_attributions: "",
  access_failures: "",
  access_key_secrets: "API keys",
  access_keys: "API keys",
  access_log: "the security log",
  access_log_classes: "the security log",
  access_passkeys: "passkeys",
  access_recovery_codes: "second factors",
  access_sessions: "sign-ins",
  access_temporary_passwords: "passwords",
  access_tokens: "invites",
  access_totp: "second factors",
  "access_users.created_at": "",
  "access_users.grant_generation": "",
  "access_users.passkey_handle": "passkeys",
  "access_users.password": "passwords",
  "access_users.recovery_generation": "",
  "access_users.updated_at": "",
  "settings_secrets.text": "passwords for connections",
};

/** The names of `all` in words, each once, or nothing. */
export const named = (names: Names, all: readonly string[] = []): string =>
  listed(
    [...new Set(all.map((one) => from(names, one, from(SHARED, one, one))))].filter(
      (one) => one !== "",
    ),
  );

const LOG = "The app's log says why.";
const NOTHING = "Nothing has changed.";

const CONDITIONS: Readonly<Record<string, string>> = {
  backup_late: "The nightly backup is late.",
  backup_failed: `The last backup failed. ${LOG}`,
  backup_folder_gone:
    "The folder of the backups does not answer. Mount it again, or choose another one.",
  backup_old_stay: "An old backup could not be removed, so the folder keeps growing.",
};
/** Why this version cannot take one back. */
const REFUSED: Readonly<Record<string, string>> = {
  backup_newer: "A newer version of the app made it. Update the app first.",
  backup_older:
    "It is from before an update. Only the version of then can go back to it, with the command on the server.",
  backup_damaged: "It cannot be read.",
  // Two servers can share the folder, each as a user of its own.
  backup_no_access:
    "The app may not read it. Only if you are sure that this server made it, give it to the user the app runs as, on the machine whose disk it is on. Else leave it alone: it can belong to another server that uses this folder.",
  backup_other_app: "Another app made it.",
};
/** The same as a word in a row. */
const STATES: Readonly<Record<string, string>> = {
  backup_newer: "Of a newer version",
  backup_older: "From before an update",
  backup_damaged: "Damaged",
  backup_no_access: "Not readable for the app",
  backup_other_app: "Of another app",
};
const CODES: Readonly<Record<string, string>> = {
  ...REFUSED,
  backup_running: "A backup is being made, or one is about to come back. Wait until that is over.",
  backup_recent: "One was made less than five minutes ago. Use that one.",
  backup_unknown: "It is not there any more.",
  backup_folder_gone: "The folder of the backups does not answer.",
  backup_folder_closed: "The app cannot write into this folder.",
  auth_required: "Your sign-in is over. Load the page again to sign in.",
  auth_session_expired: "Your sign-in is over. Load the page again to sign in.",
};
/** Why nothing was brought back. */
const OUTCOMES: Readonly<Record<string, string>> = {
  too_late: "The app did not start again within an hour.",
  folder_gone: "The folder of the backups did not answer.",
  cut_short: "The app or the server stopped in the middle.",
  unknown: "It is not there any more.",
  newer: "A newer version of the app made it.",
  older: "It is from before an update, and only the version of then can go back to it.",
  damaged: "It cannot be read.",
  foreign: "Somebody has changed it, or another app made it.",
  no_room: "There is not enough room on the disk.",
  withdrawn: "It was taken back.",
};
const TROUBLES: Readonly<Record<string, string>> = {
  running: "Another backup was being made. Try again in a moment.",
  not_kept: "The settings say that none of this kind are kept.",
  folder_gone: "The folder of the backups does not answer.",
  no_room: "There is not enough room for it.",
  store_lost:
    "The data that was here is gone. Look whether the right disk and folder are mounted. If they are, bring a backup back, or start fresh. Until then none is made.",
};

export const refusalText = ({ code, message }: Refusal): string =>
  from(CODES, code, message === "" ? `The app did not do it (${code}).` : message);

export const refusedText = (code: string): string =>
  from(REFUSED, code, "This version of the app cannot take it.");
export const refusedState = (code: string): string => from(STATES, code, "Cannot come back");

const outcomeText = (why: string, file = ""): string =>
  why === "today_unreadable"
    ? `Today's file "${file}" cannot be read, and what only it holds would be lost.`
    : from(OUTCOMES, why, `It failed. ${LOG}`);

/** Why it was made, and by whom. */
export function whyText({ why, by }: Pick<Run, "why" | "by">): string {
  switch (why) {
    case "nightly":
      return "Every night";
    case "by_hand":
      return `By ${by}`;
    case "by_key":
      return `By the API key ${by}`;
    default:
      return "";
  }
}

const REPLACED: Readonly<Record<string, string>> = {
  update: "By an update",
  restore: "When a backup was brought back",
  back: "When the app went back",
  reset: "By a reset",
};
export const replacedText = ({ by }: Pick<Past, "by">): string => from(REPLACED, by, "");

/** A folder as the value of a choice, which is never an empty text: the app's own
 *  folder has no name. */
export const folderValue = (folder: string): string => `/${folder}`;
export const folderOf = (value: unknown): string =>
  typeof value === "string" ? value.slice(1) : "";
/** The app's own folder, and those beside it. */
export const folderChoices = (
  folders: Folders["folders"],
): readonly { readonly value: string; readonly text: string; readonly help?: string }[] => [
  { value: folderValue(""), text: "The app's own folder" },
  ...folders
    .filter(({ folder }) => folder !== "")
    .map(({ folder, same_disk }) => ({
      value: folderValue(folder),
      text: folder === "." ? "The shared folder itself" : folder,
      ...(same_disk && { help: "On the same disk as the data" }),
    })),
];

export const countsText = (counts: Counts, names: Names): string =>
  Object.entries(counts)
    .map(([name, n]) => `${number(n)} ${from(names, name, name)}`)
    .join(", ");

/** How the backups stand, the worst first. */
export function standing({ state, runs }: Known): readonly Line[] {
  if (state === undefined) {
    return [];
  }
  const { last_failed: failed, conditions = [] } = state;
  // The app may have forgotten it when it went back to older data.
  const good =
    state.last_good ??
    runs?.runs
      .filter(({ refused }) => refused === undefined)
      .map(({ made }) => made)
      .sort()
      .at(-1);
  const isFine = conditions.length === 0;
  const others = [
    runs?.others_can_read === true && "read",
    runs?.others_can_change === true && "change",
  ].filter((one) => one !== false);
  const lines: (Line | false)[] = [
    {
      key: "good",
      text: good === undefined ? "No good backup yet." : `Last good backup: ${moment(good)}.`,
      ...(isFine && good !== undefined && { tone: "success" as const }),
    },
    ...conditions.map((code): Line => ({
      key: code,
      text: from(CONDITIONS, code, `${code}. ${LOG}`),
      tone: "warning",
    })),
    failed !== undefined &&
      (good === undefined || Date.parse(failed) > Date.parse(good)) && {
        key: "failed",
        text: `The last try failed: ${moment(failed)}.`,
        tone: "warning",
      },
    runs?.same_disk === true && {
      key: "disk",
      text: "They lie on the same disk as the data, so one broken disk takes both.",
    },
    others.length > 0 && {
      key: "others",
      text: `Others on this server may be able to ${listed(others)} the backups.`,
    },
  ];
  return lines.filter((line): line is Line => line !== false);
}

const attemptText = ({ run, failed }: Attempt): Line =>
  failed === undefined
    ? { key: "note", text: "The backup is made.", tone: "success" }
    : {
        key: "note",
        text: `${run === undefined ? "No backup was made." : "The backup was made, but one file is missing in it."} ${from(TROUBLES, failed, LOG)}`,
        tone: "warning",
      };

export function endingText(ending: Ending): Line {
  const { target, title } = ending.wish;
  const what = "run" in target ? `The backup of ${title}` : `The state of ${title}`;
  switch (ending.how) {
    case "done":
      return { key: "note", text: `${what} is back.`, tone: "success" };
    case "refused":
      return {
        key: "note",
        text: `${what} was not brought back. ${outcomeText(ending.why, ending.file)} ${NOTHING}`,
        tone: "danger",
      };
    case "not_heard":
      return {
        key: "note",
        text: `${what} was not brought back. The app never got the request. ${NOTHING}`,
        tone: "warning",
      };
    case "unclear":
      return {
        key: "note",
        text: `Somebody has asked for another one since, so nobody can tell any more whether yours came back before that: ${title}.`,
        tone: "warning",
      };
  }
}

/** `isOld`: the list is that of before. */
export function noteText(note: Note, isOld: boolean): Line {
  switch (note.of) {
    case "refused":
      return { key: "note", text: `${refusalText(note.refusal)} ${NOTHING}`, tone: "danger" };
    case "lost":
      return {
        key: "note",
        text: `The app did not say whether it did that${isOld ? ", and the list here is from before." : ". The list shows what it has."}`,
        tone: "warning",
      };
    case "attempt":
      return attemptText(note.attempt);
    case "attempt_gone":
      return {
        key: "note",
        text: "The app has started again meanwhile. Look at the list whether the backup is there.",
        tone: "warning",
      };
    case "ending":
      return endingText(note.ending);
    case "alone":
      return { key: "note", ...aloneText(note.title, note.ending) };
  }
}

/** What came of the settings of the backup `title` alone. */
function aloneText(title: string, ending: AloneEnding): Pick<Line, "text" | "tone"> {
  const what = `The settings of ${title}`;
  switch (ending.how) {
    case "back":
      return { text: `${what} are back.`, tone: "success" };
    case "late":
      return {
        text: `${what} are saved. The app takes all of them over when it starts again.`,
        tone: "warning",
      };
    case "unsure":
      return {
        text: `Nobody can say whether the settings of ${title} are back. Look at them.`,
        tone: "warning",
      };
    case "not": {
      const { failed, fields } = ending;
      const why =
        failed === "damaged"
          ? "It cannot be read."
          : failed !== "refused"
            ? from(TROUBLES, failed, LOG)
            : `The app does not take all of them${fields.length > 0 ? `: ${listed(fields)}.` : `. ${LOG}`}`;
      return { text: `${what} were not brought back. ${why} ${NOTHING}`, tone: "danger" };
    }
  }
}

/** What was brought back last, for whoever has not seen it yet. */
export function changeText(change: Change, runs: readonly Run[] = []): Line {
  const made = runs.find(({ run }) => run === change.run)?.made;
  const what =
    change.state !== undefined
      ? "an earlier state"
      : made === undefined
        ? "a backup"
        : `the backup of ${moment(made)}`;
  const who = change.by === "" ? "Somebody" : change.by;
  const when = moment(change.ended ?? change.asked);
  return change.refused === undefined
    ? { key: "change", text: `${who} brought back ${what}: ${when}.`, tone: "success" }
    : {
        key: "change",
        text: `${who} wanted ${what} back: ${when}. ${outcomeText(change.refused, change.file)} ${NOTHING}`,
        tone: "warning",
      };
}
