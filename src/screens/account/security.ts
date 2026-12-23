/**
 * security.ts — Account and security, the signed-in person's own screen:
 * the session line, then a section each for the profile, the sign-in
 * methods, the sessions, the API keys and the security log, each heading at
 * the host's level, as docs/guide/screens.md
 * "Account and security" lays it out.
 * @module
 */

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { skeletonTiming } from "../../feedback/skeleton/skeleton.js";
import { installDialogs } from "../../overlays/dialog/dialog.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { h, setAttr } from "../../core/tree/tree.js";
import {
  clock,
  codeOf,
  failedReturn,
  genericSignedIn,
  passwordLengthOf,
  reasonOf,
  retryAfter,
  type Said,
} from "./answer.js";
import type {
  AccountView,
  PasskeyView,
  PasswordLength,
  Refusal,
  Result,
  SecurityAccess,
  SecurityClient,
  StateResponse,
} from "./client.js";
import { clockAt, heading, sketch } from "./dom.js";
import { redrawKeepingFocus } from "./focus.js";
import { checkScopes, drawKeys, type KeyNote, type KeyScopes, type KeysSection } from "./keys.js";
import { drawLog, type LogOptions, type SecurityLogScreen } from "./log.js";
import { drawMethods } from "./methods.js";
import { drawProfile } from "./profile.js";
import { screenPart } from "./part.js";
import { passkeysWork, whenRefused } from "./passkey-page.js";
import { runDirect, type AccountAction } from "./run.js";
import {
  cleanAddress,
  ENDED,
  endsSession,
  httpsEnd,
  httpsOriginOf,
  leaver,
  latest,
  needsHttps,
  partsOf,
  read,
  retryButton,
  slot,
  type AccountPart,
  type ScreenOptions,
  type SignedOutOptions,
  type Policy,
  type SignedOutReason,
  type Slot,
  readState,
  untilEnded,
} from "./screen.js";
import { PLAIN, secureTransport } from "./send.js";
import { holding, reopen, resumed, returnPath } from "./resume.js";
import { confirmedAfter, drawSessions, type SessionsSection } from "./sessions.js";
import { stepUpOn, type StepUpAnswer } from "./step-up.js";
import { wordsOf, type AccountWords } from "./words.js";

export interface SecurityOptions<C extends SecurityClient> extends ScreenOptions, SignedOutOptions {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: SecurityAccess<C>;
  /** The app's name, for "Open Release tracker over HTTPS". */
  readonly app: string;
  /** The sections' heading level: 3 inside a host's settings part that
   *  heads the region with its `<h2>`. Default 2. */
  readonly level?: number;
  /** The app's passkey relying party ID. Default: a passkey is usable here
   *  when this page's host is its `rp_id` or under it. */
  readonly rpId?: string;
  /** Where linking single sign-on and a single sign-on step-up come
   *  back: a canonical path on this origin of at most 480 bytes, with no
   *  query, fragment, control byte, encoded separator or dot segment, else a
   *  `RangeError`. Default: this page's path. */
  readonly redirect?: string;
  /** The scopes Create key… offers. Default: none, so a key is made with
   *  no scope. */
  readonly scopes?: KeyScopes;
  /** In place of Create key…, for a person who may not make keys here: a
   *  link to where they are made, worded by `words`. */
  readonly keysCreatedElsewhere?: { readonly words: string; readonly href: string };
  /** The app's line under a key's new secret, such as where to put it. */
  readonly keyNote?: KeyNote;
  /**
   * The security log, for a viewer who may read it: by default the entries
   * about the viewer, or every entry with `everyone` (an app with one
   * account shows every entry anyway). `kinds` words the app's own.
   */
  readonly log?: LogOptions & { readonly everyone?: boolean };
}

export interface SecurityScreen {
  /** Reads the account, its sessions, its keys and the log again and
   *  redraws them, the display name too unless its field holds an edit. */
  refresh(): Promise<void>;
  /** Reads the security log's page again, as `mountSecurityLog`'s
   *  `refresh` does. */
  refreshLog(): Promise<void>;
}

