/**
 * home.ts — a program of its own at `/`: gives it the client and the live
 * lists of its app, and asks for a sign-in before it starts, and again when
 * one has ended.
 * @module
 */

import { AUTH_LOST_CODES, authCode, createAuthClient, type AuthClient } from "@cplieger/access";
import { liveLists, type LiveLists } from "@cplieger/httpwire/lists";
import { el } from "@cplieger/reactive/dom";
import { configureClient, createFetch, onAccountChanged } from "@cplieger/reactive/fetch";
import type { OwnSection } from "@cplieger/ui/settings";

import type { Where } from "./lists.ts";

type ShowLists = Pick<LiveLists, "show">;

/** What a home gets of the app around it. */
export interface HomeServer {
  /** The functions of the app's generated client that `app.json` names. */
  readonly client: Readonly<Record<string, unknown>>;
  /** The app's live lists, in an app that has them. After a new sign-in they
   *  go on by themselves. */
  readonly lists?: ShowLists;
  /** In an app with accounts. */
  readonly account?: HomeAccount;
}

export interface HomeAccount {
  /** Call it when the server says that the sign-in has ended. It resolves once
   *  the same person is there again; for another one the page loads anew. */
  readonly ended: () => Promise<void>;
  /** What a person sets about their sign-in, for the home's own settings by
   *  `@cplieger/ui/settings`, in an element with the class `cp`. */
  readonly sections: readonly OwnSection[];
}

export interface HomeOptions {
  readonly name: string;
  readonly client: HomeServer["client"];
  readonly lists?: Where;
  /** The path of access's calls, such as `/api/auth`. */
  readonly accounts?: string;
  readonly start: (host: HTMLElement, server: HomeServer) => unknown;
}

/** What tests put in place of the browser and the server. @internal */
export interface Around {
  readonly auth?: AuthClient;
  readonly make?: typeof liveLists;
  readonly reload?: () => void;
  readonly pause?: (ms: number) => Promise<void>;
}

/** Where the shell of a home names the stylesheet of the described pages. */
const STYLE = 'meta[name="app-door-style"]';
/** How long an answer that did not come is waited for, in ms. */
const PAUSE_MS = 2000;

/** Starts the home in `app` once somebody is there who may come in. */
export function openHome(
  app: HTMLElement,
  options: HomeOptions,
  signal: AbortSignal,
  around: Around = {},
): void {
  const { client, lists: where, accounts, start } = options;
  const { make = liveLists } = around;
  if (accounts === undefined) {
    start(app, {
      client,
      ...(where !== undefined && { lists: listsFor(where, make, () => Promise.resolve(), signal) }),
    });
    return;
  }
  const auth =
    around.auth ??
    createAuthClient({
      prefix: accounts,
      oidcPrefix: `${accounts}/oidc`,
      fetch: createFetch({ redirect: "error" }),
    });
  const people = peopleOf(app, options.name, accounts, auth, signal, around);
  people
    .first()
    .then((place) => {
      if (signal.aborted) {
        return;
      }
      configureClient({
        authLostCodes: AUTH_LOST_CODES,
        onAuthLost: () => {
          people.ended().catch(reportError);
        },
      });
      start(place, {
        client,
        ...(where !== undefined && { lists: listsFor(where, make, people.ended, signal) }),
        account: { ended: people.ended, sections: [accountOf(options.name, auth, people.ended)] },
      });
    })
    .catch(reportError);
}

interface People {
  /** Ends once somebody is there, with the element for the home. */
  readonly first: () => Promise<HTMLElement>;
  readonly ended: () => Promise<void>;
}

