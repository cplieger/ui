/**
 * account.ts — the gallery's wiring for the account screens: each card's
 * screen runs on a fake client and access module that answer as the server
 * would, and a card that shows one state drives the screen into it.
 */

import type {
  AuthClient,
  AuthErr,
  KeyView,
  LogEntryView,
  LoginRequest,
  MeResponse,
  MethodsView,
  PasskeySignInOutcome,
  PasskeyView,
  Pending,
  PendingLinkResponse,
  Readiness,
  RegisterOutcome,
  RegistrationMode,
  RegistrationOutcome,
  Right,
  RightView,
  SecondFactorProof,
  SecurityLogView,
  BrowserView,
  SessionView,
  Settled,
  SetupPasswordRequest,
  SignedInResponse,
  SignInOutcome,
  SSOMode,
  StateResponse,
  TokenView,
  UserMethodsView,
  UserView,
} from "@cplieger/access";
import {
  defaultAccountWords,
  mountAccessSettings,
  mountInvite,
  mountRegister,
  mountSecurity,
  mountSecurityLog,
  mountSetup,
  mountSignIn,
  mountUsers,
  stepUp,
  trustedDevice,
  type AccountPart,
  type AccountWords,
  type InviteOptions,
  type LogKinds,
  type RegisterOptions,
  type SecurityOptions,
  type SetupOptions,
  type SignInOptions,
} from "@cplieger/ui/account";
import { clearError, showError } from "@cplieger/ui/form";
import { qrCode } from "@cplieger/ui/qr";
import { toast } from "@cplieger/ui/toast";

import { clientOf, ok, SIGNED_IN, wait } from "./access.js";

const HOUR = 3_600_000;
const later = (ms: number): string => new Date(Date.now() + ms).toISOString();
const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();

/** Every method on but single sign-on. */
const LOCAL: StateResponse = {
  setup_required: false,
  setup_token_required: false,
  restored: false,
  owner_passwords_only: false,
  passkeys: true,
  passkey_login: true,
  secure: true,
  https_required: [],
  password_length: { min: 15, max: 128 },
  sso: "alongside",
  totp: false,
  registration: "off",
};
const EVERY: StateResponse = { ...LOCAL, oidc_provider: "Authelia" };

/** What people and keys may do in the tracker, and all of it. */
const RIGHTS: readonly Right[] = [
  { name: "view", label: "View", allows: "See releases, checks and settings." },
  { name: "settings", label: "Change settings", allows: "Start checks and change settings." },
  {
    name: "commands",
    label: "Run commands",
    allows: "Have programs run on the server after a release.",
    warning: true,
  },
  { name: "users", label: "Manage users", allows: "Invite, change and remove people." },
  { name: "api_keys", label: "Make API keys", allows: "Create API keys." },
];
const may = (...names: string[]): RightView[] => names.map((name) => ({ name, counts: true }));
const ALL = may(...RIGHTS.map((r) => r.name));

/** A name as the demo server stores it: space runs collapsed and trimmed. */
function nickname(name: string): string {
  return name.replace(/\p{Zs}+/gu, " ").replace(/^ | $/g, "");
}

/** The demo server's name rules, a fixed stand-in for access's, which owns
 *  the real ones. A name with a control or format character (U+FEFF, any
 *  joiner) is refused, a username with a space too, and the sample name
 *  "invalid" always is, so a card can show the refusal's words. */
const DISALLOWED = /[\p{Cc}\p{Cf}]/u;
const DISALLOWED_USERNAME = /[\p{Cc}\p{Cf}\s]/u;
const REFUSED_SAMPLE = "invalid";

/** The demo server's refusal of a display name or label it cannot store;
 *  `field` is "label" or "display_name". */
function badName(name: string, field: string): Refused | undefined {
  return DISALLOWED.test(name) || name === REFUSED_SAMPLE
    ? refusal(400, "invalid_body", `${field}_disallowed_character`)
    : undefined;
}

/** The demo server's refusal of a new account's name. */
function badAddress(username: string): Refused | undefined {
  return (
    badUsername(username) ??
    (username.includes("@") ? undefined : refusal(400, "auth_username_invalid", "not_an_address"))
  );
}

/** The demo server's refusal of a name it cannot look up. */
function badUsername(username: string): Refused | undefined {
  return DISALLOWED_USERNAME.test(username) || username === REFUSED_SAMPLE
    ? refusal(400, "auth_username_invalid", "disallowed_character")
    : undefined;
}

/** The demo server's refusal of a mapped name over 128 characters. */
function tooLong(mapped: string, reason: string): Refused | undefined {
  return [...mapped].length > 128 ? refusal(400, "invalid_body", reason) : undefined;
}

/** A call that was refused, as the client answers one. */
type Refused = AuthErr & Settled<never>;

function refusal(status: number, code: string, reason?: string, retryAfter?: number): Refused {
  return {
    ok: false,
    status,
    error: code,
    code,
    body: { code, ...(reason === undefined ? {} : { reason }) },
    ...(reason === undefined ? {} : { reason }),
    ...(retryAfter === undefined
      ? {}
      : { headers: new Headers({ "Retry-After": String(retryAfter) }) }),
  } as Refused;
}

interface Script {
  /** The state, or a refusal; undefined never answers. */
  readonly state?: () => Settled<StateResponse> | undefined;
  readonly login?: (r: LoginRequest) => Settled<SignInOutcome>;
  readonly passkeys?: readonly PasskeySignInOutcome[];
  /** The code step's answer. Default: by the code typed. */
  readonly code?: (code: string) => Settled<SignInOutcome>;
  /** The recovery code step's answer. Default: set up a new authenticator. */
  readonly recovery?: () => Settled<SignInOutcome>;
  /** The identity a single sign-on return left unlinked. */
  readonly pending?: () => Settled<PendingLinkResponse>;
  /** The link flow's start, after a sign-in on the pending screen. */
  readonly startLink?: () => Settled<{ readonly url: string }>;
  /** The confirm's start, when the identity's proof is not fresh. */
  readonly confirm?: () => Settled<{ readonly url: string }>;
  readonly create?: (username: string) => Settled<SignedInResponse>;
  readonly admin?: (temporary: string) => Settled<SignedInResponse>;
  /** The account this browser is signed in to. Default: signed out. */
  readonly me?: () => Settled<MeResponse>;
  /** The link to the signed-in account. Default: linked. */
  readonly linkSignedIn?: () => Settled<MeResponse>;
}

/** A person's ways in: every one but an authenticator app, less or more by `m`. */
const holds = (m: Partial<MethodsView> = {}): MethodsView => ({
  password: true,
  passkey_count: 1,
  oidc_linked: true,
  oidc_available: true,
  passkeys_available: true,
  recovery_code: false,
  second_factor_held: false,
  step_up_with_code: false,
  step_up: ["password", "passkey", "oidc"],
  totp: { enrolled: false, usable: false, removable: false },
  locks: [],
  ...m,
});
const APP: MethodsView["totp"] = { enrolled: true, usable: true, removable: true };

/** `me()` of mika's session, signed in an hour ago with a passkey. */
const meOf = (methods: MethodsView, rest: Partial<MeResponse> = {}): MeResponse => ({
  user: { ...SIGNED_IN.user, owner: rest.owner === true, rights: ALL },
  methods,
  can_link_oidc: false,
  sso_only: false,
  owner: false,
  single_user: false,
  session: {
    id: "s1",
    method: "passkey",
    auth_time: ago(HOUR),
    idle_deadline: later(HOUR),
    trusted_device: false,
  },
  ...rest,
});

/** The account a signed-in browser holds on the link screen. */
const SAM: MeResponse = {
  ...meOf(holds({ passkey_count: 0, oidc_linked: false })),
  user: { ...SIGNED_IN.user, id: 3, username: "sam@home" },
};

const ALICE: PendingLinkResponse = {
  attempt: "a1",
  issuer: "https://id.example",
  username_hint: "mika@example.com",
  can_create: false,
  fresh: true,
};

/** A pending sign-in: a step after the first factor. */
const step = (
  next: Pending["next"],
  methods: Pending["methods"],
  recovered = false,
): Settled<{ readonly pending: Pending }> =>
  ok({ pending: { ticket: "t1", next, methods, ...(recovered ? { recovered } : {}) } });

/** The code step's answers, by the code typed. */
function byCode(code: string): Settled<SignInOutcome> {
  switch (code) {
    case "000000":
      return refusal(401, "auth_code_invalid", "code_invalid");
    case "111111":
      return refusal(401, "auth_code_invalid", "code_reused");
    default:
      return ok({ signed_in: SIGNED_IN });
  }
}

const PART4: StateResponse = { ...EVERY, totp: true };
const PLAIN: StateResponse = {
  ...EVERY,
  passkeys: false,
  passkey_login: false,
  https_required: ["password", "passkeys", "oidc"],
  secure: false,
  https_origin: "https://tracker.example",
};

/** The answers of the page card, by what the person types. */
function byWords(r: LoginRequest): Settled<SignInOutcome> {
  const bad = badUsername(r.username);
  if (bad !== undefined) {
    return bad;
  }
  switch (r.password) {
    case "wrong":
      return refusal(401, "auth_invalid_credentials");
    case "busy":
      return refusal(503, "auth_busy");
    case "limit":
      return refusal(429, "rate_limited", undefined, 42);
    default:
      return ok({ signed_in: SIGNED_IN });
  }
}

/** A pending sign-in's enrolment: 000000 is a wrong code, and the
 *  authenticator app's finish issues the recovery code. */
