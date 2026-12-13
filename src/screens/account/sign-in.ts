/**
 * sign-in.ts — the sign-in screen: password, passkey and single sign-on, in
 * the gate page's panel, with each answer's words as
 * docs/design-account.md "Sign-in" lists them, the states the single
 * sign-on mode gives it, and the steps after a password that needs more
 * (`pending.ts`).
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, reportErrors, type FieldError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { enhanceDisclosure } from "../../navigation/disclosure/disclosure.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { h } from "../../core/tree/tree.js";
import {
  codeOf,
  generic,
  genericAfter,
  oidcOffWords,
  passkeyMiss,
  passwordLengthOf,
  reasonOf,
  retryAfter,
  usernameWords,
  type Said,
} from "./answer.js";
import type {
  MeView,
  OIDCReturn,
  PasskeyMiss,
  PasswordAnswer,
  PendingLinkView,
  Refusal,
  Result,
  SignInAccess,
  SignInClient,
  SignedIn,
  StateResponse,
} from "./client.js";
import { headingOr } from "./focus.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import { screenPart } from "./part.js";
import {
  accountForm,
  actionButton,
  field,
  heading,
  line,
  notice,
  passwordField,
  uid,
} from "./dom.js";
import {
  adminLinkForm,
  confirmFirst,
  createSection,
  directLink,
  lapsed,
  signedOutBy,
  type LinkContext,
} from "./link.js";
import { continueSignIn, stepOf } from "./pending.js";
import { returnPath } from "./resume.js";
import { runDirect, type AccountAction } from "./run.js";
import {
  cleanAddress,
  cycle,
  holdFor,
  httpsEnd,
  httpsOriginOf,
  needsHttps,
  partsOf,
  nextPath,
  read,
  retryButton,
  sleep,
  slot,
  ssoOffered,
  type Hold,
  type ScreenOptions,
  readState,
  stateOf,
} from "./screen.js";
import { secureTransport, send, sendable, watched } from "./send.js";
import { wordsOf } from "./words.js";

/** The notice a sign-in opens with, after the step that sent the person
 *  here. */
export type SignInArrival = "session-ended" | "setup-complete" | "password-set" | "signed-out";

export interface SignedInEvent {
  /** Where to go: the `next` path, else "/". */
  readonly next: string;
  /** One of the person's passkeys may have been copied: the page they land
   *  on says so, linked to the passkeys. A sign-in that goes on to the
   *  provider to link an identity drops it; the next sign-in says it again. */
  readonly cloneWarning: boolean;
}

export interface SignInOptions<C extends SignInClient> extends ScreenOptions {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: SignInAccess<C>;
  /** The app's name, for "Open Release tracker over HTTPS". */
  readonly app?: string;
  /** The line in the panel's foot that says how to get back in. False
   *  leaves it out. Default "Lost access? Ask the app's owner for a
   *  temporary password." */
  readonly recoveryHint?: string | Node | false;
  /** Where the person links a single sign-on identity, named in the words
   *  for one that no account uses. Default "Security". */
  readonly place?: string;
  /** Default: the `arrived` query value, as setup's default sends it. */
  readonly arrived?: SignInArrival;
  /** The username to fill in. */
  readonly username?: string;
  /** Where to go once signed in, when it is a path on this origin, else "/".
   *  Default: the `next` query value. */
  readonly next?: string;
  /** False leaves out the `<h1>`, for a host that heads the screen itself. */
  readonly heading?: boolean;
  /** The state the host already read. Default: `client.state()`. */
  readonly state?: StateResponse;
  /** Runs once the person is signed in, unless the sign-in goes on to the
   *  provider to link an identity. Default: navigate to `next`. */
  readonly onSignedIn?: (event: SignedInEvent) => void;
  /** Where linking a pending identity returns after its provider sign-in:
   *  the page that mounts Account and security, which says how the link
   *  ended. A path on this origin as `returnPath` takes it, else a
   *  `RangeError`. Without it the screen offers no link. */
  readonly linkReturn?: string;
  /** The registration screen's path, linked while `state()` reads a
   *  registration mode other than `"off"`. Default "/register". */
  readonly registerPath?: string;
}

/** How the password form takes a temporary password: a switch under the
 *  field, as its only use, or not at all. */
type Temporary = "switch" | "only" | "none";

/** What the screen draws from. */
interface Loaded {
  readonly state: StateResponse;
  readonly support: { readonly webauthn: boolean; readonly conditional: boolean };
  /** The pending link's read, while the screen links an identity. */
  readonly pending: Result<PendingLinkView> | undefined;
  /** The account this browser is signed in to, which the identity can
   *  link to directly. */
  readonly account: MeView | undefined;
}

interface Methods {
  readonly password: boolean;
  readonly passkey: boolean;
  readonly sso: boolean;
  readonly conditional: boolean;
  readonly temporary: Temporary;
  readonly mode: NonNullable<StateResponse["sso"]>;
  /** Links the registration screen. */
  readonly register: boolean;
}

