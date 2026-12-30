/**
 * search.ts — the search over the public list and Debian's packages.
 * @module
 * @internal
 */

import type { Calls, Outcome } from "./calls.js";
import { kindOf } from "./rows.js";
import type { Badge } from "./rows.js";
import type { Job, SearchAnswer, SearchHit } from "./wire.js";

/** How long after the last key a search is sent. */
const PAUSE_MS = 200;

/** A tool that was found. The same name can stand there twice, from two sources. */
export interface Hit {
  readonly key: string;
  readonly name: string;
  readonly about?: string;
  readonly badges: readonly Badge[];
  /** Why it cannot be installed on this server. */
  readonly not?: string;
  /** Its install was asked for: the button waits. */
  readonly queued: boolean;
  /** Asks for its install and settles with whether the server took it. It never rejects. */
  readonly install: () => Promise<boolean>;
}

/** What the search shows. */
export interface Found {
  /** `undefined` until the first answer, and after a search that failed. */
  readonly hits?: readonly Hit[];
  readonly failed: boolean;
  /** How many there are, or why there is none. */
  readonly line: string;
  /** Why Debian's packages are missing, or empty. */
  readonly note: string;
}

/** The search over the public list and Debian's packages. */
export interface Search {
  /** Searches a moment later, or at once with `now`. With no text it shows what is recommended. */
  ask(text: string, now?: boolean): void;
  /** Whether what cannot be installed here is found too. It searches again. */
  withUnavailable(on: boolean): void;
  /** `fit` is the server's order. */
  order(by: "fit" | "name"): void;
  found(): Found;
}

function aptNote(answer: SearchAnswer): string {
  if (answer.apt_available) {
    return "";
  }
  return answer.apt_state === "indexing"
    ? "Debian's packages are not here yet, their list is still being read. Search again in a moment."
    : `Debian's packages cannot be searched here${answer.apt_reason === undefined ? "" : `: ${answer.apt_reason}`}.`;
}

function countLine(answer: SearchAnswer, text: string, app: string): string {
  const shown = answer.results.length;
  if (shown === 0) {
    if (text === "") {
      return "Everything recommended is installed. Search by name.";
    }
    const none = answer.apt_available ? "No tool matches." : "No tool of the list matches.";
    return `${none} What is not here can be installed in a shell of ${app}.`;
  }
  if (!answer.truncated) {
    return `${String(shown)} found`;
  }
  const all = answer.matched ?? 0;
  return `${String(shown)}${all > shown ? ` of ${String(all)}` : ""} shown. Type more to see the rest.`;
}

function badgesOf(hit: SearchHit): Badge[] {
  const source = kindOf(hit.source);
  return [
    source === "apt"
      ? {
          text: "apt",
          why: "A Debian package, in the version apt has. It gets no updates of its own.",
        }
      : { text: source === "aqua" || source === "release" ? "Download" : source },
    ...(hit.version !== undefined && hit.version !== "" ? [{ text: hit.version }] : []),
    ...(hit.lsp === true ? [{ text: "Language server" }] : []),
  ];
}

/**
 * A search of its own. `install` starts an install and says whether it was taken, `changed` is
 * called after each change, and `signal` ends it.
 */
export function search(
  app: string,
  calls: Calls,
  install: (name: string, source?: string) => Promise<Outcome<Job | undefined>>,
  changed: () => void,
  signal: AbortSignal,
): Search {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asked = 0;
  let text = "";
  let unavailable = false;
  let by: "fit" | "name" = "fit";
  let answer: { readonly of: string; readonly got: SearchAnswer | undefined } | undefined;
  /** The hits whose install was asked for, and whether the server has answered. */
  const taken = new Map<string, boolean>();
  const tell = (): void => {
    if (!signal.aborted) {
      changed();
    }
  };

  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    answer = undefined;
  });

  const run = async (): Promise<void> => {
    const mine = asked;
    const of = text;
    const got = await calls.search(of, unavailable);
    // A slow answer never replaces the one of a later question.
    if (mine === asked && !signal.aborted) {
      answer = { of, got: got.kind === "done" ? got.value : undefined };
      // What the server took is an entry of its list now, and no hit any more.
      for (const [key, answered] of taken) {
        if (answered) {
          taken.delete(key);
        }
      }
      changed();
    }
  };

  const hitOf = (hit: SearchHit): Hit => {
    const key = `${hit.source} ${hit.name}`;
    return {
      key,
      name: hit.name,
      badges: badgesOf(hit),
      ...(hit.description !== undefined && { about: hit.description }),
      ...(hit.unavailable === true && { not: hit.reason ?? "It cannot be installed here." }),
      queued: taken.has(key),
      install: async () => {
        if (taken.has(key)) {
          return true;
        }
        taken.set(key, false);
        tell();
        // Only the list's own tools have a source that the server knows by their name.
        const got = await install(hit.name, kindOf(hit.source) === "apt" ? hit.source : undefined);
        if (got.kind === "done") {
          taken.set(key, true);
        } else {
          taken.delete(key);
        }
        tell();
        return got.kind === "done";
      },
    };
  };

  return {
    ask: (words, now = false) => {
      clearTimeout(timer);
      asked++;
      text = words.trim();
      if (now) {
        void run();
      } else {
        timer = setTimeout(() => void run(), PAUSE_MS);
      }
    },
    withUnavailable: (on) => {
      clearTimeout(timer);
      asked++;
      unavailable = on;
      void run();
    },
    order: (wanted) => {
      by = wanted;
      tell();
    },
    found: () => {
      if (answer === undefined) {
        return { failed: false, line: "", note: "" };
      }
      const { of, got } = answer;
      if (got === undefined) {
        return { failed: true, line: "The search failed. Try again.", note: "" };
      }
      const hits = got.results.filter((hit) => unavailable || hit.unavailable !== true).map(hitOf);
      if (by === "name") {
        hits.sort((a, b) => a.name.localeCompare(b.name));
      }
      return { hits, failed: false, line: countLine(got, of, app), note: aptNote(got) };
    },
  };
}