const ENROL: Pick<AuthClient, "pendingTOTPBegin" | "pendingTOTPFinish"> = {
  async pendingTOTPBegin() {
    await wait(400);
    return ok({
      uri: "otpauth://totp/Release%20tracker:mika?secret=JBSWY3DPEHPK3PXP&issuer=Release%20tracker",
      text: "JBSWY3DPEHPK3PXP",
    });
  },
  async pendingTOTPFinish(_ticket, code) {
    await wait(600);
    return code === "000000"
      ? refusal(401, "auth_code_invalid", "code_invalid")
      : ok({ signed_in: { ...SIGNED_IN, recovery_code: "WXYZ2345EFGH6789" } });
  },
};

function fake(script: Script): AuthClient {
  let pressed = 0;
  const calls: Partial<AuthClient> = {
    async state() {
      await wait(300);
      const answer = (script.state ?? (() => ok(EVERY)))();
      return answer ?? new Promise<never>(() => undefined);
    },
    async loginPassword(r) {
      await wait(700);
      return (script.login ?? byWords)(r);
    },
    async loginCode(_ticket, code) {
      await wait(600);
      return (script.code ?? byCode)(code);
    },
    async loginRecoveryCode() {
      await wait(600);
      return (script.recovery ?? (() => step("enrol", ["totp", "passkey"], true)))();
    },
    async loginSetPassword() {
      await wait(600);
      return ok({ credential_set: {} });
    },
    ...ENROL,
    async oidcPending() {
      await wait(300);
      return (script.pending ?? (() => ok(ALICE)))();
    },
    async oidcStartSignIn() {
      await wait(400);
      return ok({ url: "#sign-in" });
    },
    async oidcStartLink() {
      await wait(400);
      return (script.startLink ?? (() => ok({ url: "#account-security" })))();
    },
    async oidcStartConfirm() {
      await wait(400);
      return (script.confirm ?? (() => ok({ url: "#link" })))();
    },
    async oidcStartRecover() {
      await wait(400);
      return ok({ url: "#link" });
    },
    async oidcCreatePending(r) {
      await wait(700);
      return (script.create ?? (() => ok(SIGNED_IN)))(r.username);
    },
    async oidcLinkByAdmin(r) {
      await wait(700);
      return (script.admin ?? (() => ok(SIGNED_IN)))(r.temporary_password);
    },
    async me() {
      await wait(200);
      return (script.me ?? (() => refusal(401, "auth_session_expired")))();
    },
    async oidcLinkPending() {
      await wait(700);
      return (script.linkSignedIn ?? (() => ok(SAM)))();
    },
  };
  return clientOf(calls, {
    signIn: () => {
      const list = script.passkeys ?? [{ kind: "signed-in", result: SIGNED_IN }];
      const outcome = list[pressed % list.length] ?? { kind: "cancelled" };
      pressed += 1;
      return outcome;
    },
  });
}

type Card = Omit<SignInOptions, "client"> & {
  readonly script?: Script;
  /** Drives the screen into the card's state once it is drawn. */
  readonly then?: (panel: HTMLElement) => void;
};

const fill = (panel: HTMLElement, name: string, value: string): void => {
  const input = panel.querySelector<HTMLInputElement>(`input[name='${name}']`);
  if (input !== null) {
    input.value = value;
  }
};

const submitForm = (panel: HTMLElement): void => {
  panel.querySelector("form")?.requestSubmit();
};

/** Signs in with a password, as the person would. */
const signInNow = (panel: HTMLElement, password = "lantern harbour"): void => {
  fill(panel, "username", "mika@home");
  fill(panel, "password", password);
  submitForm(panel);
};

/** Runs `then` once `selector` matches inside `panel`. */
function once(panel: HTMLElement, selector: string, then: (found: HTMLElement) => void): void {
  const look = (): boolean => {
    const found = panel.querySelector<HTMLElement>(selector);
    if (found !== null) {
      then(found);
    }
    return found !== null;
  };
  if (look()) {
    return;
  }
  const watch = new MutationObserver(() => {
    if (look()) {
      watch.disconnect();
    }
  });
  watch.observe(panel, { childList: true, subtree: true });
}

/** Signs in, then sends `code` at the code step. */
const codeStep = (code: string) => (panel: HTMLElement) => {
  signInNow(panel);
  once(panel, "input[name='code']", (input) => {
    (input as HTMLInputElement).value = code;
    submitForm(panel);
  });
};

const ownerHint = (): Node => {
  const hint = document.createDocumentFragment();
  const command = document.createElement("code");
  command.textContent = "release-tracker admin reset-password";
  hint.append("Forgot your password? On the server, ", command, " sets a new one.");
  return hint;
};

const CARDS: Readonly<Record<string, Card>> = {
  registration: {
    registerPath: "#register",
    script: { state: () => ok({ ...EVERY, registration: "open" }) },
  },
  page: {
    arrived: "session-ended",
    script: {
      passkeys: [
        { kind: "timeout" },
        { kind: "unknown-credential" },
        { kind: "cancelled" },
        { kind: "signed-in", result: SIGNED_IN },
      ],
    },
  },
  screen: {
    script: {
      passkeys: [
        { kind: "timeout" },
        { kind: "unknown-credential" },
        { kind: "cancelled" },
        { kind: "signed-in", result: SIGNED_IN },
      ],
    },
  },
  owner: {
    place: "Settings → Account",
    recoveryHint: ownerHint(),
    search: "?oidc=not_linked",
    parts: ["password", "passkeys", "single-sign-on"],
    words: {
      "oidc.not_linked": (provider, place) =>
        `This ${provider} identity is not linked to your account. Sign in another way, then link it in ${place}.`,
    },
  },
  wrong: {
    script: { login: () => refusal(401, "auth_invalid_credentials") },
    then: (panel) => {
      fill(panel, "username", "mika@home");
      fill(panel, "password", "lantern harbour");
      submitForm(panel);
    },
  },
  limit: {
    script: { login: () => refusal(429, "rate_limited", undefined, 600) },
    then: (panel) => {
      fill(panel, "username", "mika@home");
      fill(panel, "password", "lantern harbour");
      submitForm(panel);
    },
  },
  empty: { then: submitForm },
  passkey: {
    script: { passkeys: [{ kind: "timeout" }] },
    then: (panel) => {
      panel
        .querySelector<HTMLButtonElement>("button:not([type='submit'], .cp-input-wrap > *)")
        ?.click();
    },
  },
  sso: { search: "?auth_error=auth_oidc_failed" },
  "passkey-only": {
    parts: ["passkeys"],
    script: { state: () => ok(LOCAL) },
  },
  loading: { script: { state: () => undefined } },
  offline: {
    script: (() => {
      let reads = 0;
      return {
        state: (): Settled<StateResponse> => {
          reads += 1;
          return reads === 1
            ? ({ ok: false, status: 0, error: "network", code: "network" } as Refused)
            : ok(EVERY);
        },
      };
    })(),
  },
  off: {
    parts: ["single-sign-on"],
    script: { state: () => ok(LOCAL) },
  },
  plain: { app: "Release tracker", script: { state: () => ok(PLAIN) } },
  temporary: {
    script: {
      state: () => ok(PART4),
      login: () => step("set_credential", ["password", "passkey"]),
    },
    then: (panel) => {
      panel.querySelector<HTMLButtonElement>("[data-part='temporary']")?.click();
    },
  },
  "for-linked": {
    script: { state: () => ok({ ...PART4, sso: "for_linked" }) },
  },
  "sso-only": {
    script: { state: () => ok({ ...PART4, sso: "only" }) },
  },
  code: {
    script: { login: () => step("second_factor", ["totp", "passkey", "recovery_code"]) },
    then: signInNow,
  },
  "second-passkey": {
    script: { login: () => step("second_factor", ["passkey", "recovery_code"]) },
    then: signInNow,
  },
  recovered: {
    script: { login: () => step("second_factor", ["totp", "recovery_code"]) },
    then: (panel) => {
      signInNow(panel);
      once(panel, "input[name='code']", () => {
        [...panel.querySelectorAll<HTMLButtonElement>("button")]
          .find((b) => b.textContent === "Use your recovery code")
          ?.click();
        once(panel, "input[name='recovery_code']", (input) => {
          (input as HTMLInputElement).value = "ABCD-2345-EFGH-6789";
          submitForm(panel);
        });
      });
    },
  },
  locked: {
    script: {
      login: () => step("second_factor", ["totp", "passkey"]),
      code: () => refusal(401, "auth_code_invalid", "method_locked"),
    },
    then: codeStep("123456"),
  },
  "timed-out": {
    script: {
      login: () => step("second_factor", ["totp"]),
      code: () => refusal(401, "auth_token_invalid"),
    },
    then: codeStep("123456"),
  },
  choose: {
    script: { login: () => step("set_credential", ["password", "passkey"]) },
    then: (panel) => {
      signInNow(panel, "ABCD-2345-EFGH-6789");
    },
  },
  enrol: {
    script: { login: () => step("enrol", ["totp", "passkey"]) },
    then: signInNow,
  },
  link: (() => {
    let password = "";
    return {
      search: "?oidc=not_linked",
      script: {
        login: (r: { readonly password: string }): Settled<SignInOutcome> => {
          password = r.password;
          return ok({ signed_in: SIGNED_IN });
        },
        startLink: (): Settled<{ readonly url: string }> =>
          password === "off"
            ? refusal(503, "auth_oidc_unavailable")
            : ok({ url: "#account-security" }),
      },
    };
  })(),
  "link-create": (() => {
    let attempt = ALICE.attempt;
    return {
      search: "?oidc=not_linked",
      script: {
        pending: (): Settled<PendingLinkResponse> =>
          ok({ ...ALICE, attempt, can_create: true, suggested_username: "mika@home" }),
        create: (username: string): Settled<SignedInResponse> => {
          switch (username) {
            case "taken@home":
              return refusal(409, "auth_username_taken");
            case "late@home":
              return refusal(404, "not_found");
            case "newer@home":
              attempt = `${attempt}+`;
              return refusal(404, "not_found");
            default:
              return ok(SIGNED_IN);
          }
        },
      },
    };
  })(),
  "link-admin": {
    search: "?oidc=not_linked",
    script: {
      state: () => ok({ ...PART4, sso: "only" }),
      pending: () => ok({ ...ALICE, can_create: true, suggested_username: "mika@home" }),
      admin: (temporary) => {
        switch (temporary) {
          case "wrong":
            return refusal(401, "auth_invalid_credentials");
          case "confirm":
            return refusal(401, "auth_oidc_failed", "confirm_required");
          default:
            return ok(SIGNED_IN);
        }
      },
    },
  },
  "link-recovered": {
    search: "?oidc=not_linked",
    script: { state: () => ok({ ...PART4, sso: "only" }) },
  },
  "link-confirm": {
    search: "?oidc=not_linked",
    script: {
      state: () => ok({ ...PART4, sso: "only" }),
      pending: () => ok({ ...ALICE, fresh: false }),
    },
  },
  "link-confirmed": {
    search: "?oidc=confirmed",
    script: { state: () => ok({ ...PART4, sso: "only" }) },
  },
  "link-signed-in": {
    search: "?oidc=not_linked",
    script: { me: () => ok(SAM) },
  },
  "link-expired": {
    search: "?oidc=not_linked",
    script: { pending: () => refusal(404, "not_found") },
  },
  "known-device": {
    script: {
      login: () => refusal(403, "auth_second_factor_required", "enrol_needs_known_device"),
    },
    then: signInNow,
  },
};