interface PasswordForm {
  readonly form: HTMLFormElement;
  readonly summary: HTMLElement;
  readonly username: HTMLInputElement;
  readonly password: HTMLInputElement;
  readonly confirm: Confirm;
  /** The field holds a temporary password. */
  readonly temporary: () => boolean;
}

/** Fills `panel`, the gate page's `.cp-panel`, with the sign-in screen. */
export function mountSignIn<C extends SignInClient>(
  panel: HTMLElement,
  options: SignInOptions<C>,
): void {
  const { client, access } = options;
  const plainEnd = httpsEnd(options.signal);
  const signal = plainEnd.signal;
  if (signal.aborted) {
    return;
  }
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const has = partsOf(options.parts);
  const app = options.app ?? w["signIn.app"];
  let provider = w.provider;
  const place = options.place ?? "Security";
  const navigate =
    options.navigate ??
    ((url: string) => {
      location.assign(url);
    });
  const search = options.search ?? location.search;
  const query = new URLSearchParams(search);
  const next = nextPath(options.next ?? query.get("next"));
  const arrived = options.arrived ?? arrivalOf(query.get("arrived"));
  const linkReturn = options.linkReturn === undefined ? undefined : returnPath(options.linkReturn);
  const life = { signal };
  installAnnouncer(life);
  installTooltips(life);

  const back = access.readOIDCReturn(search);
  if (back.kind !== "none" || query.has("arrived")) {
    cleanAddress();
  }

  const stack = h("div", { class: "cp-stack" });
  const title = options.heading === false ? undefined : heading(1, w["signIn.title"]);
  if (title !== undefined) {
    title.tabIndex = -1;
    panel.setAttribute("aria-labelledby", title.id);
    stack.append(title);
  }
  const body = h("div", { class: "cp-stack" });
  const lead = headingOr(title, body);
  const notices = slot(h("div"), lead);
  notices.root.dataset["part"] = "notice";
  stack.append(notices.root, body);
  panel.replaceChildren(stack);

  let hold: Hold | undefined;
  // The host is handed on once: a later way that also signs in makes its
  // own session, and the browser keeps the cookie set last. Once `taken`
  // aborts, no form sends, no read runs and no answer draws a step or a
  // notice.
  const taken = new AbortController();
  let handed = false;
  const isTaken = (): boolean => taken.signal.aborted;
  const take = (): void => {
    taken.abort();
  };
  const held = (): boolean => taken.signal.aborted || hold?.active() === true;
  const until = AbortSignal.any([signal, taken.signal]);
  // A page the back/forward cache restores keeps `taken` aborted, so a
  // screen that handed on loads afresh, as the page would uncached.
  addEventListener(
    "pageshow",
    (e) => {
      if (e.persisted && isTaken()) {
        if (options.navigate === undefined) {
          location.reload();
        } else {
          options.navigate(location.href);
        }
      }
    },
    life,
  );
  let holdable: HTMLElement[] = [];
  let conditionalOn = false;
  let waiting: AbortController | undefined;
  /** The app's HTTPS address, from the last `state()` answer. */
  let httpsOrigin: string | undefined;
  let webauthn = false;
  /** A temporary password's replacement passkey can run on this page. */
  let creatable = false;
  let passwordLength = passwordLengthOf(undefined);
  /** "This app needs HTTPS" in place of the forms: access refuses every
   *  credential route over plain HTTP. */
  const https = (): void => {
    holdable = [];
    conditionalOn = false;
    plainEnd.end();
    panel.removeAttribute("aria-busy");
    notices.clear();
    body.replaceChildren(needsHttps({ httpsOrigin }, app, w));
  };
  let opened = false;
  let typed = options.username;
  let ssoLinkNode: HTMLButtonElement | undefined;
  const linkMounted =
    has("pending-link") && client.oidcPending !== undefined && client.oidcStartLink !== undefined;
  /** The return left an identity to link, or came back from confirming
   *  one, and the host mounts the link; the pending read decides. */
  let linking =
    (back.kind === "not_linked" ||
      back.kind === "confirmed" ||
      (back.kind === "error" && back.code === "auth_invalid_credentials")) &&
    linkMounted;
  /** A recovery's return draws the link, and under `sso: "only"` the
   *  owner's temporary password is its one form. */
  const recoverable =
    linkMounted && client.oidcStartRecover !== undefined && sendable(client, "admin-link");
  /** The link reads the browser's session and offers its account. */
  let direct = client.me !== undefined && client.oidcLinkPending !== undefined;

  const finish = (result: SignedIn): void => {
    taken.abort();
    if (handed) {
      return;
    }
    handed = true;
    if (linking) {
      void startLink(result);
      return;
    }
    leave(result);
  };

  /** Hands on to the provider: a sign-in answering after this, such as
   *  the autofill's passkey, hands on nothing more. */
  const toProvider = (url: string): void => {
    take();
    handed = true;
    navigate(url);
  };

  const leave = (result: SignedIn): void => {
    const event = { next, cloneWarning: result.clone_warning === true };
    if (options.onSignedIn === undefined) {
      navigate(next);
    } else {
      options.onSignedIn(event);
    }
  };

  /** Runs one write, answering null when the write itself failed. */
  const attempt = async <T>(name: AccountAction, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await run(name, work);
    } catch {
      return null;
    }
  };

  /** What a write's answer leaves for the next draw to say. */
  let said: Said | undefined;
  const part = screenPart<Loaded>({
    content: body,
    scope: stack,
    heading: lead,
    busy: panel,
    notices,
    signal,
    read: async () => {
      if (isTaken()) {
        return undefined;
      }
      const linkable = linking && secureTransport();
      const [state, support, pending, account] = await Promise.all([
        options.state === undefined || opened
          ? readState(client)
          : Promise.resolve(stateOf(options.state)),
        access.passkeySupport(),
        linkable ? read(readPending) : Promise.resolve(undefined),
        linkable && direct ? read(readAccount) : Promise.resolve(undefined),
      ]);
      if (isTaken()) {
        return undefined;
      }
      // Only a session access says is gone reads as signed out: a link
      // from the sign-in form would end this browser's session.
      if (account?.ok === false && !signedOutBy(account)) {
        return account;
      }
      return state.ok
        ? {
            ok: true,
            data: {
              state: state.data,
              support,
              pending,
              account: account?.ok ? account.data : undefined,
            },
          }
        : state;
    },
    // `said` stays for the draw Retry brings.
    refused: (r, again) => {
      if (codeOf(r) === "auth_https_required") {
        https();
        return;
      }
      notices.show("danger", genericAfter(said, r, w), retryButton(w["generic.retry"], again));
    },
    draw: ({ state, support, pending, account }) => {
      const after = said;
      said = undefined;
      drawState(state, support, pending, account, after);
    },
  });
  /** Reads `state()` and draws the screen from it, saying `next` over it. */
  const load = (next?: Said): Promise<boolean> => {
    stopConditional();
    said = next;
    return part.load();
  };

  const drawState = (
    s: StateResponse,
    support: Loaded["support"],
    pending: Result<PendingLinkView> | undefined,
    account: MeView | undefined,
    after: Said | undefined,
  ): void => {
    notices.clear();
    webauthn = support.webauthn;
    httpsOrigin = httpsOriginOf(s.https_origin);
    const usable = webauthn && passkeysWork("get");
    creatable = has("passkeys") && webauthn && passkeysWork("create");
    // Only this page hid the passkey, so signIn.off would be wrong.
    const hidden = s.passkeys && has("passkeys") && webauthn && !usable;
    provider = s.oidc_provider ?? w.provider;
    passwordLength = passwordLengthOf(s);
    if (pending?.ok === false && codeOf(pending) === "auth_https_required") {
      https();
      return;
    }
    if (pending?.ok === false) {
      linking = false;
    }
    let said = after ?? opening();
    opened = true;
    // A failed sign-in may leave no identity: its own words stand then.
    if (pending?.ok === false && back.kind !== "error") {
      said = lapsed(pending, w, provider);
    }
    if (title !== undefined) {
      title.textContent = linking ? w["link.title"] : w["signIn.title"];
    }
    if (!s.secure || !secureTransport()) {
      https();
      if (said !== undefined) {
        notices.show(said.tone, said.text);
      }
      return;
    }
    const temporary = temporaryOf(s);
    if (pending?.ok === true && linking) {
      drawLink(s, pending.data, account, usable, support.conditional, temporary, hidden);
      if (said !== undefined) {
        notices.show(said.tone, said.text);
      }
      return;
    }
    const drawn = draw({
      password: (s.password_login && has("password")) || temporary === "only",
      passkey: s.passkeys && has("passkeys") && usable,
      sso: ssoOffered(s) && has("single-sign-on"),
      conditional: support.conditional,
      temporary,
      mode: s.sso ?? "alongside",
      register: (s.registration ?? "off") !== "off",
    });
    if (!drawn && hidden) {
      body.replaceChildren(line("", w["passkey.untrusted"]));
    } else if (drawn && hidden && withheld(s)) {
      body.append(line("cp-help", w["signIn.temporaryHere"]));
    }
    const shown = drawn || hidden ? said : { tone: "neutral" as const, text: w["signIn.off"] };
    if (shown !== undefined) {
      notices.show(shown.tone, shown.text);
    }
  };

  /** Whether only this page withheld a temporary password. */
  const withheld = (s: StateResponse): boolean =>
    has("temporary-password") && s.totp !== undefined && !s.password_login;

  const temporaryOf = (s: StateResponse): Temporary => {
    // A server with temporary passwords always sends `totp`.
    if (!has("temporary-password") || s.totp === undefined) {
      return "none";
    }
    if (!s.password_login) {
      // Its only replacement is then a passkey.
      return creatable ? "only" : "none";
    }
    return "switch";
  };

  /** Draws the methods that are on into `into`; false when none is. */
  const draw = (methods: Methods, into: HTMLElement = body): boolean => {
    holdable = [];
    conditionalOn = false;
    ssoLinkNode = undefined;
    const others = Number(methods.passkey) + Number(methods.sso);
    if (!methods.password && others === 0) {
      into.replaceChildren();
      return false;
    }
    const nodes: Node[] = [];
    const ssoOnly = methods.mode === "only" && methods.sso;
    // One primary on the page: the password form's, else the only method,
    // else under `sso: "only"` the provider's.
    const alone = !methods.password && others === 1;
    const form = methods.password ? passwordForm(methods.temporary, !ssoOnly) : undefined;
    if (ssoOnly) {
      nodes.push(ssoLink(true, w["sso.only"](provider)));
      const local = h("div", { class: "cp-stack" });
      local.append(line("cp-help", w["sso.ownerLine"]));
      if (form !== undefined) {
        local.append(form.form);
      }
      if (methods.passkey) {
        local.append(passkeyButton(false));
      }
      if (form !== undefined || methods.passkey) {
        const details = h("details");
        details.append(h("summary", {}, w["sso.ownerSignIn"]), local);
        enhanceDisclosure(details, life);
        nodes.push(details);
      }
    } else {
      if (form !== undefined) {
        if (methods.mode === "only") {
          nodes.push(line("cp-help", w["sso.ownerLine"]));
        }
        nodes.push(form.form);
        if (others > 0) {
          nodes.push(h("hr"));
        }
      }
      if (others > 0) {
        const list = h("div", { class: "cp-stack" });
        if (methods.passkey) {
          list.append(passkeyButton(alone));
        }
        if (methods.sso) {
          list.append(ssoLink(alone, w["signIn.provider"](provider)));
          if (methods.mode === "for_linked") {
            list.append(line("cp-help", w["sso.forLinked"](provider)));
          }
        }
        nodes.push(list);
      }
    }
    const offered: ("passkeys" | "oidc")[] = [];
    if (has("passkeys")) {
      offered.push("passkeys");
    }
    if (has("single-sign-on")) {
      offered.push("oidc");
    }
    if (methods.register) {
      const a = h("a", {}, w["signIn.register"]);
      a.href = options.registerPath ?? "/register";
      nodes.push(line("cp-meta", a));
    }
    const hint = options.recoveryHint ?? w["signIn.recoveryHint"];
    if (hint !== false) {
      const foot = line("cp-meta", hint);
      foot.dataset["part"] = "hint";
      nodes.push(foot);
    }
    if (ssoOnly && recoverable) {
      nodes.push(recoverPart());
    }
    into.replaceChildren(...nodes);
    conditionalOn = form !== undefined && methods.passkey && methods.conditional;
    if (conditionalOn && form !== undefined) {
      form.username.setAttribute("autocomplete", "username webauthn");
      startConditional();
    }
    return true;
  };

  /** The notice the screen opens with, once: a single sign-on outcome
   *  first. */
  const opening = (): Said | undefined => {
    if (opened) {
      return undefined;
    }
    const said = returned(back);
    if (said !== undefined || arrived === undefined) {
      return said;
    }
    return {
      tone: arrived === "password-set" ? "success" : "neutral",
      text: w[`arrived.${arrived}`],
    };
  };

  const returned = (r: OIDCReturn): Said | undefined => {
    switch (r.kind) {
      case "none":
      case "linked":
      case "stepped_up":
        return undefined;
      case "confirmed":
        return linking ? { tone: "success", text: w["link.confirmedAgain"](provider) } : undefined;
      case "not_linked":
        return linking
          ? undefined
          : { tone: "warning", text: w["oidc.not_linked"](provider, place) };
      case "error":
        switch (r.code) {
          case "auth_rate_limited":
            return { tone: "warning", text: w["auth_rate_limited.later"] };
          case "auth_busy":
            return { tone: "danger", text: w.auth_busy };
          case "auth_unavailable":
            return { tone: "danger", text: w.auth_unavailable };
          case "auth_oidc_unavailable":
            return { tone: "danger", text: w.auth_oidc_unavailable };
          case "auth_second_factor_required":
            return { tone: "warning", text: w["oidc.noSecondFactor"](provider) };
          case "auth_not_found":
            return { tone: "warning", text: w["link.expired"](provider) };
          case "auth_forbidden":
            return { tone: "danger", text: w["auth_forbidden.not_admitted"] };
          case "auth_token_invalid":
            return { tone: "danger", text: w["auth_token_invalid.invite"] };
          case "auth_identity_taken":
            return { tone: "warning", text: w["oidc.identityTaken"](provider) };
          case "auth_invalid_credentials":
            return linking
              ? { tone: "danger", text: w["link.otherAccount"](provider) }
              : { tone: "danger", text: w.auth_oidc_failed };
          default:
            return { tone: "danger", text: w.auth_oidc_failed };
        }
    }
  };

  /** Shows a refusal that names no field. */
  const refused = (r: Refusal): void => {
    const code = codeOf(r);
    if (code === "auth_https_required") {
      https();
      return;
    }
    const seconds = code === "auth_rate_limited" ? retryAfter(r) : undefined;
    if (seconds !== undefined && seconds > 0) {
      hold = holdFor(
        seconds,
        notices,
        holdable,
        { text: w.auth_rate_limited, again: w["signIn.again"] },
        until,
      );
    } else if (code === "auth_origin_refused") {
      notices.show("danger", w.auth_origin_refused);
    } else {
      const said = generic(r, w);
      notices.show(said.tone, said.text);
    }
  };

  /** "Recover with <provider>": the provider signs the person in again,
   *  and its return waits on the pending link for the owner's temporary
   *  password. */
  const recoverPart = (): HTMLElement => {
    const root = h("div", { class: "cp-stack" });
    root.dataset["part"] = "recover";
    const go = actionButton(w["signIn.recover"](provider), { icon: "log-in" });
    holdable.push(go);
    const confirm = enhanceConfirm(go, { busy: w["signIn.recoverBusy"], done: false, ...life });
    go.addEventListener(
      "click",
      () => {
        if (!held()) {
          notices.clear();
          void recover(confirm);
        }
      },
      life,
    );
    root.append(line("cp-help", w["signIn.recoverLine"](provider)), go);
    return root;
  };

  const recover = async (confirm: Confirm): Promise<void> => {
    const got = await cycle(
      confirm,
      () =>
        attempt(
          "auth.oidc_recover",
          async () =>
            (await client.oidcStartRecover?.()) ?? {
              ok: false as const,
              status: 0,
              error: "no call",
            },
        ),
      (a) => a?.ok === true && !isTaken() && !signal.aborted,
      (a) => {
        if (a?.ok === true) {
          toProvider(a.data.url);
        }
      },
    );
    if (got === undefined || got.answer?.ok === true || isTaken() || signal.aborted) {
      return;
    }
    const a = got.answer;
    if (a === null) {
      notices.show("danger", w["generic.server"]);
    } else if (codeOf(a) === "auth_oidc_unavailable") {
      notices.show("danger", oidcOffWords(a, w));
    } else {
      refused(a);
    }
  };

  const readPending = async (): Promise<Result<PendingLinkView>> =>
    (await client.oidcPending?.()) ?? { ok: false, status: 0, error: "no call" };

  const readAccount = async (): Promise<Result<MeView>> =>
    (await client.me?.()) ?? { ok: false, status: 0, error: "no call" };

  /** "Link this identity": the account this browser is signed in to, else
   *  the existing account to sign in to, or under `sso: "only"` an admin's
   *  temporary password, then "Create a new account" when the answer
   *  offers it. */
  const drawLink = (
    s: StateResponse,
    pending: PendingLinkView,
    account: MeView | undefined,
    passkeys: boolean,
    conditional: boolean,
    temporary: Temporary,
    hidden: boolean,
  ): void => {
    const mode = s.sso ?? "alongside";
    const existing = h("section", { class: "cp-stack" });
    const existingTitle = heading(2, w["link.existing"]);
    existing.setAttribute("aria-labelledby", existingTitle.id);
    const methods = h("div", { class: "cp-stack" });
    const fresh = pending.fresh || client.oidcStartConfirm === undefined;
    let local: boolean;
    let help = mode === "only" ? w["link.adminLine"] : w["link.existingLine"](provider);
    if (account !== undefined) {
      holdable = [];
      conditionalOn = false;
      ssoLinkNode = undefined;
      local = true;
      help = w["link.signedIn"](account.user.username);
      methods.append(
        fresh
          ? directLink(linkContext(pending.attempt), account.user.username)
          : confirmFirst(linkContext(pending.attempt)),
      );
    } else if (mode === "only") {
      holdable = [];
      conditionalOn = false;
      ssoLinkNode = undefined;
      local = sendable(client, "admin-link");
      if (local) {
        methods.append(
          fresh
            ? adminLinkForm(linkContext(pending.attempt))
            : confirmFirst(linkContext(pending.attempt)),
        );
      }
    } else if (linkReturn === undefined) {
      // A sign-in here links through the link flow, which needs the page
      // it returns to.
      holdable = [];
      conditionalOn = false;
      ssoLinkNode = undefined;
      local = false;
    } else {
      local = draw(
        {
          password: (s.password_login && has("password")) || temporary === "only",
          passkey: s.passkeys && has("passkeys") && passkeys,
          sso: false,
          conditional,
          temporary,
          mode: "alongside",
          register: false,
        },
        methods,
      );
    }
    const nodes: Node[] = [
      line("", w["link.as"](provider, pending.username_hint ?? pending.email)),
    ];
    if (local) {
      existing.append(existingTitle, line("cp-help", help), methods);
      nodes.push(existing);
    }
    if (pending.can_create && client.oidcCreatePending !== undefined) {
      nodes.push(createSection(linkContext(pending.attempt), pending));
    }
    if (nodes.length === 1) {
      nodes.push(line("", w[hidden ? "passkey.untrusted" : "signIn.off"]));
    }
    body.replaceChildren(...nodes);
  };

  const linkContext = (shown: string): LinkContext => ({
    client,
    words: w,
    provider,
    shown,
    notices,
    attempt,
    holdable,
    done: (result) => {
      linking = false;
      finish(result);
    },
    reload: (said) => {
      linking = false;
      // The ended attempt's forms go before the read, which may fail.
      part.lend().replaceChildren();
      void load(said);
    },
    redraw: (said) => {
      void load(said);
    },
    signedOut: (said) => {
      direct = false;
      void load(said);
    },
    refused,
    held,
    take,
    taken: taken.signal,
    https,
    navigate,
    ...life,
  });

  /** Starts the link flow for the account just signed in: the provider
   *  signs the person in again and links the identity there. Signed in
   *  either way: a refused start says why, with Continue into the app. */
  const startLink = async (result: SignedIn): Promise<void> => {
    linking = false;
    const answer = await attempt("auth.oidc_link", async () => {
      const started =
        linkReturn === undefined
          ? undefined
          : await client.oidcStartLink?.({ redirect: linkReturn });
      return started ?? { ok: false as const, status: 0, error: "no call" };
    });
    if (signal.aborted) {
      return;
    }
    if (answer?.ok === true) {
      navigate(answer.data.url);
      return;
    }
    if (answer !== null && codeOf(answer) === "auth_https_required") {
      https();
      return;
    }
    const said =
      answer === null
        ? { tone: "danger" as const, text: w["generic.server"] }
        : lapsed(answer, w, provider);
    const go = h("button", { class: "cp-button" }, w["link.continue"]);
    go.type = "button";
    go.addEventListener(
      "click",
      () => {
        leave(result);
      },
      { once: true },
    );
    part.lend().replaceChildren();
    notices.show(said.tone, said.text, go);
    go.focus();
  };

  const passwordForm = (temporary: Temporary, primary: boolean): PasswordForm => {
    const form = accountForm("cp-stack");
    const summary = notice("danger", "");
    summary.hidden = true;
    const username = field({
      label: w["signIn.username"],
      name: "username",
      autocomplete: "username",
      ...(typed === undefined ? {} : { value: typed }),
    });
    const password = passwordField(
      { label: w["signIn.password"], name: "password", autocomplete: "current-password" },
      w["password.show"],
    );
    enhanceReveal(password.reveal, password.input, life);
    const submit = actionButton(w["signIn.submit"], { primary, type: "submit" });
    form.append(summary, username.root, password.root);
    let isTemporary = temporary === "only";
    if (temporary !== "none") {
      temporaryParts(temporary, password.root, password.input, (on) => {
        isTemporary = on;
      });
    }
    form.append(submit);
    holdable.push(submit);
    const parts: PasswordForm = {
      form,
      summary,
      username: username.input,
      password: password.input,
      confirm: enhanceConfirm(submit, { busy: w["signIn.busy"], done: w["signIn.done"], ...life }),
      temporary: () => isTemporary,
    };
    for (const input of [parts.username, parts.password]) {
      input.addEventListener(
        "input",
        () => {
          if (input.value.trim() !== "") {
            clearError(input);
          }
        },
        life,
      );
    }
    form.addEventListener(
      "submit",
      () => {
        if (!held()) {
          void signIn(parts);
        }
      },
      life,
    );
    return parts;
  };

  /** The temporary password's label, help and switch, inside the password
   *  field's `root`. */
  const temporaryParts = (
    temporary: Exclude<Temporary, "none">,
    root: HTMLElement,
    input: HTMLInputElement,
    set: (on: boolean) => void,
  ): void => {
    const label = root.querySelector("label");
    const help = h("p", { class: "cp-help" });
    help.id = uid("temporary");
    const apply = (on: boolean): void => {
      if (label !== null) {
        label.textContent = on ? w["signIn.temporaryLabel"] : w["signIn.password"];
      }
      // A temporary password is spent once: no manager should keep it.
      input.setAttribute("autocomplete", on ? "one-time-code" : "current-password");
      help.textContent = on ? w["signIn.temporaryHelp"] : "";
      help.hidden = !on;
      // A description is read even from a hidden node.
      if (on) {
        input.setAttribute("aria-describedby", help.id);
      } else {
        input.removeAttribute("aria-describedby");
      }
      set(on);
    };
    root.append(help);
    apply(temporary === "only");
    if (temporary === "only") {
      return;
    }
    let on = false;
    const toggle = h("button", { class: "cp-button" }, w["signIn.temporary"]);
    toggle.type = "button";
    toggle.dataset["variant"] = "quiet";
    toggle.dataset["size"] = "sm";
    toggle.setAttribute("aria-pressed", "false");
    toggle.dataset["part"] = "temporary";
    toggle.addEventListener(
      "click",
      () => {
        on = !on;
        apply(on);
        toggle.textContent = on ? w["signIn.ownPassword"] : w["signIn.temporary"];
        toggle.setAttribute("aria-pressed", String(on));
        input.focus();
      },
      life,
    );
    // A cluster keeps the small button at its own width under the field.
    const row = h("div", { class: "cp-cluster" });
    row.append(toggle);
    root.append(row);
  };

  const signIn = async (f: PasswordForm): Promise<void> => {
    // One read: the autofill's abort listeners run host code that may
    // change the fields before the request is sent.
    const credentials = { username: f.username.value, password: f.password.value };
    const empty: FieldError[] = [];
    if (credentials.username.trim() === "") {
      empty.push({ field: f.username, message: w["signIn.usernameEmpty"] });
    }
    if (credentials.password === "") {
      empty.push({ field: f.password, message: w["signIn.passwordEmpty"] });
    }
    reportErrors(f.form, empty, { summary: f.summary, heading: w["form.summary"] });
    if (empty.length > 0) {
      return;
    }
    notices.clear();
    stopConditional();
    typed = credentials.username;
    const temporary = f.temporary();
    const gate = watched({ signal: until });
    const login = (): Promise<Result<PasswordAnswer> | null> =>
      attempt(
        "auth.sign_in",
        send(gate, temporary ? "temporary-sign-in" : "sign-in", client, credentials),
      );
    const got = await cycle(
      f.confirm,
      async () => {
        let answer = await login();
        if (answer?.ok === false && codeOf(answer) === "auth_busy") {
          await sleep(1000, until);
          if (!until.aborted) {
            answer = await login();
          }
        }
        if (answer?.ok === true && "signed_in" in stepOf(answer.data)) {
          taken.abort();
          if (!temporary) {
            await access.storePasswordCredential(credentials.username, credentials.password);
          }
        }
        return answer;
      },
      (answer) => answer?.ok === true && "signed_in" in stepOf(answer.data),
    );
    if (got === undefined || signal.aborted) {
      return;
    }
    const answer = got.answer;
    const signedInNow = answer?.ok === true && "signed_in" in stepOf(answer.data);
    // Once another way signed in, a pending answer made only a ticket.
    if (!signedInNow && taken.signal.aborted) {
      return;
    }
    if (gate.why() !== undefined) {
      https();
      return;
    } else if (answer === null) {
      notices.show("danger", w["generic.server"]);
    } else if (answer.ok) {
      continueSignIn(
        {
          client,
          access,
          words: w,
          run,
          body: part.lend(),
          notices,
          webauthn,
          username: credentials.username,
          passwordLength,
          https,
          has,
          finish,
          take,
          restart: (said) => {
            void load(said);
          },
          // After `lend`, whose loan it ends.
          loan: part.life(),
          handed: taken.signal,
          ...life,
        },
        stepOf(answer.data),
      );
      return;
    } else {
      passwordRefused(answer, f);
    }
    startConditional();
  };

  const passwordRefused = (r: Refusal, f: PasswordForm): void => {
    const reason = reasonOf(r);
    switch (codeOf(r)) {
      case "auth_invalid_credentials":
        notices.show("danger", w.auth_invalid_credentials);
        f.password.focus();
        f.password.select();
        return;
      case "auth_username_invalid":
        reportErrors(f.form, [{ field: f.username, message: usernameWords(r, w) }], {
          summary: f.summary,
          heading: w["form.summary"],
        });
        return;
      case "auth_password_login_disabled":
        void load({ tone: "neutral", text: w["signIn.passwordOff"] });
        return;
      case "auth_second_factor_required":
        if (reason === "enrol_needs_known_device") {
          notices.show("danger", w["auth_second_factor_required.enrol_needs_known_device"]);
        } else {
          // access 1.0.0-dev.30 sends it reasonless only when the rule applied mid-sign-in.
          notices.show("warning", w["signIn.secondFactorApplied"]);
        }
        return;
      case "auth_https_required":
        https();
        return;
      case "auth_forbidden":
        if (reason === "no_usable_method") {
          notices.show("danger", w["signIn.noUsableMethod"]);
          return;
        }
        refused(r);
        return;
      case "auth_sso_only":
        notices.show("danger", w.auth_sso_only);
        ssoLinkNode?.focus();
        return;
      default:
        refused(r);
    }
  };

  const stopConditional = (): void => {
    waiting?.abort();
    waiting = undefined;
  };
  signal.addEventListener("abort", stopConditional, { once: true });
  // A sign-in taken ends the autofill's request, so a miss of it after
  // that neither shows nor asks again; a pick it already made still counts.
  taken.signal.addEventListener("abort", stopConditional, { once: true });

  /** The autofill request, which offers the person's passkeys in the
   *  username field's suggestions. */
  const startConditional = (): void => {
    if (!conditionalOn || waiting !== undefined || signal.aborted) {
      return;
    }
    const mine = new AbortController();
    waiting = mine;
    void attempt("auth.sign_in_passkey", () =>
      access
        .signInWithPasskey(client, { mediation: "conditional", signal: mine.signal })
        .then(noteRefusal),
    ).then((outcome) => {
      if (signal.aborted) {
        return;
      }
      if (mine.signal.aborted) {
        // A pick made before the request ended still signed in on the server.
        if (outcome?.kind === "signed-in") {
          finish(outcome.result);
        }
        return;
      }
      waiting = undefined;
      if (outcome === null) {
        // A write that threw fails again at once, as "failed" does.
        notices.show("danger", w["generic.server"]);
      } else if (outcome.kind === "signed-in") {
        finish(outcome.result);
      } else if (outcome.kind !== "cancelled" && outcome.kind !== "timeout") {
        passkeyRefused(outcome);
        // "failed" answers at once, before any prompt (a refused begin, no
        // network, a relying party id that does not fit the host), so
        // restarting on it would loop; the passkey button asks again.
        if (outcome.kind !== "failed") {
          startConditional();
        }
      }
    });
  };

  const passkeyButton = (primary: boolean): HTMLButtonElement => {
    const button = actionButton(w["signIn.passkey"], { icon: "key-round", primary });
    holdable.push(button);
    const confirm = enhanceConfirm(button, {
      busy: w["signIn.passkeyBusy"],
      done: w["signIn.done"],
      ...life,
    });
    button.addEventListener(
      "click",
      () => {
        if (held()) {
          return;
        }
        notices.clear();
        // The browser runs one passkey request at a time.
        stopConditional();
        if (!passkeysWork("get")) {
          notices.show("danger", w["passkey.refused"]);
          return;
        }
        const drawn = part.life();
        void cycle(
          confirm,
          () =>
            attempt("auth.sign_in_passkey", () =>
              access.signInWithPasskey(client).then(noteRefusal),
            ),
          (outcome) => outcome?.kind === "signed-in",
          take,
        ).then((got) => {
          if (got === undefined || signal.aborted) {
            return;
          }
          const outcome = got.answer;
          // A sign-in is taken whatever is drawn; a miss is said only over
          // the form that asked, and only while no other way signed in.
          if (outcome?.kind !== "signed-in" && (drawn.aborted || taken.signal.aborted)) {
            return;
          }
          if (outcome === null) {
            notices.show("danger", w["generic.server"]);
          } else if (outcome.kind === "signed-in") {
            finish(outcome.result);
            return;
          } else {
            passkeyRefused(outcome);
          }
          startConditional();
        });
      },
      life,
    );
    return button;
  };

  const passkeyRefused = (outcome: PasskeyMiss): void => {
    const said = passkeyMiss(outcome, w);
    if (said === undefined) {
      return;
    }
    if ("ok" in said) {
      refused(said);
    } else {
      notices.show(said.tone, said.text);
    }
  };

  whenRefused(() => {
    stopConditional();
    const shown = part.drawn();
    if (shown !== undefined && !isTaken()) {
      said = { tone: "danger", text: w["passkey.refused"] };
      part.show(shown);
    }
  }, until);

  /** "Continue with <provider>": the start answers the provider's
   *  address, and the page goes there. */
  const ssoLink = (primary: boolean, text: string): HTMLButtonElement => {
    const go = actionButton(text, { icon: "log-in", primary });
    holdable.push(go);
    const confirm = enhanceConfirm(go, { busy: w["signIn.providerBusy"], done: false, ...life });
    go.addEventListener(
      "click",
      () => {
        if (!held()) {
          notices.clear();
          void startSSO(confirm);
        }
      },
      life,
    );
    ssoLinkNode = go;
    return go;
  };

  const startSSO = async (confirm: Confirm): Promise<void> => {
    const got = await cycle(
      confirm,
      () =>
        attempt("auth.sign_in_oidc", () =>
          // The start's redirect reaches the server and its logs; a
          // fragment, which can hold a link's token, stays in the browser.
          access.startOIDC(client, "signin", next.replace(/#.*/su, "")),
        ),
      (a) => a?.ok === true && !isTaken() && !signal.aborted,
      (a) => {
        if (a?.ok === true) {
          toProvider(a.data.url);
        }
      },
    );
    if (got === undefined || got.answer?.ok === true || isTaken() || signal.aborted) {
      return;
    }
    const a = got.answer;
    if (a === null) {
      notices.show("danger", w["generic.server"]);
    } else if (codeOf(a) === "auth_oidc_unavailable") {
      notices.show("danger", oidcOffWords(a, w));
    } else if (codeOf(a) === "auth_bad_request" && reasonOf(a) === "redirect_too_long") {
      notices.show("danger", w["auth_bad_request.redirect_too_long"]);
    } else {
      refused(a);
    }
  };

  void load();
}

const ARRIVALS: readonly SignInArrival[] = [
  "session-ended",
  "setup-complete",
  "password-set",
  "signed-out",
];

function arrivalOf(value: string | null): SignInArrival | undefined {
  return ARRIVALS.find((a) => a === value);
}
