/**
 * words.ts — every word a form says by itself, for an app in another language.
 * What a field is called and what an error of the server says come from the
 * app.
 * @module
 */

import { number } from "../../core/format/format.js";
import type { FilesWords } from "../file/file.js";
import type { LeavingWords } from "../form/leaving.js";

interface Words {
  readonly save: string;
  /** In place of `save` while a field stands otherwise elsewhere. */
  readonly over: string;
  readonly discard: string;
  /** The name of the bar with both. */
  readonly unsaved: string;
  readonly changes: (n: number) => string;
  readonly needed: string;
  /** What the small "i" beside `label` is called. */
  readonly about: (label: string) => string;
  /** Above the form, when several fields have an error. */
  readonly wrong: (n: number) => string;
  /** Said to a screen reader when the bar goes. */
  readonly saved: string;
  readonly discarded: string;
  /** What a save that did not work says. */
  readonly failed: string;
  /** Of a section of the settings: while it is read, when it could not be, and
   *  what a backup says of it. */
  readonly loading: string;
  readonly unopened: (name: string) => string;
  readonly offered: string;
  readonly fill: string;
  /** The button that tries things out, a try that went well, and one that nobody
   *  has answered. */
  readonly test: string;
  readonly works: string;
  readonly untested: string;
  /** Of a form in steps: the button that goes on, the one that goes back to a
   *  step and its name, and what is said of the steps before and after. */
  readonly next: string;
  readonly change: string;
  readonly changeStep: (title: string) => string;
  readonly stepDone: string;
  readonly stepToCome: string;
  /** Before the title of the open one, for a screen reader. */
  readonly stepOf: (i: number, count: number) => string;
  /** Why an earlier step is open again. */
  readonly retest: string;
  /** For a refusal that nobody has a sentence for. */
  readonly notAllowed: string;
  /** For a save that is certain not to have been done, for one nobody knows
   *  of, and while it is sent again. */
  readonly unanswered: string;
  readonly unknown: string;
  readonly resending: string;
  /** What a check that did not answer says. */
  readonly unchecked: string;
  /** Under a warning for which a save has stopped. */
  readonly warned: string;
  /** Under a field that somebody else has changed as well. */
  readonly elsewhere: (value: string) => string;
  /** The same under a secret, whose value nobody is shown. */
  readonly unseen: string;
  readonly missing: string;
  readonly noNumber: string;
  readonly noAmount: (example: string) => string;
  readonly noTime: string;
  readonly between: (min: string, max: string) => string;
  readonly atLeast: (min: string) => string;
  readonly atMost: (max: string) => string;
  readonly tooLong: (most: number) => string;
  readonly fewer: string;
  readonly more: string;
  readonly add: string;
  /** In a line that searches through many choices. */
  readonly search: string;
  /** While the choices are read, and when nobody has answered. */
  readonly noMatch: string;
  /** What was typed names none of the choices. */
  readonly notListed: string;
  /** In place of a choice where there is none. */
  readonly noneThere: string;
  readonly reading: string;
  readonly unread: string;
  readonly again: string;
  /** Beside what is stored and is no choice any more. */
  readonly noChoice: string;
  readonly nothing: string;
  readonly yes: string;
  readonly no: string;
  /** A secret's states and buttons. */
  readonly set: string;
  readonly notSet: string;
  readonly typeAgain: string;
  readonly cleared: string;
  readonly replace: string;
  readonly enter: string;
  readonly clear: string;
  readonly keep: string;
  readonly show: (label: string) => string;
  /** Where files are dropped, what is chosen otherwise, by the types and the
   *  size it takes, and the name of the list of those that are chosen. */
  readonly dropFile: (several: boolean) => string;
  readonly chooseFile: (types: readonly string[], most: string | undefined) => string;
  readonly chosenFiles: string;
  /** Of a file that is not taken, and what is said of one that is. */
  readonly files: FilesWords;
  /** Of the rows of a list: how many there are, and what is done to one. */
  readonly rows: (n: number) => string;
  readonly tooMany: (most: number) => string;
  readonly up: (row: string) => string;
  readonly down: (row: string) => string;
  readonly drop: (row: string) => string;
  /** Said when one is gone, and when one is in another place. */
  readonly dropped: (row: string) => string;
  readonly place: (row: string, position: number, count: number) => string;
  /** Under a list that somebody else has changed or ordered as well. */
  readonly others: string;
  /** At a row that was changed here and removed by somebody else. */
  readonly gone: string;
  readonly leaving: LeavingWords;
}

