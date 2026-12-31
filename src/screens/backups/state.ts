/**
 * state.ts — what the page knows of the backups and what can be done with
 * them, whatever order the answers and the news come in.
 * @module
 * @internal
 */

import { passively, type Send } from "../../core/call/call.js";
import { aloneEnds, aloneKept, type AloneEnding } from "./alone.js";
import { calls, type Outcome, type Refusal, type Target } from "./calls.js";
import { kept } from "./kept.js";
import type { Attempt, Folders, Replaced, Runs, State } from "./wire.js";
import { wishes, type Ending, type Wish } from "./wish.js";

/** How often the server is asked while a backup is made or one comes back, in ms. */
const SOON_MS = 2000;
/** After this long without an answer the page says where to look, in ms. */
const LONG_MS = 120_000;
/** The sign-in is over, as access says it. */
const SIGNED_OUT = new Set(["auth_required", "auth_session_expired"]);

export interface BackupsOptions {
  /** Sends one call. The path follows the prefix your server serves the
   *  backups at. */
  readonly send: Send;
  /** What this person may do. The server checks it all the same. */
  readonly may: {
    readonly make: boolean;
    readonly restore: boolean;
    /** The settings of a backup can come back alone, over `backups.settings`. */
    readonly settings?: boolean;
  };
  /** Told once the settings of a backup are back alone, or may be. */
  readonly settled?: () => void;
  /** Told what to call when something moved, as live lists tell it. */
  readonly on?: (moved: () => void, signal: AbortSignal) => void;
  /** The app is back with other data, so it reads everything anew. Default: a
   *  reload. */
  readonly ready?: () => void;
  readonly signal: AbortSignal;
}

/** Something that went as it should not, or that is over. */
export type Note =
  | { readonly of: "refused"; readonly refusal: Refusal }
  /** No answer came, and what there is now stands in the list. */
  | { readonly of: "lost" }
  | { readonly of: "attempt"; readonly attempt: Attempt }
  /** The app knows no more of the attempt. */
  | { readonly of: "attempt_gone" }
  | { readonly of: "ending"; readonly ending: Ending }
  /** What came of the settings of the backup `title` alone. */
  | {
      readonly of: "alone";
      readonly title: string;
      readonly ending: AloneEnding;
      /** Another one for each time. */
      readonly asked: string;
    };

export interface Known {
  readonly state?: State | undefined;
  readonly runs?: Runs | undefined;
  readonly replaced?: Replaced | undefined;
  readonly folders?: Folders | undefined;
  /** The folder does not answer, and the runs are those of before. */
  readonly isGone: boolean;
  /** The last try to read the runs has failed, and those are of before. */
  readonly isFailed: boolean;
  /** This page waits for the backup it has asked for. */
  readonly making: boolean;
  readonly wish: Wish | undefined;
  /** The backup whose settings come back alone now. */
  readonly alone: string | undefined;
  /** The app has not answered for long. */
  readonly isSilent: boolean;
  /** Why the app does not say how the backups stand. */
  readonly closed: Refusal | undefined;
  readonly note: Note | undefined;
}

export interface Backups {
  known(): Known;
  /** Draws with `draw` whenever something is another, until `signal` ends. */
  watch(draw: () => void, signal: AbortSignal): void;
  refresh(): Promise<void>;
  make(): Promise<void>;
  remove(run: string): Promise<void>;
  /** Asks for a backup or an earlier state. It gives why that was refused, for
   *  the question it was asked in. */
  bring(target: Target, agreed: readonly string[], title: string): Promise<Refusal | undefined>;
  /** Asks for the settings of a backup alone. It gives why that was refused. */
  bringSettings(
    run: string,
    agreed: readonly string[],
    title: string,
  ): Promise<Refusal | undefined>;
  /** Takes back the wish that waits, by the time the server gave it. */
  withdraw(asked: string): Promise<void>;
  move(folder: string): Promise<void>;
  /** The note was read. */
  dismiss(): void;
}

