/**
 * sign-in.ts — the sign-in screen: password, passkey and single sign-on, in
 * the gate page's panel, with each answer's words as
 * docs/guide/screens.md "Sign-in" lists them, the states the single
 * sign-on mode gives it, and the steps after a password that needs more
 * (`pending.ts`).
 * @module
 */

import {
  authCode,
  authReason,
  pendingLink,
  readOIDCReturn,
  signInWithPasskey,
  startOIDC,
  storePasswordCredential,
  type AuthErr,
  type AuthResult,
  type MeResponse,
  type PendingLinkResponse,
  type StateResponse,
} from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h, setAttr } from "../../core/tree/tree.js";
import {
  failedReturn,
  generic,
  needsSecure,
  passkeyMiss,
  type PasskeyMiss,
  type Said,
} from "./answer.js";
import { actionButton, accountId, addressField, heading, line, passwordField } from "./dom.js";
import {
  emptyError,
  everyVisit,
  gateForm,
  gateScreen,
  providerButton,
  type GateForm,
  type GateOptions,
  type GateScreen,
} from "./gate.js";
import {
  adminLinkForm,
  confirmFirst,
  createSection,
  directLink,
  lapsed,
  signedOutBy,
  type LinkContext,
} from "./link.js";
import type { Got } from "./part.js";
import { noteRefusal, passkeysNeedName, passkeysWork, whenRefused } from "./passkey-page.js";
import { continueSignIn, type SignedIn } from "./pending.js";
import { returnPath } from "./resume.js";
import { cleanAddress, cycle, nextPath, read, sleep, writer } from "./screen.js";

/** The notice a sign-in opens with, after the step that sent the person
 *  here. */
export type SignInArrival =
  "session-ended" | "old-cookie" | "setup-complete" | "password-set" | "signed-out";

export interface SignedInEvent {
  /** Where to go: the `next` path, else "/". */
  readonly next: string;
  /** One of the person's passkeys may have been copied: the page they land
   *  on says so, linked to the passkeys. A sign-in that goes on to the
   *  provider to link an identity drops it; the next sign-in says it again. */
  readonly cloneWarning: boolean;
}

export interface SignInOptions extends GateOptions {
  /** The app's name, for "Open Release tracker over HTTPS". */
  readonly app?: string;
  /** The line in the panel's foot that says how to get back in. False
   *  leaves it out. Default "Lost access? Ask the app's owner for a
   *  temporary password." */
  readonly recoveryHint?: string | Node | false;
  /** Where a signed-in person links a single sign-on identity, named in the
   *  words for one that no account uses. Default "Security". */
  readonly place?: string;
  /** Default: the `arrived` query value, as setup's default sends it. */
  readonly arrived?: SignInArrival;
  /** The name to fill in. */
  readonly username?: string;
  /** Where to go once signed in, when it is a path on this origin, else "/".
   *  Default: the `next` query value. */
  readonly next?: string;
  /** The state the host already read. Default: `client.state()`. */
  readonly state?: StateResponse;
  /** Runs once the person is signed in, unless the sign-in goes on to the
   *  provider to link an identity. Default: navigate to `next`. */
  readonly onSignedIn?: (event: SignedInEvent) => void;
  /** Where linking a pending identity returns after its provider sign-in:
   *  the page that mounts Account and security, which says how the link
   *  ended. A path on this origin as `returnPath` takes it, else a
   *  `RangeError`. Without it a sign-in here links nothing, and the screen
   *  says to link the identity in `place` after it. */
  readonly linkReturn?: string;
  /** The registration screen's path, linked while `state()` reads a
   *  registration mode other than `"off"`. Default "/register". */
  readonly registerPath?: string;
}

/** How the password form takes a temporary password: a switch under the
 *  field, as its only use, or not at all. */
type Temporary = "switch" | "only" | "none";