export type FormWords = Partial<Words>;
export type AllWords = Words;

const WORDS: Words = {
  save: "Save",
  over: "Save over it",
  discard: "Discard",
  unsaved: "Unsaved changes",
  changes: (n) => (n === 1 ? "1 unsaved change" : `${number(n)} unsaved changes`),
  needed: "(Required)",
  about: (label) => `About ${label}`,
  wrong: (n) => (n === 1 ? "1 thing needs a fix" : `${number(n)} things need a fix`),
  saved: "Saved",
  discarded: "Changes discarded",
  failed: "Nothing was saved. Try again.",
  loading: "Loading…",
  unopened: (name) => `${name} could not be read.`,
  offered: "A backup or a file had other values for this.",
  fill: "Fill them in",
  test: "Test",
  works: "It works.",
  untested: "This could not be tested. Try again.",
  next: "Next",
  change: "Change",
  changeStep: (title) => `Change ${title}`,
  stepDone: ", done",
  stepToCome: ", to come",
  stepOf: (i, count) => `Step ${number(i)} of ${number(count)}: `,
  retest: "Somebody else has changed something here, so it has to be tested again.",
  notAllowed: "This is not allowed.",
  unanswered: "The server did not answer. Nothing was saved.",
  unknown: "It is not known whether this was saved. Reload the page to see what is stored.",
  resending: "No connection. Trying again…",
  unchecked: "This could not be checked. You can still save it.",
  warned: "Nothing is saved yet. Press Save again if this is right.",
  elsewhere: (value) => (value === "" ? "Cleared elsewhere" : `Saved elsewhere as ${value}`),
  unseen: "Somebody else has saved meanwhile. This may have changed too.",
  missing: "Fill this in.",
  noNumber: "Enter a number, such as 5 or 1.5.",
  noAmount: (example) => `Enter an amount, such as ${example}.`,
  noTime: "Enter a time, such as 14:30.",
  between: (min, max) => `Enter ${min} to ${max}.`,
  atLeast: (min) => `Enter ${min} or more.`,
  atMost: (max) => `Enter ${max} or less.`,
  tooLong: (most) => `Use at most ${number(most)} characters.`,
  fewer: "Less",
  more: "More",
  add: "Add",
  search: "Search",
  noMatch: "Nothing matches.",
  notListed: "Choose one from the list.",
  noneThere: "There is nothing to choose from.",
  reading: "Reading the choices",
  unread: "The choices could not be read.",
  again: "Try again",
  noChoice: "No longer there",
  nothing: "Nothing",
  yes: "Yes",
  no: "No",
  set: "Saved",
  notSet: "Not set",
  typeAgain: "Type it again: what was saved here cannot be used",
  cleared: "Removed when you save",
  replace: "Replace",
  enter: "Set",
  clear: "Remove",
  keep: "Keep it as it is",
  show: (label) => `Show ${label}`,
  dropFile: (several) => (several ? "Drop files here" : "Drop a file here"),
  chooseFile: (types, most) => {
    const takes = [...types, ...(most === undefined ? [] : [`up to ${most}`])].join(", ");
    return `or choose from this device${takes === "" ? "" : `: ${takes}`}`;
  },
  chosenFiles: "Chosen",
  files: {
    wrongType: (types, { name }) => `${name} was not added: only ${types} files can be.`,
    tooBig: (max, { name }) => `${name} was not added: it is over ${max}.`,
    chosen: (n) => (n === 1 ? "1 file added" : `${number(n)} files added`),
  },
  rows: (n) => (n === 0 ? "none" : number(n)),
  tooMany: (most) => `Remove some: at most ${number(most)}.`,
  up: (row) => `Move ${row} up`,
  down: (row) => `Move ${row} down`,
  drop: (row) => `Remove ${row}`,
  dropped: (row) => `${row} removed`,
  place: (row, position, count) => `${row}, position ${number(position)} of ${number(count)}`,
  others: "Somebody else has changed this list too.",
  gone: "Removed elsewhere. It is added again if you save.",
  leaving: {},
};

export const wordsOf = (own: FormWords = {}): AllWords => ({ ...WORDS, ...own });
