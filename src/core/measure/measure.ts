/**
 * measure.ts — a shared frame for the elements that read layout: each
 * document's next animation frame runs every read queued for it, then the
 * writes they returned, stage by stage, so no queued read follows a queued
 * write. A write outside the frame can still make the engine lay out again.
 * @module
 * @internal
 */

import { safely } from "../safely/safely.js";

/** A read of layout, returning the write it decides, if any. */
export type Read = () => Write | undefined;
/** A write, returning its next stage, if any. */
export type Write = () => Write | undefined;

/** One element's read of one node's layout, queued for its frames. */
export interface FrameRead {
  /** Queues the read for the next frame of the document its node is in.
   *  Queued again before it runs, it runs once; queued while it runs, it
   *  runs again in the frame after. */
  queue(): void;
  /** Drops every queued run of the read: the read itself, or the write it
   *  returned if that write has not started. A write that has started runs
   *  every stage it returns. */
  cancel(): void;
}

interface Job {
  readonly node: Node;
  readonly read: Read;
  /** The run waiting for its read, which a queue() before that read keeps. */
  next: Run | undefined;
  /** The runs whose read or first write is still to come. */
  readonly live: Set<Run>;
}

/** One queued run of a job, from its read to its first write. */
interface Run {
  readonly job: Job;
  readonly pass: Pass;
}

interface Pass {
  reads: Set<Run>;
  queued: boolean;
}

// A navigated frame's window shows a new document, and a frame asked of the
// old one never runs, so a pass belongs to a document.
const passes = new WeakMap<Document, Pass>();

const documentOf = (node: Node): Document => node.ownerDocument ?? (node as Document);

/** `read` of `node`'s layout in the shared frame. A read that throws is
 *  reported and skips only its own write. */
export function frameRead(node: Node, read: Read): FrameRead {
  const job: Job = { node, read, next: undefined, live: new Set() };
  return {
    queue() {
      queue(job);
    },
    cancel() {
      for (const run of job.live) {
        run.pass.reads.delete(run);
      }
      job.live.clear();
      job.next = undefined;
    },
  };
}

/** Runs `write` and every stage it returns, now. */
export function apply(write: Write | undefined): void {
  let next = write;
  while (next !== undefined) {
    next = next();
  }
}

function queue(job: Job): void {
  const doc = documentOf(job.node);
  let pass = passes.get(doc);
  if (pass === undefined) {
    pass = { reads: new Set(), queued: false };
    passes.set(doc, pass);
  }
  if (job.next?.pass === pass) {
    return;
  }
  if (job.next !== undefined) {
    job.live.delete(job.next);
    job.next.pass.reads.delete(job.next);
  }
  const run: Run = { job, pass };
  job.next = run;
  job.live.add(run);
  pass.reads.add(run);
  if (!pass.queued) {
    pass.queued = true;
    const due = pass;
    (doc.defaultView ?? window).requestAnimationFrame(() => {
      frame(due, doc);
    });
  }
}

function frame(pass: Pass, doc: Document): void {
  pass.queued = false;
  const reads = pass.reads;
  pass.reads = new Set();
  const writes: (readonly [Run, Write])[] = [];
  for (const run of reads) {
    const { job } = run;
    if (!job.live.has(run)) {
      continue;
    }
    job.next = undefined;
    if (documentOf(job.node) !== doc) {
      job.live.delete(run);
      queue(job);
      continue;
    }
    const write = safely(job.read, () => undefined);
    if (write !== undefined && job.live.has(run)) {
      writes.push([run, write]);
    } else {
      job.live.delete(run);
    }
  }
  let next: Write[] = [];
  const step = (write: Write): void => {
    const more = safely(write, () => undefined);
    if (more !== undefined) {
      next.push(more);
    }
  };
  for (const [run, write] of writes) {
    const { job } = run;
    if (!job.live.delete(run)) {
      continue;
    }
    // A node an earlier write moved is read again in its new document,
    // unless the job is queued there already.
    if (documentOf(job.node) === doc) {
      step(write);
    } else {
      queue(job);
    }
  }
  while (next.length > 0) {
    const stage = next;
    next = [];
    stage.forEach(step);
  }
}
