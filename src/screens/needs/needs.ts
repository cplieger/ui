/**
 * needs.ts — what waits for a person, over the calls of storewire's `needsapi`:
 * the number in a menu, the list, and muting from a list of the app's own. See
 * docs/screens/needs.md.
 * @module
 */

export type { Answer, Call, Send } from "../../core/call/call.js";
export type { Need, NeedRow } from "./calls.js";
export { mountNeeds } from "./page.js";
export type { NeedShown, NeedsPageOptions } from "./page.js";
export { whatWaits } from "./state.js";
export type { MuteActs, MuteOptions, Needs, NeedsCount, NeedsOptions } from "./state.js";
export type { NeedsWords } from "./words.js";