/** What every section of the screen shares. */
export interface Ctx<C extends SecurityClient> {
  readonly client: C;
  readonly access: SecurityAccess<C>;
  readonly w: AccountWords;
  readonly has: (p: AccountPart) => boolean;
  readonly app: string;
  readonly provider: string;
  readonly level: number;
  readonly signal: AbortSignal | undefined;
  readonly life: { readonly signal?: AbortSignal };
  readonly navigate: (url: string) => void;
  readonly redirect: string;
  /** Whether a passkey with `rp_id` signs in on this page. */
  readonly usableHere: (rpId: string) => boolean;
  /** The app offers authenticator apps. */
  readonly appTotp: boolean;
  /** The bounds of a new password. */
  readonly passwordLength: PasswordLength;
  readonly webauthn: boolean;
  readonly scopes: KeyScopes | undefined;
  readonly keysElsewhere: { readonly words: string; readonly href: string } | undefined;
  readonly keyNote: KeyNote | undefined;
  /** Ends the screen for `reason`, as `onSignedOut` says. */
  signedOut(reason: SignedOutReason): void;
  /** Ends the screen over plain HTTP, leaving only the HTTPS refusal. */
  plain(): void;
  /**
   * Runs a write through the host's runner under `name`; when the server
   * asks for a recent sign-in, asks with `reason` and runs it once more.
   * `action` is the `data-cp-action` of the control that started it, which
   * a single sign-on return opens again.
   */
  write<T>(
    name: AccountAction,
    reason: string,
    work: () => Promise<Result<T>>,
    action: string,
  ): Promise<StepUpAnswer<T>>;
  /**
   * Shows in `into` what a write answered, and ends the screen when the
   * session is gone. `own` words a refusal first: null when it showed it
   * itself, undefined to leave it to the shared words. True when the
   * write succeeded.
   */
  settle(
    answer: StepUpAnswer<unknown>,
    into: Slot,
    own?: (r: Refusal) => Said | null | undefined,
  ): boolean;
  /** Reads the account again and redraws the methods, then focuses the
   *  control marked `data-cp-action="<focus>"`, or the ⋯ button of the menu
   *  holding it, else the section's heading. */
  refresh(focus?: string): Promise<void>;
}

const NOT_RUN: Refusal = { ok: false, status: 0, error: "not run" };

/** What Account and security's methods draw from. */
interface Account {
  readonly me: AccountView;
  readonly passkeys: readonly PasskeyView[];
  readonly state: StateResponse;
}

