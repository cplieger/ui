/**
 * beside.ts: one's own account, and what an app of ours must let its owner
 * set about people, keys and the sign-in, for an app that draws its own
 * pages. It needs one address of the app, and nothing of its look.
 * @module
 */

import { start } from "./run.js";
import type { Api } from "./screens.js";

export interface AccountPages {
  readonly name: string;
  /** The letter of the app's mark. */
  readonly letter: string;
  readonly api: Api;
  /** Sentences of the app's own: for its permissions and refusals. */
  readonly words?: Readonly<Record<string, string>>;
  /** Where the pages stand; every address under it is theirs. */
  readonly at?: string;
}
/** Draws the page. The html file is served at `at` and everything under it. */
export function accountPages(app: AccountPages): void {
  const { name, letter, api, words = {}, at = "/account" } = app;
  start({ name, letter, api, words, screens: {}, beside: at });
}
