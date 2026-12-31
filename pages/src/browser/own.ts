/**
 * own.ts — the pages that ui draws by itself, in every app: each is loaded when
 * it is opened.
 * @module
 */

import { el } from "@cplieger/reactive/dom";

import type { OwnName } from "../plan.ts";
import type { Terms } from "./address.ts";
import { mayOf, type Door } from "./door.ts";
import type { Look } from "./look.ts";
import type * as ofAccess from "./own/account.ts";
import type * as ofConfirm from "./own/confirm.ts";
import type * as ofData from "./own/data.ts";
import type * as ofFirst from "./own/first.ts";
import type * as ofNeeds from "./own/needs.ts";
import type * as ofSignIn from "./own/signin.ts";
import type { Waits } from "./own/needs.ts";
import type { SectionsSite } from "./own/sections.ts";
import type { Page } from "./page.ts";

export const TITLES: Readonly<Record<OwnName, string>> = {
  account: "Account and security",
  needs: "What waits for you",
  settings: "Settings",
};
const WORDS = {
  loading: "Loading…",
  missing: "This could not be loaded.",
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
  /** What the app's own sections of the settings are made from. */
  readonly sections: SectionsSite;
  readonly look: Look;
  readonly door?: Door | undefined;
  readonly own: Own;
  /** What waits for the person, where the server says it. */
  readonly waits?: Promise<Waits> | undefined;
  /** The search terms the window came with, once, and only for the page it came
   *  to. The login service comes back with some that no address of the app has. */
  readonly arrived: () => string | undefined;
  /** Puts search terms into the address of a section, as long as that one is
   *  open, in place of the last ones or as a new step for Back. */
  readonly query: (section: string, terms: URLSearchParams, isInPlace: boolean) => void;
  /** Has the sign ask at once how the app is. */
  readonly signAgain: () => void;
  /** Told what the page is about, for its title, and whether it is drawn. */
  readonly titled: (title: string, isReady: boolean) => void;
  readonly signal: AbortSignal;
}
export interface OwnScreen {
  /** Answers the name of the part that is shown now, where it has parts. */
  go(path: Readonly<Record<string, string>>, terms: Terms): string | undefined;
  /** Reads what it shows once more. */
  again(): void;
  /** Whether something in it is typed and not saved. */
  readonly isTyped?: () => boolean;
}
export type OwnMaker = (host: HTMLElement, site: OwnSite) => OwnScreen;
/** What loads them. */
export interface Own {
  readonly settings: () => Promise<{
    /** Reads which sections the person may see, before they are drawn. */
    readonly settingsFor: (site: OwnSite) => Promise<OwnMaker>;
  }>;
  /** The account, and the two sections of the settings that belong to it. */
  readonly account?: (() => Promise<typeof ofAccess>) | undefined;
  readonly needs?: (() => Promise<typeof ofNeeds>) | undefined;
  /** The first start of the app. */
  readonly first?: (() => Promise<typeof ofFirst>) | undefined;
  /** What the app does by itself, for somebody to say that it is right. */
  readonly confirm?: (() => Promise<typeof ofConfirm>) | undefined;
  /** The settings of the sign-in. */
  readonly signin?: (() => Promise<typeof ofSignIn>) | undefined;
  /** The backups and the history of the settings. */
  readonly data?: (() => Promise<typeof ofData>) | undefined;
}
interface OwnPage extends Page {
  again(): void;
  /** What the person may do can be something else now. */
  readonly renewed: () => void;
}

/** Says that a file did not come. After an update it is gone for good, so only
 *  the window can be loaded anew. */
export function lostIn(box: HTMLElement): void {
  const run = (): void => {
    location.reload();
  };
  box.replaceChildren(
    el("p", { role: "alert" }, WORDS.missing),
    el("button", { type: "button", className: "cp-button", onclick: run }, WORDS.reload),
  );
}

export function ownPage(host: HTMLElement, name: OwnName, site: OwnSite): OwnPage {
  const { own, door, waits, signal, titled } = site;
  const box = el("div");
  host.replaceChildren(
    el("div", { className: "cp-stack" }, el("h1", { tabIndex: -1 }, TITLES[name]), box),
  );
  let life = new AbortController();
  let screen: OwnScreen | undefined;
  let last: Parameters<OwnScreen["go"]> = [{}, {}];
  let title = TITLES[name];
  /** What the person might do when it was made. */
  let might = "";

  // The screens of access say by this attribute that they still read.
  const isDrawn = (): boolean =>
    screen !== undefined && box.querySelector('[aria-busy="true"]') === null;
  const seen = new MutationObserver(() => {
    titled(title, isDrawn());
  });
  seen.observe(box, { subtree: true, attributeFilter: ["aria-busy"] });
  const show = (): void => {
    const part = screen?.go(...last);
    title = part === undefined ? TITLES[name] : `${part} · ${TITLES[name]}`;
    titled(title, isDrawn());
  };

  const load = async (): Promise<void> => {
    life.abort();
    life = new AbortController();
    const mine = AbortSignal.any([signal, life.signal]);
    const quiet = setTimeout(() => {
      box.replaceChildren(el("p", { className: "cp-help", role: "status" }, WORDS.loading));
    }, QUIET_MS);
    mine.addEventListener("abort", () => {
      clearTimeout(quiet);
    });
    try {
      const mySite = { ...site, signal: mine };
      const [make] = await Promise.all([
        {
          account: () => own.account?.().then((all) => all.account),
          needs: () => waits?.then((all) => all.screen),
          settings: () => own.settings().then((all) => all.settingsFor(mySite)),
        }[name](),
        // What stands in them hangs on what the person may do now.
        name === "account" ? undefined : door?.renew(),
      ]);
      if (mine.aborted || make === undefined) {
        return;
      }
      might = mayOf(door?.person());
      box.replaceChildren();
      screen = make(box, mySite);
      show();
    } catch (error) {
      if (!mine.aborted) {
        lostIn(box);
        titled(title, true);
        reportError(error);
      }
    } finally {
      clearTimeout(quiet);
    }
  };
  /** Makes it anew where the person may do something else than before. What is
   *  typed in it stays, and then it is made anew the next time. */
  const renewed = (): boolean => {
    const isOther =
      name !== "account" &&
      screen !== undefined &&
      screen.isTyped?.() !== true &&
      mayOf(door?.person()) !== might;
    if (isOther) {
      load().catch(reportError);
    }
    return isOther;
  };
  signal.addEventListener("abort", () => {
    seen.disconnect();
    life.abort();
  });
  load().catch(reportError);
  return {
    go: (path, terms) => {
      last = [path as Readonly<Record<string, string>>, terms];
      show();
    },
    again: () => {
      if (!renewed()) {
        screen?.again();
      }
    },
    renewed,
    depths: () => ({}),
  };
}
