/**
 * jobs.ts — what is known of the server's jobs, whichever way it came. A job
 * only moves forward, and the one that runs owns the output.
 * @module
 * @internal
 */

import type { Job, Jobs } from "./wire.js";

/** How many lines of a job's output are kept, as many as the server keeps. */
const LINES = 500;

/** Asks the language servers after an install. It installs nothing and nobody waits for it. */
const CHECK = "check-servers";

/** How far a job has come. It never goes back. */
function stage(job: Job): number {
  switch (job.state) {
    case "queued":
      return 0;
    case "running":
      return 1;
    default:
      return 2;
  }
}

/** Whether a job waits or runs. */
export function isLive(job: Job): boolean {
  return stage(job) < 2;
}

/** What is known of the server's jobs, whichever way it came. */
interface JobBook {
  /** Takes what was just said of a job. It returns false when more was known already. */
  take(job: Job): boolean;
  /** Marks the moment a reading of all jobs begins. */
  begin(): number;
  /** Takes a whole reading that began at `began`, with the output of `output`. */
  settle(answer: Jobs, began: number, output: string): void;
  /** Adds new lines of a job. */
  add(id: string, lines: readonly string[]): void;
  get(id: string): Job | undefined;
  /** The job under way after which this tool is there, if it succeeds. */
  bringing(tool: string): Job | undefined;
  /** The job that runs. */
  running(): Job | undefined;
  /** Whether a job of this kind waits for its turn. */
  waits(kind: string): boolean;
  /** Whether anything waits or runs, the check of the language servers too. */
  live(): boolean;
  /** The job that runs, or else ran last, with its output. */
  shown(): { readonly job: Job; readonly lines: readonly string[] } | undefined;
  /** Whether lines of the running job may be missing. */
  gaps(): boolean;
  /** Says that lines may have been missed. */
  lost(): void;
}

/** The lines read, and after them those that were heard meanwhile and are not among them. */
function joined(read: readonly string[], heard: readonly string[]): string[] {
  for (let both = Math.min(read.length, heard.length); both > 0; both--) {
    if (heard.slice(0, both).every((line, i) => line === read[read.length - both + i])) {
      return [...read, ...heard.slice(both)];
    }
  }
  return [...read, ...heard];
}

/** An empty book. `ended` hears of each job that ends, and whether it was known before it did. */
export function jobBook(ended: (job: Job, known: boolean) => void): JobBook {
  const jobs = new Map<string, { job: Job; heard: number }>();
  let clock = 0;
  /** The job whose output is shown, its lines, and those heard since the reading began. */
  const nothing = { id: "", lines: [] as string[], fresh: [] as string[], gaps: false };
  let shown = { ...nothing };

  const take = (job: Job): boolean => {
    const known = jobs.get(job.id);
    if (known !== undefined && stage(known.job) >= stage(job)) {
      known.heard = clock;
      return false;
    }
    const { output_tail: _, ...rest } = job;
    jobs.set(job.id, { job: rest, heard: clock });
    const now = stage(job);
    const before = jobs.get(shown.id)?.job;
    // A short job can end before it was seen running. It is shown too, but never in place of
    // one that runs, and one from before this page was open is not.
    const shows =
      now === 1 || (now === 2 && known !== undefined && (before === undefined || !isLive(before)));
    if (job.kind !== CHECK && shows && shown.id !== job.id) {
      // One that was seen waiting has said nothing yet, unless news were missed since.
      const gaps = shown.gaps || known === undefined || now === 2;
      shown = { id: job.id, lines: [], fresh: [], gaps };
    }
    if (now === 2) {
      ended(rest, known !== undefined);
    }
    return true;
  };
  const live = (): Job[] => [...jobs.values()].map(({ job }) => job).filter(isLive);

  return {
    take,
    begin: () => {
      shown.fresh = [];
      return ++clock;
    },
    settle: (answer, began, output) => {
      const said = [answer.active, ...answer.waiting, ...answer.recent].filter(
        (job) => job !== undefined,
      );
      // Oldest first, so that of several which are new the last one is shown.
      for (const job of [...said].reverse()) {
        take(job);
      }
      if (output === shown.id) {
        const whole = said.find((job) => job.id === output);
        if (whole !== undefined) {
          shown.lines = joined(whole.output_tail ?? [], shown.fresh).slice(-LINES);
        }
        shown.gaps = false;
      }
      // A job that was known before the reading and is not in it went with a restart.
      for (const [id, { job, heard }] of jobs) {
        if (isLive(job) && heard < began && !said.some((other) => other.id === id)) {
          jobs.delete(id);
          if (shown.id === id) {
            shown = { ...nothing };
          }
        }
      }
    },
    add: (id, lines) => {
      if (id === shown.id) {
        shown.lines = [...shown.lines, ...lines].slice(-LINES);
        shown.fresh = [...shown.fresh, ...lines].slice(-LINES);
      }
    },
    get: (id) => jobs.get(id)?.job,
    bringing: (tool) =>
      live().find(
        (job) =>
          job.kind !== "uninstall" && job.kind !== "disable" && (job.names ?? []).includes(tool),
      ),
    running: () => live().find((job) => job.kind !== CHECK && job.state === "running"),
    waits: (kind) => live().some((job) => job.state === "queued" && job.kind === kind),
    live: () => live().length > 0,
    shown: () => {
      const job = jobs.get(shown.id)?.job;
      return job === undefined ? undefined : { job, lines: shown.lines };
    },
    gaps: () => shown.gaps,
    lost: () => {
      shown.gaps = true;
    },
  };
}