/** Puts a Run button under `panel` in its card. Its press runs `then` once
 *  the screen is drawn, and only that once, since a demo fills and sends the
 *  form and moves focus: on view it would move a keyboard user's focus. */
function runOnPress(panel: HTMLElement, then: (panel: HTMLElement) => void): void {
  const card = panel.closest(".card");
  const at = [...(card?.children ?? [])].find((child) => child.contains(panel)) ?? panel;
  const icon = document.createElement("span");
  icon.className = "cp-icon";
  icon.dataset["cpIcon"] = "play";
  icon.setAttribute("aria-hidden", "true");
  const run = document.createElement("button");
  run.className = "cp-button";
  run.type = "button";
  run.dataset["size"] = "sm";
  run.append(icon, "Run");
  const title = card?.querySelector(":scope > h2")?.textContent ?? "";
  if (title !== "") {
    run.setAttribute("aria-label", `Run, ${title}`);
  }
  const row = document.createElement("div");
  row.className = "cp-cluster";
  row.append(run);
  at.after(row);
  const go = (): void => {
    if (!panel.hasAttribute("aria-busy")) {
      then(panel);
      return;
    }
    const drawn = new MutationObserver(() => {
      if (!panel.hasAttribute("aria-busy")) {
        drawn.disconnect();
        then(panel);
      }
    });
    drawn.observe(panel, { attributes: true, attributeFilter: ["aria-busy"] });
  };
  run.addEventListener("click", () => {
    if (run.getAttribute("aria-disabled") !== "true") {
      run.setAttribute("aria-disabled", "true");
      go();
    }
  });
}

for (const panel of document.querySelectorAll<HTMLElement>("[data-account-demo]")) {
  const card = CARDS[panel.dataset["accountDemo"] ?? ""];
  if (card === undefined) {
    continue;
  }
  const { script = {}, then, ...options } = card;
  mountSignIn(panel, {
    search: "",
    linkReturn: "/security",
    onSignedIn: ({ next }) => {
      toast({ title: `Signed in: the app would open ${next}` });
    },
    trusted: trustedDevice(),
    ...options,
    client: fake(script),
  });
  if (then !== undefined) {
    runOnPress(panel, then);
  }
}

const SETUP: StateResponse = { ...LOCAL, setup_required: true };
/** The same for a visitor access asks for the setup token. */
const ASKS: StateResponse = { ...SETUP, setup_token_required: true };

/** The setup answers, by what the person types. */
function setupByWords(r: SetupPasswordRequest): Settled<SignInOutcome> {
  if (r.token === "wrong") {
    return refusal(401, "auth_token_invalid");
  }
  const bad = badAddress(r.username);
  if (bad !== undefined) {
    return bad;
  }
  switch (r.password) {
    case "common":
      return refusal(400, "auth_password_rejected", "common");
    case "breached":
      return refusal(400, "auth_password_rejected", "breached");
    case "short":
      return refusal(400, "auth_password_rejected", "too_short");
    case "limit":
      return refusal(429, "rate_limited", undefined, 42);
    default:
      return ok({ signed_in: SIGNED_IN });
  }
}

interface SetupScript {
  readonly state?: StateResponse;
  readonly setup?: typeof setupByWords;
}

const setupFake = (script: SetupScript): AuthClient =>
  clientOf({
    async state() {
      await wait(300);
      return ok(script.state ?? SETUP);
    },
    async setupPassword(r) {
      await wait(700);
      return (script.setup ?? setupByWords)(r);
    },
    ...ENROL,
  });

type SetupCard = Omit<SetupOptions, "client" | "app"> & {
  readonly script?: SetupScript;
  readonly then?: (panel: HTMLElement) => void;
};

const TOKEN_COMMAND = "docker exec release-tracker release-tracker admin setup-token";

const createAccount = (panel: HTMLElement): void => {
  fill(panel, "username", "mika@home");
  fill(panel, "password", "lantern harbour quietly");
  submitForm(panel);
};

const SETUP_CARDS: Readonly<Record<string, SetupCard>> = {
  page: {
    token: { command: TOKEN_COMMAND },
    offerPasskey: () => true,
    script: { state: ASKS },
  },
  step: { heading: false },
  asked: {
    token: { command: TOKEN_COMMAND },
    script: {
      setup: (r) =>
        r.token === undefined ? refusal(401, "auth_setup_token_required") : setupByWords(r),
    },
    then: createAccount,
  },
  offer: { offerPasskey: () => true, then: createAccount },
  rule: {
    script: {
      setup: (r) =>
        r.password === "lantern harbour quietly"
          ? step("enrol", ["totp", "passkey"])
          : setupByWords(r),
    },
    then: createAccount,
  },
  token: {
    token: { command: TOKEN_COMMAND, value: "wrong" },
    script: { state: ASKS },
    then: createAccount,
  },
  plain: {
    script: {
      state: { ...SETUP, secure: false, https_origin: "https://tracker.example" },
    },
  },
};

for (const panel of document.querySelectorAll<HTMLElement>("[data-setup-demo]")) {
  const card = SETUP_CARDS[panel.dataset["setupDemo"] ?? ""];
  if (card === undefined) {
    continue;
  }
  const { script = {}, then, ...options } = card;
  mountSetup(panel, {
    app: "Release tracker",
    onDone: () => {
      toast({ title: "Account created: the app would open" });
    },
    onSetupComplete: () => {
      toast({ title: "Setup was done: the app would open sign-in" });
    },
    trusted: trustedDevice(),
    ...options,
    client: setupFake(script),
  });
  if (then !== undefined) {
    runOnPress(panel, then);
  }
}

interface InviteScript {
  readonly state?: StateResponse;
}

/** The invite answers, by what the person types. */
function inviteByWords(r: { readonly password: string }): Settled<SignInOutcome> {
  switch (r.password) {
    case "common":
      return refusal(400, "auth_password_rejected", "common");
    case "used":
      return refusal(401, "auth_token_invalid");
    default:
      return ok({ signed_in: SIGNED_IN });
  }
}

const inviteFake = (script: InviteScript, accept = inviteByWords): AuthClient =>
  clientOf({
    async state() {
      await wait(300);
      return ok(script.state ?? EVERY);
    },
    async inviteAcceptPassword(r) {
      await wait(700);
      return accept(r);
    },
    async inviteAcceptOIDC() {
      await wait(500);
      return ok({ url: "#invite" });
    },
    ...ENROL,
  });

type InviteCard = Omit<InviteOptions, "client" | "app"> & {
  readonly script?: InviteScript;
  readonly accept?: typeof inviteByWords;
  readonly then?: (panel: HTMLElement) => void;
};

const INVITE_CARDS: Readonly<Record<string, InviteCard>> = {
  page: { token: "inv-1" },
  rights: { token: "inv-1", rightsFromProvider: true },
  only: { token: "inv-1", script: { state: { ...EVERY, sso: "only" } } },
  rule: {
    token: "inv-1",
    accept: () => step("enrol", ["totp", "passkey"]),
    then: (panel) => {
      fill(panel, "password", "lantern harbour quietly");
      submitForm(panel);
    },
  },
  reloaded: {},
  broken: {
    token: "inv-1",
    accept: () => refusal(401, "auth_token_invalid"),
    then: (panel) => {
      fill(panel, "password", "lantern harbour quietly");
      submitForm(panel);
    },
  },
  "single-owner": {
    token: "inv-1",
    accept: () => refusal(403, "auth_forbidden", "single_owner"),
    then: (panel) => {
      fill(panel, "password", "lantern harbour quietly");
      submitForm(panel);
    },
  },
  plain: {
    token: "inv-1",
    script: { state: PLAIN },
  },
};

for (const panel of document.querySelectorAll<HTMLElement>("[data-invite-demo]")) {
  const card = INVITE_CARDS[panel.dataset["inviteDemo"] ?? ""];
  if (card === undefined) {
    continue;
  }
  const { script = {}, accept, then, ...options } = card;
  mountInvite(panel, {
    app: "Release tracker",
    navigate: () => {
      toast({ title: "The app would open Authelia" });
    },
    onSignedIn: () => {
      toast({ title: "Joined: the app would open" });
    },
    trusted: trustedDevice(),
    ...options,
    client: inviteFake(script, accept),
  });
  if (then !== undefined) {
    runOnPress(panel, then);
  }
}

