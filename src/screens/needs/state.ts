/**
 * state.ts — what waits for a person, kept current for the whole app: the
 * number in a menu, and muting from any list that shows it.
 * @module
 */

import { passively, type Outcome, type Send } from "../../core/call/call.js";
import { date } from "../../core/format/format.js";
import type { Act } from "../../data/list/acts.js";
import type { ManyAct } from "../../data/list/ticks.js";
import { calls, type Asked, type Need, type NeedList, type Which } from "./calls.js";
import { WORDS, type NeedsWords } from "./words.js";

const DAY_MS = 86_400_000;
/** Without live lists the number is read this often while the page is seen. */
const LOOK_MS = 60_000;
/** The most the server answers or takes at once. */
const PAGE = "200";
const MOST = 500;

export interface NeedsOptions {
  /** Sends one call. The path follows the address of the list. */
  readonly send: Send;
  /** Told what to call when something moved, as live lists tell it. */
  readonly on?: (moved: () => void, signal: AbortSignal) => void;
  readonly words?: Partial<NeedsWords>;
  /** Ends it, such as with the sign-in. */
  readonly signal: AbortSignal;
}

/** How many wait, and how many of them came up after the person's last look. */
export interface NeedsCount {
  readonly waiting: number;
  readonly fresh: number;
}

export interface MuteOptions {
  /** Whether this person may mute. The server checks it all the same. */
  readonly may: boolean;
  /** Told what could not be done, in a sentence. */
  readonly tell: (text: string) => void;
  /** Whether the list shows what is muted. For several rows it then offers to
   *  unmute them, and else to mute them. */
  readonly muted: boolean;
}

export interface Needs {
  /** Told how many wait, now and each time that is another number. */
  count(hear: (now: NeedsCount) => void, signal: AbortSignal): void;
  /** What a list of these rows offers: in a row's menu and for several. */
  mutes<T extends Need>(options: MuteOptions): MuteActs<T>;
  /** Who has muted it and until when, or `undefined` for what is not. */
  mutedLine(need: Need): string | undefined;
  /** The whole list was opened and its first answer, of the time `at`, is
   *  shown. Once for each opening. Whether the server knows it now. */
  seen(at: string): Promise<boolean>;
  /** Told when something moved or was muted, so that a list is read anew. An
   *  act ends once that is done. */
  moved(hear: () => void | Promise<void>, signal: AbortSignal): void;
  /** Reads the number and the open lists again, such as after an act of the
   *  app that ends what waits. */
  refresh(): Promise<void>;
}
export interface MuteActs<T> {
  readonly acts: (need: T) => readonly Act[];
  readonly many: readonly ManyAct<T>[];
}

/** What the page has beside it. */
interface NeedsCore {
  readonly words: NeedsWords;
  /** Ends with the sign-in. */
  readonly signal: AbortSignal;
  readonly list: (
    query: {
      readonly muted?: boolean;
      readonly fresh?: boolean;
      /** The person has asked for it. */
      readonly isAsked: boolean;
    },
    cursor?: string,
  ) => Promise<NeedList | undefined>;
}
const cores = new WeakMap<Needs, NeedsCore>();
/** What `needs` keeps to itself. */
export function coreOf(needs: Needs): NeedsCore {
  const core = cores.get(needs);
  if (core === undefined) {
    throw new TypeError("needs: this comes from whatWaits()");
  }
  return core;
}

