import type { PendingLinkResponse, StateResponse } from "@cplieger/access";
import { ASYNC_TIMING } from "@cplieger/reactive/dom";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { assertToLastRun } from "../../core/test-helpers/runs.js";
import { mountInvite } from "./invite.js";
import { mountSetup } from "./setup.js";
import { mountSignIn } from "./sign-in.js";
import { everyMethod, Fake, noSSO, ok, PHONE, refuse, signedIn } from "./test-helpers/fake.js";
import { useScreen } from "./test-helpers/security.js";

useScreen();

/** Runs every task the screens queued, promise continuations included. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) {
    await new Promise<void>((resolve) => {
      const c = new MessageChannel();
      c.port1.onmessage = () => {
        c.port1.close();
        resolve();
      };
      c.port2.postMessage(0);
    });
  }
};

const CODE = "M9XRTB4HNW6P7KQ2";
const WAIT = refuse(429, "rate_limited", undefined, { "Retry-After": "30" });
const ENROL = ok({ pending: { ticket: "t1", next: "enrol", methods: ["totp", "passkey"] } });
const SECOND = ok({ pending: { ticket: "t1", next: "second_factor", methods: ["totp"] } });
const SET = ok({ pending: { ticket: "t1", next: "set_credential", methods: ["password"] } });
const SIGNED_IN = ok({ signed_in: signedIn });
const SIGNED_IN_CODE = ok({ signed_in: { ...signedIn, recovery_code: CODE } });
const PASSKEY_IN = { kind: "signed-in", result: signedIn };
const STEP_IN = { kind: "answered", result: { signed_in: { ...signedIn, recovery_code: CODE } } };

/** An answer to a held call: its value, whether it carries a recovery
 *  code, and whether the server signed the person in by it. */
type Answer = readonly [unknown, boolean, boolean];
const IN = (v: unknown, code = false): Answer => [v, code, true];
const NOT = (v: unknown): Answer => [v, false, false];
const WAITING = { waiting_approval: true, recovery_code: CODE };
const SET_CODE = { credential_set: { recovery_code: CODE } };

/** The answers each held call can be given. */
const ANSWERS: Readonly<Record<string, readonly Answer[]>> = {
  loginPassword: [
    IN(SIGNED_IN),
    NOT(SECOND),
    NOT(SET),
    NOT(refuse(401, "auth_invalid_credentials")),
    NOT(WAIT),
    NOT(refuse(503, "auth_busy")),
  ],
  loginSetPassword: [
    NOT(ok({ credential_set: {} })),
    NOT(ENROL),
    NOT(refuse(400, "auth_password_rejected", "too_short")),
    NOT(WAIT),
  ],
  passkey: [IN(PASSKEY_IN), NOT({ kind: "verification-failed" }), NOT({ kind: "cancelled" })],
  autofill: [IN(PASSKEY_IN), NOT({ kind: "verification-failed" })],
  loginCode: [IN(SIGNED_IN), NOT(refuse(401, "auth_code_invalid", "code_invalid")), NOT(WAIT)],
  setupPassword: [IN(SIGNED_IN), NOT(ENROL), NOT(WAIT), NOT(refuse(409, "auth_setup_complete"))],
  offerPasskey: [NOT(true), NOT(false)],
  registerPasskey: [NOT({ kind: "registered", passkey: PHONE }), NOT({ kind: "duplicate" })],
  pendingTOTPFinish: [
    IN(SIGNED_IN_CODE, true),
    NOT(refuse(401, "auth_code_invalid", "code_invalid")),
    NOT(WAIT),
    [ok(WAITING), true, false],
    [ok(SET_CODE), true, false],
  ],
  pendingPasskey: [
    IN(STEP_IN, true),
    NOT({ kind: "cancelled" }),
    [{ kind: "answered", result: WAITING }, true, false],
    [{ kind: "answered", result: SET_CODE }, true, false],
  ],
  inviteAcceptPassword: [
    IN(SIGNED_IN),
    NOT(ENROL),
    NOT(WAIT),
    NOT(refuse(401, "auth_token_invalid")),
  ],
  inviteAcceptOIDC: [
    NOT(ok({ url: "https://id.example/authorize" })),
    NOT(refuse(503, "auth_busy")),
  ],
  oidcLinkByAdmin: [IN(ok(signedIn)), NOT(refuse(401, "auth_invalid_credentials")), NOT(WAIT)],
  oidcCreatePending: [IN(ok(signedIn)), NOT(refuse(409, "auth_username_taken"))],
  storePasswordCredential: [NOT(undefined)],
  state: [NOT("ok"), NOT(refuse(503, "accounts_unavailable"))],
};

