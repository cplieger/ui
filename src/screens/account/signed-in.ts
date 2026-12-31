/**
 * signed-in.ts — what the screens of a signed-in person share (Account and
 * security, the users, the access settings): how a write asks for a recent
 * sign-in and what its answer shows, a refused read, a single sign-on
 * return, and the ends of the screen.
 * @module
 */

import {
  authCode,
  authReason,
  readOIDCReturn,
  type AuthClient,
  type AuthErr,
  type MeResponse,
  type OIDCReturn,
  type Settled,
  type StateResponse,
  type StepUpClient,
} from "@cplieger/access";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { installDialogs } from "../../overlays/dialog/dialog.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { h } from "../../core/tree/tree.js";
import { clock, genericSignedIn, needsSecure, retryAfter, unsent, type Said } from "./answer.js";
import { plainButton } from "./dom.js";
import { holding, resumed, returnPath } from "./resume.js";
import { runDirect, type AccountAction } from "./run.js";
import {
  cleanAddress,
  httpsEnd,
  needsHttps,
  opens,
  partsOf,
  retryButton,
  slot,
  writer,
  type AccountPart,
  type ScreenOptions,
  type Slot,
} from "./screen.js";
import { stepUp, type StepUpAnswer } from "./step-up.js";
import { wordsOf, type AccountWords } from "./words.js";

/** Why a screen ended its session: it expired, its cookie came from two
 *  places, or the person signed this device out. */
export type SignedOutReason = "session-ended" | "old-cookie" | "signed-out";

export interface SignedOutOptions {
  /** Runs when the session is gone, or the person signed this one out.
   *  Default: navigate to `signInPath` with `arrived` saying why. */
  readonly onSignedOut?: (why: { readonly reason: SignedOutReason }) => void;
  /** Default "/sign-in". */
  readonly signInPath?: string;
}

export interface SignedInOptions extends ScreenOptions, SignedOutOptions {
  /** The app's `@cplieger/access` client. */
  readonly client: AuthClient;
  /** The app's name, for "Open Release tracker over HTTPS". */
  readonly app: string;
  /** The heading's level; a section inside takes the next. Default 2. */
  readonly level?: number;
  /** Where linking single sign-on and a single sign-on step-up come
   *  back: a canonical path on this origin of at most 480 bytes, with no
   *  query, fragment, control byte, encoded separator or dot segment, else a
   *  `RangeError`. Default: this page's path. */
  readonly redirect?: string;
}

/** Ends a screen for a reason, as `o.onSignedOut` says. */
export function leaver(o: SignedOutOptions & ScreenOptions): (reason: SignedOutReason) => void {
  return (reason) => {
    if (o.onSignedOut === undefined) {
      opens(o)(`${o.signInPath ?? "/sign-in"}?arrived=${reason}`);
    } else {
      o.onSignedOut({ reason });
    }
  };
}

/** Ends the screen through `leave` when `r` says the session is gone;
 *  true when it did. */
export function endsSession(r: AuthErr, leave: (reason: SignedOutReason) => void): boolean {
  const code = authCode(r);
  if (code !== "auth_session_expired" && code !== "auth_required") {
    return false;
  }
  leave(authReason(r) === "old_cookie" ? "old-cookie" : "session-ended");
  return true;
}

/** Whether `me` may do what the app's right `name` says: an owner may do
 *  everything. */
export const may = (me: MeResponse, name: string): boolean =>
  me.owner || me.user.rights.some((r) => r.name === name && r.counts);

/** How a screen words a refusal of its own: null when it showed it itself,
 *  undefined to leave it to the shared words. */
export type OwnWords = (r: AuthErr) => Said | null | undefined;

export interface SignedInScreen {
  readonly client: AuthClient;
  readonly w: AccountWords;
  readonly has: (p: AccountPart) => boolean;
  readonly app: string;
  readonly level: number;
  readonly signal: AbortSignal;
  readonly life: { readonly signal: AbortSignal };
  readonly navigate: (url: string) => void;
  readonly redirect: string;
  /** Where a single sign-on round trip came back, and the action its step-up
   *  held for this screen. */
  readonly back: OIDCReturn;
  readonly again: ReturnType<typeof resumed>;
  /** The last `state()` answer. */
  state: StateResponse | undefined;
  /** The single sign-on provider's name. */
  readonly provider: string;
  readonly leave: (reason: SignedOutReason) => void;
  /** Ends the screen, leaving only "This app needs HTTPS". */
  readonly plain: () => void;
  /** Ends the screen when `r` says it cannot go on, for want of HTTPS or of
   *  a session, or since somebody else is signed in; true when it did. */
  readonly over: (r: AuthErr | undefined) => boolean;
  /** Reads who is signed in. Anybody else than the page was made for ends the
   *  screen. */
  me(): Promise<Settled<MeResponse>>;
  /** Runs a write through the host's runner under `name`, and asks for no
   *  recent sign-in. */
  attempt<T>(name: AccountAction, work: () => Promise<Settled<T>>): Promise<Settled<T>>;
  /**
   * Runs a write through the host's runner under `name`; when the server
   * asks for a recent sign-in, asks with `reason` and runs it once more.
   * `action` is the `data-cp-action` of the control that started it, which
   * a single sign-on return opens again.
   */
  write<T>(
    name: AccountAction,
    reason: string,
    work: () => Promise<Settled<T>>,
    action: string,
  ): Promise<StepUpAnswer<T>>;
  /** Shows in `into` what a write answered, `own` wording a refusal first,
   *  and ends the screen when the session is gone. True when the write
   *  succeeded. */
  settle(answer: StepUpAnswer<unknown>, into: Slot, own?: OwnWords): boolean;
  /** Shows in `into` why a read failed, with Retry running `again`. */
  unread(r: AuthErr, into: Slot, again: () => unknown): void;
  /** Offers Retry in `into` for a write refused while the app could do
   *  nothing, the one answer worth repeating. */
  retried(into: Slot, again: () => unknown): OwnWords;
}

