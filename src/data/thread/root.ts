/**
 * root.ts — `enhanceRootRow()` writes a root row's comment count, as the
 * link to its view, and its follow state into the row's end: a quiet Follow
 * that stays pending until the app's re-read says followed, then the muted
 * word Following in its place.
 * @module
 * @internal
 */

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { instances, until } from "../../core/lifetime/lifetime.js";
import { safely } from "../../core/safely/safely.js";
import { announce } from "../../feedback/announce/announce.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { focusOn, rowOf } from "../list-row/row.js";
import { endOf } from "./end.js";
import { followFailed, wordsOf, type ThreadWords } from "./words.js";

/** What the row shows of its root, as the server's latest read gives it. */
export interface RootState {
  /** What the root is, such as its subject, or its author's name when it
   *  has none, in the names of its link and its button. */
  readonly name: string;
  /** Its comments, a whole number from 0. */
  readonly comments: number;
  /** The address of the root's view; absent in that view itself, where
   *  the count is plain words. */
  readonly href?: string;
  readonly following: boolean;
}

export interface RootOptions {
  /** Follows the root and reads it again, resolving with the re-read's
   *  `following`. Without it a root not followed offers no Follow. Its
   *  signal aborts with the module's. */
  readonly follow?: (signal: AbortSignal) => Promise<boolean>;
  readonly words?: ThreadWords;
  /** Ends a follow under way and the button's wiring; what is written stays. */
  readonly signal?: AbortSignal;
}

const record = instances();

function followingWord(w: Required<ThreadWords>): HTMLSpanElement {
  const word = document.createElement("span");
  word.dataset["part"] = "following";
  word.textContent = w.following;
  return word;
}

function commentsCount(state: RootState, w: Required<ThreadWords>): HTMLElement {
  if (state.href === undefined) {
    const count = document.createElement("span");
    count.className = "cp-meta";
    count.dataset["part"] = "comments";
    count.append(glyph("message-square"), w.comments(state.comments));
    return count;
  }
  const a = document.createElement("a");
  a.className = "cp-button";
  a.dataset["variant"] = "quiet";
  a.dataset["size"] = "sm";
  a.dataset["part"] = "comments";
  a.href = state.href;
  a.setAttribute("aria-label", w.commentsOn(state.comments, state.name));
  a.append(glyph("message-square"), w.comments(state.comments));
  return a;
}

function followButton(
  name: string,
  w: Required<ThreadWords>,
  follow: (signal: AbortSignal) => Promise<boolean>,
  life: AbortSignal,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cp-button";
  button.dataset["variant"] = "quiet";
  button.dataset["size"] = "sm";
  button.dataset["part"] = "follow";
  const roll = document.createElement("span");
  roll.className = "cp-roll";
  roll.textContent = w.follow;
  // Outside the roll, so the name keeps the root through every state's words.
  const of = document.createElement("span");
  of.className = "cp-visually-hidden";
  of.textContent = ` ${name}`;
  button.append(glyph("spinner-arc", "busy"), roll, of);
  const cycle = enhanceConfirm(button, { busy: w.followBusy, done: false, signal: life });
  const failed = (reason: unknown): void => {
    announce(followFailed(w.followFailed, reason, name));
  };
  button.addEventListener(
    "click",
    () => {
      let on = false;
      void cycle
        .run(async () => {
          try {
            on = await follow(life);
          } catch (err) {
            if (!life.aborted) {
              failed(err);
            }
            throw err;
          }
          if (!on && !life.aborted) {
            failed(undefined);
          }
        })
        .then(
          (ran) => {
            if (!ran || !on || life.aborted) {
              return;
            }
            const focused = button.contains(document.activeElement);
            const word = followingWord(w);
            button.replaceWith(word);
            if (focused) {
              focusOn(word);
            } else {
              announce(
                safely(
                  () => w.followed(name),
                  () => w.following,
                ),
              );
            }
          },
          () => undefined,
        );
    },
    until(life),
  );
  return button;
}

/**
 * Writes the root's comment count, a link to its view or, with no `href`,
 * a `.cp-meta`, and its follow state in a `.cp-cluster` at the end of the
 * row's `[data-part="end"]`. A second call on the same row
 * rewrites that cluster and ends the first's wiring. `el` is the row or its
 * `li`.
 * @throws {TypeError} for a row with no end, and a RangeError for a count
 * that is not a whole number from 0, before any write.
 */
export function enhanceRootRow(el: Element, state: RootState, options: RootOptions = {}): void {
  const end = endOf(el);
  if (!Number.isSafeInteger(state.comments) || state.comments < 0) {
    throw new RangeError(`thread: ${String(state.comments)} is not a count of comments`);
  }
  const life = record.replace(rowOf(el), options.signal);
  if (life === null) {
    return;
  }
  const w = wordsOf(options.words);
  let cluster = end.querySelector<HTMLElement>(":scope > .cp-cluster[data-cp-root]");
  if (cluster === null) {
    cluster = document.createElement("span");
    cluster.className = "cp-cluster";
    cluster.dataset["cpRoot"] = "";
    end.append(cluster);
  }
  cluster.replaceChildren(commentsCount(state, w));
  if (state.following) {
    cluster.append(followingWord(w));
  } else if (options.follow !== undefined) {
    cluster.append(followButton(state.name, w, options.follow, life));
  }
}