/** What the browser keeps or reads on the page itself, not the server. */
const LOCAL = new Set(["storePasswordCredential", "passkeySupport", "takeFragmentToken"]);
/** What a signed-in person may still be asked before the screen hands on:
 *  the passkey offer after setup. */
const OFFER = new Set(["registerPasskey"]);

interface Held {
  readonly name: string;
  readonly resolve: (v: unknown) => void;
}

const BUSY = "[data-async-status='busy']";
/** The longest a confirm holds an answer in its shown busy state. */
const BUSY_MIN = ASYNC_TIMING.busyMin;

/** A first move: send the form at this index, or answer the first held
 *  call of this name with its answer at this index. */
type Start = readonly ["act", number] | readonly ["release", string, number];

interface Screen {
  readonly name: string;
  /** Openings that reach a screen's later steps, which random moves
   *  alone reach too rarely; a run starts with none or one of them. */
  readonly starts: readonly (readonly Start[])[];
  /** The calls whose answers the property holds and releases. */
  readonly held: readonly string[];
  /** What `state()` answers when it answers. */
  readonly state: StateResponse;
  readonly fake: () => Fake;
  /** Mounts the screen; `handOn` counts every way it hands on. */
  readonly mount: (
    region: HTMLElement,
    fake: Fake,
    handOn: () => void,
    gate: () => Promise<unknown>,
    signal: AbortSignal,
  ) => void;
}

const STATE: StateResponse = {
  ...noSSO(everyMethod),
  setup_required: false,
  password_login: true,
  passkeys: true,
  oidc_provider: "Authelia",
  secure: true,
};

const screens: readonly Screen[] = [
  {
    name: "Sign-in",
    starts: [
      [
        ["release", "state", 0],
        ["act", 0],
        ["release", "loginPassword", 1],
      ],
      [
        ["release", "state", 0],
        ["act", 0],
        ["release", "loginPassword", 1],
        ["act", 0],
      ],
      [
        ["release", "state", 0],
        ["act", 0],
        ["release", "loginPassword", 2],
      ],
      [
        ["release", "state", 0],
        ["act", 0],
        ["release", "loginPassword", 2],
        ["act", 0],
      ],
      [
        ["release", "state", 0],
        ["act", 0],
        ["release", "loginPassword", 5],
      ],
    ],
    held: [
      "loginPassword",
      "passkey",
      "autofill",
      "loginCode",
      "loginSetPassword",
      "storePasswordCredential",
    ],
    state: STATE,
    fake: () => new Fake().always("passkeySupport", { webauthn: true, conditional: true }),
    mount: (region, fake, handOn, _gate, signal) => {
      mountSignIn(region, {
        client: fake.client,
        search: "",
        navigate: handOn,
        onSignedIn: handOn,
        signal,
      });
    },
  },
  {
    name: "Link this identity",
    starts: [],
    held: ["oidcLinkByAdmin", "oidcCreatePending"],
    state: { ...STATE, totp: true, sso: "only" },
    fake: () =>
      new Fake().always("me", refuse(401, "auth_session_expired")).always(
        "oidcPending",
        ok<PendingLinkResponse>({
          attempt: "attempt-1",
          issuer: "https://id.example",
          can_create: true,
          suggested_username: "mika",
          fresh: true,
        }),
      ),
    mount: (region, fake, handOn, _gate, signal) => {
      mountSignIn(region, {
        client: fake.client,
        search: "?oidc=not_linked",
        linkReturn: "/security",
        navigate: handOn,
        onSignedIn: handOn,
        signal,
      });
    },
  },
  {
    name: "Setup",
    starts: [
      [
        ["release", "state", 0],
        ["act", 0],
        ["release", "setupPassword", 1],
      ],
      [
        ["release", "state", 0],
        ["act", 0],
        ["release", "setupPassword", 0],
        ["release", "storePasswordCredential", 0],
        ["release", "offerPasskey", 0],
        ["act", 0],
        ["release", "registerPasskey", 0],
      ],
    ],
    held: [
      "setupPassword",
      "offerPasskey",
      "registerPasskey",
      "pendingTOTPFinish",
      "pendingPasskey",
      "storePasswordCredential",
    ],
    state: { ...noSSO(STATE), setup_required: true },
    fake: () => new Fake(),
    mount: (region, fake, handOn, gate, signal) => {
      mountSetup(region, {
        client: fake.client,
        app: "Release tracker",
        navigate: handOn,
        onDone: handOn,
        onSetupComplete: handOn,
        offerPasskey: () => gate().then((v) => v === true),
        signal,
      });
    },
  },
  {
    name: "Invite",
    starts: [
      [
        ["release", "state", 0],
        ["act", 0],
        ["release", "inviteAcceptPassword", 1],
      ],
    ],
    held: [
      "inviteAcceptPassword",
      "inviteAcceptOIDC",
      "pendingTOTPFinish",
      "pendingPasskey",
      "storePasswordCredential",
    ],
    state: STATE,
    fake: () => new Fake(),
    mount: (region, fake, handOn, _gate, signal) => {
      mountInvite(region, {
        client: fake.client,
        app: "Release tracker",
        token: "inv-1",
        navigate: handOn,
        onSignedIn: handOn,
        signal,
      });
    },
  },
];

