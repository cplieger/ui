/**
 * gap.ts — the announcer's pause, shared with the modules that time their
 * words to it.
 * @module
 * @internal
 */

/** The pause between emptying a region and writing to it, so the same
 *  message twice is read twice. */
export const GAP_MS = 100;
