/**
 * leaving.ts — asks before a person leaves what they have changed and not saved: at a link, a
 * browser's Back, a dialog's close and a reload. Whoever holds the changes says how many wait and
 * drops them.
 * @module
 */

import { shared } from "../../core/lifetime/lifetime.js";
import { isElement, isTag } from "../../core/realm/realm.js";
import { dialogOpening } from "../../core/top-modal/top-modal.js";
import { ask } from "../../overlays/ask/ask.js";
import { type Asker, addAsker, askThenDrop } from "../../overlays/dialog/asker.js";
import { installDialogs } from "../../overlays/dialog/dialog.js";

export interface LeavingWords {
  /** The question, such as "Discard this message?" or "Leave without
   *  saving?". Default "Discard your changes?". */
  readonly question?: string;
  /** A sentence under the question. Default none. */
  readonly detail?: string;
  /** The answer that drops the changes, or a function of their count.
   *  Default "Discard 1 change", "Discard 3 changes". */
  readonly discard?: string | ((count: number) => string);
  /** The answer that keeps them. Default "Keep editing". */
  readonly keep?: string;
}

export interface LeavingOptions {
  /** How many changes wait. */
  readonly waiting: () => number;
  /** Drops them. What cannot be dropped still waits. */
  readonly drop: () => void;
  readonly words?: LeavingWords;
  /** Whether `to` keeps the changes on the page. Default: no address does. */
  readonly within?: (to: URL) => boolean;
  readonly signal?: AbortSignal;
}

export interface Leaving {
  /** To call after `waiting` may answer another number. */
  changed(): void;
  /** Asks for these changes alone; true once they are dropped or none wait. */
  leave(): Promise<boolean>;
}

const DEFAULTS = {
  question: "Discard your changes?",
  discard: (n: number): string => (n === 1 ? "Discard 1 change" : `Discard ${String(n)} changes`),
  keep: "Keep editing",
};

interface Live extends Asker {
  readonly within: (to: URL) => boolean;
}

const live = new Set<Live>();
let passing: Element | null = null;

/**
 * Asks every guard holding a change before the page goes to `to`, as a
 * press on a link that leaves does, for an app's router to call before it
 * acts on the browser's Back, then discards each form once every one said
 * yes. A guard whose `within` accepts `to` asks nothing. Resolves false,
 * nothing discarded, to stay, as when `signal` ends, which takes the
 * question down. `before` runs once every one said yes, for what has to work
 * before anything is discarded, such as signing out; when it resolves false,
 * all stays. Throws a `TypeError` for an address that does not parse.
 */
export function leavePage(
  to?: string | URL,
  signal?: AbortSignal,
  before?: () => Promise<boolean>,
): Promise<boolean> {
  const url = to === undefined ? null : new URL(to, location.href);
  return askThenDrop(
    [...live].filter((g) => url === null || !g.within(url)),
    signal,
    before,
  );
}

/** Where following `link` in this tab goes, or null when it stays on the
 *  document, as a jump to a fragment does, or opens another tab, a download
 *  or a mail link. */
function leavingTo(link: HTMLAnchorElement | HTMLAreaElement): URL | null {
  // HTML "get an element's target": the link's own target, else the first
  // <base target>. Its keywords match ASCII case-insensitively and a name
  // exactly; _parent and _top replace this document from a frame too
  // (https://html.spec.whatwg.org/multipage/document-sequences.html#the-rules-for-choosing-a-navigable).
  const target =
    link.getAttribute("target") ??
    document.querySelector("base[target]")?.getAttribute("target") ??
    "";
  const replaces =
    ["", "_self", "_parent", "_top"].includes(target.toLowerCase()) || target === window.name;
  if (!replaces || link.hasAttribute("download")) {
    return null;
  }
  const to = URL.parse(link.href);
  if (to === null || (to.protocol !== "http:" && to.protocol !== "https:")) {
    return null;
  }
  const here = new URL(location.href);
  const sameDoc =
    to.origin === here.origin && to.pathname === here.pathname && to.search === here.search;
  // Only a non-null fragment, an empty one included, keeps the document
  // (https://html.spec.whatwg.org/multipage/browsing-the-web.html#navigate),
  // and `to.hash` reads "" for both an empty fragment and none.
  return sameDoc && link.href.includes("#") ? null : to;
}

