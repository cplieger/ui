/**
 * sign-in.ts — the sign-in screen: password, passkey and single sign-on, in
 * the gate page's panel, with each answer's words as
 * docs/design-account.md "Sign-in" lists them, the states a plain request
 * and the single sign-on mode give it, and the steps after a password that
 * needs more (`pending.ts`).
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, reportErrors, type FieldError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { enhanceDisclosure } from "../../navigation/disclosure/disclosure.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import {
  codeOf,
  generic,
  genericAfter,
  passkeyMiss,
  passwordLengthOf,
  reasonOf,
  retryAfter,
  usernameWords,
  type Said,
} from "./answer.js";
import type {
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
import { glyph } from "../../foundations/icons/glyph.js";
import { headingOr } from "./focus.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import { screenPart } from "./part.js";
import {
  accountForm,
  actionButton,
  el,
  field,
  heading,
  line,
  notice,
  passwordField,
  uid,
} from "./dom.js";
import { adminLinkForm, createSection, lapsed, linkRefused, type LinkContext } from "./link.js";
import { continueSignIn, stepOf } from "./pending.js";
import { runDirect, type AccountAction } from "./run.js";
import {
  cleanAddress,
  cycle,
  holdFor,
  holdForHttps,
  httpsLink,
  needsHttps,
  partsOf,
  passwordNeedsHttps,
  passwordSendable,
  plainLines,
  nextPath,
  read,
  retryButton,
  sleep,
  slot,
  ssoOffered,
  transportOf,
  type Hold,
  type ScreenOptions,
  type Transport,
  readState,
  stateOf,
  ingest,
  type Policy,
} from "./screen.js";
import { send, sendable, type Gate, type Why } from "./send.js";
import { wordsOf } from "./words.js";

/** The notice a sign-in opens with, after the step that sent the person
 *  here. */
export type SignInArrival =
  "session-ended" | "setup-complete" | "password-set" | "transport-changed" | "signed-out";

export interface SignedInEvent {
  /** Where to go: the `next` path, else "/". */
  readonly next: string;
  /** One of the person's passkeys may have been copied: the page they land
   *  on says so, linked to the passkeys. */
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
   *  leaves it out. Default "Lost access? Ask an admin for a temporary
   *  password." */
  readonly recoveryHint?: string | Node | false;
  /** Where the person links a single sign-on identity, named in the words
   *  for one that no account uses. Default "Security". */
  readonly place?: string;
  /** Default: the `arrived` query value, as setup's default sends it. */
  readonly arrived?: SignInArrival;
  /** The username to fill in. */
  readonly username?: string;
  /** Where to go once signed in. Default: the `next` query value when it is
   *  a path on this origin, else "/". */
  readonly next?: string;
  /** False leaves out the `<h1>`, for a host that heads the screen itself. */
  readonly heading?: boolean;
  /** The state the host already read. Default: `client.state()`. */
  readonly state?: StateResponse;
  /** Runs once the person is signed in. Default: navigate to `next`. */
  readonly onSignedIn?: (event: SignedInEvent) => void;
}

/** How the password form takes a temporary password: a switch under the
 *  field, as its only use, a line saying it works only over HTTPS, or not
 *  at all. */
type Temporary = "switch" | "only" | "https" | "none";

/** What the screen draws from. */
interface Loaded {
  readonly state: StateResponse;
  readonly support: { readonly webauthn: boolean; readonly conditional: boolean };
  /** The pending link's read, while the screen links an identity. */
  readonly pending: Result<PendingLinkView> | undefined;
}

