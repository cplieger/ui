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

interface Pass {
  /** The reads for the next frame, each with the node it measures. */
  readonly reads: Map<Read, Node>;
  /** The reads of the frame running that have not run yet. */
  active: Map<Read, Node>;
  /** The first-stage writes of the frame running that have not started. */
  readonly writes: Map<Read, { readonly write: Write; readonly node: Node }>;
  queued: boolean;
}

// A navigated frame's window shows a new document, and a frame asked of the
// old one never runs, so a pass belongs to a document.
const passes = new WeakMap<Document, Pass>();
// The pass holding a read's job, while it holds one.
const waiting = new WeakMap<Read, Pass>();

const documentOf = (node: Node): Document => node.ownerDocument ?? (node as Document);

/**
 * Runs `read` in the next animation frame of `node`'s document, after every
 * write of the frame before: the frame runs each read queued for it, then
 * each write they returned, then each next stage those writes returned,
 * stage by stage. A read queued again before its frame runs once, in the
 * document its node is in by then; one that throws is reported and skips
 * only its own write.
 */
export function measure(node: Node, read: Read): void {
  const doc = documentOf(node);
  let pass = passes.get(doc);
  if (pass === undefined) {
    pass = { reads: new Map(), active: new Map(), writes: new Map(), queued: false };
    passes.set(doc, pass);
  }
  if (waiting.get(read) !== pass) {
    withdraw(read);
    waiting.set(read, pass);
  }
  pass.reads.set(read, node);
  if (!pass.queued) {
    pass.queued = true;
    const due = pass;
    (doc.defaultView ?? window).requestAnimationFrame(() => {
      run(due, doc);
    });
  }
}

/** Drops `read` from its frame, and the write it returned if that write has
 *  not started; a write that has started runs every stage it returns. */
export function withdraw(read: Read): void {
  const pass = waiting.get(read);
  if (pass !== undefined) {
    pass.reads.delete(read);
    pass.active.delete(read);
    pass.writes.delete(read);
    waiting.delete(read);
  }
}

/** Runs `write` and every stage it returns, now. */
export function apply(write: Write | undefined): void {
  let next = write;
  while (next !== undefined) {
    next = next();
  }
}

/** Forgets `read`'s pass once it holds no job of it. */
function settle(pass: Pass, read: Read): void {
  if (waiting.get(read) === pass && !pass.reads.has(read) && !pass.writes.has(read)) {
    waiting.delete(read);
  }
}

function run(pass: Pass, doc: Document): void {
  pass.queued = false;
  pass.active = new Map(pass.reads);
  pass.reads.clear();
  // Each map is read as it changes, so a job withdrawn by an earlier read or
  // write, or by its own read, does not run on.
  for (const [read, node] of pass.active) {
    pass.active.delete(read);
    if (documentOf(node) === doc) {
      const write = safely(read, () => undefined);
      if (write !== undefined && waiting.get(read) === pass) {
        pass.writes.set(read, { write, node });
      }
      settle(pass, read);
    } else {
      measure(node, read);
    }
  }
  let next: Write[] = [];
  const step = (write: Write): void => {
    const more = safely(write, () => undefined);
    if (more !== undefined) {
      next.push(more);
    }
  };
  for (const [read, { write, node }] of pass.writes) {
    pass.writes.delete(read);
    settle(pass, read);
    // A node an earlier write moved is read again in its new document.
    if (documentOf(node) === doc) {
      step(write);
    } else {
      measure(node, read);
    }
  }
  while (next.length > 0) {
    const stage = next;
    next = [];
    stage.forEach(step);
  }
}