/** Keeps what waits for the person who is signed in. */
export function whatWaits(options: NeedsOptions): Needs {
  const { send, on, signal } = options;
  const words = { ...WORDS, ...options.words };
  const ask = calls(send, signal);
  const look = calls(passively(send), signal);
  const hearers = new Set<() => void | Promise<void>>();
  const counters = new Set<(now: NeedsCount) => void>();
  let now: NeedsCount | undefined;
  /** The server's clock against this page's own, which never jumps. */
  let clock: number | undefined;
  let counting: Promise<void> | undefined;
  /** Something moved since the number was asked for. */
  let isOld = false;
  let isBare = false;

  const noteTime = (at: string): void => {
    const time = Date.parse(at);
    if (!Number.isNaN(time)) {
      clock = time - performance.now();
    }
  };
  const tell = (next: NeedsCount): void => {
    if (now?.waiting !== next.waiting || now.fresh !== next.fresh) {
      now = next;
      for (const hear of counters) {
        hear(next);
      }
    }
  };
  const readCount = async (): Promise<void> => {
    const came = await look.list({ limit: "1", counts: "true" });
    if (came.kind !== "done") {
      if (came.kind === "refused" && now !== undefined) {
        // It is no longer for this person to know.
        tell({ waiting: 0, fresh: 0 });
      }
      return;
    }
    const { at, total: waiting, fresh = 0 } = came.value;
    if (came.value.fresh === undefined && !isBare) {
      isBare = true;
      reportError(new Error("needs: the list has no `counts`, so nobody knows how many are new"));
    }
    noteTime(at);
    tell({ waiting, fresh });
  };
  /** One reading at a time. What moves meanwhile is read once more. */
  const count = (): Promise<void> => {
    isOld = true;
    counting ??= (async () => {
      while (isOld && !signal.aborted) {
        isOld = false;
        await readCount();
      }
      counting = undefined;
    })();
    return counting;
  };
  const moved = async (): Promise<void> => {
    await Promise.all([counters.size > 0 && count(), ...[...hearers].map((hear) => hear())]);
  };
  const add = <T>(to: Set<T>, one: T, until: AbortSignal): void => {
    if (until.aborted) {
      return;
    }
    to.add(one);
    until.addEventListener("abort", () => {
      to.delete(one);
    });
  };

  if (on === undefined) {
    const peek = (): void => {
      if (document.visibilityState === "visible") {
        void moved();
      }
    };
    const timer = setInterval(peek, LOOK_MS);
    document.addEventListener("visibilitychange", peek, { signal });
    signal.addEventListener("abort", () => {
      clearInterval(timer);
    });
  } else {
    on(() => void moved(), signal);
  }

  /** Whether all of it was done, once the lists show it. Whatever was not is
   *  told. */
  const done = async (
    needs: readonly Asked[],
    work: (some: readonly Asked[]) => Promise<Outcome<readonly Which[] | undefined>>,
    tell: (text: string) => void,
  ): Promise<boolean> => {
    let refused = 0;
    let wrong: string | undefined;
    for (let from = 0; from < needs.length && wrong === undefined; from += MOST) {
      const came = await work(needs.slice(from, from + MOST));
      if (came.kind === "done") {
        refused += came.value?.length ?? 0;
      } else {
        const isNothing = came.kind === "refused" && from === 0;
        wrong = isNothing ? words.undone(came.refusal.message) : words.unsure;
      }
    }
    await moved();
    const why = wrong ?? (refused > 0 ? words.refused(refused) : undefined);
    if (why !== undefined) {
      tell(why);
    }
    return wrong === undefined && refused < needs.length;
  };

  const needs: Needs = {
    count: (hear, until) => {
      add(counters, hear, until);
      if (now !== undefined) {
        hear(now);
      }
      void count();
    },
    mutes: <T extends Need>({ may, tell, muted }: MuteOptions): MuteActs<T> => {
      const later = (ms: number): string =>
        new Date((clock === undefined ? Date.now() : clock + performance.now()) + ms).toISOString();
      const ways = [
        { name: "mute", label: words.untilNews, until: () => undefined },
        { name: "day", label: words.forDay, until: () => later(DAY_MS) },
        { name: "week", label: words.forWeek, until: () => later(7 * DAY_MS) },
      ].map(({ name, label, until }) => ({
        name,
        label,
        isFor: (need: T): boolean => need.muted_at === undefined,
        run: (some: readonly T[]) => done(some, (part) => ask.mute(part, until()), tell),
      }));
      const all = !may
        ? []
        : [
            ...ways,
            {
              name: "unmute",
              label: words.unmute,
              isFor: (need: T): boolean => need.muted_at !== undefined,
              run: (some: readonly T[]) => done(some, (part) => ask.unmute(part), tell),
            },
          ];
      return {
        acts: (need) =>
          all
            .filter(({ isFor }) => isFor(need))
            .map(({ name, label, run }) => ({ name, label, run: () => run([need]) })),
        many: all
          .filter(({ name }) => (name === "unmute") === muted)
          .map(({ name, label, isFor, run }) => ({
            name,
            label,
            run,
            closed: (need) => (isFor(need) ? undefined : ""),
            sends: ({ code, id, mark }) => JSON.stringify([code, id, mark]),
          })),
      };
    },
    mutedLine: ({ muted_at: at, muted_by: who = "", muted_until: until }) =>
      at === undefined
        ? undefined
        : words.mutedBy(who, until === undefined ? undefined : date(Date.parse(until), "near")),
    seen: async (at) => {
      noteTime(at);
      const came = await ask.seen(at);
      if (counters.size > 0) {
        void count();
      }
      return came.kind === "done";
    },
    moved: (hear, until) => {
      add(hearers, hear, until);
    },
    refresh: moved,
  };
  cores.set(needs, {
    words,
    signal,
    list: async ({ muted, fresh, isAsked }, cursor) => {
      const came = await (isAsked ? ask : look).list({
        limit: PAGE,
        ...(muted === true && { muted: "true" }),
        ...(fresh === true && { new: "true" }),
        ...(cursor !== undefined && { cursor }),
      });
      if (came.kind === "done") {
        noteTime(came.value.at);
        return came.value;
      }
      return undefined;
    },
  });
  return needs;
}
