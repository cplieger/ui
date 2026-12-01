/**
 * task.ts — waits for the browser's next task, for the tests that act on a
 * screen at a point its own promise chain has reached.
 */

/** Resolves in a task queued now, so every promise continuation queued
 *  before it, and every one those queue in turn, has run. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      resolve();
    };
    c.port2.postMessage(0);
  });
}