/** The registration answers, by what the person types: "taken" is a name
 *  in use, "common" a refused password, and "full" the cap on waiting
 *  accounts; under approval every other account waits. */
function registerByWords(
  mode: RegistrationMode,
): (r: { readonly username: string; readonly password: string }) => Settled<RegistrationOutcome> {
  return (r) => {
    if (r.username === "taken@home") {
      return refusal(409, "auth_username_taken");
    }
    switch (r.password) {
      case "common":
        return refusal(400, "auth_password_rejected", "common");
      case "full":
        return refusal(403, "auth_registration_closed", "full");
      default:
        return mode === "approval" ? ok({ waiting_approval: true }) : ok({ signed_in: SIGNED_IN });
    }
  };
}

type RegisterCard = Omit<RegisterOptions, "client" | "app"> & {
  readonly mode: RegistrationMode;
  readonly register?: ReturnType<typeof registerByWords>;
  readonly then?: (panel: HTMLElement) => void;
};

const REGISTER_CARDS: Readonly<Record<string, RegisterCard>> = {
  open: { mode: "open" },
  approval: { mode: "approval" },
  rule: {
    mode: "open",
    register: () => step("enrol", ["totp", "passkey"]),
    then: createAccount,
  },
  off: { mode: "off" },
};

for (const panel of document.querySelectorAll<HTMLElement>("[data-register-demo]")) {
  const card = REGISTER_CARDS[panel.dataset["registerDemo"] ?? ""];
  if (card === undefined) {
    continue;
  }
  const { mode, register = registerByWords(mode), then, ...options } = card;
  const client = clientOf(
    {
      async state() {
        await wait(300);
        return ok({ ...LOCAL, registration: mode });
      },
      async registerPassword(r) {
        await wait(700);
        return register(r);
      },
      ...ENROL,
    },
    {
      signUp: () => ({
        kind: "answered",
        result:
          mode === "approval"
            ? { waiting_approval: true, recovery_code: "M9XRTB4HNW6P7KQ2" }
            : { signed_in: SIGNED_IN },
      }),
    },
  );
  mountRegister(panel, {
    app: "Release tracker",
    signInPath: "#register",
    onSignedIn: () => {
      toast({ title: "Account created: the app would open" });
    },
    trusted: trustedDevice(),
    ...options,
    client,
  });
  if (then !== undefined) {
    runOnPress(panel, then);
  }
}

for (const box of document.querySelectorAll<HTMLElement>("[data-qr-demo]")) {
  box.replaceChildren(qrCode(box.dataset["qrDemo"] ?? ""));
}

interface StepUpScript {
  readonly methods: MethodsView;
  /** The refusal the action answers first. */
  readonly first: Refused;
}

const STEP_UP: Readonly<Record<string, StepUpScript & { readonly reason: string }>> = {
  password: {
    methods: holds(),
    first: refusal(403, "auth_recent_auth_required"),
    reason: "Revoking an API key needs a recent sign-in.",
  },
  code: {
    methods: holds({ second_factor_held: true, step_up: ["totp", "passkey", "oidc"], totp: APP }),
    first: refusal(403, "auth_recent_auth_required"),
    reason: "Rotating an API key needs a recent sign-in.",
  },
  passkey: {
    methods: holds({ password: false, oidc_linked: false, step_up: ["passkey"] }),
    first: refusal(403, "auth_recent_auth_required"),
    reason: "Removing your password needs a recent sign-in.",
  },
  full: {
    methods: holds({ step_up: ["totp", "passkey", "oidc"], totp: APP }),
    first: refusal(403, "auth_recent_auth_required", "full_sign_in"),
    reason: "Creating an API key needs a recent sign-in.",
  },
};

/** A step-up's answers, by what the person types. */
const stepUpCalls = (methods: MethodsView): Partial<AuthClient> => ({
  async me() {
    await wait(200);
    return ok(meOf(methods));
  },
  async stepUpPassword(r) {
    await wait(700);
    switch (r.password) {
      case "wrong":
        return refusal(401, "auth_invalid_credentials");
      case "limit":
        return refusal(429, "rate_limited", undefined, 30);
      default:
        return ok(undefined);
    }
  },
  async stepUpCode(code) {
    await wait(700);
    switch (code) {
      case "111111":
        return refusal(401, "auth_code_invalid", "code_invalid");
      case "222222":
        return refusal(401, "auth_code_invalid", "code_reused");
      case "333333":
        return refusal(401, "auth_code_invalid", "method_locked");
      default:
        return ok(undefined);
    }
  },
  async oidcStartStepUp() {
    await wait(400);
    return ok({ url: "#step-up" });
  },
});

for (const opener of document.querySelectorAll<HTMLButtonElement>("[data-step-up-demo]")) {
  const script = STEP_UP[opener.dataset["stepUpDemo"] ?? ""];
  if (script === undefined) {
    continue;
  }
  opener.addEventListener("click", () => {
    let sent = 0;
    void stepUp(
      async (): Promise<Settled<string>> => {
        sent += 1;
        await wait(300);
        return sent === 1 ? script.first : ok("done");
      },
      {
        client: clientOf(stepUpCalls(script.methods)),
        reason: script.reason,
        state: EVERY,
        opener,
        navigate: () => {
          toast({ title: "The page would leave for Authelia here" });
        },
      },
    ).then((answer) => {
      if (answer.kind === "done" && answer.result.ok) {
        toast({ title: "Confirmed: the action ran again" });
      } else if (answer.kind === "failed") {
        toast({ title: answer.words });
      }
    });
  });
}

interface Account {
  me: MeResponse;
  passkeys: PasskeyView[];
  sessions: SessionView[];
  browsers: BrowserView[];
  keys: KeyView[];
  /** The app offers authenticator apps. */
  readonly totp: boolean;
  readonly secure: boolean;
  /** The session's sign-in is old, so a key write asks to confirm it is you. */
  readonly stale: boolean;
}

/** This device, a phone the person named, signed in through a provider
 *  that stated no sign-in time, and a session from another computer. */
function sessionsOf(): SessionView[] {
  const session = (s: Partial<SessionView> & Pick<SessionView, "id">): SessionView => ({
    method: "passkey",
    created_at: ago(30 * 24 * HOUR),
    last_activity: ago(0),
    idle_deadline: later(0.5 * HOUR),
    current: false,
    trusted_device: false,
    ...s,
  });
  return [
    session({
      id: "here",
      browser_id: "firefox",
      user_agent: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
      last_ip: "192.0.2.10",
      auth_time: ago(HOUR),
      current: true,
    }),
    session({
      id: "phone",
      label: "Mika's phone",
      user_agent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      last_ip: "198.51.100.23",
      method: "oidc",
      last_activity: ago(2 * HOUR),
      idle_deadline: later(166 * HOUR),
      absolute_deadline: later(12 * HOUR),
      trusted_device: true,
    }),
    session({
      id: "lan",
      user_agent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      last_ip: "10.0.0.14",
      browser_id: "chrome",
      method: "password",
      auth_time: ago(30 * HOUR),
      last_activity: ago(26 * HOUR),
      idle_deadline: later(0.25 * HOUR),
    }),
  ];
}

/** The browsers of two of them, and a laptop the person has not used since. */
function browsersOf(): BrowserView[] {
  const browser = (b: Partial<BrowserView> & Pick<BrowserView, "id">): BrowserView => ({
    first_used: ago(200 * 24 * HOUR),
    last_used: ago(HOUR),
    signed_in: true,
    current: false,
    ...b,
  });
  return [
    browser({ id: "firefox", current: true }),
    browser({ id: "chrome" }),
    browser({
      id: "laptop",
      user_agent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
      last_ip: "192.0.2.77",
      last_used: ago(70 * 24 * HOUR),
      signed_in: false,
    }),
  ];
}

/** An active key, one rotated a moment ago, a key it minted, an expired
 *  key and one made before labels were required. */
function keysOf(): KeyView[] {
  const key = (k: Partial<KeyView> & Pick<KeyView, "id" | "label">): KeyView => ({
    user_id: 1,
    prefix: "rt_exa",
    suffix: "nce",
    rights: may("view"),
    lineage_ids: [k.id],
    created_at: ago(40 * 24 * HOUR),
    paused: false,
    paused_above: false,
    ...k,
  });
  return [
    key({
      id: 12,
      label: "backup script",
      last_used_at: ago(5 * HOUR),
      expires_at: later(50 * 24 * HOUR),
    }),
    key({
      id: 14,
      label: "ci",
      prefix: "rt_9fk",
      suffix: "q2Z",
      rights: [...may("view", "settings"), { name: "users", counts: false }],
      previous_until: later(0.7 * HOUR),
    }),
    key({
      id: 15,
      label: "ci deploy step",
      prefix: "rt_m3x",
      suffix: "7Lp",
      parent_key_id: 14,
      lineage_ids: [14, 15],
      last_used_at: ago(HOUR),
    }),
    key({
      id: 9,
      label: "old laptop",
      prefix: "rt_k1d",
      suffix: "wQ8",
      expires_at: ago(11 * 24 * HOUR),
      last_used_at: ago(20 * 24 * HOUR),
    }),
    key({
      id: 3,
      label: "",
      prefix: "rt_a7c",
      suffix: "0nE",
      rights: [],
      last_used_at: ago(90 * 24 * HOUR),
    }),
  ];
}

