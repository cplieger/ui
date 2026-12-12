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
}

import { safely } from "../../core/safely/safely.js";

const comments = (n: number): string =>
  n === 0 ? "No comments yet" : n === 1 ? "1 comment" : `${String(n)} comments`;

const failed = (_: unknown, name: string): string => `Could not follow ${name}. Try again.`;

const DEFAULTS: Required<ThreadWords> = {
  replaced: "Replaced",
  comments,
  commentsOn: (n, name) => `${comments(n)} on ${name}`,
  follow: "Follow",
  followBusy: "Following…",
  following: "Following",
  followed: (name) => `Following ${name}`,
  followFailed: failed,
  otherEvent: "Updated",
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
