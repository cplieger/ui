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
  /** What no backup holds. */
  readonly without?: readonly string[];
  /** Today's files that cannot be read. */
  readonly lost?: readonly string[];
  /** What has to be agreed to here. */
  readonly asks: readonly string[];
  /** Only its settings come back. */
  readonly isAlone?: boolean;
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

/** Before the name of a file of today that cannot be read. */
export const UNREADABLE = "today_unreadable:";
export const OTHER =
  "This backup is of another server that uses the same folder, or of data that is gone.";
const ASKS: Readonly<Record<string, string>> = { other_store: OTHER };

/** Everything that goes with the call. */
export const agreedTo = ({ asks, lost = [] }: Question): readonly string[] => [
  ...asks,
  ...lost.map((file) => UNREADABLE + file),
];

/** The question for what stops a wish: one more of today's files that cannot be
 *  read. What was agreed to is asked again, since another person may sit there. */
export function followUp(
  {
    target,
    title,
    agreed,
  }: Pick<Question, "target" | "title"> & { readonly agreed: readonly string[] },
  file: string,
): Question {
  const lost = agreed
    .filter((one) => one.startsWith(UNREADABLE))
    .map((one) => one.slice(UNREADABLE.length));
  return {
    target,
    title,
    missing: [],
    asks: agreed.filter((one) => !one.startsWith(UNREADABLE)),
    lost: [...new Set([...lost, file])],
  };
}

/** What the box of an agreement says. */
export const askText = (one: string): string => {
  const why = one.startsWith(UNREADABLE)
    ? `Today's file "${one.slice(UNREADABLE.length)}" cannot be read. What only it holds is lost then.`
    : Object.hasOwn(ASKS, one)
      ? ASKS[one]
      : one;
  return `${why ?? one} Bring it back all the same.`;
};

const isBackup = ({ target }: Question): boolean => "run" in target;

export const questionTitle = (question: Question): string =>
  question.isAlone === true
    ? `Bring back the settings of ${question.title}?`
    : isBackup(question)
      ? `Bring back the backup of ${question.title}?`
      : `Go back to the state of ${question.title}?`;

const ACCOUNTS_GONE =
  "Those are the accounts. Nobody can sign in then: the app asks for its owner again, with the code that a command on the server prints, and everybody else is switched off until the owner lets them in.";
const ACCOUNTS_OF_THEN =
  "People, rights, passwords and API keys can be those of then. What was taken away since is valid again, and everybody has to sign in again.";
const SECRETS =
  "A password for a connection stays where the backup has the same address for it. The others have to be typed in again.";
const SECRETS_LEFT =
  "A password for a connection stays only where today's can be read and the backup has the same address for it. The others have to be typed in again.";
const UNDONE = "Everything made, changed or deleted since then is undone";

/** What happens in any case, before the counts. */
export function mainLines(question: Question, { words, accounts }: AppFacts): readonly string[] {
  const { lost, files = [], missing } = question;
  if (question.isAlone === true) {
    return [
      "They take the place of today's settings.",
      "The data stays, and the app goes on running. If the backup keeps something for a shorter time than today, the app then deletes what is older.",
    ];
  }
  if (lost !== undefined) {
    const isOne = lost.length === 1;
    const all = lost.map((file) => `"${file}"`).join(", ");
    return [
      `Today's ${isOne ? "file" : "files"} ${all} cannot be read. What only ${isOne ? "it holds" : "they hold"} would be lost.`,
      ...(accounts !== undefined && lost.includes(accounts)
        ? [isBackup(question) ? ACCOUNTS_GONE : ACCOUNTS_OF_THEN]
        : []),
    ];
  }
  if (!isBackup(question)) {
    return [
      "It erases and replaces what the app has stored now.",
      ...(files.length > 0 ? [`This goes back: ${named(words, files)}.`] : []),
      `${UNDONE} in it.`,
    ];
  }
  return missing.length === 0
    ? ["It erases and replaces everything the app has stored.", `${UNDONE}.`]
    : [
        `It erases and replaces everything the app has stored, except: ${named(words, missing)}.`,
        "That is not in this backup and stays as it is.",
        `${UNDONE} in all the rest.`,
      ];
}

/** What stays, what has to be done after it, and what the restart cuts. */
export function restLines(question: Question, app: AppFacts): readonly string[] {
  const { asks, files = [], without = [], lost } = question;
  const { words, accounts, hasSecrets, restartNote } = app;
  if (question.isAlone === true) {
    return [
      "What belongs to this server, such as its address, stays. What the backup has for it is offered in the settings.",
      ...(hasSecrets ? [SECRETS] : []),
    ];
  }
  if (lost !== undefined) {
    return ["Everything else is as you were asked before."];
  }
  const isBack = !isBackup(question);
  const secrets = asks.some((one) => one.startsWith(UNREADABLE)) ? SECRETS_LEFT : SECRETS;
  const lines: (string | false)[] = [
    accounts !== undefined &&
      (isBack && (files.length === 0 || files.includes(accounts))
        ? ACCOUNTS_OF_THEN
        : asks.includes(UNREADABLE + accounts)
          ? ACCOUNTS_GONE
          : "Stays as it is today: people and their rights, passwords, passkeys, API keys and sign-ins."),
    hasSecrets && (isBack ? "Passwords for connections can be those of then." : secrets),
    named(words, without) !== "" && `No backup holds: ${named(words, without)}.`,
    restartNote,
    "The app starts again. What is there now is kept for a time, if it can be read, and you can go back to it.",
  ];
  return lines.filter((line): line is string => line !== false && line !== "");
}
