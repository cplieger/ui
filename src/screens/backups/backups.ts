/**
 * backups.ts — the page of an app's backups, over the calls of storewire's
 * `backupapi`: how they stand, one made now, one brought back, what was
 * replaced, and their folder. See docs/screens/backups.md.
 * @module
 */

export type { Answer, Call, Send } from "../../core/call/call.js";
export { mountBackups } from "./page.js";
export type { Again, BackupsPageOptions } from "./page.js";
