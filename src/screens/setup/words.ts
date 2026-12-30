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
};