const VALUES: Readonly<Record<string, string>> = {
  username: "mika",
  new_username: "mika",
  password: "lantern harbour quietly",
  new_password: "copper lantern harbour",
  temporary_password: "ABCD-2345-EFGH-6789", // gitleaks:allow
  code: "123456",
};

/** What a screen draws: its controls, notices and field errors. */
const drawnIn = (region: HTMLElement): Element[] => [
  ...region.querySelectorAll("input, button, a, h2, .cp-notice, .cp-field-error"),
];

class Run {
  readonly fake: Fake;
  readonly region = document.createElement("section");
  readonly life = new AbortController();
  /** The screen's own life, which the host ends by unmounting it. */
  readonly screen = new AbortController();
  ended = false;
  callsAtEnd = 0;
  readonly held: Held[] = [];
  handed = 0;
  /** Forms the browser would have sent itself, which would leave the page. */
  readonly native: string[] = [];
  /** The calls made when the server first signed the person in. */
  callsAtSignIn: number | undefined;
  /** The calls made and what was drawn when the screen handed on. */
  callsAtHandOn = 0;
  drawnAtHandOn = new Set<Element>();
  invalidAtHandOn = 0;
  codesOwed = 0;
  /** Each recovery-code dialog that opened. */
  readonly codesSeen = new Set<HTMLDialogElement>();
  // Records each opening as it happens: a showing a busy hold delays past
  // a check can be closed by the next command before another check runs.
  readonly opened = new MutationObserver((records) => {
    for (const r of records) {
      if (r.oldValue === null && this.isCode(r.target)) {
        this.codesSeen.add(r.target);
      }
    }
  });
  /** The buttons that showed busy as a call was answered: each may hold
   *  its answer. */
  readonly busyAtAnswer = new Set<Element>();

  constructor(readonly s: Screen) {
    this.fake = s.fake();
    for (const name of [...s.held, "state"]) {
      if (name === "passkey" || name === "autofill" || name === "offerPasskey") {
        continue;
      }
      this.fake.always(name, () => this.hold(name));
    }
    if (s.held.includes("passkey")) {
      this.fake.always("signInWithPasskey", (_c: unknown, o?: { readonly mediation?: string }) =>
        this.hold(o?.mediation === "conditional" ? "autofill" : "passkey"),
      );
    }
    this.opened.observe(document.body, {
      subtree: true,
      attributeFilter: ["open"],
      attributeOldValue: true,
    });
    document.body.append(this.region);
    // After every listener of the screen's own.
    window.addEventListener(
      "submit",
      (e) => {
        if (!e.defaultPrevented) {
          e.preventDefault();
          this.native.push((e.target as Element).outerHTML.slice(0, 120));
        }
      },
      { signal: this.life.signal },
    );
    s.mount(
      this.region,
      this.fake,
      () => {
        this.handOn();
      },
      () => this.hold("offerPasskey"),
      this.screen.signal,
    );
  }

  hold(name: string): Promise<unknown> {
    const { promise, resolve } = Promise.withResolvers<unknown>();
    this.held.push({ name, resolve });
    return promise;
  }

  answer(h: Held, value: unknown): void {
    for (const b of this.region.querySelectorAll(BUSY)) {
      this.busyAtAnswer.add(b);
    }
    h.resolve(value);
  }

