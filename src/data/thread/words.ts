/**
 * words.ts — the words the thread parts write, each with its English
 * default, which an app replaces through a part's `words` option.
 * @module
 * @internal
 */

export interface ThreadWords {
  /** After a message's time once the reader's copy was replaced. Default
   *  "Replaced". */
  readonly replaced?: string;
  /** A root's comment count, the link that opens its view. Default "No
   *  comments yet", "1 comment", "3 comments". */
  readonly comments?: (count: number) => string;
  /** That link's name, with the root's name. Default "3 comments on Feed
   *  scroll". */
  readonly commentsOn?: (count: number, name: string) => string;
  /** The button that follows a root. Default "Follow". */
  readonly follow?: string;
  /** Its words while the follow and the re-read run. Default "Following…". */
  readonly followBusy?: string;
  /** In its place once the re-read says followed. Default "Following". */
  readonly following?: string;
  /** Said when a follow lands while focus is elsewhere. Default "Following
   *  Feed scroll". */
  readonly followed?: (name: string) => string;
  /** Said when the follow fails, built from what it rejected with, or
   *  undefined when the re-read says not followed. Default "Could not
   *  follow Feed scroll. Try again." */
  readonly followFailed?: string | ((reason: unknown, name: string) => string);
  /** A status post whose code the app's table lacks. Default "Updated". */
  readonly otherEvent?: string;
  /** A poll's tally's name, with the poll's. Default "Ballots on Which way
   *  do comments run?". */
  readonly tally?: (name: string) => string;
  /** The tally's column heads. Default "Choice" and "Ballots". */
  readonly tallyOption?: string;
  readonly tallyCount?: string;
  /** Beside the options the server's result names. Default "Won" and
   *  "Tied". */
  readonly won?: string;
  readonly tied?: string;
  /** The filter chips' group name and the chip for every ballot. Default
   *  "Ballots by choice" and "All". */
  readonly byChoice?: string;
  readonly all?: string;
  /** The cast form's legend and reason label. Default "Your choice" and
   *  "Your reason". */
  readonly choose?: string;
  readonly reason?: string;
  /** Its button, its words while the cast and the re-read run, and its
   *  words while the reader's ballot can be replaced. Default "Cast your
   *  ballot", "Casting…" and "Replace your ballot". */
  readonly cast?: string;
  readonly castBusy?: string;
  readonly replace?: string;
  /** Said once the re-read holds the ballot, and in the form's place once
   *  it can no longer be replaced. Default "Your ballot is in". */
  readonly castIn?: string;
  /** The errors of a cast with no choice and of a reason past its limit,
   *  and the summary's heading for both. Default "Choose one to cast your
   *  ballot.", "Shorten your reason to send it." and "2 fields need a fix
   *  before your ballot is cast". */
  readonly chooseOne?: string;
  readonly reasonLong?: string;
  readonly castFix?: (count: number) => string;
  /** Shown when the cast fails, built from what it rejected with, or
   *  undefined when the re-read lacks the ballot. Default "Could not cast
   *  your ballot. Try again." */
  readonly castFailed?: string | ((reason: unknown) => string);
  /** A root view's comments list's name, with the root's. Default
   *  "Comments on Feed scroll". */
  readonly commentsList?: (name: string) => string;
  /** Its foot's button, and what is said once an older page is in.
   *  Default "Show older", and "1 older comment", "20 older comments". */
  readonly older?: string;
  readonly olderCount?: (count: number) => string;
  /** Said when an older page fails, built from what it rejected with.
   *  Default "Older comments did not load." */
  readonly olderFailed?: string | ((reason: unknown) => string);
  /** The count of comments that came while the reader was in older ones.
   *  Default "1 new comment", "3 new comments". */
  readonly newComments?: (count: number) => string;
}

import { safely } from "../../core/safely/safely.js";

const comments = (n: number): string =>
  n === 0 ? "No comments yet" : n === 1 ? "1 comment" : `${String(n)} comments`;

const failed = (_: unknown, name: string): string => `Could not follow ${name}. Try again.`;

const CAST_FAILED = "Could not cast your ballot. Try again.";

export const OLDER_FAILED = "Older comments did not load.";

const counted =
  (one: string) =>
  (n: number): string =>
    n === 1 ? `1 ${one} comment` : `${String(n)} ${one} comments`;

export const DEFAULTS: Required<ThreadWords> = {
  replaced: "Replaced",
  comments,
  commentsOn: (n, name) => `${comments(n)} on ${name}`,
  follow: "Follow",
  followBusy: "Following…",
  following: "Following",
  followed: (name) => `Following ${name}`,
  followFailed: failed,
  otherEvent: "Updated",
  tally: (name) => `Ballots on ${name}`,
  tallyOption: "Choice",
  tallyCount: "Ballots",
  won: "Won",
  tied: "Tied",
  byChoice: "Ballots by choice",
  all: "All",
  choose: "Your choice",
  reason: "Your reason",
  cast: "Cast your ballot",
  castBusy: "Casting…",
  replace: "Replace your ballot",
  castIn: "Your ballot is in",
  chooseOne: "Choose one to cast your ballot.",
  reasonLong: "Shorten your reason to send it.",
  castFix: (n) => `${String(n)} fields need a fix before your ballot is cast`,
  castFailed: CAST_FAILED,
  commentsList: (name) => `Comments on ${name}`,
  older: "Show older",
  olderCount: counted("older"),
  olderFailed: OLDER_FAILED,
  newComments: counted("new"),
};

/** `words` over the defaults, key by key. */
export function wordsOf(words: ThreadWords = {}): Required<ThreadWords> {
  return { ...DEFAULTS, ...words };
}

/** What `say` gives for a follow that failed with `reason`; an app's
 *  function that throws gives the default. */
export function followFailed(
  say: Required<ThreadWords>["followFailed"],
  reason: unknown,
  name: string,
): string {
  return typeof say === "string"
    ? say
    : safely(
        () => say(reason, name),
        () => failed(reason, name),
      );
}

/** What `say` gives for a cast that failed with `reason`; an app's
 *  function that throws gives the default. */
export function castFailed(say: Required<ThreadWords>["castFailed"], reason: unknown): string {
  return typeof say === "string"
    ? say
    : safely(
        () => say(reason),
        () => CAST_FAILED,
      );
}
