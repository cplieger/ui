/**
 * own.ts — the pages that ui draws by itself, in every app: each is loaded when
 * it is opened.
 * @module
 */

import { el } from "@cplieger/reactive/dom";

import type { OwnName } from "../plan.ts";
import type { Terms } from "./address.ts";
import type { Door } from "./door.ts";
import type { Look } from "./look.ts";
import type * as ofAccess from "./own/account.ts";
import type { Page } from "./page.ts";

export const TITLES: Readonly<Record<OwnName, string>> = {
  account: "Account and security",
  settings: "Settings",
};
const WORDS = {
  loading: "Loading…",
  // After an update the file of the page that is open is gone for good.
  missing: "This page could not be loaded.",
  reload: "Reload",
};
/** A page that comes faster than this shows no word before it, in ms. */
const QUIET_MS = 300;

/** What such a page has of the app around it. */
export interface OwnSite {
  /** The app's name. */
  readonly name: string;
  /** The path of the call that says the app's version. */
  readonly version?: string | undefined;
  readonly look: Look;
  readonly door?: Door | undefined;
  readonly own: Own;
  /** The search terms the window came with, once. The login service comes back
   *  with some that no address of the app has. */
  readonly arrived: () => string | undefined;
  /** Told what the page is about, for its title. */
  readonly titled: (title: string) => void;
  readonly signal: AbortSignal;
}
export interface OwnScreen {
  go(path: Readonly<Record<string, string>>, terms: Terms): void;
  /** Reads what it shows once more. */
  again(): void;
}
export type OwnMaker = (host: HTMLElement, site: OwnSite) => OwnScreen;
/** What loads them. */
export interface Own {
  readonly settings: () => Promise<{ readonly settings: OwnMaker }>;
  /** The account, and the two sections of the settings that belong to it. */
  readonly account?: (() => Promise<typeof ofAccess>) | undefined;
}

export function ownPage(
  host: HTMLElement,
  name: OwnName,
  site: OwnSite,
): Page & Pick<OwnScreen, "again"> {
  const { own, signal, titled } = site;
  const box = el("div");
  host.replaceChildren(
    el("div", { className: "cp-stack" }, el("h1", { tabIndex: -1 }, TITLES[name]), box),
  );
  let screen: OwnScreen | undefined;
  let last: Parameters<OwnScreen["go"]> = [{}, {}];
  const quiet = setTimeout(() => {
    box.replaceChildren(el("p", { className: "cp-help", role: "status" }, WORDS.loading));
  }, QUIET_MS);
  const load = async (): Promise<void> => {
    const make =
      name === "settings" ? (await own.settings()).settings : (await own.account?.())?.account;
    if (signal.aborted || make === undefined) {
      return;
    }
    clearTimeout(quiet);
    box.replaceChildren();
    screen = make(box, site);
    screen.go(...last);
  };
  load().catch((error: unknown) => {
    clearTimeout(quiet);
    if (!signal.aborted) {
      const run = (): void => {
        location.reload();
      };
      box.replaceChildren(
        el("p", { role: "alert" }, WORDS.missing),
        el("button", { type: "button", className: "cp-button", onclick: run }, WORDS.reload),
      );
      reportError(error);
    }
  });
  signal.addEventListener("abort", () => {
    clearTimeout(quiet);
  });
  return {
    go: (path, terms) => {
      last = [path as Readonly<Record<string, string>>, terms];
      titled(TITLES[name]);
      screen?.go(...last);
    },
    again: () => screen?.again(),
    depths: () => ({}),
  };
}