/** A person with every method, on an HTTPS session. */
function account(
  methods: Partial<MethodsView> = {},
  rest: Partial<Omit<MeResponse, "methods">> = {},
  more: Partial<Omit<Account, "me">> = {},
): Account {
  return {
    me: {
      ...meOf(
        holds({
          passkey_count: 2,
          recovery_code: true,
          step_up: ["password", "passkey", "oidc"],
          totp: { ...APP, since: "2026-11-03T10:00:00Z" },
          ...methods,
        }),
      ),
      user: { ...SIGNED_IN.user, rights: ALL, display_name: "Mika Laine" },
      can_link_oidc: true,
      ...rest,
    },
    passkeys: [
      {
        id: 1,
        name: "Phone",
        created_at: "2026-09-14T10:00:00Z",
        last_used_at: new Date().toISOString(),
        backup_eligible: true,
        backed_up: true,
        rp_id: location.hostname,
        removable: true,
      },
      {
        id: 2,
        name: "Security key",
        created_at: "2026-03-02T10:00:00Z",
        last_used_at: "2026-10-30T18:00:00Z",
        backup_eligible: false,
        backed_up: false,
        clone_warning: true,
        rp_id: location.hostname,
        removable: true,
      },
    ].slice(0, methods.passkey_count ?? 2),
    sessions: more.sessions ?? sessionsOf(),
    browsers: more.browsers ?? browsersOf(),
    keys: more.keys ?? keysOf(),
    totp: more.totp ?? true,
    secure: more.secure ?? true,
    stale: more.stale ?? false,
  };
}

const ACCOUNTS: Readonly<Record<string, () => Account>> = {
  every: () => account({}, {}, { stale: true }),
  "set-up": () =>
    account({ totp: { enrolled: false, usable: false, removable: false }, recovery_code: false }),
  proof: () => account({ second_factor_held: true }),
  plain: () => account({}, {}, { secure: false }),
  locked: () => account({ locks: ["password"] }),
  "stepped-up": () => account(),
  sso: () =>
    account(
      {},
      {
        sso_only: true,
        session: {
          id: "s1",
          method: "oidc",
          idle_deadline: later(0.5 * HOUR),
          absolute_deadline: later(12 * HOUR),
          trusted_device: false,
        },
      },
    ),
  sessions: () => account(),
  keys: () => account(),
  "keys-none": () => account({}, {}, { keys: [] }),
  "keys-note": () => account({}, {}, { keys: keysOf().slice(0, 1) }),
  "keys-elsewhere": () => account({}, {}, { keys: keysOf().slice(0, 2) }),
  "first-passkey": () =>
    account({
      passkey_count: 0,
      totp: { enrolled: false, usable: false, removable: false },
      recovery_code: false,
    }),
  "passkey-only": () =>
    account(
      {
        password: false,
        passkey_count: 1,
        oidc_linked: false,
        totp: { enrolled: false, usable: false, removable: false },
        recovery_code: false,
      },
      { can_link_oidc: false },
    ),
};

const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

/** A month of a small app's log, oldest first: sign-ins, a key rotated, a
 *  lock from unknown devices and its re-enable, a recovery, the app's own
 *  kind, a single sign-on mode change, and an admin's work on alice. */
function logOf(): LogEntryView[] {
  const plan: (Omit<LogEntryView, "seq" | "at" | "occurred_at"> & { readonly hours: number })[] = [
    { hours: 700, class: "change", kind: "user_created", user_id: 1, actor: {} },
    {
      hours: 699,
      class: "session",
      kind: "signed_in",
      user_id: 1,
      method: "passkey",
      ip: "192.0.2.10",
      actor: { user_id: 1, user_agent: FIREFOX },
    },
    {
      hours: 650,
      class: "change",
      kind: "invite_issued",
      added: ["view", "settings"],
      ip: "192.0.2.10",
      actor: { user_id: 1, user_agent: FIREFOX },
    },
    {
      hours: 640,
      class: "change",
      kind: "user_created",
      user_id: 2,
      added: ["view", "settings"],
      ip: "198.51.100.40",
      actor: {},
    },
    {
      hours: 639,
      class: "session",
      kind: "signed_in",
      user_id: 2,
      method: "password",
      ip: "198.51.100.40",
      actor: { user_id: 2, user_agent: IPHONE },
    },
    {
      hours: 500,
      class: "change",
      kind: "key_minted",
      user_id: 1,
      key_id: 14,
      ip: "192.0.2.10",
      actor: { user_id: 1, label: "Desk", user_agent: FIREFOX },
    },
    {
      hours: 300,
      class: "change",
      kind: "totp_added",
      user_id: 2,
      ip: "198.51.100.40",
      actor: { user_id: 2, user_agent: IPHONE },
    },
    {
      hours: 200,
      class: "change",
      kind: "method_locked",
      user_id: 2,
      method: "password",
      actor: {},
    },
    {
      hours: 199,
      class: "change",
      kind: "temporary_password_set",
      user_id: 2,
      ip: "192.0.2.10",
      actor: { user_id: 1, label: "Desk", user_agent: FIREFOX },
    },
    {
      hours: 190,
      class: "session",
      kind: "temporary_password_used",
      user_id: 2,
      ip: "203.0.113.7",
      actor: { user_id: 2, user_agent: IPHONE },
    },
    {
      hours: 189,
      class: "change",
      kind: "password_set",
      user_id: 2,
      ip: "203.0.113.7",
      actor: { user_id: 2, user_agent: IPHONE },
    },
    {
      hours: 120,
      class: "change",
      kind: "release_tracker.public_url_changed",
      detail: "https://tracker.example",
      ip: "192.0.2.10",
      actor: { user_id: 1, user_agent: FIREFOX },
    },
    {
      hours: 80,
      class: "change",
      kind: "sso_mode_changed",
      sso_mode: "for_linked",
      previous_sso_mode: "alongside",
      ip: "192.0.2.10",
      actor: { user_id: 1, user_agent: FIREFOX },
    },
    {
      hours: 60,
      class: "change",
      kind: "user_created",
      user_id: 3,
      added: ["view"],
      actor: { out_of_band: "admin socket" },
    },
    {
      hours: 30,
      class: "session",
      kind: "stepped_up",
      user_id: 1,
      method: "password",
      ip: "192.0.2.10",
      actor: { user_id: 1, user_agent: FIREFOX },
    },
    {
      hours: 29,
      class: "change",
      kind: "key_rotated",
      user_id: 1,
      key_id: 14,
      ip: "192.0.2.10",
      actor: { user_id: 1, user_agent: FIREFOX },
    },
    {
      hours: 5,
      class: "change",
      kind: "key_revoked",
      user_id: 1,
      key_id: 15,
      ip: "198.51.100.9",
      actor: { user_id: 1, key_id: 14, label: "ci", key_suffix: "q2Z" },
    },
    {
      hours: 2,
      class: "session",
      kind: "session_revoked",
      user_id: 1,
      session_ids: ["s9"],
      detail: "signed_in_again",
      ip: "10.0.0.14",
      actor: {},
    },
    {
      hours: 1,
      class: "session",
      kind: "signed_in",
      user_id: 3,
      method: "oidc",
      ip: "198.51.100.23",
      actor: { user_id: 3, user_agent: IPHONE },
    },
  ];
  return plan.map(({ hours, ...e }, i) => ({
    ...e,
    seq: 100 + i * 3,
    at: ago(hours * HOUR),
    occurred_at: ago(hours * HOUR),
  }));
}

const LOG = logOf();

/** `adminSecurityLog` as access answers it over `log`. */
function logPage(
  log: readonly LogEntryView[],
  q: Parameters<AuthClient["adminSecurityLog"]>[0] = {},
  evicted = 0,
): Settled<SecurityLogView> {
  const match = log.filter(
    (e) =>
      (q.kind === undefined || q.kind.length === 0 || q.kind.includes(e.kind)) &&
      (q.user === undefined || e.user_id === q.user) &&
      (q.seqFrom === undefined || e.seq >= q.seqFrom) &&
      (q.seqTo === undefined || e.seq <= q.seqTo),
  );
  const ordered = q.sort === "seq" ? match : [...match].reverse();
  const count = (c: string): number => log.filter((e) => e.class === c).length;
  return ok({
    entries: ordered.slice(0, q.limit ?? 50),
    classes: [
      { class: "change", count: count("change"), evicted },
      { class: "session", count: count("session"), evicted: 0 },
    ],
  });
}

/** The app's words for its own kind. */
const APP_KINDS: LogKinds = {
  "release_tracker.public_url_changed": (e) => `Public address changed to ${e.detail ?? "another"}`,
};

/** A log client: each card's own entries, and a way to add one. */
function logClient(log: LogEntryView[], evicted = 0): { readonly client: AuthClient; add(): void } {
  const client = clientOf({
    adminSecurityLog: (q) => after(logPage(log, q, evicted), 400),
    adminUsers: () => after(ok(peopleOf()), 200),
    rights: () => after(ok(RIGHTS), 200),
  });
  return {
    client,
    add() {
      const seq = Math.max(0, ...log.map((e) => e.seq)) + 1;
      const now = new Date().toISOString();
      log.push({
        seq,
        at: now,
        occurred_at: now,
        class: "session",
        kind: "signed_in",
        user_id: 2,
        method: "passkey",
        ip: "198.51.100.40",
        actor: { user_id: 2, user_agent: IPHONE },
      });
    },
  };
}

const after = async <T>(value: T, ms = 600): Promise<T> => {
  await wait(ms);
  return value;
};

