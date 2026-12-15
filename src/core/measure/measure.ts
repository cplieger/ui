/**
 * measure.ts — one layout a frame for every element that reads it: each
 * window's next animation frame runs every queued read of layout, then the
 * writes those reads decided, so no read follows another element's write.
 * @module
 * @internal
 */

import { windowOf } from "../realm/realm.js";
import { safely } from "../safely/safely.js";

/** A read of layout, returning the write it decides, if any. */
export type Read = () => (() => void) | undefined;

interface Pass {
  readonly reads: Set<Read>;
  frame: number;
}

const passes = new WeakMap<Window, Pass>();

/**
 * Runs `read` in the next animation frame of the window that shows `node`,
 * after every write of the frame before and before any write of its own:
 * the frame runs each read queued for it, then each write they returned. A
 * read queued again before its frame runs once; one that throws is reported
 * and skips only its own write.
 */
export function measure(node: Node, read: Read): void {
  const win = windowOf(node);
  let pass = passes.get(win);
  if (pass === undefined) {
    pass = { reads: new Set(), frame: 0 };
    passes.set(win, pass);
  }
  pass.reads.add(read);
  if (pass.frame === 0) {
    const due = pass;
    due.frame = win.requestAnimationFrame(() => {
      run(due);
    });
  }
}

function run(pass: Pass): void {
  const reads = [...pass.reads];
  pass.reads.clear();
  pass.frame = 0;
  const writes = reads.map((read) => safely(read, () => undefined));
  for (const write of writes) {
    if (write !== undefined) {
      safely(write, () => undefined);
    }
  }
}
