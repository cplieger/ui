/**
 * security.ts — Account and security, the signed-in person's own screen:
 * the session line, then a section each for the profile, the sign-in
 * methods, the sessions, the API keys and the security log, each heading at
 * the host's level, as docs/guide/screens.md
 * "Account and security" lays it out.
 * @module
 */

import {
  authCode,
  passkeySupport,
  sendSignals,
  type AuthResult,
  type MeResponse,
  type PasskeyView,
  type Right,
  type StateResponse,
} from "@cplieger/access";

import { skeletonTiming } from "../../feedback/skeleton/skeleton.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { failedReturn, type Said } from "./answer.js";
import { clockAt, heading, sketch } from "./dom.js";
import { redrawKeepingFocus } from "./focus.js";
import { drawKeys, type KeyNote, type KeysSection } from "./keys.js";
import { askLink } from "./link-ask.js";
import { drawLog, type LogOptions, type SecurityLogScreen } from "./log.js";
import { drawActivity, warnOfTries } from "./activity.js";
import { drawMethods } from "./methods.js";
import { drawProfile } from "./profile.js";
import { screenPart, type Got } from "./part.js";
import { passkeysWork, whenRefused } from "./passkey-page.js";
import { ENDED, latest, read, slot, untilEnded, isOver, failedRead } from "./screen.js";
import { reopen } from "./resume.js";
import { confirmedAfter, drawSessions, type SessionsSection } from "./sessions.js";
import { may, signedInScreen, type SignedInOptions, type SignedInScreen } from "./signed-in.js";

export interface SecurityOptions extends SignedInOptions {
  /** The sections' heading level: 3 inside a host's settings part that
   *  heads the region with its `<h2>`. Default 2. */
  readonly level?: number;
  /** The app's passkey relying party ID. Default: a passkey is usable here
   *  when this page's host is its `rp_id` or under it. */
  readonly rpId?: string;
  /** In place of Create API key…, for a person who may not make keys here: a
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
  /** Puts the focus where a password is changed or a passkey is added, once
   *  the screen is drawn: for an address that a password manager opens. */
  open(what: "password" | "passkeys"): Promise<void>;
}

/** What every section of the screen shares. */
export interface Ctx extends SignedInScreen {
  readonly state: StateResponse;
  /** Whether a passkey with `rp_id` signs in on this page. */
  readonly usableHere: (rpId: string) => boolean;
  readonly webauthn: boolean;
  /** What people and keys may do in the app. */
  readonly rights: readonly Right[];
  readonly viewer: MeResponse;
  readonly keysElsewhere: { readonly words: string; readonly href: string } | undefined;
  readonly keyNote: KeyNote | undefined;
  /** Reads the account again and redraws the methods, then focuses the
   *  control marked `data-cp-action="<focus>"`, or the ⋯ button of the menu
   *  holding it, else the section's heading. */
  refresh(focus?: string): Promise<void>;
  /** Reads the API keys again, some of which a new password has ended. */
  keysChanged(): void;
}

/** What Account and security's methods draw from. */
interface Account {
  readonly me: MeResponse;
  readonly passkeys: readonly PasskeyView[];
  readonly state: StateResponse;
}

/** The first read of the screen. */
type First = readonly [
  AuthResult<StateResponse>,
  AuthResult<MeResponse>,
  Got<readonly Right[]>,
  { readonly webauthn: boolean },
];