interface Methods {
  readonly password: boolean;
  readonly passkey: boolean;
  readonly sso: boolean;
  readonly conditional: boolean;
  readonly temporary: Temporary;
  readonly mode: NonNullable<StateResponse["sso"]>;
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
  const { client, access, signal } = options;
  if (signal?.aborted === true) {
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
  const next = options.next ?? nextPath(query.get("next"));
  const arrived = options.arrived ?? arrivalOf(query.get("arrived"));
  const life = signal === undefined ? {} : { signal };
  installAnnouncer(life);
  installTooltips(life);

  const back = access.readOIDCReturn(search);
  if (back.kind !== "none" || query.has("arrived")) {
    cleanAddress();
  }

  const stack = el("div", "cp-stack");
  const title = options.heading === false ? undefined : heading(1, w["signIn.title"]);
  if (title !== undefined) {
    title.tabIndex = -1;
    panel.setAttribute("aria-labelledby", title.id);
    stack.append(title);
  }
  const body = el("div", "cp-stack");
  const lead = headingOr(title, body);
  const notices = slot(el("div"), lead);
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
  const until = signal === undefined ? taken.signal : AbortSignal.any([signal, taken.signal]);
  let holdable: HTMLElement[] = [];
  let conditionalOn = false;
  let waiting: AbortController | undefined;
  let transport: Transport = { plain: false, withheld: [] };
  /** A plain screen that must not send a temporary password. */
  let precheck = false;
  let webauthn = false;
  /** A temporary password's replacement passkey can run on this page. */
  let creatable = false;
  let passwordLength = passwordLengthOf(undefined);
  /** The last `state()` answer, which the forms are drawn from. */
  let stated: StateResponse | undefined;
  const policy = (): Policy => ingest(stated);
  let opened = false;
  let typed = options.username;
  let ssoLinkNode: HTMLAnchorElement | undefined;
  /** The return left an identity to link, and the host mounts the link. */
  let linking =
    back.kind === "not_linked" &&
    has("pending-link") &&
    client.oidcPending !== undefined &&
    client.oidcLinkPending !== undefined;

  const finish = (result: SignedIn): void => {
    taken.abort();
    if (handed) {
      return;
    }
    handed = true;
    if (linking) {
      void link(result);
      return;
    }
    leave(result);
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
      const [state, support, pending] = await Promise.all([
        options.state === undefined || opened
          ? readState(client)
          : Promise.resolve(stateOf(options.state)),
        access.passkeySupport(),
        linking ? read(readPending) : Promise.resolve(undefined),
      ]);
      if (isTaken()) {
        return undefined;
      }
      return state.ok ? { ok: true, data: { state: state.data, support, pending } } : state;
    },
    // `said` stays for the draw Retry brings.
    refused: (r, again) => {
      notices.show("danger", genericAfter(said, r, w), retryButton(w["generic.retry"], again));
    },
    draw: ({ state, support, pending }) => {
      const after = said;
      said = undefined;
      drawState(state, support, pending, after);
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
    after: Said | undefined,
  ): void => {
    notices.clear();
    webauthn = support.webauthn;
    const usable = webauthn && passkeysWork("get");
    creatable = has("passkeys") && webauthn && passkeysWork("create");
    // Only this page hid the passkey, so signIn.off would be wrong.
    const hidden = s.passkeys && has("passkeys") && webauthn && !usable;
    stated = s;
    transport = transportOf(s);
    provider = s.oidc_provider ?? w.provider;
    passwordLength = passwordLengthOf(s);
    precheck = transport.plain && s.temporary_password_https_only === true;
    let said = after ?? opening();
    opened = true;
    if (pending?.ok === false) {
      linking = false;
      said = lapsed(pending, w, provider);
    }
    if (title !== undefined) {
      title.textContent = linking ? w["link.title"] : w["signIn.title"];
    }
    if (passwordNeedsHttps(s)) {
      holdable = [];
      body.replaceChildren(needsHttps(transport, app, w));
      if (said !== undefined) {
        notices.show(said.tone, said.text);
      }
      return;
    }
    const temporary = temporaryOf(s);
    if (pending?.ok === true && linking) {
      drawLink(s, pending.data, usable, support.conditional, temporary, hidden);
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
    has("temporary-password") && s.totp !== undefined && !s.password_login && !transport.plain;

  const temporaryOf = (s: StateResponse): Temporary => {
    // A server with temporary passwords always sends `totp`.
    if (!has("temporary-password") || s.totp === undefined) {
      return "none";
    }
    if (!s.password_login) {
      // Its only replacement is then a passkey.
      return transport.plain || !creatable ? "none" : "only";
    }
    return s.temporary_password_https_only === true ? "https" : "switch";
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
      const local = el("div", "cp-stack");
      local.append(line("cp-help", w["sso.ownerLine"]));
      if (form !== undefined) {
        local.append(form.form);
      }
      if (methods.passkey) {
        local.append(passkeyButton(false));
      }
      if (form !== undefined || methods.passkey) {
        const details = el("details");
        details.append(el("summary", undefined, w["sso.ownerSignIn"]), local);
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
          nodes.push(el("hr"));
        }
      }
      if (others > 0) {
        const list = el("div", "cp-stack");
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
    nodes.push(...plainLines(transport, offered, app, w));
    const hint = options.recoveryHint ?? w["signIn.recoveryHint"];
    if (hint !== false) {
      const foot = line("cp-meta", hint);
      foot.dataset["part"] = "hint";
      nodes.push(foot);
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
          default:
            return { tone: "danger", text: w.auth_oidc_failed };
        }
    }
  };

  /** Shows a refusal that names no field. */
  const refused = (r: Refusal): void => {
    const code = codeOf(r);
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

  const readPending = async (): Promise<Result<PendingLinkView>> =>
    (await client.oidcPending?.()) ?? { ok: false, status: 0, error: "no call" };

  /** "Link this identity": the existing account to sign in to, or under
   *  `sso: "only"` an admin's temporary password, then "Create a new
   *  account" when the answer offers it. */
  const drawLink = (
    s: StateResponse,
    pending: PendingLinkView,
    passkeys: boolean,
    conditional: boolean,
    temporary: Temporary,
    hidden: boolean,
  ): void => {
    const mode = s.sso ?? "alongside";
    const existing = el("section", "cp-stack");
    const existingTitle = heading(2, w["link.existing"]);
    existing.setAttribute("aria-labelledby", existingTitle.id);
    const methods = el("div", "cp-stack");
    let local: boolean;
    if (mode === "only") {
      holdable = [];
      conditionalOn = false;
      ssoLinkNode = undefined;
      local = sendable(client, "admin-link");
      if (local && passwordSendable(s, "temporary")) {
        methods.append(adminLinkForm(linkContext()));
      } else if (local) {
        methods.append(line("cp-help", w["signIn.temporaryHttps"](transport.httpsOrigin)));
      }
    } else {
      local = draw(
        {
          password: (s.password_login && has("password")) || temporary === "only",
          passkey: s.passkeys && has("passkeys") && passkeys,
          sso: false,
          conditional,
          temporary,
          mode: "alongside",
        },
        methods,
      );
    }
    const nodes: Node[] = [
      line("", w["link.as"](provider, pending.username_hint ?? pending.email)),
    ];
    if (local) {
      existing.append(
        existingTitle,
        line("cp-help", mode === "only" ? w["link.adminLine"] : w["link.existingLine"](provider)),
        methods,
      );
      nodes.push(existing);
    }
    if (pending.can_create === true && client.oidcCreatePending !== undefined) {
      nodes.push(createSection(linkContext(), pending));
    }
    if (nodes.length === 1) {
      nodes.push(line("", w[hidden ? "passkey.untrusted" : "signIn.off"]));
    }
    body.replaceChildren(...nodes);
  };

  const linkContext = (): LinkContext => ({
    client,
    words: w,
    provider,
    notices,
    attempt,
    holdable,
    done: (result) => {
      linking = false;
      finish(result);
    },
    reload: (said) => {
      linking = false;
      void load(said);
    },
    redraw: (said) => {
      void load(said);
    },
    refused,
    held,
    take,
    taken: taken.signal,
    policy,
    ...life,
  });

  /** Links the pending identity to the account just signed in. Signed in
   *  either way: a refusal says why, with Continue into the app. */
  const link = async (result: SignedIn): Promise<void> => {
    linking = false;
    const answer = await attempt("auth.link_pending", async () => {
      const linked = await client.oidcLinkPending?.();
      return linked ?? { ok: false as const, status: 0, error: "no call" };
    });
    if (signal?.aborted === true) {
      return;
    }
    if (answer?.ok === true) {
      leave(result);
      return;
    }
    const said =
      answer === null
        ? { tone: "danger" as const, text: w["generic.server"] }
        : linkRefused(answer, w, provider);
    const go = el("button", "cp-button", w["link.continue"]);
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
    // A JavaScript or cast adapter can lack the recogniser: Sign in is
    // held and says why, where each press would otherwise throw. Off
    // `holdable`, so a rate limit's end cannot release it.
    const unguarded =
      precheck &&
      typeof (access as Partial<SignInAccess<C>>).looksLikeTemporaryPassword !== "function";
    if (unguarded) {
      form.append(holdForHttps([submit], transport, app, w));
    } else {
      holdable.push(submit);
    }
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
        if (!unguarded && !held()) {
          void signIn(parts);
        }
      },
      life,
    );
    return parts;
  };

  /** The temporary password's label, help, switch or HTTPS line, inside
   *  the password field's `root`. */
  const temporaryParts = (
    temporary: Exclude<Temporary, "none">,
    root: HTMLElement,
    input: HTMLInputElement,
    set: (on: boolean) => void,
  ): void => {
    const label = root.querySelector("label");
    const help = el("p", "cp-help");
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
    if (temporary === "https") {
      help.textContent = w["signIn.temporaryHttps"](transport.httpsOrigin);
      help.dataset["part"] = "temporary-https";
      input.setAttribute("aria-describedby", help.id);
      return;
    }
    apply(temporary === "only");
    if (temporary === "only") {
      return;
    }
    let on = false;
    const toggle = el("button", "cp-button", w["signIn.temporary"]);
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
    const row = el("div", "cp-cluster");
    row.append(toggle);
    root.append(row);
  };

  const signIn = async (f: PasswordForm): Promise<void> => {
    // One read: the recogniser and the autofill's abort listeners run host
    // code that may change the fields before the request is sent.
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
    // Over plain HTTP a temporary password would cross in clear, and the
    // server cancelling it afterwards cannot stop a replay of it.
    if (precheck && access.looksLikeTemporaryPassword(credentials.password)) {
      notices.show("warning", w["signIn.looksTemporary"](transport.httpsOrigin));
      f.password.focus();
      return;
    }
    stopConditional();
    typed = credentials.username;
    const temporary = f.temporary();
    let kept: Exclude<Why, "ended"> | undefined;
    const gate: Gate = {
      policy: policy(),
      signal: until,
      recognise: (v) => access.looksLikeTemporaryPassword(v),
      withheld: (why) => {
        kept = why;
      },
    };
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
        if (answer?.ok === true && !("pending" in answer.data)) {
          taken.abort();
          if (!temporary) {
            await access.storePasswordCredential(credentials.username, credentials.password);
          }
        }
        return answer;
      },
      (answer) => answer?.ok === true && !("pending" in answer.data),
    );
    if (got === undefined || signal?.aborted === true) {
      return;
    }
    const answer = got.answer;
    const signedInNow = answer?.ok === true && !("pending" in answer.data);
    // Once another way signed in, a pending answer made only a ticket.
    if (!signedInNow && taken.signal.aborted) {
      return;
    }
    if (kept === "temporary") {
      notices.show("warning", w["signIn.looksTemporary"](transport.httpsOrigin));
      f.password.focus();
    } else if (kept !== undefined && stated !== undefined) {
      // The state read this page's requests as secure, but the page is
      // plain HTTP, where this state keeps a password home.
      holdable = [];
      body.replaceChildren(needsHttps(transportOf({ ...stated, secure: false }), app, w));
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
          policy,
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
        notices.show(
          "danger",
          reason === "enrol_needs_known_device"
            ? w["auth_second_factor_required.enrol_needs_known_device"]
            : w["signIn.noUsableMethod"],
        );
        return;
      case "auth_https_required": {
        if (reason === "temporary_password_exposed") {
          notices.show(
            "danger",
            w["auth_https_required.temporary_password_exposed"](transport.httpsOrigin),
          );
          return;
        }
        const words = document.createDocumentFragment();
        words.append(w["signIn.nextNeedsHttps"]);
        const link = httpsLink(transport, app, w);
        if (link !== undefined) {
          words.append(" ", link, ".");
        }
        notices.show("warning", words);
        return;
      }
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
  signal?.addEventListener("abort", stopConditional, { once: true });
  // A sign-in taken ends the autofill's request, so a miss of it after
  // that neither shows nor asks again; a pick it already made still counts.
  taken.signal.addEventListener("abort", stopConditional, { once: true });

  /** The autofill request, which offers the person's passkeys in the
   *  username field's suggestions. */
  const startConditional = (): void => {
    if (!conditionalOn || waiting !== undefined || signal?.aborted === true) {
      return;
    }
    const mine = new AbortController();
    waiting = mine;
    void attempt("auth.sign_in_passkey", () =>
      access
        .signInWithPasskey(client, { mediation: "conditional", signal: mine.signal })
        .then(noteRefusal),
    ).then((outcome) => {
      if (signal?.aborted === true) {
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
          if (got === undefined || signal?.aborted === true) {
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

  const ssoLink = (primary: boolean, text: string): HTMLAnchorElement => {
    const link = el("a", "cp-button");
    link.href = access.oidcSignInURL(client, next);
    if (primary) {
      link.dataset["variant"] = "primary";
    }
    link.append(glyph("log-in"), text);
    ssoLinkNode = link;
    return link;
  };

  void load();
}

const ARRIVALS: readonly SignInArrival[] = [
  "session-ended",
  "setup-complete",
  "password-set",
  "transport-changed",
  "signed-out",
];

function arrivalOf(value: string | null): SignInArrival | undefined {
  return ARRIVALS.find((a) => a === value);
}