/** What the screen reads while it links an identity. */
interface Linking {
  readonly pending: AuthResult<PendingLinkResponse>;
  /** The account this browser is signed in to, which the identity can
   *  link to directly. */
  readonly account: MeResponse | undefined;
  /** Its session has ended, since its cookie came from two places. */
  readonly wasCopied: boolean;
}

interface Methods {
  readonly password: boolean;
  readonly passkey: boolean;
  /** Passkeys are left out for the page's address. */
  readonly byAddress: boolean;
  readonly sso: boolean;
  readonly conditional: boolean;
  readonly temporary: Temporary;
  readonly mode: StateResponse["sso"];
  /** Only an owner signs in with a password. */
  readonly ownersOnly: boolean;
  /** Links the registration screen. */
  readonly register: boolean;
}

interface PasswordForm extends GateForm {
  readonly username: HTMLInputElement;
  readonly password: HTMLInputElement;
  readonly confirm: Confirm;
  /** The field holds a temporary password. */
  readonly temporary: () => boolean;
}

/** Fills `panel`, the gate page's `.cp-panel`, with the sign-in screen. */
export function mountSignIn(panel: HTMLElement, options: SignInOptions): void {
  const search = options.search ?? location.search;
  const next = nextPath(options.next ?? new URLSearchParams(search).get("next"));
  // A visit after the first has no arrival left to say and reads the state.
  const { arrived: _arrived, state: _state, ...later } = options;
  everyVisit(options.signal, (signal, again) => {
    signInScreen(
      panel,
      again ? { ...later, next, search: "", signal } : { ...options, next, search, signal },
    );
  });
}

