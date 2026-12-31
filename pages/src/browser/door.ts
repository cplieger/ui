/**
 * door.ts — who is there: the sign-in, the first setup, an invite or a
 * registration in front of an app, and again over its page when a sign-in has
 * ended.
 * @module
 */

import {
  AUTH_LOST_CODES,
  authCode,
  createAuthClient,
  type AuthClient,
  type Settled,
} from "@cplieger/access";
import { defineAction } from "@cplieger/reactive/actions";
import { el } from "@cplieger/reactive/dom";
import { accountChanged, onAccountChanged } from "@cplieger/reactive/fetch";
import { codec } from "@cplieger/reactive/router";
import {
  accountRunner,
  mountInvite,
  mountRegister,
  mountSetup,
  mountSignIn,
  stepUp,
  trustedDevice,
  type TrustedDevice,
} from "@cplieger/ui/account";

import { PLACES } from "../plan.ts";
import type { Answer } from "./calls.ts";
import { ownOf } from "./own.ts";

export interface Door {
  /** The codes that say that nobody is signed in any more. */
  readonly lost: readonly string[];
  /** Ends once somebody is signed in, and the address is one of the app's. */
  admit(): Promise<void>;
  /** Asks who is there: the sign-in has ended, or another one began. */
  ask(): void;
  /** Sends by `send`, once more after a fresh sign-in where the server wants
   *  one. `undefined` where the person gave none, or a sentence why not. */
  confirm(send: (signal: AbortSignal) => Promise<Answer>): Promise<Answer | string | undefined>;
}

/** What the door needs of the app behind it. */
export interface Behind {
  readonly name: string;
  readonly host: HTMLElement;
  /** Hides the app, or shows it again to the same person. */
  readonly hide: (isHidden: boolean) => void;
  readonly signal: AbortSignal;
  /** Another person is there: everything begins anew. */
  readonly reload?: () => void;
  /** Who was there until now. */
  readonly who?: number;
  /** `/` is a home, which the server answers with a shell of its own. */
  readonly home?: boolean;
}

const WORDS = {
  unreachable: "The server cannot be reached.",
  retry: "Try again",
  recent: "This needs a recent sign-in.",
};

/** The door of an app where access's calls lie below `path`, such as
 *  `/api/auth`. */
export function doorOf(path: string, own?: AuthClient) {
  const trusted = trustedDevice();
  const client =
    own ??
    createAuthClient({
      prefix: path,
      oidcPrefix: `${path}/oidc`,
      fetch: ownOf().transport,
      trustedDevice: trusted.is,
    });
  return (behind: Behind): Door => door(client, trusted, behind);
}

