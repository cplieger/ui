/**
 * grant.ts — the page's sticky "a toast wanted the notification grant" mark,
 * set by the toast and read by `./notifications`.
 * @module
 * @internal
 */

let wanted = false;
const waiting = new Set<() => void>();

/** Marks the page as wanting the grant; later calls do nothing. */
export function wantGrant(): void {
  if (wanted) {
    return;
  }
  wanted = true;
  const now = [...waiting];
  waiting.clear();
  for (const run of now) {
    run();
  }
}

/** Runs `then` once the page wants the grant, at once when it already does.
 *  Returns the call that cancels a wait still pending. */
export function whenGrantWanted(then: () => void): () => void {
  if (wanted) {
    then();
    return () => undefined;
  }
  waiting.add(then);
  return () => {
    waiting.delete(then);
  };
}
