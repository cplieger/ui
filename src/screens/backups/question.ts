/**
 * question.ts — what a person is told before something comes back: what goes,
 * what stays, and what they have to agree to.
 * @module
 * @internal
 */

import type { Target } from "./calls.js";
import type { Counts } from "./wire.js";
import { named, type Names } from "./words.js";

/** What a person is asked before something comes back. */
export interface Question {
  readonly target: Target;
  /** What comes back, such as "27 December, 02:00". */
  readonly title: string;
  readonly counts?: Counts;
  /** The files of an earlier state. */
  readonly files?: readonly string[];
  /** The files of the app that a backup does not have. */
  readonly missing: readonly string[];
  /** What was agreed to in a question before this one. */
  readonly agreed: readonly string[];
  /** Today's file that cannot be read. */
  readonly file?: string;
  /** What has to be agreed to here. */
  readonly asks: readonly string[];
}

/** What the app says of itself. */
export interface AppFacts {
  readonly words: Names;
  /** The file of the store that holds the accounts. */
  readonly accounts: string | undefined;
  /** It keeps passwords for connections. */
  readonly hasSecrets: boolean;
  /** What a restart cuts now. */
  readonly restartNote: string;
}

const UNREADABLE = "today_unreadable:";
export const OTHER =
  "This backup is of another server that uses the same folder, or of data that is gone.";
const ASKS: Readonly<Record<string, string>> = { other_store: OTHER };

/** Everything that goes with the call. */
export const agreedTo = ({ agreed, asks, file }: Question): readonly string[] => [
  ...new Set([...agreed, ...asks, ...(file === undefined ? [] : [UNREADABLE + file])]),
];

/** What the box of an agreement says. */
export const askText = (one: string): string =>
  `${Object.hasOwn(ASKS, one) ? (ASKS[one] ?? one) : one} Bring it back all the same.`;

const isBackup = ({ target }: Question): boolean => "run" in target;

export const questionTitle = (question: Question): string =>
  isBackup(question)
    ? `Bring back the backup of ${question.title}?`
    : `Go back to the state of ${question.title}?`;

/** What happens in any case, before the counts. */
export function mainLines(question: Question, { words, accounts }: AppFacts): readonly string[] {
  const { file, files = [] } = question;
  if (file !== undefined) {
    const name = `Today's file "${file}" cannot be read. What only it holds would be lost.`;
    if (file !== accounts) {
      return [name];
    }
    return [
      name,
      isBackup(question)
        ? "Those are the accounts. Nobody can sign in then: the app asks for its owner again, with the code that a command on the server prints, and everybody else is switched off until the owner lets them in."
        : ACCOUNTS_OF_THEN,
    ];
  }
  return isBackup(question)
    ? [
        "It erases and replaces everything the app has stored.",
        "Everything made, changed or deleted since then is undone.",
      ]
    : [
        "It erases and replaces what the app has stored now.",
        ...(files.length > 0 ? [`This goes back: ${named(words, files)}.`] : []),
        "Everything made, changed or deleted in it since then is undone.",
      ];
}

const ACCOUNTS_OF_THEN =
  "People, rights, passwords and API keys can be those of then. What was taken away since is valid again, and everybody has to sign in again.";

/** What stays, what has to be done after it, and what the restart cuts. */
export function restLines(question: Question, app: AppFacts): readonly string[] {
  const { missing, agreed, files = [], file } = question;
  const { words, accounts, hasSecrets, restartNote } = app;
  if (file !== undefined) {
    return ["Everything else is as you were asked before."];
  }
  const isBack = !isBackup(question);
  const lines: (string | false)[] = [
    accounts !== undefined &&
      !agreed.includes(UNREADABLE + accounts) &&
      (isBack && (files.length === 0 || files.includes(accounts))
        ? ACCOUNTS_OF_THEN
        : "Stays as it is today: people and their rights, passwords, passkeys, API keys and sign-ins."),
    hasSecrets &&
      (isBack
        ? "Passwords for connections are those of then."
        : "A password for a connection stays where the backup has the same address for it. The others have to be typed in again."),
    missing.length > 0 && `Not in this backup, so it stays as it is: ${named(words, missing)}.`,
    restartNote,
    "The app starts again. What is there now is kept for a time, if it can be read, and you can go back to it.",
  ];
  return lines.filter((line): line is string => line !== false && line !== "");
}