for (const region of document.querySelectorAll<HTMLElement>("[data-log-demo]")) {
  const name = region.dataset["logDemo"] ?? "";
  const demo =
    name === "empty"
      ? logClient([])
      : name === "evicted"
        ? logClient(logOf().slice(-6), 312)
        : logClient(logOf());
  const screen = mountSecurityLog(region, {
    client: demo.client,
    level: 3,
    state: EVERY,
    viewer: 1,
    kinds: APP_KINDS,
    limit: name === "admin" ? 6 : 50,
    ...(name === "person" ? { user: 2 } : {}),
    ...(name === "admin" ? {} : { search: "", onQuery: () => undefined }),
    onSignedOut: () => {
      toast({ title: "Signed out: the app would open its sign-in page" });
    },
  });
  const more = region.parentElement?.querySelector<HTMLButtonElement>("[data-log-add]");
  more?.addEventListener("click", () => {
    demo.add();
    void screen.refresh();
  });
}

/** Account and security's answers on `a`, which each write changes, by
 *  what the person types: "wrong" for a wrong current password, 111111 for
 *  a wrong code, 222222 for a code already used. */
function securityFake(a: Account): AuthClient {
  const done = ok(undefined);
  let removals = 0;
  // On a stale session the first key write asks for a recent sign-in.
  let recent = !a.stale;
  const fresh = (): Refused | undefined => {
    if (recent) {
      return undefined;
    }
    recent = true;
    return refusal(403, "auth_recent_auth_required");
  };
  const fold = (label: string): string => label.normalize("NFC").toLowerCase();
  const taken = (label: string, but?: number): boolean =>
    a.keys.some((k) => k.id !== but && fold(k.label) === fold(label));
  const secret = (): string =>
    `rt_${Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31] ?? "a").join("")}`;
  const minted = (id: number): number[] =>
    a.keys.filter((k) => k.parent_key_id === id).flatMap((k) => [k.id, ...minted(k.id)]);
  const byCode = (code: string): Refused | undefined =>
    code === "111111"
      ? refusal(401, "auth_code_invalid", "code_invalid")
      : code === "222222"
        ? refusal(401, "auth_code_invalid", "code_reused")
        : undefined;
  const proofRefused = (proof?: SecondFactorProof): Refused | undefined =>
    proof !== undefined && "code" in proof ? byCode(proof.code) : undefined;
  const methods = (m: Partial<MethodsView>): void => {
    a.me = { ...a.me, methods: { ...a.me.methods, ...m } };
  };
  // Binding a method again, or removing it, ends its lock.
  const endLock = (method: string): void => {
    methods({ locks: a.me.methods.locks.filter((l) => l !== method) });
  };
  const calls: Partial<AuthClient> = {
    ...stepUpCalls(a.me.methods),
    state: () =>
      after(
        ok({
          ...EVERY,
          totp: a.totp,
          secure: a.secure,
          ...(a.secure ? {} : { https_origin: "https://tracker.example" }),
        }),
      ),
    me: () => after(ok(a.me), 300),
    async updateProfile(r) {
      await wait(600);
      const name = nickname(r.display_name);
      const no = badName(r.display_name, "display_name") ?? tooLong(name, "display_name_too_long");
      if (no !== undefined) {
        return no;
      }
      const { display_name: _, ...user } = a.me.user;
      a.me = { ...a.me, user: name === "" ? user : { ...user, display_name: name } };
      return ok(a.me);
    },
    async setPassword(r) {
      await wait(700);
      if (r.current_password === "wrong") {
        return refusal(401, "auth_invalid_credentials");
      }
      if (r.password.length < 15) {
        return refusal(400, "auth_password_rejected", "too_short");
      }
      const issues = a.me.methods.passkey_count > 0 && a.me.methods.recovery_code !== true;
      endLock("password");
      methods({ password: true, recovery_code: a.me.methods.recovery_code === true || issues });
      return ok(issues ? { recovery_code: "H4NW6PTB7KQ2M9XR" } : {});
    },
    async removePassword(r) {
      await wait(700);
      removals += 1;
      if (removals === 1) {
        return refusal(403, "auth_recent_auth_required");
      }
      if (r.current_password === "wrong") {
        return refusal(401, "auth_invalid_credentials");
      }
      methods({ password: false });
      return done;
    },
    passkeys: () => after(ok(a.passkeys), 300),
    async renamePasskey(id, r) {
      await wait(500);
      const name = nickname(r.name);
      const no = badName(r.name, "label") ?? tooLong(name, "label_too_long");
      if (no !== undefined) {
        return no;
      }
      a.passkeys = a.passkeys.map((k) => (k.id === id ? { ...k, name } : k));
      return done;
    },
    async removePasskey(id, proof) {
      await wait(600);
      const no = proofRefused(proof);
      if (no !== undefined) {
        return no;
      }
      a.passkeys = a.passkeys.filter((k) => k.id !== id);
      methods({ passkey_count: a.passkeys.length });
      return done;
    },
    async oidcStartLink() {
      await wait(400);
      return ok({ url: "#account-security" });
    },
    async oidcUnlink() {
      await wait(500);
      methods({ oidc_linked: false });
      return done;
    },
    beginTOTP: () =>
      after(
        ok({
          uri: "otpauth://totp/Release%20tracker:mika?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Release%20tracker",
          text: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
          ticket: "t1",
        }),
      ),
    async finishTOTP(r) {
      await wait(700);
      const no =
        byCode(r.code) ?? (r.current_code === undefined ? undefined : byCode(r.current_code));
      if (no !== undefined) {
        return r.current_code !== undefined && byCode(r.code) === undefined
          ? refusal(401, "auth_code_invalid", "current_code_invalid")
          : no;
      }
      const first = a.me.methods.recovery_code !== true;
      endLock("totp");
      if (first) {
        endLock("recovery_code");
      }
      methods({
        totp: { enrolled: true, since: new Date().toISOString(), usable: true, removable: true },
        recovery_code: true,
      });
      return ok(first ? { recovery_code: "7KQ2M9XRTB4HNW6P" } : {});
    },
    async removeTOTP(proof) {
      await wait(600);
      const no = proofRefused(proof);
      if (no !== undefined) {
        return no;
      }
      endLock("totp");
      endLock("recovery_code");
      methods({ totp: { enrolled: false, usable: false, removable: false }, recovery_code: false });
      return done;
    },
    async regenerateRecoveryCode(proof) {
      await wait(600);
      const no = proofRefused(proof);
      if (no !== undefined) {
        return no;
      }
      endLock("recovery_code");
      return ok({ recovery_code: "R3VD8KQ2PX7MTN4B" });
    },
    sessions: () => after(ok(a.sessions), 300),
    browsers: () => after(ok(a.browsers), 300),
    async forgetBrowser(id) {
      await wait(500);
      a.browsers = a.browsers.filter((one) => one.id !== id);
      a.sessions = a.sessions.filter((one) => one.browser_id !== id);
      return done;
    },
    async forgetOtherBrowsers() {
      await wait(700);
      a.browsers = a.browsers.filter((one) => one.current);
      a.sessions = a.sessions.filter((one) => one.current);
      return done;
    },
    async renameSession(id, r) {
      await wait(500);
      const label = nickname(r.name);
      const no = badName(r.name, "label") ?? tooLong(label, "label_too_long");
      if (no !== undefined) {
        return no;
      }
      a.sessions = a.sessions.map((s) => (s.id === id ? { ...s, label } : s));
      return done;
    },
    async revokeSession(id) {
      await wait(500);
      a.sessions = a.sessions.filter((s) => s.id !== id);
      return done;
    },
    async revokeOtherSessions() {
      await wait(700);
      a.sessions = a.sessions.filter((s) => s.current);
      return done;
    },
    keys: () => after(ok(a.keys), 300),
    adminSecurityLog: (q) => after(logPage(LOG, q), 300),
    adminUsers: () => after(ok(peopleOf()), 200),
    rights: () => after(ok(RIGHTS), 200),
    async createKey(r) {
      await wait(700);
      const no = fresh();
      if (no !== undefined) {
        return no;
      }
      const label = nickname(r.label);
      const bad = badName(r.label, "label");
      if (bad !== undefined) {
        return bad;
      }
      if (label === "") {
        return refusal(400, "invalid_body", "label_empty");
      }
      const long = tooLong(label, "label_too_long");
      if (long !== undefined) {
        return long;
      }
      if (taken(label)) {
        return refusal(409, "auth_key_label_taken");
      }
      const key = secret();
      const details: KeyView = {
        id: Math.max(0, ...a.keys.map((k) => k.id)) + 1,
        user_id: 1,
        label,
        prefix: key.slice(0, 6),
        suffix: key.slice(-3),
        rights: may(...r.rights),
        lineage_ids: [Math.max(0, ...a.keys.map((k) => k.id)) + 1],
        created_at: new Date().toISOString(),
        paused: false,
        paused_above: false,
        ...(r.expires_in_days === undefined
          ? {}
          : { expires_at: later(r.expires_in_days * 24 * HOUR) }),
      };
      a.keys = [details, ...a.keys];
      return ok({ key, details });
    },
    async renameKey(id, r) {
      await wait(500);
      const label = nickname(r.name);
      const no =
        badName(r.name, "label") ??
        (label === ""
          ? refusal(400, "invalid_body", "label_empty")
          : tooLong(label, "label_too_long"));
      if (no !== undefined) {
        return no;
      }
      if (taken(label, id)) {
        return refusal(409, "auth_key_label_taken");
      }
      a.keys = a.keys.map((k) => (k.id === id ? { ...k, label } : k));
      return done;
    },
    async rotateKey(id) {
      await wait(700);
      const no = fresh();
      if (no !== undefined) {
        return no;
      }
      const key = secret();
      let details: KeyView | undefined;
      a.keys = a.keys.map((k) => {
        if (k.id !== id) {
          return k;
        }
        const { last_used_at: _, ...rest } = k;
        details = {
          ...rest,
          prefix: key.slice(0, 6),
          suffix: key.slice(-3),
          previous_until: later(HOUR),
        };
        return details;
      });
      return details === undefined ? refusal(404, "not_found") : ok({ key, details });
    },
    async setKeyRights(id, r) {
      await wait(500);
      const no = fresh();
      if (no !== undefined) {
        return no;
      }
      const below = new Set(minted(id));
      a.keys = a.keys.map((k) => {
        if (k.id === id) {
          return { ...k, rights: may(...r.rights) };
        }
        return below.has(k.id)
          ? { ...k, rights: k.rights.filter(({ name }) => r.rights.includes(name)) }
          : k;
      });
      return done;
    },
    async pauseKey(id) {
      await wait(300);
      const below = new Set(minted(id));
      a.keys = a.keys.map((k) => ({
        ...k,
        paused: k.paused || k.id === id,
        paused_above: k.paused_above || below.has(k.id),
      }));
      return done;
    },
    async resumeKey(id) {
      await wait(300);
      const no = fresh();
      if (no !== undefined) {
        return no;
      }
      a.keys = a.keys.map((k) => (k.id === id ? { ...k, paused: false } : k));
      const off = new Set(a.keys.filter((k) => k.paused).flatMap((k) => [...minted(k.id)]));
      a.keys = a.keys.map((k) => ({ ...k, paused_above: off.has(k.id) }));
      return done;
    },
    async revokeKey(id) {
      await wait(600);
      const no = fresh();
      if (no !== undefined) {
        return no;
      }
      const gone = new Set([id, ...minted(id)]);
      a.keys = a.keys.filter((k) => !gone.has(k.id));
      return done;
    },
  };
  return clientOf(calls, {
    register: (proof): RegisterOutcome => {
      const no = proofRefused(proof);
      if (no !== undefined) {
        return { kind: "failed", error: no };
      }
      const held = a.me.methods;
      const issues =
        held.password && held.passkey_count === 0 && !held.totp.enrolled && !held.recovery_code;
      const id = Math.max(0, ...a.passkeys.map((k) => k.id)) + 1;
      const passkey: PasskeyView = {
        id,
        name: `Passkey ${String(id)}`,
        created_at: new Date().toISOString(),
        backup_eligible: true,
        backed_up: true,
        rp_id: location.hostname,
        removable: true,
      };
      a.passkeys = [...a.passkeys, passkey];
      methods({
        passkey_count: a.passkeys.length,
        recovery_code: held.recovery_code || issues,
      });
      return {
        kind: "registered",
        passkey,
        ...(issues ? { recovery_code: "M9XRTB4HNW6P7KQ2" } : {}),
      };
    },
  });
}