export function backups(options: BackupsOptions): Backups {
  const { may, signal, on } = options;
  const ready =
    options.ready ??
    ((): void => {
      location.reload();
    });
  const ask = calls(options.send, signal);
  const look = calls(passively(options.send), signal);
  /** What the reading under way is sent with. */
  let by = look;
  const drawers = new Set<() => void>();
  let state: State | undefined;
  let runs: Runs | undefined;
  let replaced: Replaced | undefined;
  let folders: Folders | undefined;
  let isGone = false;
  let isFailed = false;
  let attempt: string | undefined;
  let alone: string | undefined;
  let note: Note | undefined;
  /** Since when the app gives no answer, while one is waited for. */
  let silent: number | undefined;
  let closed: Refusal | undefined;
  /** The wish of somebody else that this page saw waiting. */
  let theirs: string | undefined;
  /** The last change that was carried out, once the state was read. */
  let done: { readonly asked: string | undefined } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const draw = (): void => {
    for (const one of drawers) {
      one();
    }
  };
  const store = kept(() => sessionStorage, "cp-backups-wish");
  const mine = wishes(ask, store, (ending) => {
    note = { of: "ending", ending };
    draw();
  });

  /** Kept, so that whoever comes back hears how it went. */
  const begunAlone = aloneKept();
  const follow = async (attempt: string | undefined, title: string): Promise<void> => {
    alone = title;
    draw();
    const ending = await aloneEnds(look, attempt, signal);
    if (signal.aborted) {
      return;
    }
    alone = undefined;
    note = { of: "alone", title, ending, asked: attempt ?? String(Date.now()) };
    draw();
    begunAlone.set(undefined);
    await refresh();
    if (ending.how !== "not") {
      options.settled?.();
    }
  };

  const isWaiting = (): boolean => mine.now() !== undefined || theirs !== undefined;
  const hear = (came: State, reading: ReturnType<typeof mine.begin>): void => {
    state = came;
    const { change } = came;
    const wasMine = mine.now()?.wish;
    mine.hear(came, reading);
    const waited = theirs;
    const isOver = change?.ended !== undefined;
    theirs =
      !isOver && (wasMine === undefined || change?.wish !== wasMine) ? change?.asked : undefined;
    const before = done;
    done = { asked: isOver && change.refused === undefined ? change.asked : before?.asked };
    // Whoever asked for it, the app has other data now. Of one that another
    // has followed unseen nobody says how it went.
    if (
      before !== undefined &&
      (done.asked !== before.asked || (waited !== undefined && isOver && change.asked !== waited))
    ) {
      ready();
    }
  };
  const readState = async (): Promise<void> => {
    const reading = mine.begin();
    const came = await by.state();
    const wasClosed = closed !== undefined;
    closed = came.kind === "refused" ? came.refusal : undefined;
    silent = came.kind === "unknown" ? (silent ?? Date.now()) : undefined;
    if (came.kind === "done") {
      hear(came.value, reading);
    } else if (
      closed !== undefined &&
      SIGNED_OUT.has(closed.code) &&
      !wasClosed &&
      state !== undefined &&
      isWaiting()
    ) {
      // The accounts can be others now, and only a sign-in shows how it went.
      ready();
    }
  };
  const readRuns = async (): Promise<void> => {
    const came = await by.runs();
    isGone = came.kind === "refused" && came.refusal.code === "backup_folder_gone";
    isFailed = came.kind !== "done" && !isGone;
    runs = came.kind === "done" ? came.value : runs;
  };
  const readRest = async (): Promise<void> => {
    const [past, all] = await Promise.all([by.replaced(), by.folders()]);
    replaced = past.kind === "done" ? past.value : replaced;
    folders = all.kind === "done" ? all.value : folders;
  };
  const readAttempt = async (name: string): Promise<void> => {
    const came = await by.attempt(name);
    if (name !== attempt) {
      return;
    }
    if (came.kind === "done" && came.value.ended !== undefined) {
      attempt = undefined;
      note = { of: "attempt", attempt: came.value };
    } else if (came.kind === "refused" && came.refusal.code === "backup_unknown") {
      attempt = undefined;
      note = { of: "attempt_gone" };
    }
  };

  /** While the app starts again only its state is asked for. */
  const readAll = async (): Promise<void> => {
    await readState();
    if (!isWaiting()) {
      await Promise.all([
        attempt === undefined ? undefined : readAttempt(attempt),
        readRuns(),
        may.restore ? readRest() : undefined,
      ]);
    }
  };
  let reading: Promise<void> | undefined;
  /** Counts what has asked for a reading. */
  let wants = 0;
  /** A person has asked for the reading that comes. */
  let isWanted = false;
  /** One reading at a time. What moves meanwhile is read once more. */
  const refresh = (isAsked = true): Promise<void> => {
    isWanted ||= isAsked;
    if (reading !== undefined) {
      wants += 1;
      return reading;
    }
    clearTimeout(timer);
    reading = (async () => {
      let had: number;
      do {
        had = wants;
        by = isWanted ? ask : look;
        isWanted = false;
        await readAll();
      } while (had !== wants && !signal.aborted);
      reading = undefined;
      if (signal.aborted) {
        return;
      }
      if (isWaiting() || attempt !== undefined || state?.running !== undefined) {
        timer = setTimeout(() => void refresh(false), SOON_MS);
      }
      draw();
    })();
    return reading;
  };
  /** Notes what came of an act, and shows what is there now. */
  const settle = async (came: Outcome<unknown>): Promise<void> => {
    if (came.kind !== "done") {
      note = came.kind === "refused" ? { of: "refused", refusal: came.refusal } : { of: "lost" };
    }
    await refresh();
  };

  on?.(() => void refresh(false), signal);
  const before = begunAlone.get();
  if (before !== undefined) {
    follow(before.attempt, before.title).catch(reportError);
  }
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
  });

  return {
    known: () => ({
      state,
      runs,
      replaced,
      folders,
      isGone,
      isFailed,
      making: attempt !== undefined,
      wish: mine.now(),
      alone,
      isSilent: isWaiting() && silent !== undefined && Date.now() - silent >= LONG_MS,
      closed,
      note,
    }),
    watch: (one, until) => {
      drawers.add(one);
      until.addEventListener("abort", () => {
        drawers.delete(one);
      });
      void refresh();
    },
    refresh: () => refresh(),
    make: async () => {
      note = undefined;
      const came = await ask.make();
      if (came.kind === "done") {
        attempt = came.value;
      }
      await settle(came);
    },
    remove: async (run) => {
      note = undefined;
      await settle(await ask.remove(run));
    },
    bring: async (target, agreed, title) => {
      note = undefined;
      const asking = mine.ask(target, agreed, title, state?.change?.asked);
      draw();
      // Its answer can get lost while the state already has it.
      void refresh();
      const refusal = await asking;
      void refresh();
      return refusal;
    },
    bringSettings: async (run, agreed, title) => {
      note = undefined;
      const begun = await ask.settings(run, agreed);
      if (begun.kind === "refused") {
        return begun.refusal;
      }
      const attempt = begun.kind === "done" ? begun.value : undefined;
      begunAlone.set({ title, attempt });
      follow(attempt, title).catch(reportError);
      return undefined;
    },
    withdraw: async (asked) => {
      const came = await ask.withdraw(asked);
      // Too late or no answer: how it went stands in the state.
      if (came.kind === "refused" && came.refusal.code !== "backup_unknown") {
        note = { of: "refused", refusal: came.refusal };
      }
      await refresh();
    },
    move: async (folder) => {
      note = undefined;
      await settle(await ask.move(folder));
    },
    dismiss: () => {
      note = undefined;
      draw();
    },
  };
}
