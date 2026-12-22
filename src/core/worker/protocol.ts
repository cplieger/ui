/**
 * protocol.ts — the names a toast's browser notification and its click
 * message carry between the page and its service worker.
 * @module
 * @internal
 */

/** The key of the marker in a toast's notification `data`. */
export const MARK = "cp-toast";
/** The type of the message the worker posts for a click on one. */
export const CLICK = "cp-toast-click";