/** The parts each card mounts: the method cards leave out sessions and
 *  keys, the sessions and keys cards leave out the methods. */
const METHOD_PARTS: readonly AccountPart[] = [
  "profile",
  "password",
  "passkeys",
  "second-factor",
  "single-sign-on",
];
const KEY_PARTS: readonly AccountPart[] = ["keys", "key-rotate", "key-rights", "key-pause"];
const SESSION_PARTS: readonly AccountPart[] = ["sessions", "session-rename", "browsers"];

const CARD_OPTIONS: Readonly<Record<string, Partial<SecurityOptions>>> = {
  every: {
    parts: [...METHOD_PARTS, ...SESSION_PARTS, ...KEY_PARTS, "security-log"],
    log: { kinds: APP_KINDS, limit: 5, onQuery: () => undefined },
  },
  sessions: { parts: SESSION_PARTS },
  keys: { parts: KEY_PARTS },
  "stepped-up": { parts: KEY_PARTS, search: "?oidc=stepped_up" },
  "keys-none": { parts: KEY_PARTS },
  "keys-elsewhere": {
    parts: KEY_PARTS,
    keysCreatedElsewhere: {
      words: "An admin makes keys for you in Access.",
      href: "#account-keys",
    },
  },
  "keys-note": {
    parts: KEY_PARTS,
    keyNote: () => {
      const line = document.createElement("p");
      line.className = "cp-help";
      const config = document.createElement("code");
      config.textContent = "token";
      const check = document.createElement("code");
      check.textContent = "release-tracker version";
      line.append("Put it in this machine's client config as ", config, ", then run ", check, ".");
      return line;
    },
  },
};

for (const region of document.querySelectorAll<HTMLElement>("[data-security-demo]")) {
  const name = region.dataset["securityDemo"] ?? "";
  const make = ACCOUNTS[name];
  if (make === undefined) {
    continue;
  }
  const screen = mountSecurity(region, {
    parts: METHOD_PARTS,
    ...CARD_OPTIONS[name],
    client: securityFake(make()),
    app: "Release tracker",
    level: 3,
    search: CARD_OPTIONS[name]?.search ?? "",
    navigate: () => {
      toast({ title: "The page would leave for Authelia here" });
    },
    onSignedOut: () => {
      toast({ title: "Signed out: the app would open its sign-in page" });
    },
  });
  const again = region.parentElement?.querySelector<HTMLButtonElement>("[data-security-refresh]");
  again?.addEventListener("click", () => {
    void screen.refresh();
  });
}

/** The people of a small app: its owner, a person with an authenticator
 *  app, one linked to single sign-on whose local sign-in is dormant, and a
 *  registration waiting for approval. */
function peopleOf(): UserView[] {
  const at = "2026-10-01T10:00:00Z";
  const person = (
    u: Partial<UserView> & Pick<UserView, "id" | "username">,
    ways: Partial<UserMethodsView> = {},
  ): UserView => ({
    address_confirmed: false,
    rights: may("view"),
    enabled: true,
    oidc_linked: false,
    owner: false,
    created_at: at,
    updated_at: at,
    ...u,
    methods: waysOf(ways),
  });
  return [
    person(
      { id: 1, username: "mika@home", display_name: "Mika Laine", owner: true, self: true },
      { passkey_count: 2, totp: true },
    ),
    person(
      { id: 2, username: "alice@home", rights: may("view", "settings"), made_by: [{ user: 1 }] },
      { passkey_count: 1, totp: true },
    ),
    person(
      {
        id: 3,
        username: "sam@home",
        display_name: "Sam Ortiz",
        rights: may("view", "settings", "users"),
        oidc_linked: true,
      },
      { rights_from_provider: true, local_methods_dormant: true },
    ),
    person({ id: 4, username: "robin@home", enabled: false }, { waiting_approval: true }),
    person({
      id: 5,
      username: "nightly-bot@home",
      made_by: [{ user: 1 }, { key: 12 }, { key: 14 }],
    }),
    person(
      { id: 6, username: "kai@home", made_by: [{ user: 1 }, { user: 2 }] },
      { password: false },
    ),
  ];
}

/** A person's ways in on the users list: a password, less or more by `m`. */
const waysOf = (m: Partial<UserMethodsView> = {}): UserMethodsView => ({
  password: true,
  passkey_count: 0,
  totp: false,
  local_methods_dormant: false,
  rights_from_provider: false,
  waiting_approval: false,
  ...m,
});

/** Every account's keys: mika's provisioning key ci, the key it minted,
 *  alice's own. */
function everyKeyOf(): KeyView[] {
  return [
    {
      id: 12,
      user_id: 1,
      lineage_ids: [12],
      username: "mika@home",
      label: "ci",
      prefix: "rt_ci3",
      suffix: "q2Z",
      rights: may("users"),
      created_at: ago(40 * 24 * HOUR),
      last_used_at: ago(2 * HOUR),
      paused: false,
      paused_above: false,
    },
    {
      id: 14,
      user_id: 1,
      lineage_ids: [12, 14],
      username: "mika@home",
      label: "nightly",
      prefix: "rt_n8k",
      suffix: "Lw4",
      rights: may("users"),
      created_at: ago(10 * 24 * HOUR),
      expires_at: later(80 * 24 * HOUR),
      parent_key_id: 12,
      paused: false,
      paused_above: false,
    },
    {
      id: 21,
      user_id: 2,
      lineage_ids: [21],
      username: "alice@home",
      label: "backup script",
      prefix: "rt_b7a",
      suffix: "m0P",
      rights: may("view"),
      created_at: ago(5 * 24 * HOUR),
      expires_at: later(85 * 24 * HOUR),
      last_used_at: ago(26 * HOUR),
      paused: false,
      paused_above: false,
    },
  ];
}

/** The waiting invites: one from a signed-in admin, one nightly issued. */
function tokensOf(): TokenView[] {
  return [
    {
      id: "i1",
      purpose: "invite",
      username: "noor@home",
      rights: ["view", "settings"],
      created_at: ago(3 * HOUR),
      expires_at: later(6 * 24 * HOUR),
    },
    {
      id: "i2",
      purpose: "invite",
      username: "build-bot@home",
      rights: ["view"],
      created_at: ago(HOUR),
      expires_at: later(2 * 24 * HOUR),
      issued_by_key: 14,
      issuer_lineage: [12, 14],
    },
  ];
}

/** The users list's answers, which each write changes; `viewer` is the
 *  signed-in admin, an owner unless `owner` is false. `passkeysOnly`: mika
 *  holds passkeys alone, so no break-glass sign-in. */
