/**
 * view.ts — `rootView()` lays out the view of one root, a post, a poll or
 * a task: its row, the composer under it, then its comments newest first,
 * held while the reader is in them, with Show older at their foot.
 * @module
 * @internal
 */

import { instances } from "../../core/lifetime/lifetime.js";
import { safely } from "../../core/safely/safely.js";
import { enhanceHeldList, type HeldList } from "../held-list/held-list.js";
import { enhanceLoadMore, type LoadMorePage } from "../load-more/load-more.js";
import { DEFAULTS, OLDER_FAILED, wordsOf, type ThreadWords } from "./words.js";

export interface RootViewOptions {
  /** What the root is, as its row names it, in the lists' names. */
  readonly name: string;
  /** The root's item: an `li` holding its `.cp-list-row`, whose body is
   *  the root's own, such as a post's prose, a poll's tally or a task's
   *  title, state and polls. */
  readonly root: HTMLLIElement;
  /** What the reader writes with, above the comments: a post's or a
   *  task's form, or a poll's cast form. */
  readonly composer: Element;
  /** The first page of comments and status posts, newest first, each an
   *  `li` as the server ordered them. */
  readonly comments: Iterable<HTMLLIElement>;
  /** Loads the next older page, given while one is left; it becomes the
   *  load-more of a Show older foot. */
  readonly older?: (signal: AbortSignal) => Promise<LoadMorePage>;
  readonly words?: ThreadWords;
  /** Ends the held list's and Show older's wiring; what is written stays. */
  readonly signal?: AbortSignal;
}

export interface RootView {
  /** The comments' list, newest first. */
  readonly list: HTMLOListElement;
  /** Holds the list: a comment that arrives goes in at its top through
   *  `change()`, and the app calls `show()` once the reader's own is in. */
  readonly held: HeldList;
}

const record = instances();

/** An app's words, or `fallback` when they throw. */
const said = (words: () => string, fallback: string): string => safely(words, () => fallback);

function cards(label: string): HTMLOListElement {
  const list = document.createElement("ol");
  list.className = "cp-list";
  list.setAttribute("role", "list");
  list.dataset["surface"] = "card";
  list.dataset["lines"] = "wrap";
  list.setAttribute("aria-label", label);
  return list;
}

/**
 * Writes into `el` the root's item in a list of its own, the composer, and
 * the comments' list ending in a `li.cp-list-foot` Show older while
 * `older` is given. A second call on `el` rewrites it and ends the first's
 * wiring. Under a signal already aborted nothing moves or is written, and
 * the view returned is an empty, unwired list.
 * @throws {TypeError} for a root or a comment that is not an `li`, or a
 * root with no `.cp-list-row`, before any write.
 */
export function rootView(el: Element, options: RootViewOptions): RootView {
  const { root, composer, older, name } = options;
  const items = [...options.comments];
  if (!(root instanceof HTMLLIElement) || root.querySelector(":scope > .cp-list-row") === null) {
    throw new TypeError("thread: the root is no li holding a .cp-list-row");
  }
  if (items.some((li) => !(li instanceof HTMLLIElement))) {
    throw new TypeError("thread: a comment is no li");
  }
  const w = wordsOf(options.words);
  const list = cards(said(() => w.commentsList(name), DEFAULTS.commentsList(name)));
  const signal = record.replace(el, options.signal);
  if (signal === null) {
    return { list, held: enhanceHeldList(list, { signal: AbortSignal.abort() }) };
  }
  const own = cards(name);
  own.append(root);
  list.append(...items);
  let button: HTMLButtonElement | undefined;
  if (older !== undefined) {
    const foot = document.createElement("li");
    foot.className = "cp-list-foot";
    button = document.createElement("button");
    button.type = "button";
    button.className = "cp-button";
    button.dataset["size"] = "sm";
    button.textContent = w.older;
    foot.append(button);
    list.append(foot);
  }
  el.replaceChildren(own, composer, list);
  if (button !== undefined && older !== undefined) {
    const { olderFailed } = w;
    enhanceLoadMore(button, {
      load: older,
      words: {
        count: (n) => said(() => w.olderCount(n), DEFAULTS.olderCount(n)),
        failed: (reason) =>
          typeof olderFailed === "string"
            ? olderFailed
            : said(() => olderFailed(reason), OLDER_FAILED),
      },
      signal,
    });
  }
  const held = enhanceHeldList(list, {
    edge: "start",
    arrive: "insert",
    words: { count: (n) => said(() => w.newComments(n), DEFAULTS.newComments(n)) },
    signal,
  });
  return { list, held };
}