  /** Waits out the busy hold of every answer so far. Each hold is a timer
   *  of at most BUSY_MIN queued at its answer, and a later timer of no
   *  shorter timeout runs after it (HTML "run steps after a timeout",
   *  https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html).
   *  It ends sooner once none of those buttons reads busy. */
  async holds(): Promise<void> {
    const busy = [...this.busyAtAnswer];
    this.busyAtAnswer.clear();
    const holding = (): boolean => busy.some((b) => b.matches(BUSY));
    if (!holding()) {
      return;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, BUSY_MIN);
      const states = new MutationObserver(() => {
        if (!holding()) {
          done();
        }
      });
      for (const b of busy) {
        states.observe(b, { attributeFilter: ["data-async-status"] });
      }
      function done(): void {
        clearTimeout(timer);
        states.disconnect();
        resolve();
      }
    });
  }

  handOn(): void {
    this.handed += 1;
    if (this.handed === 1) {
      this.callsAtHandOn = this.serverCalls();
      this.drawnAtHandOn = new Set(drawnIn(this.region));
      this.invalidAtHandOn = this.invalid();
    }
  }

  serverCalls(skip: ReadonlySet<string> = new Set()): number {
    return this.fake.calls.filter((c) => !LOCAL.has(c.name) && !skip.has(c.name)).length;
  }

  invalid(): number {
    return this.region.querySelectorAll("[aria-invalid='true']").length;
  }

  isCode(n: Node): n is HTMLDialogElement {
    return (
      n instanceof HTMLDialogElement &&
      n.matches(".cp-dialog") &&
      (n.textContent ?? "").includes("M9XR-TB4H-NW6P-7KQ2")
    );
  }

  codeDialogs(): HTMLDialogElement[] {
    return [...document.querySelectorAll("dialog")].filter((d) => d.open && this.isCode(d));
  }

  /** Saves the recovery code each open dialog shows, as the person does. */
  saveCodes(): void {
    for (const d of this.codeDialogs()) {
      d.querySelector<HTMLInputElement>("input[type='checkbox']")?.click();
      [...d.querySelectorAll<HTMLButtonElement>("button")]
        .find((b) => b.textContent.includes("Continue"))
        ?.click();
    }
  }

  async check(step: string): Promise<void> {
    await settle();
    const where = `${this.s.name}, after ${step}`;
    expect(this.native, `${where}: no form left to the browser`).toEqual([]);
    expect(this.handed, `${where}: handed on at most once`).toBeLessThanOrEqual(1);
    if (this.ended) {
      expect(this.serverCalls(), `${where}: nothing sent once the screen ended`).toBe(
        this.callsAtEnd,
      );
    }
    if (this.callsAtSignIn !== undefined) {
      expect(this.serverCalls(OFFER), `${where}: nothing sent once signed in`).toBe(
        this.callsAtSignIn,
      );
    }
    if (this.handed === 0) {
      return;
    }
    expect(this.serverCalls(), `${where}: nothing sent after the hand-on`).toBe(this.callsAtHandOn);
    const fresh = drawnIn(this.region).filter((e) => !this.drawnAtHandOn.has(e));
    expect(
      fresh.map((e) => e.outerHTML.slice(0, 80)),
      `${where}: nothing drawn after the hand-on`,
    ).toEqual([]);
    expect(this.invalid(), `${where}: no field error after the hand-on`).toBeLessThanOrEqual(
      this.invalidAtHandOn,
    );
    expect(this.region.textContent, `${where}: no wait after the hand-on`).not.toMatch(
      /Too many attempts/,
    );
  }

  /** The browser keeps every password it was asked to, and the person
   *  saves every code shown, as each eventually does. */
  async settleUp(): Promise<void> {
    for (let i = 0; i < 3; i += 1) {
      for (const h of this.held.filter((x) => x.name === "storePasswordCredential")) {
        this.held.splice(this.held.indexOf(h), 1);
        this.answer(h, undefined);
      }
      await this.check("the browser kept the passwords");
      await this.holds();
      await this.check("the busy states ended");
      this.saveCodes();
      await this.check("the codes saved");
    }
  }

  end(): void {
    this.opened.disconnect();
    this.screen.abort();
    this.life.abort();
    for (const h of this.held.splice(0)) {
      h.resolve({ kind: "cancelled" });
    }
    for (const d of document.querySelectorAll("dialog")) {
      d.remove();
    }
    this.region.remove();
  }
}

type Command = fc.AsyncCommand<Run, Run>;