/** Fills `region` with Account and security for the signed-in person. */
export function mountSecurity<C extends SecurityClient>(
  region: HTMLElement,
  options: SecurityOptions<C>,
): SecurityScreen {
  const { client, access } = options;
  const plainEnd = httpsEnd(options.signal);
  const signal = plainEnd.signal;
  const ended = (): boolean => signal.aborted;
  checkScopes(options.scopes);
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const has = partsOf(options.parts);
  let provider = w.provider;
  /** The last `state()` answer, which names a step-up's provider. */
  let policy: Policy = { kind: "invalid" };
  /** The app's HTTPS address, from the last `state()` answer. */
  let httpsOrigin: string | undefined;
  const level = options.level ?? 2;
  const life = { signal };
  const navigate =
    options.navigate ??
    ((url: string) => {
      location.assign(url);
    });
  const search = options.search ?? location.search;
  const back = access.readOIDCReturn(search);
  if (back.kind !== "none") {
    cleanAddress();
  }
  const redirect = returnPath(options.redirect);
  const again = resumed(access.continuation, search, "security");
  const host = location.hostname;
  const usableHere = (rpId: string): boolean =>
    options.rpId === undefined ? host === rpId || host.endsWith(`.${rpId}`) : options.rpId === rpId;
  installAnnouncer(life);
  installDialogs(life);
  installTooltips(life);

  const top = h("div", { class: "cp-stack" });
  /** The first section's heading, where focus goes when its control is
   *  drawn away. */
  const lead = (): HTMLElement | undefined =>
    [profile, methods, sessionsPart, keysPart, logPart].find((p) => p.root.isConnected)?.heading;
  const notices = slot(h("div"), lead);
  notices.root.dataset["part"] = "notice";
  const session = h("div");
  session.dataset["part"] = "session";
  const profile = section(w["profile.title"]);
  const methods = section(w["methods.title"]);
  // With no method's routes mounted, the screen has no methods section.
  const anyMethod = (["password", "passkeys", "second-factor", "single-sign-on"] as const).some(
    has,
  );
  const sessionsPart = section(w["sessions.title"]);
  const keysPart = section(w["keys.title"]);
  const logPart = section(w["log.title"]);
  top.append(session, notices.root);
  region.replaceChildren(top);
  const plain = (): void => {
    plainEnd.end();
    region.removeAttribute("aria-busy");
    region.replaceChildren(needsHttps({ httpsOrigin }, options.app, w));
  };

  let ctx: Ctx<C> | undefined;
  const loads = latest(signal);
  let sessionsView: SessionsSection | undefined;
  let keysView: KeysSection | undefined;
  let logView: SecurityLogScreen | undefined;
  let profileRead: ((me: AccountView) => void) | undefined;

  function section(title: string): {
    readonly root: HTMLElement;
    readonly heading: HTMLHeadingElement;
    readonly body: HTMLElement;
  } {
    const root = h("section", { class: "cp-stack" });
    const headline = heading(level, title);
    headline.tabIndex = -1;
    root.setAttribute("aria-labelledby", headline.id);
    const body = h("div", { class: "cp-stack" });
    root.append(headline, body);
    return { root, heading: headline, body };
  }

  const leave = leaver(options, navigate);
  const signedOut = (r: Refusal): boolean => endsSession(r, leave);

  const attempt = async <T>(
    name: AccountAction,
    work: () => Promise<Result<T>>,
  ): Promise<Result<T>> => {
    try {
      return await run(name, work);
    } catch {
      return NOT_RUN;
    }
  };

  const write = <T>(
    name: AccountAction,
    reason: string,
    work: () => Promise<Result<T>>,
    action: string,
  ): Promise<StepUpAnswer<T>> =>
    stepUpOn(
      () => attempt(name, work),
      {
        client,
        access,
        reason,
        run,
        resume: holding("security", action, account.drawn()?.me.user.id),
        ...(options.words === undefined ? {} : { words: options.words }),
        ...(options.parts === undefined ? {} : { parts: options.parts }),
        signal,
        ...(options.navigate === undefined ? {} : { navigate: options.navigate }),
        redirect,
      },
      () => policy,
    );

  const settle = (
    answer: StepUpAnswer<unknown>,
    into: Slot,
    own?: (r: Refusal) => Said | null | undefined,
  ): boolean => {
    const refusal =
      answer.kind === "done"
        ? answer.result
        : answer.kind === "failed"
          ? answer.refusal
          : undefined;
    if (refusal?.ok === false && codeOf(refusal) === "auth_https_required") {
      plain();
      return false;
    }
    switch (answer.kind) {
      case "cancelled":
      case "redirecting":
        return false;
      case "failed":
        if (answer.refusal === undefined || !signedOut(answer.refusal)) {
          into.show("danger", answer.words);
        }
        return false;
      case "done":
        break;
    }
    const r = answer.result;
    if (r.ok) {
      return true;
    }
    if (signedOut(r)) {
      return false;
    }
    const mine = own?.(r);
    const said = mine === null ? undefined : (mine ?? common(r));
    if (said !== undefined) {
      into.show(said.tone, said.text);
    }
    return false;
  };

  /** The words of a refusal no action words itself; undefined for one that
   *  only re-reads the account. */
  const common = (r: Refusal): Said | undefined => {
    if (r === NOT_RUN) {
      return { tone: "danger", text: w["generic.server"] };
    }
    switch (codeOf(r)) {
      case "auth_last_method":
        return {
          tone: "danger",
          text:
            reasonOf(r) === "last_second_factor"
              ? w["auth_last_method.last_second_factor"]
              : w.auth_last_method,
        };
      case "auth_not_found":
        void refresh();
        return undefined;
      case "auth_rate_limited": {
        const seconds = retryAfter(r);
        return seconds === undefined || seconds <= 0
          ? { tone: "warning", text: w["auth_rate_limited.later"] }
          : { tone: "warning", text: w.auth_rate_limited(clock(seconds)) };
      }
      default:
        return genericSignedIn(r, w);
    }
  };

  const drawSession = (m: AccountView): void => {
    const signedIn = w["security.signedIn"](
      m.user.username,
      w["security.method"](m.session.method, provider),
      m.session.auth_time === undefined ? undefined : clockAt(m.session.auth_time),
    );
    const confirmed = confirmedAfter(m.session);
    const p = h(
      "p",
      { class: "cp-meta" },
      confirmed === undefined
        ? signedIn
        : `${signedIn} ${w["security.confirmed"](clockAt(confirmed))}`,
    );
    session.replaceChildren(p);
  };

  // A passkey's Rename… holds the methods' redraw, not the session line's.
  // Both reads draw together: either refused leaves what is drawn.
  const account = screenPart<Account>({
    content: methods.body,
    heading: methods.heading,
    notices,
    signal,
    read: async () => {
      if (ctx === undefined) {
        return undefined;
      }
      if (!secureTransport()) {
        return PLAIN;
      }
      const [state, got, keys] = await Promise.all([
        readState(client),
        read(() => client.me()),
        readPasskeys(),
      ]);
      if (!state.ok) {
        return state;
      }
      if (!got.ok) {
        return got;
      }
      return keys.ok
        ? { ok: true, data: { me: got.data, passkeys: keys.data, state: state.data } }
        : keys;
    },
    refused: (r, again) => {
      refusedRead(r, again);
    },
    took: (got) => {
      policy = { kind: "valid", state: got.state };
      drawSession(got.me);
      profileRead?.(got.me);
    },
    draw: (got) => {
      if (ctx !== undefined && anyMethod) {
        drawMethods(ctx, methods, got.me, got.passkeys, account);
      }
    },
  });
  const refresh = async (focus?: string): Promise<void> => {
    await account.refresh(focus);
  };

  const readPasskeys = (): Promise<Result<readonly PasskeyView[]>> =>
    has("passkeys") ? read(() => client.passkeys()) : Promise.resolve({ ok: true, data: [] });

  /** Shows why a read failed, with Retry running `again`, unless the
   *  session is gone. */
  const refusedRead = (r: Refusal, again: () => unknown): void => {
    if (codeOf(r) === "auth_https_required") {
      plain();
      return;
    }
    if (!signedOut(r)) {
      const said = genericSignedIn(r, w);
      notices.show(said.tone, said.text, retryButton(w["generic.retry"], again));
    }
  };

  // The first read, while it runs: a refresh waits for it, since the
  // sections it mounts exist only once it commits.
  let loading: Promise<void> | undefined;
  const start = (): Promise<void> =>
    (loading ??= load().finally(() => {
      loading = undefined;
    }));

  // Runs only while no section is mounted: a second mount would leave the
  // first copies' focus, timer and popstate listeners running.
  const load = async (): Promise<void> => {
    if (signal.aborted) {
      return;
    }
    setAttr(region, "aria-busy", "true");
    const current = loads.start();
    const skeleton = skeletonTiming(() => {
      redrawKeepingFocus(top, lead, () => {
        top.replaceChildren(session, notices.root, sketch());
      });
    }, life);
    const secure = secureTransport();
    const first = await untilEnded(
      Promise.all([
        readState(client),
        secure ? read(() => client.me()) : PLAIN,
        access.passkeySupport(),
      ]),
      signal,
    );
    // current() again: the screen can end between the first reads' answer
    // and this line.
    const keys =
      first !== ENDED && first[1].ok && current()
        ? await untilEnded(readPasskeys(), signal)
        : undefined;
    if (first === ENDED || keys === ENDED || !current()) {
      skeleton.cancel();
      if (ended()) {
        region.removeAttribute("aria-busy");
      }
      return;
    }
    const [state, got, support] = first;
    skeleton.commit(() => {
      redrawKeepingFocus(top, lead, () => {
        mount(state, got, keys, support);
      });
    });
  };

  /** Draws the first read's sections, or its failure with Retry. */
  const mount = (
    state: Result<StateResponse>,
    got: Result<AccountView>,
    keys: Result<readonly PasskeyView[]> | undefined,
    support: { readonly webauthn: boolean },
  ): void => {
    region.removeAttribute("aria-busy");
    notices.clear();
    top.replaceChildren(session, notices.root);
    httpsOrigin = state.ok ? httpsOriginOf(state.data.https_origin) : undefined;
    if (!secureTransport() || (state.ok && !state.data.secure)) {
      plain();
      return;
    }
    // The app's state decides which methods are offered: without it the
    // screen would draw as if some were off.
    if (!got.ok) {
      refusedRead(got, start);
      return;
    }
    if (!state.ok) {
      refusedRead(state, start);
      return;
    }
    const me = got.data;
    policy = { kind: "valid", state: state.data };
    provider = state.data.oidc_provider ?? w.provider;
    const passkeys = keys?.ok === true ? keys.data : [];
    const webauthn = support.webauthn && passkeysWork("get");
    if (has("passkeys") && webauthn) {
      void access.sendSignals(client);
    }
    ctx = {
      client,
      access,
      w,
      has,
      app: options.app,
      provider,
      level,
      signal,
      life,
      navigate,
      redirect,
      usableHere,
      appTotp: state.data.totp === true,
      passwordLength: passwordLengthOf(state.data),
      webauthn,
      scopes: options.scopes,
      keysElsewhere: options.keysCreatedElsewhere,
      keyNote: options.keyNote,
      signedOut: leave,
      plain,
      write,
      settle,
      refresh,
    };
    if (has("profile")) {
      profileRead = drawProfile(ctx, profile.body, me);
      top.append(profile.root);
    }
    account.show({ me, passkeys, state: state.data });
    whenRefused(() => {
      account.redraw();
    }, life.signal);
    if (anyMethod) {
      top.append(methods.root);
    }
    if (has("sessions")) {
      sessionsView = drawSessions(ctx, sessionsPart.body, sessionsPart.heading);
      top.append(sessionsPart.root);
    }
    if (has("keys")) {
      keysView = drawKeys(ctx, keysPart.body, keysPart.heading, {
        list: () => read(() => client.keys()),
        revoke: (id) => client.revokeKey(id),
        own: {
          create: (r) => client.createKey(r),
          rename: (id, r) => client.renameKey(id, r),
          rotate: (id) => client.rotateKey(id),
        },
      });
      top.append(keysPart.root);
    }
    // access reads the log only to a viewer its policy lets list users,
    // an admin under its role policy; its refusal removes the section.
    if (has("security-log") && me.user.role === "admin") {
      const everyone = options.log?.everyone === true || me.single_user === true;
      logView = drawLog(
        {
          client,
          w,
          provider,
          options: options.log ?? {},
          search: options.search ?? location.search,
          user: everyone ? undefined : me.user.id,
          viewer: me.user.id,
          life,
          leave,
          forbidden: () => {
            logPart.root.remove();
          },
        },
        logPart.body,
        logPart.heading,
      );
      top.append(logPart.root);
    }
    if (keys !== undefined && !keys.ok) {
      account.failed(keys);
    }
    const said = returned();
    if (said !== undefined) {
      const into = methods.body.querySelector<HTMLElement>("[data-part='notice']");
      if (into === null) {
        notices.show(said.tone, said.text);
      } else {
        slot(into).show(said.tone, said.text);
      }
    }
    if (typeof again === "object") {
      reopen(region, again, me.user.id, notices, w, life, () => client.me());
    }
  };

  /** The notice a single sign-on link or step-up brings back; `reopen`
   *  says a held action's. */
  const returned = (): Said | undefined => {
    switch (back.kind) {
      case "linked":
        return { tone: "success", text: w["oidc.linked"](provider) };
      case "stepped_up":
        return again === undefined ? { tone: "success", text: w["stepUp.returned"] } : undefined;
      case "error":
        switch (back.code) {
          case "auth_identity_taken":
            return { tone: "danger", text: w.auth_identity_taken };
          case "auth_already_linked":
            return { tone: "danger", text: w.auth_already_linked };
          case "auth_recent_auth_required":
            return { tone: "warning", text: w["oidc.linkRecent"](provider) };
          default:
            return failedReturn(back.code, w, provider);
        }
      default:
        return undefined;
    }
  };

  void start();
  return {
    refresh: async () => {
      while (loading !== undefined) {
        await loading;
      }
      if (ctx === undefined) {
        await start();
        return;
      }
      await Promise.all([
        refresh(),
        sessionsView?.refresh(),
        keysView?.refresh(),
        logView?.refresh(),
      ]);
    },
    refreshLog: async () => {
      await logView?.refresh();
    },
  };
}
