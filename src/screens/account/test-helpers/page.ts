/**
 * page.ts — begins a test on a page that knows nothing yet.
 */

import { page } from "../passkey-page.js";
import { returned } from "../resume.js";

/** Forgets that the page was refused and what it came back with. It says that
 *  it was opened at `hostname`, or by its own address. */
export function newPage(hostname?: string): void {
  page.hostname = () => hostname ?? location.hostname;
  page.isRefused = false;
  page.retirers.clear();
  returned.last = undefined;
}