/** The write itself failed, or a runner called it after the screen ended. */
const NOT_RUN = unsent("not_run");

export function signedInScreen(
  region: HTMLElement,
  options: SignedInOptions,
  spec: {
    readonly screen: "security" | "users" | "settings";
    /** The viewer's id, once an account is drawn. */
    readonly viewer: () => number | undefined;
    readonly own?: OwnWords;
  },
): SignedInScreen {
  const { client, app } = options;
  const plainEnd = httpsEnd(options.signal);
  const { signal } = plainEnd;
  const life = { signal };
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const write = writer(run, signal);
  const attempt = async <T>(
    name: AccountAction,
    work: () => Promise<Settled<T>>,
  ): Promise<Settled<T>> => (await write(name, work)) ?? NOT_RUN;
  const leave = leaver(options);
  const redirect = returnPath(options.redirect);
  const search = options.search ?? location.search;
  const back = readOIDCReturn(search);
  if (back.kind !== "none") {
    cleanAddress();
  }
  const again = resumed(search, spec.screen);
  installAnnouncer(life);
  installDialogs(life);
  installTooltips(life);

  const plain = (): void => {
    plainEnd.end();
    region.removeAttribute("aria-busy");
    region.replaceChildren(needsHttps(screen.state?.https_origin, app, w));
  };
  const another = (): void => {
    // A host that has ended the screen has its region for something else.
    if (signal.aborted) {
      return;
    }
    plainEnd.end();
    region.removeAttribute("aria-busy");
    const notices = slot(h("div"));
    notices.root.dataset["part"] = "notice";
    region.replaceChildren(notices.root);
    const reload = plainButton(w["generic.reload"]);
    reload.dataset["cpAction"] = "reload";
    reload.addEventListener("click", () => {
      opens(options)(location.pathname + location.search);
    });
    notices.show("danger", w["generic.another"], reload);
  };
  const over = (r: AuthErr | undefined): boolean => {
    if (r !== undefined && needsSecure(r)) {
      plain();
      return true;
    }
    if (r?.code === "account_mismatch") {
      another();
      return true;
    }
    return r !== undefined && endsSession(r, leave);
  };
  /** Whose screen it is. */
  let person: number | undefined;
  const me = async (): Promise<Settled<MeResponse>> => {
    const now = await client.me();
    if (now.ok) {
      person ??= now.data.user.id;
    }
    // A sign-in through this client has the page write for whoever came, so the
    // screen looks for itself. It ends at once: a read beside this one can fail,
    // or take its time, while the form of the last person stands there.
    const isOther = now.ok ? now.data.user.id !== person : now.code === "account_mismatch";
    if (!isOther) {
      return now;
    }
    another();
    return unsent("account_mismatch");
  };
  /** The client of a step-up, which asks this screen who is there. */
  const asking: StepUpClient = {
    ...client,
    request: (method: "GET", path: `/${string}`, o?: object) =>
      path === `${client.prefix}/me` ? me() : client.request(method, path, o),
  };
  const shared = (r: AuthErr): Said => {
    const seconds = authCode(r) === "rate_limited" ? retryAfter(r) : undefined;
    return seconds === undefined || seconds <= 0
      ? genericSignedIn(r, w)
      : { tone: "warning", text: w.rate_limited(clock(seconds)) };
  };

  const screen: SignedInScreen = {
    client,
    w,
    has: partsOf(options.parts),
    app,
    level: options.level ?? 2,
    signal,
    life,
    navigate: opens(options),
    redirect,
    back,
    again,
    state: undefined,
    get provider() {
      return screen.state?.oidc_provider ?? w.provider;
    },
    leave,
    plain,
    over,
    me,
    attempt,
    write: (name, reason, work, action) => {
      const resume =
        spec.screen === "settings" ? undefined : holding(spec.screen, action, spec.viewer());
      return stepUp(() => attempt(name, work), {
        client: asking,
        reason,
        run,
        ...life,
        redirect,
        resume,
        ...(screen.state === undefined ? {} : { state: screen.state }),
        ...(options.words === undefined ? {} : { words: options.words }),
        ...(options.parts === undefined ? {} : { parts: options.parts }),
        ...(options.navigate === undefined ? {} : { navigate: options.navigate }),
      });
    },
    settle(answer, into, own) {
      switch (answer.kind) {
        case "cancelled":
        case "redirecting":
          return false;
        case "failed":
          if (!over(answer.refusal)) {
            into.show("danger", answer.words);
          }
          return false;
        case "done":
          break;
      }
      const r = answer.result;
      if (!r.ok && !over(r)) {
        let said = own?.(r);
        if (said === undefined) {
          said = spec.own?.(r);
        }
        if (said !== null) {
          const words = said ?? shared(r);
          into.show(words.tone, words.text);
        }
      }
      return r.ok;
    },
    retried: (into, again) => (r) => {
      if (authCode(r) !== "accounts_unavailable") {
        return undefined;
      }
      into.show("danger", w["generic.unavailable"], retryButton(w["generic.retry"], again));
      return null;
    },
    unread(r, into, again) {
      if (!over(r)) {
        const said = genericSignedIn(r, w);
        into.show(said.tone, said.text, retryButton(w["generic.retry"], again));
      }
    },
  };
  return screen;
}