/** @internal */
export function door(
  client: AuthClient,
  trusted: TrustedDevice,
  {
    name,
    host,
    hide,
    signal,
    reload = () => {
      location.reload();
    },
    who: before,
    home = false,
  }: Behind,
  leave: (to: string) => void = (to) => {
    location.replace(to);
  },
): Door {
  const run = accountRunner(defineAction);
  /** The person the app was shown to. */
  let who = before;
  /** What stands in front of the app now. */
  let gate: { readonly root: HTMLElement; readonly life: AbortController } | undefined;
  /** A screen to sign in on stands there, with what was typed into it. */
  let isAsked = false;
  /** Only the newest question of who is there counts. */
  let looks = 0;
  let admitted: () => void = () => undefined;

  const close = (): void => {
    gate?.life.abort();
    gate?.root.remove();
    gate = undefined;
    isAsked = false;
  };
  /** Puts what `fill` makes in front of the app, in place of the last. */
  const stand = (fill: (panel: HTMLElement, life: AbortSignal) => void): void => {
    close();
    const life = new AbortController();
    const panel = el("div", { className: "cp-panel" });
    const root = el(
      "main",
      { className: "cp-gate" },
      el(
        "span",
        { className: "cp-wordmark" },
        el("span", { className: "cp-mark", "aria-hidden": "true" }, name.slice(0, 1)),
        name,
      ),
      panel,
    );
    gate = { root, life };
    hide(true);
    host.append(root);
    fill(panel, AbortSignal.any([signal, life.signal]));
  };

  const screen = async (nth: number): Promise<void> => {
    const state = await client.state();
    if (signal.aborted || nth !== looks) {
      return;
    }
    const place = location.pathname;
    const onSignedIn = (): void => {
      isAsked = false;
      // Every tab finds out who is there, this one first.
      accountChanged();
    };
    stand((panel, life) => {
      isAsked = true;
      const every = { client, trusted, app: name, run, signal: life };
      if (state.ok && state.data.setup_required) {
        mountSetup(panel, { ...every, onDone: onSignedIn, onSetupComplete: onSignedIn });
      } else if (place === "/invite") {
        mountInvite(panel, { ...every, onSignedIn });
      } else if (place === "/register") {
        mountRegister(panel, { ...every, onSignedIn });
      } else {
        mountSignIn(panel, {
          ...every,
          onSignedIn,
          ...(state.ok && { state: state.data }),
          ...(who !== undefined && { arrived: "session-ended" }),
          ...(!isPlace(place) && { next: place + location.search }),
        });
      }
    });
  };

  /** Finds out who is there. */
  const look = async (): Promise<void> => {
    looks += 1;
    const nth = looks;
    const me = await client.me();
    if (signal.aborted || nth !== looks) {
      return;
    }
    if (me.ok) {
      const { id } = me.data.user;
      if (who !== undefined && who !== id) {
        reload();
        return;
      }
      who = id;
      const next = nextOf();
      if (next === "/" && home) {
        leave(next); // which loads the home, and this page is over
        return;
      }
      close();
      if (next !== undefined) {
        history.replaceState(null, "", next);
      }
      hide(false);
      admitted();
    } else if (AUTH_LOST_CODES.some((code) => code === authCode(me))) {
      if (!isAsked) {
        await screen(nth);
      }
    } else if (!isAsked) {
      stand((panel) => {
        panel.append(
          el("p", { role: "alert" }, WORDS.unreachable),
          el("button", { type: "button", className: "cp-button", onclick: ask }, WORDS.retry),
        );
      });
    }
  };
  function ask(): void {
    if (who !== undefined) {
      // Until it is known who is there, nobody sees what the last one did.
      hide(true);
    }
    look().catch(reportError);
  }

  const off = onAccountChanged(ask);
  signal.addEventListener("abort", () => {
    off();
    close();
  });
  return {
    lost: AUTH_LOST_CODES,
    admit: () =>
      new Promise((over) => {
        admitted = over;
        ask();
      }),
    ask,
    confirm: async (send) => {
      let last: Answer | undefined;
      const answer = await stepUp(
        async (cancelled) => {
          last = await send(cancelled);
          return settled(last);
        },
        { client, reason: WORDS.recent, run, signal },
      );
      if (answer.kind === "done" || (last?.ok === false && last.mayHaveRun)) {
        return last;
      }
      return answer.kind === "failed" ? answer.words : undefined;
    },
  };
}

const isPlace = (path: string): boolean => PLACES.some((place) => place === path);

/** The address a person wanted, on one in front of the app. */
const nextOf = (): string | undefined =>
  isPlace(location.pathname)
    ? (codec.localPath().parse(new URLSearchParams(location.search).get("next") ?? "") ?? "/")
    : undefined;

/** `answer` as access reads one: by its code and its reason. */
function settled(answer: Answer): Settled<unknown> {
  if (answer.ok) {
    return answer as unknown as Settled<unknown>;
  }
  const { status } = answer;
  const refused = "envelope" in answer ? answer : undefined;
  const reason = refused?.envelope.detail?.["reason"];
  return {
    ok: false,
    status,
    error: "",
    ...(refused && { code: refused.code }),
    ...(typeof reason === "string" && { reason }),
  } as unknown as Settled<unknown>;
}