function signInScreen(
  panel: HTMLElement,
  options: SignInOptions & { readonly next: string; readonly search: string },
): void {
  const { next, search } = options;
  const query = new URLSearchParams(search);
  const place = options.place ?? "Security";
  const arrived = options.arrived ?? ARRIVALS.find((a) => a === query.get("arrived"));
  const linkReturn = options.linkReturn === undefined ? undefined : returnPath(options.linkReturn);
  const back = readOIDCReturn(search);
  let opened = false;
  let typed = options.username;
  let ssoNode: HTMLButtonElement | undefined;
  let conditionalOn = false;
  let waiting: AbortController | undefined;
  let provider = "";
  let state: StateResponse | undefined;
  let webauthn = false;

  const screen: GateScreen<Linking> | undefined = gateScreen(panel, options, {
    app: options.app,
    title: (w) => w["signIn.title"],
    state: options.state,
    returned: back.kind !== "none",
    more: (): Promise<Got<Linking>> | undefined => (linking ? readLinking() : undefined),
    draw: (got, after) => {
      ({ state, webauthn } = got);
      provider = state.oidc_provider ?? w.provider;
      const pending = got.more?.pending;
      if (pending?.ok === false) {
        if (needsSecure(pending)) {
          x.https();
          return;
        }
        linking = false;
      }
      let said = after ?? opening();
      opened = true;
      // A failed sign-in may leave no identity: its own words stand then.
      if (pending?.ok === false && back.kind !== "error") {
        said = lapsed(pending, w, provider);
      }
      if (got.more?.wasCopied === true) {
        said = { tone: ARRIVED["old-cookie"], text: w["arrived.old-cookie"] };
      }
      const can = methodsOf(state, got.conditional);
      // Only this page keeps the passkey back, so signIn.off would be wrong.
      const hidden = state.passkey_login && has("passkeys") && webauthn && !can.passkey;
      let drawn = pending?.ok === true && drawLink(pending.data, got.more?.account, can);
      if (!drawn) {
        // Also for an identity this page has no way to link: signing in the
        // ordinary way is what is left, under the words for why.
        linking = false;
        if (pending?.ok === true) {
          said ??= hidden ? { tone: "danger", text: w["passkey.refused"] } : returned();
        }
        drawn = draw(can);
      }
      if (x.title !== undefined) {
        x.title.textContent = w[linking ? "link.title" : "signIn.title"];
      }
      if (!drawn) {
        const why =
          w[hidden ? "passkey.refused" : can.byAddress ? "passkey.byAddress" : "signIn.off"];
        if (hidden && said !== undefined && said.text !== why) {
          x.body.replaceChildren(...x.body.childNodes, line("", why));
        } else {
          said = { tone: hidden ? "danger" : "neutral", text: why };
        }
      }
      if (said !== undefined) {
        x.say(said);
      }
    },
  });
  if (screen === undefined) {
    return;
  }
  const x: GateScreen<Linking> = screen;
  const { client, w, has, notices, life, held } = x;
  if (back.kind !== "none" || query.has("arrived")) {
    cleanAddress();
  }
  /** The return left an identity to link, or came back from confirming
   *  one, and the host mounts the link; the pending read decides. */
  let linking: boolean =
    has("pending-link") &&
    (back.kind === "not_linked" ||
      back.kind === "confirmed" ||
      (back.kind === "error" && back.code === "auth_invalid_credentials"));
  /** The link reads the browser's session and offers its account. */
  let direct = true;

  const readLinking = async (): Promise<Got<Linking>> => {
    const [pending, account] = await Promise.all([
      read(() => pendingLink(client)),
      direct ? read(() => client.me()) : undefined,
    ]);
    // Only a session access says is gone reads as signed out: a link from
    // the sign-in form would end this browser's session.
    return account?.ok === false && !signedOutBy(account)
      ? account
      : {
          ok: true,
          data: {
            pending,
            account: account?.ok === true ? account.data : undefined,
            wasCopied: account?.ok === false && authReason(account) === "old_cookie",
          },
        };
  };

  const enter = (result: SignedIn): void => {
    if (options.onSignedIn === undefined) {
      x.navigate(next);
    } else {
      options.onSignedIn({ next, cloneWarning: result.clone_warning === true });
    }
  };
  const finish = (result: SignedIn): void => {
    x.leave(() => {
      if (linking && linkReturn !== undefined) {
        void startLink(result, linkReturn);
      } else {
        enter(result);
      }
    });
  };

  const load = (said?: Said): Promise<boolean> => {
    stopConditional();
    return x.load(said);
  };

  /** What `s` and this page offer. */
  const methodsOf = (s: StateResponse, conditional: boolean): Methods => {
    // Where a page takes no password, a temporary one's one replacement is a
    // passkey.
    const temporary = !has("temporary-password")
      ? "none"
      : has("password")
        ? "switch"
        : s.passkeys && has("passkeys") && webauthn && passkeysWork("create")
          ? "only"
          : "none";
    return {
      password: has("password") || temporary === "only",
      passkey: s.passkey_login && has("passkeys") && webauthn && passkeysWork("get"),
      byAddress: passkeysNeedName({ state: s, has, webauthn }),
      sso: s.oidc_provider !== undefined && has("single-sign-on"),
      conditional,
      temporary,
      mode: s.sso,
      ownersOnly: s.owner_passwords_only,
      register: s.registration !== "off",
    };
  };

  /** Draws the methods that are on into `into`; false when none is. */
  const draw = (methods: Methods, into: HTMLElement = x.body): boolean => {
    x.holdable = [];
    conditionalOn = false;
    ssoNode = undefined;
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
    // One box for every way in: in the form when it comes first, else on top.
    const trust = x.trust();
    // Under a rule for the owners' passwords the form stands behind the ways that
    // everybody else has. Without one it is there for the owners.
    const isAside = methods.ownersOnly && !ssoOnly && others > 0;
    const leads = methods.password && !ssoOnly && !isAside;
    const form = methods.password ? passwordForm(methods, leads, leads ? trust : []) : undefined;
    if (!leads) {
      nodes.push(...trust);
    }
    if (ssoOnly) {
      nodes.push(ssoButton(true, w["sso.only"](provider)));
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
        nodes.push(details);
      }
    } else {
      if (form !== undefined && !isAside) {
        if (methods.mode === "only" || methods.ownersOnly) {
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
          list.append(passkeyButton(alone || isAside));
        }
        if (methods.sso) {
          const leading = alone || (isAside && !methods.passkey);
          list.append(ssoButton(leading, w["signIn.provider"](provider)));
          if (methods.mode === "for_linked") {
            list.append(line("cp-help", w["sso.forLinked"](provider)));
          }
        }
        nodes.push(list);
      }
      if (form !== undefined && isAside) {
        const local = h("div", { class: "cp-stack" });
        const who = methods.temporary === "none" ? "sso.ownerLine" : "signIn.ownersLine";
        local.append(line("cp-help", w[who]), form.form);
        const details = h("details");
        details.append(h("summary", {}, w["signIn.withPassword"]), local);
        nodes.push(details);
      }
    }
    if (methods.register) {
      const a = h("a", {}, w["signIn.register"]);
      a.href = options.registerPath ?? "/register";
      nodes.push(line("cp-meta", a));
    }
    if (methods.byAddress) {
      const why = line("cp-meta", w["passkey.byAddress"]);
      why.dataset["part"] = "passkeys";
      nodes.push(why);
    }
    const hint = options.recoveryHint ?? w["signIn.recoveryHint"];
    if (hint !== false) {
      const foot = line("cp-meta", hint);
      foot.dataset["part"] = "hint";
      nodes.push(foot);
    }
    if (ssoOnly && has("pending-link")) {
      nodes.push(recoverPart());
    }
    into.replaceChildren(...nodes);
    if (form !== undefined && methods.passkey && methods.conditional) {
      conditionalOn = true;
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
    const said = returned();
    return said !== undefined || arrived === undefined
      ? said
      : {
          tone: ARRIVED[arrived],
          text: w[`arrived.${arrived}`],
        };
  };

  const returned = (): Said | undefined => {
    switch (back.kind) {
      case "none":
      case "link":
      case "stepped_up":
        return undefined;
      case "confirmed":
        return linking ? { tone: "success", text: w["link.confirmedAgain"](provider) } : undefined;
      case "not_linked":
        return linking
          ? undefined
          : { tone: "warning", text: w["oidc.not_linked"](provider, place) };
      case "error":
        switch (back.code) {
          case "auth_busy":
          case "accounts_unavailable":
            return { tone: "danger", text: w[back.code] };
          case "not_found":
            return { tone: "warning", text: w["link.expired"](provider) };
          case "auth_token_invalid":
            return { tone: "danger", text: w["invite.gone"] };
          case "auth_identity_taken":
            return { tone: "warning", text: w["oidc.identityTaken"](provider) };
          case "auth_invalid_credentials":
            return {
              tone: "danger",
              text: linking ? w["link.otherAccount"](provider) : w.auth_oidc_failed,
            };
          default:
            return failedReturn(back.code, w, provider);
        }
    }
  };

  /** "Recover with <provider>": the provider signs the person in again,
   *  and its return waits on the pending link for the owner's temporary
   *  password. */
  const recoverPart = (): HTMLElement => {
    const root = h("div", { class: "cp-stack" });
    root.dataset["part"] = "recover";
    root.append(
      line("cp-help", w["signIn.recoverLine"](provider)),
      providerButton(x, {
        text: w["signIn.recover"](provider),
        busy: w["signIn.recoverBusy"],
        primary: false,
        icon: "log-in",
        name: "auth.oidc_recover",
        start: () => client.oidcStartRecover(),
      }),
    );
    return root;
  };

  /** "Link this identity": the account this browser is signed in to, else
   *  the existing account to sign in to, or under `sso: "only"` an admin's
   *  temporary password, then "Create a new account" when the answer
   *  offers it. False when it offers none. */
  const drawLink = (
    pending: PendingLinkResponse,
    account: MeResponse | undefined,
    can: Methods,
  ): boolean => {
    const c = linkContext(pending.attempt);
    const existing = h("section", { class: "cp-stack" });
    const existingTitle = heading(2, w["link.existing"]);
    existing.setAttribute("aria-labelledby", existingTitle.id);
    const methods = h("div", { class: "cp-stack" });
    x.holdable = [];
    conditionalOn = false;
    ssoNode = undefined;
    let local = true;
    let help = w["link.existingLine"](provider);
    if (account !== undefined) {
      help = w["link.signedIn"](account.user.username);
      methods.append(pending.fresh ? directLink(c, account.user.username) : confirmFirst(c));
    } else if (can.mode === "only") {
      help = w["link.adminLine"];
      methods.append(pending.fresh ? adminLinkForm(c) : confirmFirst(c));
    } else {
      // A sign-in here links through the link flow, which needs the page
      // it returns to.
      if (linkReturn === undefined) {
        help = w["link.later"](place);
      }
      local = draw({ ...can, sso: false, mode: "alongside", register: false }, methods);
    }
    const nodes: Node[] = [line("", w["link.as"](provider, pending.username_hint))];
    if (local) {
      existing.append(existingTitle, line("cp-help", help), methods);
      nodes.push(existing);
    }
    if (pending.can_create) {
      nodes.push(createSection(c, pending));
    }
    x.body.replaceChildren(...nodes);
    return nodes.length > 1;
  };

  const linkContext = (attempt: string): LinkContext => ({
    x,
    provider,
    attempt,
    done: (result) => {
      linking = false;
      finish(result);
    },
    reload: (said) => {
      linking = false;
      // The ended attempt's forms go before the read, which may fail.
      x.part.lend().replaceChildren();
      void load(said);
    },
    redraw: (said) => {
      void load(said);
    },
    signedOut: (said) => {
      direct = false;
      void load(said);
    },
    renew: (said) => {
      direct = false;
      // The ordinary screen holds the owner's own sign-in, which this view
      // leaves out under single sign-on only.
      if (state?.sso === "only") {
        linking = false;
        void load({ ...said, text: `${said.text} ${w["link.later"](place)}` });
      } else {
        void load(said);
      }
    },
  });

  /** Starts the link flow for the account just signed in: the provider
   *  signs the person in again and links the identity there. Signed in
   *  either way: a refused start says why, with Continue into the app. */
  const startLink = async (result: SignedIn, redirect: string): Promise<void> => {
    linking = false;
    const answer = await writer(x.run, life.signal)("auth.oidc_link", () =>
      startOIDC(client, "link", redirect),
    );
    if (life.signal.aborted) {
      return;
    }
    if (answer?.ok === true) {
      x.navigate(answer.data.url);
      return;
    }
    if (answer !== null && needsSecure(answer)) {
      x.https();
      return;
    }
    const go = h("button", { class: "cp-button" }, w["link.continue"]);
    go.type = "button";
    go.addEventListener(
      "click",
      () => {
        enter(result);
      },
      { once: true },
    );
    x.part.lend().replaceChildren();
    x.say(
      answer === null ? { tone: "danger", text: w["generic.server"] } : lapsed(answer, w, provider),
      go,
    );
    go.focus();
  };

  const passwordForm = (
    { temporary, ownersOnly }: Pick<Methods, "temporary" | "ownersOnly">,
    primary: boolean,
    trust: readonly HTMLElement[],
  ): PasswordForm => {
    const username = addressField(w, typed === undefined ? {} : { value: typed });
    const password = passwordField(
      { label: w["signIn.password"], name: "password", autocomplete: "current-password" },
      w["password.show"],
    );
    enhanceReveal(password.reveal, password.input, life);
    const submit = actionButton(w["signIn.submit"], { primary, type: "submit" });
    x.holdable.push(submit);
    let isTemporary = temporary === "only";
    const toPasskey = isTemporary || ownersOnly;
    const parts: PasswordForm = {
      ...gateForm(x, [username.input, password.input], () => signIn(parts)),
      username: username.input,
      password: password.input,
      confirm: enhanceConfirm(submit, { busy: w["signIn.busy"], done: w["signIn.done"], ...life }),
      temporary: () => isTemporary,
    };
    if (temporary !== "none") {
      temporaryParts(temporary, toPasskey, password.root, password.input, (on) => {
        isTemporary = on;
      });
    }
    parts.form.append(username.root, password.root, ...trust, submit);
    return parts;
  };

  /** The temporary password's label, help and switch, inside the password
   *  field's `root`; `toPasskey` when a passkey is what follows it. */
  const temporaryParts = (
    temporary: Exclude<Temporary, "none">,
    toPasskey: boolean,
    root: HTMLElement,
    input: HTMLInputElement,
    set: (on: boolean) => void,
  ): void => {
    const label = root.querySelector("label");
    const help = h("p", { class: "cp-help" });
    help.id = accountId("temporary");
    const apply = (on: boolean): void => {
      if (label !== null) {
        label.textContent = on ? w["signIn.temporaryLabel"] : w["signIn.password"];
      }
      // A temporary password is spent once: no manager should keep it.
      input.setAttribute("autocomplete", on ? "one-time-code" : "current-password");
      help.textContent = on
        ? w[toPasskey ? "signIn.temporaryPasskeyHelp" : "signIn.temporaryHelp"]
        : "";
      setAttr(help, "hidden", on ? null : "");
      // A description is read even from a hidden node.
      toggleId(input, "aria-describedby", help.id, on);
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
    const ready = f.report([
      ...emptyError(f.username, w["address.empty"]),
      ...(credentials.password === ""
        ? [{ field: f.password, message: w["signIn.passwordEmpty"] }]
        : []),
    ]);
    if (!ready) {
      return;
    }
    notices.clear();
    stopConditional();
    typed = credentials.username;
    const temporary = f.temporary();
    const login = () => x.attempt("auth.sign_in", () => client.loginPassword(credentials));
    const signsIn = (a: Awaited<ReturnType<typeof login>>): boolean =>
      a?.ok === true && "signed_in" in a.data;
    const got = await cycle(
      f.confirm,
      async () => {
        let answer = await login();
        if (answer?.ok === false && authCode(answer) === "auth_busy") {
          await sleep(1000, x.until);
          if (!x.until.aborted) {
            answer = await login();
          }
        }
        if (signsIn(answer)) {
          x.take();
          if (!temporary) {
            await storePasswordCredential(credentials.username, credentials.password);
          }
        }
        return answer;
      },
      signsIn,
    );
    // Once another way signed in, a pending answer made only a ticket.
    if (got === undefined || life.signal.aborted || (x.taken.aborted && !signsIn(got.answer))) {
      return;
    }
    const answer = got.answer;
    if (answer?.ok === true && state !== undefined) {
      continueSignIn(
        x,
        {
          webauthn,
          username: credentials.username,
          passwordLength: state.password_length,
          finish,
        },
        answer.data,
      );
      return;
    }
    if (answer?.ok === false) {
      passwordRefused(answer, f);
    } else {
      x.refused(null);
    }
    startConditional();
  };

  const passwordRefused = (r: AuthErr, f: PasswordForm): void => {
    switch (authCode(r)) {
      case "auth_invalid_credentials":
        notices.show("danger", w.auth_invalid_credentials);
        f.password.focus();
        f.password.select();
        return;
      case "auth_username_invalid":
        f.report([{ field: f.username, message: generic(r, w).text }]);
        return;
      case "auth_second_factor_required":
        // Reasonless only when the rule applied while the password was checked.
        if (authReason(r) === undefined) {
          notices.show("warning", w["signIn.secondFactorApplied"]);
          return;
        }
        break;
      case "auth_forbidden":
        if (authReason(r) === "no_usable_method") {
          notices.show("danger", w["signIn.noUsableMethod"]);
          return;
        }
        break;
      case "auth_sso_only":
        x.refused(r);
        ssoNode?.focus();
        return;
      default:
        break;
    }
    x.refused(r);
  };

  const stopConditional = (): void => {
    waiting?.abort();
    waiting = undefined;
  };
  // A sign-in taken ends the autofill's request, so a miss of it after
  // that neither shows nor asks again; a pick it already made still counts.
  x.until.addEventListener("abort", stopConditional, { once: true });

  /** The autofill request, which offers the person's passkeys in the name
   *  field's suggestions. */
  const startConditional = (): void => {
    if (!conditionalOn || waiting !== undefined || life.signal.aborted) {
      return;
    }
    const mine = new AbortController();
    waiting = mine;
    void x
      .attempt("auth.sign_in_passkey", () =>
        signInWithPasskey(client, { mediation: "conditional", signal: mine.signal }).then(
          noteRefusal,
        ),
      )
      .then((outcome) => {
        if (life.signal.aborted) {
          return;
        }
        if (outcome?.kind === "signed-in") {
          // Also a pick made before the request ended: it signed in on the server.
          finish(outcome.result);
          return;
        }
        if (mine.signal.aborted) {
          return;
        }
        waiting = undefined;
        if (outcome === null) {
          // A write that threw fails again at once, as "failed" does.
          x.refused(null);
        } else if (outcome.kind !== "cancelled" && outcome.kind !== "timeout") {
          // Nobody pressed anything, so what the browser alone cannot do stays
          // unsaid, and the notice in place stays: the passkey button says it.
          if (outcome.kind !== "failed" || typeof outcome.error !== "string") {
            passkeyRefused(outcome);
          }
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
    x.holdable.push(button);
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
        const drawn = x.part.life();
        void cycle(
          confirm,
          () =>
            x.attempt("auth.sign_in_passkey", () => signInWithPasskey(client).then(noteRefusal)),
          (outcome) => outcome?.kind === "signed-in",
          x.take,
        ).then((got) => {
          if (got === undefined || life.signal.aborted) {
            return;
          }
          const outcome = got.answer;
          if (outcome?.kind === "signed-in") {
            finish(outcome.result);
            return;
          }
          // A miss is said only over the form that asked, and only while no
          // other way signed in.
          if (drawn.aborted || x.taken.aborted) {
            return;
          }
          if (outcome === null) {
            x.refused(null);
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
    if (said !== undefined && "ok" in said) {
      x.refused(said);
    } else if (said !== undefined) {
      x.say(said);
    }
  };

  whenRefused(() => {
    stopConditional();
    x.redraw({ tone: "danger", text: w["passkey.refused"] });
  }, x.until);

  /** "Continue with <provider>": the start answers the provider's
   *  address, and the page goes there. */
  const ssoButton = (primary: boolean, text: string): HTMLButtonElement => {
    ssoNode = providerButton(x, {
      text,
      busy: w["signIn.providerBusy"],
      primary,
      icon: "log-in",
      name: "auth.sign_in_oidc",
      // The start's redirect reaches the server and its logs; a fragment,
      // which can hold a link's token, stays in the browser.
      start: () => startOIDC(client, "signin", next.replace(/#.*/su, "")),
    });
    return ssoNode;
  };

  void load();
}

/** The tone of each arrival's notice. */
const ARRIVED: Readonly<Record<SignInArrival, Said["tone"]>> = {
  "session-ended": "neutral",
  "old-cookie": "warning",
  "setup-complete": "neutral",
  "password-set": "success",
  "signed-out": "neutral",
};
const ARRIVALS = Object.keys(ARRIVED) as readonly SignInArrival[];