/** Presses one of the screen's buttons, or sends one of its forms filled. */
class Act implements Command {
  constructor(readonly at: number) {}
  check = (m: Run): boolean => !m.ended;
  async run(_m: Run, r: Run): Promise<void> {
    const forms = [...r.region.querySelectorAll("form")];
    const buttons = [
      ...r.region.querySelectorAll<HTMLButtonElement>("button:not([type='submit'])"),
    ].filter((b) => b.closest(".cp-input-wrap") === null);
    // Forms weigh double: most ways in start from one.
    const all: (HTMLFormElement | HTMLButtonElement)[] = [...forms, ...forms, ...buttons];
    const target = all[this.at % Math.max(1, all.length)];
    if (target instanceof HTMLFormElement) {
      for (const input of target.querySelectorAll<HTMLInputElement>("input[name]")) {
        if (!input.readOnly && input.value === "") {
          input.value = VALUES[input.name] ?? "x";
        }
      }
      target.requestSubmit();
    } else {
      target?.click();
    }
    await r.check(this.toString());
  }
  toString = (): string => `act(${String(this.at)})`;
}

/** Saves the recovery codes the open dialogs show. */
class Save implements Command {
  check = (m: Run): boolean => m.codeDialogs().length > 0;
  async run(_m: Run, r: Run): Promise<void> {
    r.saveCodes();
    await r.check(this.toString());
  }
  toString = (): string => "save codes";
}

/** The host ends the screen and takes its region away. */
class End implements Command {
  check = (m: Run): boolean => !m.ended;
  async run(_m: Run, r: Run): Promise<void> {
    await r.check("before the end");
    r.ended = true;
    r.callsAtEnd = r.serverCalls();
    r.screen.abort();
    r.region.remove();
    await r.check(this.toString());
  }
  toString = (): string => "end";
}

/** Answers one held call. */
class Release implements Command {
  constructor(
    readonly at: number,
    readonly answer: number,
    readonly name?: string,
  ) {}
  check = (m: Run): boolean => m.held.some((h) => this.name === undefined || h.name === this.name);
  async run(_m: Run, r: Run): Promise<void> {
    const at =
      this.name === undefined
        ? this.at % r.held.length
        : r.held.findIndex((h) => h.name === this.name);
    const h = r.held.splice(at, 1)[0]!;
    const choices = ANSWERS[h.name] ?? [NOT(undefined)];
    const [value, code, signed] = choices[this.answer % choices.length]!;
    if (code && !r.ended) {
      r.codesOwed += 1;
    }
    if (signed) {
      r.callsAtSignIn ??= r.serverCalls(OFFER);
    }
    r.answer(h, value === "ok" ? ok(r.s.state) : value);
    await r.check(`${this.toString()} of ${h.name}`);
  }
  toString = (): string => `release(${this.name ?? String(this.at)}, ${String(this.answer)})`;
}

const commandOf = (s: Start): Command =>
  s[0] === "act" ? new Act(s[1]) : new Release(0, s[2], s[1]);

const commands = fc.commands(
  [
    fc.oneof(
      { arbitrary: fc.nat(9).map((i): Command => new Act(i)), weight: 8 },
      {
        arbitrary: fc.tuple(fc.nat(5), fc.nat(5)).map(([i, a]): Command => new Release(i, a)),
        weight: 12,
      },
      { arbitrary: fc.constant<Command>(new Save()), weight: 4 },
      { arbitrary: fc.constant<Command>(new End()), weight: 1 },
    ),
  ],
  { maxCommands: 20 },
);

// fast-check's own budget per assert is 10 s, so the runs go in batches,
// each stopping early on a loaded host, until 1,000 have run.
const RUNS = 1_000;

describe("every way into an account, answered in any order", () => {
  it.each(screens)(
    "$name hands on once, then sends and draws nothing, and still shows a recovery code",
    async (s) => {
      let runs = 0;
      const started = performance.now();
      while (runs < RUNS) {
        await assertToLastRun(
          [fc.constantFrom([], ...s.starts), commands],
          async (start, cmds) => {
            runs += 1;
            const run = new Run(s);
            try {
              await run.check("the first read");
              for (const c of start.map(commandOf)) {
                if (c.check(run)) {
                  await c.run(run, run);
                }
              }
              await fc.asyncModelRun(() => ({ model: run, real: run }), cmds);
              await run.settleUp();
              await run.check("the last answers");
              // Once the host ended the screen, it owes no showing.
              if (!run.ended) {
                expect(run.codesSeen.size, `${s.name}: every recovery code shown`).toBe(
                  run.codesOwed,
                );
              }
            } finally {
              run.end();
            }
          },
          // A loaded host runs fewer cases rather than failing for time.
          8_000,
          { numRuns: 250 },
        );
      }
      console.info(
        `hand-on model, ${s.name}: ${String(runs)} runs in ${String(Math.round(performance.now() - started))} ms`,
      );
      expect(runs).toBeGreaterThanOrEqual(RUNS);
    },
    600_000,
  );
});