// A press on a link that leaves is stopped before the page's router sees it,
// so in the window's capture phase, and pressed again once every guard lets
// it go. A @cplieger/reactive/router given confirmLeave marks
// <html data-router-links> and asks its guards, then confirmLeave, so a
// guard's no comes before any discard; the press is then the router's alone.
const links = shared((signal) => {
  addEventListener(
    "click",
    (e) => {
      if (
        document.documentElement.hasAttribute("data-router-links") ||
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      const start = e.composedPath()[0];
      const link = isElement(start) ? start.closest("a[href], area[href]") : null;
      if (!(isTag(link, "a") || isTag(link, "area")) || link === passing) {
        return;
      }
      const to = leavingTo(link);
      const guards = to === null ? [] : [...live].filter((g) => !g.within(to));
      if (!guards.some((g) => g.waiting())) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      void askThenDrop(guards).then((go) => {
        if (go) {
          passing = link;
          link.click();
          passing = null;
        }
      });
    },
    { capture: true, signal },
  );
});

/** Asks before the person leaves `host` while changes wait in it. */
export function guardLeaving(host: Element, what: LeavingOptions): Leaving {
  const { signal } = what;
  const words = { ...DEFAULTS, ...what.words };
  const dialog = host.closest("dialog.cp-dialog");
  let unloading = false;
  let stopped = signal?.aborted === true;
  const holding = (): boolean =>
    host.isConnected && (!isTag(dialog, "dialog") || dialog.open) && what.waiting() > 0;

  const onUnload = (e: BeforeUnloadEvent): void => {
    if (holding()) {
      e.preventDefault();
    }
  };
  // Listened to only while a change waits, so the page stays in the
  // back-forward cache otherwise.
  const unload = (on: boolean): void => {
    if (on === unloading || (on && stopped)) {
      return;
    }
    unloading = on;
    if (on) {
      addEventListener("beforeunload", onUnload);
    } else {
      removeEventListener("beforeunload", onUnload);
    }
  };

  // One question is shown at a time and every caller shares it. It is for
  // this guard and, in a dialog, this opening of it: once either ends it is
  // taken down, and a yes given before no longer holds. A caller whose signal
  // ends is answered no at once, and the question is taken down once every
  // caller's has, so a caller after that is asked afresh.
  interface Shown {
    readonly answer: Promise<() => boolean>;
    readonly gone: AbortController;
    callers: number;
  }
  let pending: Shown | null = null;
  const show = (): Shown => {
    const n = what.waiting();
    const answer = typeof words.discard === "function" ? words.discard(n) : words.discard;
    const opening = isTag(dialog, "dialog") && dialog.open ? dialogOpening(dialog) : null;
    const gone = new AbortController();
    const ends = [opening?.signal, signal, gone.signal].filter((s) => s !== undefined);
    const opts = {
      tone: "danger",
      confirmLabel: answer,
      cancelLabel: words.keep,
      signal: AbortSignal.any(ends),
    } as const;
    const holds = (): boolean => !stopped && (opening?.live() ?? true);
    const shown: Shown = {
      answer: (words.detail === undefined
        ? ask(words.question, opts)
        : ask(words.detail, { ...opts, title: words.question })
      )
        .then((yes) => () => yes && holds())
        .finally(() => {
          if (pending === shown) {
            pending = null;
          }
        }),
      gone,
      callers: 0,
    };
    return shown;
  };
  const question = (asker?: AbortSignal): Promise<() => boolean> => {
    if (asker?.aborted === true) {
      return Promise.resolve(() => false);
    }
    const shown = (pending ??= show());
    shown.callers++;
    return new Promise((resolve) => {
      const leave = (): void => {
        resolve(() => false);
        shown.callers--;
        if (shown.callers === 0) {
          if (pending === shown) {
            pending = null;
          }
          shown.gone.abort();
        }
      };
      asker?.addEventListener("abort", leave, { once: true });
      void shown.answer.then((holds) => {
        asker?.removeEventListener("abort", leave);
        resolve(holds);
      });
    });
  };

  const self: Live = {
    waiting: holding,
    ask: question,
    dropped: what.drop,
    within: what.within ?? (() => false),
  };
  if (!stopped) {
    live.add(self);
    const hold = signal === undefined ? {} : { signal };
    links.install(hold);
    if (isTag(dialog, "dialog")) {
      installDialogs(hold);
      addAsker(dialog, self, signal);
    }
    unload(what.waiting() > 0);
    signal?.addEventListener(
      "abort",
      () => {
        stopped = true;
        live.delete(self);
        unload(false);
      },
      { once: true },
    );
  }
  return {
    changed: () => {
      unload(what.waiting() > 0);
    },
    leave: () => askThenDrop([self]),
  };
}
