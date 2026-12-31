/**
 * words.ts — the words of the first start.
 * @module
 * @internal
 */

export interface FirstStartWords {
  /** The heading until the steps are known. */
  readonly title: (app: string) => string;
  /** The name of the list of steps. */
  readonly steps: string;
  /** "Step 2 of 4". */
  readonly step: (nth: number, of: number) => string;
  /** After a step's name in the list, for a screen reader. */
  readonly done: string;
  readonly skipped: string;
  readonly toCome: string;
  readonly current: string;
  readonly save: string;
  readonly goOn: string;
  readonly back: string;
  readonly skip: string;
  readonly needed: (app: string) => string;
  /** `what` are the names of what is missing, one of each group. */
  readonly lacks: (app: string, what: readonly (readonly string[])[]) => string;
  readonly ready: (app: string) => string;
  readonly open: (app: string) => string;
  readonly loading: string;
  readonly unread: string;
  readonly unopened: (label: string) => string;
  readonly again: string;
  /** For somebody who may not change settings. */
  readonly notYours: string;

  // Where the app has found a backup.
  readonly code: string;
  /** Before the command that prints the code. */
  readonly codeFrom: string;
  readonly wrongCode: string;
  readonly tooMany: string;
  readonly needsHttps: string;
  readonly silent: string;
  readonly way: string;
  readonly fresh: string;
  readonly backup: string;
  readonly folder: string;
  readonly folderNote: string;
  readonly which: string;
  readonly backupOf: string;
  readonly what: string;
  readonly everything: string;
  readonly settingsOnly: string;
  /** The heading of what a person reads before it comes back. */
  readonly sure: string;
  readonly made: string;
  readonly version: string;
  readonly from: string;
  /** It is of another store. */
  readonly other: string;
  readonly holds: string;
  /** What goes, and after it how much there is now. */
  readonly replaces: string;
  readonly all: string;
  readonly allBut: string;
  /** What this backup does not have. */
  readonly stays: string;
  readonly lacksThen: string;
  readonly afterwards: string;
  /** Before the command, for the code after the app has started again. */
  readonly newCode: string;
  readonly accountFirst: string;
  readonly bring: string;
  readonly none: string;
  readonly noneFits: (app: string) => string;
  /** Before the option that mounts a folder. */
  readonly mount: string;
  /** The backup that was chosen is not there any more. */
  readonly gone: string;
  /** A person has not agreed to something. */
  readonly unchanged: string;
  readonly unreadable: (file: string) => string;
  readonly waits: string;
  /** The same after two minutes. */
  readonly waitsLong: string;
  /** Above the account, once the data is back. */
  readonly isBack: string;
  readonly settingsNext: (backup: string) => string;
  readonly settingsWait: (backup: string) => string;
  readonly settingsBack: (backup: string) => string;
  /** They are saved, and the app has not taken all of them over. */
  readonly settingsLate: (backup: string) => string;
  readonly settingsNot: (backup: string) => string;
  readonly damaged: string;
  readonly tooNew: string;
  readonly without: string;
  readonly settingsUnsure: (backup: string) => string;
}

export const WORDS: FirstStartWords = {
  title: (app) => `Set up ${app}`,
  steps: "Setup steps",
  step: (nth, of) => `Step ${String(nth)} of ${String(of)}`,
  done: ", done",
  skipped: ", skipped",
  toCome: ", to come",
  current: ", current step",
  save: "Save and go on",
  goOn: "Go on",
  back: "Back",
  skip: "Skip for now",
  needed: (app) => `${app} cannot work without this.`,
  lacks: (app, what) =>
    `${app} cannot work yet. It still lacks: ${what.map((group) => group.join(" or ")).join(", ")}.`,
  ready: (app) => `${app} is ready`,
  open: (app) => `Open ${app}`,
  loading: "Loading…",
  unread: "The app did not answer. What you have saved is kept.",
  unopened: (label) => `${label} could not be opened.`,
  again: "Try again",
  notYours: "The app is not set up yet. Ask its owner.",
  code: "Setup code",
  codeFrom: "This command on the server prints it:",
  wrongCode: "This is not the code, or it is an old one. Run the command again.",
  tooMany: "Too many tries. Wait a minute, then try again.",
  needsHttps: "This works only at the address of the app that begins with https.",
  silent: "The app did not answer. Try again in a moment.",
  way: "How do you want to begin?",
  fresh: "Start fresh",
  backup: "Bring back a backup",
  folder: "Folder of the backups",
  folderNote: "The app's own backups go there too from now on.",
  which: "Choose a backup",
  backupOf: "Backup",
  what: "What comes back",
  everything: "Everything",
  settingsOnly: "The settings only",
  sure: "Before it comes back",
  made: "Made",
  version: "Version",
  from: "From",
  other: "Another installation of the app, or one that is gone.",
  holds: "In it",
  replaces: "What goes",
  all: "Everything the app has stored now is erased and replaced.",
  allBut: "What the app has stored now is erased and replaced, but for what stays.",
  stays: "Stays as it is, since this backup does not have it",
  lacksThen: "Not in it",
  afterwards: "After it",
  newCode: "The app starts again and asks for a new code. This command prints it:",
  accountFirst:
    "You make your account first. Then the settings come back, without passwords. Those have to be typed in again.",
  bring: "Bring it back",
  none: "There is no backup in this folder.",
  noneFits: (app) => `This version of ${app} can take none of the backups in this folder.`,
  mount: "Mount the folder with your backups when you start the container:",
  gone: "It is not there any more. Choose another one.",
  unchanged: "Nothing has changed.",
  unreadable: (file) =>
    `Today's file "${file}" cannot be read. What only it holds would be lost. Bring the backup back all the same.`,
  waits: "The backup comes back. The app starts again for it. This can take some minutes.",
  waitsLong:
    "The backup is not back yet. If the app does not come back by itself, start its container again. This page goes on by itself then.",
  isBack:
    "The backup is back. Set up your sign-in again: with the address you had, what was yours is yours again.",
  settingsNext: (backup) => `First your account. Then the settings of ${backup} come back.`,
  settingsWait: (backup) => `The settings of ${backup} come back. This can take some minutes.`,
  settingsBack: (backup) => `The settings of ${backup} are back.`,
  settingsLate: (backup) =>
    `The settings of ${backup} are saved. The app takes all of them over when it starts again.`,
  settingsNot: (backup) => `The settings of ${backup} were not brought back. Nothing has changed.`,
  damaged: "The backup cannot be read.",
  tooNew: "This version of the app does not take all of them.",
  without: "Go on without them",
  settingsUnsure: (backup) =>
    `Nobody can say whether the settings of ${backup} are back. Look at each step.`,
};