/** Fills `region` with Account and security for the signed-in person. */
export function mountSecurity(region: HTMLElement, options: SecurityOptions): SecurityScreen {
  const x = signedInScreen(region, options, {
    screen: "security",
    viewer: () => account.drawn()?.me.user.id,
    own: (r) => {
      if (authCode(r) !== "not_found") {
        return undefined;
      }
      void refresh();
      return null;
    },
  });
  const { client, w, has, level, signal, life, back, again } = x;
  const host = location.hostname;
  const usableHere = (rpId: string): boolean =>
    options.rpId === undefined ? host === rpId || host.endsWith(`.${rpId}`) : options.rpId === rpId;

  const top = h("div", { class: "cp-stack" });
  /** The first section's heading, where focus goes when its control is
   *  drawn away. */
  const lead = (): HTMLElement | undefined =>
    [profile, methods, sessionsPart, keysPart, logPart, activityPart].find(
      (p) => p.root.isConnected,
    )?.heading;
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
  const activityPart = section(w["activity.title"]);
  top.append(session, notices.root);
  region.replaceChildren(top);

  let ctx: Ctx | undefined;
  const loads = latest(signal);
  let sessionsView: SessionsSection | undefined;
  let keysView: KeysSection | undefined;
  let logView: SecurityLogScreen | undefined;
  let activityView: ReturnType<typeof drawActivity> | undefined;
  let readTries: (() => Promise<void>) | undefined;
  let profileRead: ((me: MeResponse) => void) | undefined;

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

  const drawSession = (m: MeResponse): void => {
    const signedIn = w["security.signedIn"](
      m.user.username,
      w["security.method"](m.session.method, x.provider),
      m.session.auth_time === undefined ? undefined : clockAt(m.session.auth_time),
    );
    const confirmed = confirmedAfter(m.session);
    session.replaceChildren(
      h(
        "p",
        { class: "cp-meta" },
        confirmed === undefined
          ? signedIn
          : `${signedIn} ${w["security.confirmed"](clockAt(confirmed))}`,
      ),
    );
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
      const [state, me, keys] = await Promise.all([
        read(() => client.state()),
        read(() => x.me()),
        readPasskeys(),
      ]);
      return state.ok && me.ok && keys.ok
        ? { ok: true, data: { me: me.data, passkeys: keys.data, state: state.data } }
        : failedRead(state, me, keys);
    },
    refused: (r, retry) => {
      x.unread(r, notices, retry);
    },
    took: (got) => {
      x.state = got.state;
      drawSession(got.me);
      profileRead?.(got.me);
      keysView?.allow(may(got.me, "api_keys"));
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

  const readPasskeys = async (): Promise<Got<readonly PasskeyView[]>> =>
    has("passkeys") ? read(() => client.passkeys()) : { ok: true, data: [] };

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
    const first = await untilEnded(
      (): Promise<First> =>
        Promise.all([
          read(() => client.state()),
          read(() => x.me()),
          has("keys") || has("security-log") || has("activity")
            ? read(() => client.rights())
            : { ok: true as const, data: [] },
          passkeySupport(),
        ]),
      signal,
    );
    const keys =
      first !== ENDED && first[1].ok && current()
        ? await untilEnded(readPasskeys, signal)
        : undefined;
    if (first === ENDED || keys === ENDED || !current()) {
      skeleton.cancel();
      if (isOver(signal)) {
        region.removeAttribute("aria-busy");
      }
      return;
    }
    skeleton.commit(() => {
      redrawKeepingFocus(top, lead, () => {
        mount(first, keys);
      });
    });
  };

  /** Draws the first read's sections, or its failure with Retry. */
  const mount = (
    [state, got, rights, support]: First,
    keys: Got<readonly PasskeyView[]> | undefined,
  ): void => {
    region.removeAttribute("aria-busy");
    notices.clear();
    top.replaceChildren(session, notices.root);
    // The app's state decides which methods are offered: without it the
    // screen would draw as if some were off.
    if (state.ok) {
      x.state = state.data;
    }
    if (!got.ok || !state.ok || !rights.ok) {
      x.unread(failedRead(got, state, rights), notices, start);
      return;
    }
    if (!state.data.secure) {
      x.plain();
      return;
    }
    const me = got.data;
    const webauthn = support.webauthn && passkeysWork("get");
    if (has("passkeys") && state.data.passkeys && webauthn) {
      void sendSignals(client);
    }
    const c: Ctx = {
      ...x,
      state: state.data,
      usableHere,
      webauthn,
      rights: rights.data,
      viewer: me,
      keysElsewhere: options.keysCreatedElsewhere,
      keyNote: options.keyNote,
      refresh,
      keysChanged: () => {
        void keysView?.refresh();
      },
    };
    ctx = c;
    if (has("profile")) {
      profileRead = drawProfile(c, profile.body, me);
      top.append(profile.root);
    }
    account.show({
      me,
      passkeys: keys?.ok === true ? keys.data : [],
      state: state.data,
    });
    whenRefused(() => {
      account.redraw();
    }, signal);
    if (anyMethod) {
      top.append(methods.root);
    }
    if (has("sessions")) {
      sessionsView = drawSessions(c, sessionsPart.body, sessionsPart.heading);
      top.append(sessionsPart.root);
    }
    if (has("keys")) {
      keysPart.root.hidden = !may(me, "api_keys");
      keysView = drawKeys(c, keysPart.body, keysPart.heading, {
        list: () => read(() => client.keys()),
        revoke: (id) => client.revokeKey(id),
        shown: (isShown) => {
          keysPart.root.hidden = !isShown;
        },
      });
      top.append(keysPart.root);
    }
    if (has("security-log") && may(me, "users")) {
      const everyone = options.log?.everyone === true || me.single_user;
      logView = drawLog(
        {
          client,
          w,
          provider: x.provider,
          options: options.log ?? {},
          search: options.search ?? location.search,
          user: everyone ? undefined : me.user.id,
          viewer: me.user.id,
          single: me.single_user,
          rights: rights.data,
          life,
          over: (r) => x.over(r),
          forbidden: () => {
            logPart.root.remove();
          },
        },
        logPart.body,
        logPart.heading,
      );
      top.append(logPart.root);
      if (has("activity")) {
        const box = h("div", { class: "cp-stack" });
        box.dataset["part"] = "tries";
        logPart.body.before(box);
        readTries = () => warnOfTries(c, box);
        void readTries();
      }
    } else if (has("activity")) {
      activityView = drawActivity(c, activityPart.body, activityPart.heading, () => {
        redrawKeepingFocus(top, lead, () => {
          activityPart.root.remove();
        });
      });
      top.append(activityPart.root);
    }
    if (keys?.ok === false) {
      account.failed(keys);
    }
    const note = methods.body.querySelector<HTMLElement>("[data-part='notice']");
    const into = note === null ? notices : slot(note);
    const said = returned();
    if (said !== undefined) {
      into.show(said.tone, said.text);
    }
    if (back.kind === "link") {
      void askLink(x, into, () => {
        void refresh();
      });
    }
    if (typeof again === "object") {
      reopen(region, again, me.user.id, notices, x);
    }
  };

  /** The notice a failed link or a step-up brings back; `reopen` says a
   *  held action's. */
  const returned = (): Said | undefined => {
    switch (back.kind) {
      case "stepped_up":
        return again === undefined ? { tone: "success", text: w["stepUp.returned"] } : undefined;
      case "error":
        switch (back.code) {
          case "auth_identity_taken":
          case "auth_already_linked":
            return { tone: "danger", text: w[back.code] };
          case "auth_recent_auth_required":
            return { tone: "warning", text: w["oidc.linkRecent"](x.provider) };
          default:
            return failedReturn(back.code, w, x.provider);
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
        activityView?.refresh(),
        readTries?.(),
      ]);
    },
    refreshLog: async () => {
      await logView?.refresh();
    },
    open: async (what) => {
      while (loading !== undefined) {
        await loading;
      }
      const methodsNow = account.drawn()?.me.methods;
      if (methodsNow !== undefined) {
        await refresh(
          what === "passkeys"
            ? "passkey-add"
            : methodsNow.password
              ? "password-change"
              : "password-set",
        );
      }
    },
  };
}