function peopleOf(
  app: HTMLElement,
  name: string,
  accounts: string,
  auth: AuthClient,
  signal: AbortSignal,
  {
    reload = () => {
      location.reload();
    },
    pause = (ms) => new Promise((over) => setTimeout(over, ms)),
  }: Around,
): People {
  /** Holds the home and takes no part in the layout. */
  const place = el("div");
  place.style.display = "contents";
  /** Lies over the home while somebody signs in. */
  const front = el("div", { className: "cp" });
  Object.assign(front.style, { position: "fixed", inset: "0", overflow: "auto", zIndex: "1" });
  let who: number | undefined;

  const cover = (isCovered: boolean): void => {
    place.inert = isCovered;
    // The home keeps its size, so that nothing in it is laid out anew.
    place.style.visibility = isCovered ? "hidden" : "";
    if (isCovered) {
      app.append(front);
      for (const dialog of place.querySelectorAll("dialog[open]")) {
        (dialog as HTMLDialogElement).close();
      }
    } else {
      front.remove();
    }
  };

  /** Puts the door in front, until the person is there whom it has let in. */
  const gate = async (): Promise<void> => {
    cover(true);
    const life = new AbortController();
    const [{ doorOf }] = await Promise.all([import("./door.ts"), styles()]);
    const door = doorOf(
      accounts,
      auth,
    )({
      name,
      host: front,
      hide: () => undefined,
      signal: AbortSignal.any([signal, life.signal]),
      reload,
      ...(who !== undefined && { who }),
    });
    await door.admit();
    life.abort();
    cover(false);
  };

  const look = async (isFirst: boolean): Promise<void> => {
    for (;;) {
      const me = await auth.me();
      if (signal.aborted) {
        return;
      }
      if (me.ok) {
        const { id } = me.data.user;
        if (who !== undefined && who !== id) {
          reload();
          return new Promise(() => undefined);
        }
        who = id;
        return;
      }
      if (isFirst || AUTH_LOST_CODES.some((code) => code === authCode(me))) {
        await gate();
        isFirst = false;
      } else {
        // The server is away: what stands there stays, and it is asked again.
        await pause(PAUSE_MS);
      }
    }
  };

  let asking: Promise<void> | undefined;
  const ended = (): Promise<void> =>
    (asking ??= look(false).finally(() => {
      asking = undefined;
    }));
  return {
    async first() {
      app.replaceChildren(place);
      await look(true);
      signal.addEventListener(
        "abort",
        onAccountChanged(() => {
          ended().catch(reportError);
        }),
      );
      return place;
    },
    ended,
  };
}

/** The lists of `where`, which begin anew after a sign-in that has ended. */
function listsFor(
  where: Where,
  make: typeof liveLists,
  ended: () => Promise<void>,
  signal: AbortSignal,
): ShowLists {
  /** What shows each of them once more. */
  const again = new Set<(by: LiveLists) => void>();
  let lists: LiveLists | undefined;
  const open = (): LiveLists =>
    (lists ??= make({
      ...where,
      onAccount: () => {
        lists = undefined;
        ended()
          .then(() => {
            if (!signal.aborted) {
              for (const show of again) {
                show(open());
              }
            }
          })
          .catch(reportError);
      },
    }));
  signal.addEventListener("abort", () => {
    lists?.close();
  });
  return {
    show(options) {
      let shown = open().show(options);
      const show = (by: LiveLists): void => {
        shown = by.show(options);
      };
      again.add(show);
      return {
        now: () => shown.now(),
        state: () => shown.state(),
        stop: () => {
          again.delete(show);
          shown.stop();
        },
      };
    },
  };
}

/** The person's own page: their name, their ways to sign in, the devices where
 *  they are signed in, and their API keys. */
const accountOf = (app: string, client: AuthClient, ended: () => Promise<void>): OwnSection => ({
  name: "account",
  label: "Account",
  terms: ["Password", "Passkeys", "Authenticator app", "Devices", "API keys", "Sign out"],
  open: async (box, { signal }) => {
    const [{ defineAction }, { accountRunner, mountSecurity }] = await Promise.all([
      import("@cplieger/reactive/actions"),
      import("@cplieger/ui/account"),
      styles(),
    ]);
    const onSignedOut = (): void => {
      ended().catch(reportError);
    };
    mountSecurity(box, { client, app, run: accountRunner(defineAction), onSignedOut, signal });
  },
});

let loaded: Promise<void> | undefined;

/** Loads the stylesheet that the shell names, once. Vite's own server has none
 *  before a build. */
function styles(): Promise<void> {
  return (loaded ??= new Promise((over, fail) => {
    const href = document.querySelector<HTMLMetaElement>(STYLE)?.content;
    if (href === undefined) {
      over();
      return;
    }
    const link = el("link", { rel: "stylesheet", href });
    link.addEventListener("load", () => {
      over();
    });
    link.addEventListener("error", () => {
      loaded = undefined;
      link.remove();
      fail(new Error("the stylesheet of the sign-in did not come"));
    });
    document.head.append(link);
  }));
}