function usersFake(o: {
  readonly owner: boolean;
  readonly plain?: boolean;
  readonly sso?: SSOMode;
  readonly passkeysOnly?: boolean;
}): AuthClient {
  let people = peopleOf().map((u) =>
    o.passkeysOnly === true && u.id === 1
      ? { ...u, methods: waysOf({ password: false, passkey_count: 2 }) }
      : u,
  );
  let keys = everyKeyOf();
  let tokens = tokensOf();
  let next = 7;
  const done = ok(undefined);
  const find = (id: number): UserView | undefined => people.find((u) => u.id === id);
  const change = (id: number, to: Partial<UserView>): Settled<UserView> => {
    const u = find(id);
    if (u === undefined) {
      return refusal(404, "not_found");
    }
    const next = { ...u, ...to };
    people = people.map((p) => (p.id === id ? next : p));
    return ok(next);
  };
  return clientOf({
    async state() {
      await wait(150);
      return ok({ ...EVERY, sso: o.sso ?? "alongside", secure: o.plain !== true });
    },
    async me() {
      await wait(150);
      if (o.plain === true) {
        return refusal(403, "auth_https_required");
      }
      return ok(meOf(holds(), { owner: o.owner }));
    },
    async adminUsers() {
      await wait(400);
      return ok(people);
    },
    async adminCreateUser(r) {
      await wait(500);
      if (people.some((u) => u.username === r.username)) {
        return refusal(409, "auth_username_taken");
      }
      const at = new Date().toISOString();
      const u: UserView = {
        id: next++,
        username: r.username,
        address_confirmed: false,
        rights: may(...r.rights),
        enabled: true,
        oidc_linked: false,
        owner: false,
        created_at: at,
        updated_at: at,
        methods: waysOf({ password: false }),
      };
      people = [...people, u];
      return ok(u);
    },
    async adminInvite(r) {
      await wait(500);
      const bad = badAddress(r.username);
      if (bad !== undefined) {
        return bad;
      }
      if (people.some((u) => u.username === r.username)) {
        return refusal(409, "auth_username_taken");
      }
      const expires = later((r.hours ?? 168) * HOUR);
      tokens = [
        ...tokens,
        {
          id: `i${String(next++)}`,
          purpose: "invite",
          username: r.username,
          rights: r.rights,
          created_at: new Date().toISOString(),
          expires_at: expires,
        },
      ];
      return ok({ token: "inv_Q4mT9xVb2LcR7pWz", expires_at: expires }); // gitleaks:allow
    },
    async adminTokens() {
      await wait(300);
      return ok(tokens);
    },
    async adminRevokeInvite(id) {
      await wait(500);
      tokens = tokens.filter((t) => t.id !== id);
      return done;
    },
    async rights() {
      await wait(150);
      return ok(RIGHTS);
    },
    async adminKeys() {
      await wait(300);
      return ok(keys);
    },
    async adminRevokeKey(id) {
      await wait(600);
      const gone = new Set([id]);
      for (const k of keys) {
        if (k.parent_key_id !== undefined && gone.has(k.parent_key_id)) {
          gone.add(k.id);
        }
      }
      keys = keys.filter((k) => !gone.has(k.id));
      tokens = tokens.filter((t) => !(t.issuer_lineage ?? []).some((k) => gone.has(k)));
      return done;
    },
    async adminUpdateUser(id, r) {
      await wait(600);
      const u = find(id);
      return change(id, {
        ...(r.rights === undefined ? {} : { rights: may(...r.rights) }),
        ...(r.enabled === undefined
          ? {}
          : {
              enabled: r.enabled,
              ...(u?.methods === undefined
                ? {}
                : { methods: { ...u.methods, waiting_approval: false } }),
            }),
      });
    },
    async adminDeleteUsers({ users = [] }) {
      await wait(600);
      people = people.filter((u) => !users.includes(u.id));
      keys = keys.filter((k) => !users.includes(k.user_id));
      return ok({ users, keys: [] });
    },
    async adminSetOwner(id, r) {
      await wait(600);
      if (!r.owner && people.filter((u) => u.owner).length === 1) {
        return refusal(403, "auth_forbidden", "last_owner");
      }
      return change(id, { owner: r.owner });
    },
    async adminUnlinkOIDC(id) {
      await wait(600);
      const u = find(id);
      if (u === undefined) {
        return refusal(404, "not_found");
      }
      const m = u.methods;
      const temporary = m?.temporary_password !== undefined;
      const own = (m?.password ?? false) || (m?.passkey_count ?? 0) > 0;
      if (!temporary && (!own || (o.sso === "only" && !u.owner))) {
        return refusal(409, "auth_last_method");
      }
      change(id, {
        oidc_linked: false,
        methods: waysOf({ ...m, local_methods_dormant: false }),
      });
      return done;
    },
  });
}

for (const region of document.querySelectorAll<HTMLElement>("[data-users-demo]")) {
  const name = region.dataset["usersDemo"] ?? "";
  const client = usersFake({
    owner: name !== "admin",
    plain: name === "plain",
    ...(name === "sso-only" ? { sso: "only" as const } : {}),
    passkeysOnly: name === "break-glass",
  });
  mountUsers(region, {
    client,
    app: "Release tracker",
    level: 3,
    // The gallery's address stays the page's: a filter shows in place.
    search: name === "reached" ? "?key=12" : "",
    onQuery: () => undefined,
    ...(name === "break-glass" ? { breakGlass: [1] } : {}),
    onSignedOut: () => {
      toast({ title: "Signed out: the app would open its sign-in page" });
    },
  });
}

/** What each mode would change in the gallery's app, by the mode the
 *  page holds now. */
function readinessOf(from: SSOMode, to: SSOMode): Readiness {
  const none = {
    locked_out: 0,
    methods_made_dormant: 0,
    methods_restored: 0,
    temporary_passwords_withdrawn: 0,
  };
  const strict = { alongside: 0, for_linked: 1, only: 2 } as const;
  if (strict[to] < strict[from]) {
    return { ...none, methods_restored: 5 };
  }
  return to === "only"
    ? {
        locked_out: 3,
        methods_made_dormant: 5,
        methods_restored: 0,
        temporary_passwords_withdrawn: 2,
      }
    : none;
}

function settingsFake(o: {
  readonly plain: boolean;
  readonly blocked: boolean;
  readonly owner: boolean;
}): AuthClient {
  let mode: SSOMode = "alongside";
  return clientOf({
    async state() {
      await wait(150);
      return ok({ ...(o.blocked ? LOCAL : o.plain ? PLAIN : EVERY), sso: mode });
    },
    async me() {
      await wait(150);
      if (o.plain) {
        return refusal(403, "auth_https_required");
      }
      return ok(meOf(holds(), { owner: o.owner }));
    },
    async adminSSOReadiness(to) {
      await wait(500);
      if (o.blocked) {
        return refusal(503, "auth_oidc_unavailable");
      }
      return ok(readinessOf(mode, to));
    },
    async adminApplySSO(to) {
      await wait(700);
      mode = to;
      return ok(undefined);
    },
  });
}

for (const region of document.querySelectorAll<HTMLElement>("[data-access-settings-demo]")) {
  const name = region.dataset["accessSettingsDemo"] ?? "";
  const client = settingsFake({
    plain: name === "plain",
    blocked: name === "blocked",
    owner: name !== "admin",
  });
  mountAccessSettings(region, {
    client,
    app: "Release tracker",
    level: 3,
    onSignedOut: () => {
      toast({ title: "Signed out: the app would open its sign-in page" });
    },
  });
}

for (const form of document.querySelectorAll<HTMLFormElement>("[data-second-factor-demo]")) {
  for (const node of form.querySelectorAll<HTMLElement>("[data-account-word]")) {
    const word = defaultAccountWords[node.dataset["accountWord"] as keyof AccountWords];
    if (typeof word === "string") {
      node.textContent = word;
    }
  }
  const totp = form.querySelector<HTMLInputElement>("[name='totp']");
  const rule = form.querySelector<HTMLInputElement>("[name='require_second_factor']");
  if (totp === null || rule === null) {
    continue;
  }
  form.addEventListener("change", () => {
    clearError(rule);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!rule.checked) {
      toast({ title: "Saved" });
      return;
    }
    // The app's own check runs first; then its save meets access's.
    showError(
      rule,
      totp.checked
        ? defaultAccountWords["auth_second_factor_required.enable_without_second_factor"]
        : defaultAccountWords["settings.noWayToEnrol"],
    );
    rule.focus();
  });
}

// Each card mounts its own copy of a screen, so the page holds many regions
// named "Sign in" or "API keys, table", many log pagers and many "Older"
// links to other pages of other logs; the card's own heading leads each
// name, as a page with one screen never needs.
let cardNames = 0;
function nameByCard(section: Element): void {
  const card = section.closest(".card");
  const own = card?.querySelector(":scope > h2");
  const by = section.getAttribute("aria-labelledby");
  if (own === null || own === undefined || by === null) {
    return;
  }
  if (own.id === "") {
    cardNames += 1;
    own.id = `account-card-${String(cardNames)}`;
  }
  if (!by.split(" ").includes(own.id)) {
    section.setAttribute("aria-labelledby", `${own.id} ${by}`);
  }
}
const named = (): void => {
  for (const section of document.querySelectorAll(".card section[aria-labelledby]")) {
    nameByCard(section);
  }
  for (const box of document.querySelectorAll(
    ".card nav[aria-label], .card [role='region'][aria-label]",
  )) {
    const card = box.closest(".card")?.querySelector(":scope > h2")?.textContent ?? "";
    const label = box.getAttribute("aria-label") ?? "";
    if (card !== "" && !label.startsWith(`${card}: `)) {
      box.setAttribute("aria-label", `${card}: ${label}`);
    }
    if (box.localName !== "nav") {
      continue;
    }
    for (const a of box.querySelectorAll("a")) {
      if (card !== "" && a.getAttribute("aria-label") === null) {
        a.setAttribute("aria-label", `${a.textContent}, ${card}`);
      }
    }
  }
};
named();
new MutationObserver(named).observe(document.body, {
  subtree: true,
  childList: true,
  attributeFilter: ["aria-labelledby", "aria-label"],
});
