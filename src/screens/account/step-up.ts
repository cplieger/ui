/**
 * step-up.ts — "Confirm it is you": runs a write that needs a recent
 * sign-in through `@cplieger/access`'s `withStepUp`, asking in one
 * `.cp-dialog` with the methods the account holds, as
 * docs/design-account.md "Step-up" lists them.
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, showError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { closeDialog, holdDialog, installDialogs } from "../../overlays/dialog/dialog.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { codeOf, generic, passkeyMiss, reasonOf, retryAfter, type Said } from "./answer.js";
import type {
  MethodsView,
  PasskeyMiss,
  Refusal,
  Result,
  StateResponse,
  StepUpAccess,
  StepUpChoice,
  StepUpClient,
  StepUpResult,
} from "./client.js";
import { codeField, sixDigits } from "./code.js";
import { accountForm, actionButton, el, field, heading, passwordField } from "./dom.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import { runDirect, type Runner } from "./run.js";
import {
  cycle,
  holdFor,
  httpsOriginOf,
  ingest,
  partsOf,
  passwordNeedsHttps,
  passwordSendable,
  read,
  slot,
  type Hold,
  type Policy,
  type ScreenOptions,
  type Slot,
} from "./screen.js";
import { send, type Gate, type Why } from "./send.js";
import { wordsOf } from "./words.js";

export interface StepUpOptions<C extends StepUpClient> extends Omit<ScreenOptions, "search"> {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: StepUpAccess<C>;
  /** The sentence naming the action, such as "Revoking a key needs a
   *  recent sign-in." */
  readonly reason: string;
  /** The app's `state()` answer. Its `secure`, `password_login`,
   *  `https_required` and `temporary_password_https_only` decide whether a
   *  password may be sent here: absent, the step-up offers its password
   *  and sends a fresh sign-in to the sign-in page. Its `oidc_provider`
   *  names "Use Authelia" (default "Use single sign-on"). Its optional
   *  `https_origin` decides nothing: it only names the app's HTTPS
   *  address in the warning about a temporary password. */
  readonly state?: StateResponse;
  /** Where a single sign-on step-up comes back: the app's own path, which
   *  says what to open again there. Default: this page. */
  readonly redirect?: string;
  /** Takes focus as the dialog closes. Default: what had focus as it
   *  opened. */
  readonly opener?: HTMLElement;
}

export type StepUpAnswer<T> =
  /** The action's own answer, after at most one step-up. */
  | { readonly kind: "done"; readonly result: Result<T> }
  /** The person cancelled; nothing ran again. */
  | { readonly kind: "cancelled" }
  /** Single sign-on: the page is leaving, and the action did not run again. */
  | { readonly kind: "redirecting" }
  /** The step-up cannot go on, in `words`; `refusal` is the answer that
   *  ended it, such as a session that ended. */
  | { readonly kind: "failed"; readonly words: string; readonly refusal?: Refusal };

type Method = "password" | "totp" | "passkey" | "oidc";
type Offer = readonly Method[];

const ENDED = { ok: false, status: 0, error: "step-up ended" } as const;

/** The client `withStepUp` is handed: the calls `@cplieger/access`'s
 *  `withStepUp` makes, each on `client` itself. Its step-up writes go
 *  through `run` and `send`'s gate; a read made or answered once `blocked`
 *  answers true rejects, so no write or browser prompt follows it. */
function stepUpCalls<C extends object>(
  client: C,
  run: Runner,
  blocked: () => boolean,
  gate: Gate,
): C {
  const host = client as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const stop = (): Promise<never> => Promise.reject(new Error("step-up ended"));
  const read =
    (name: string) =>
    async (...args: unknown[]): Promise<unknown> => {
      if (blocked()) {
        return stop();
      }
      const answer = await host[name]?.(...args);
      return blocked() ? stop() : answer;
    };
  const calls = {
    me: read("me"),
    stepUpPasskeyBegin: read("stepUpPasskeyBegin"),
    oidcStartStepUp: read("oidcStartStepUp"),
    stepUpPassword: (r: unknown) =>
      run("auth.step_up", send(gate, "step-up-password", client as never, r as never)),
    stepUpCode: (...args: unknown[]) =>
      run("auth.step_up_code", send(gate, "step-up-code", client as never, args as never)),
    stepUpPasskeyFinish: (...args: unknown[]) =>
      run("auth.step_up", send(gate, "step-up-passkey", client as never, args as never)),
  };
  // withStepUp calls only these six on the client it is given.
  return calls as unknown as C;
}

interface Dialog {
  /** The next press: a method, or "cancel" once the person closes it. */
  next(): Promise<StepUpChoice>;
  /** Ends the pressed control's busy state. */
  idle(): void;
  offer(methods: Offer): void;
  readonly password: () => string;
  readonly code: () => string;
  fieldError(which: "password" | "code", text: string): void;
  say(said: Said): void;
  hold(seconds: number): void;
  close(): void;
}

/**
 * Runs `action`; when the server asks for a recent sign-in, confirms it is
 * you with the methods the account holds and the host mounts, then runs
 * `action` once more. `action` gets a signal that aborts once the host's
 * signal aborts or the dialog closes; a write it hands its runner after
 * that abort is the host's. An ok answer `action` returns still comes back
 * after a dialog close.
 */
export function stepUp<T, C extends StepUpClient>(
  action: (cancelled: AbortSignal) => Promise<Result<T>>,
  options: StepUpOptions<C>,
): Promise<StepUpAnswer<T>> {
  const policy = ingest(options.state);
  return stepUpOn(action, options, () => policy);
}

/**
 * @internal `stepUp`, reading the state through `policy` each time it
 * decides whether a password may go, so a screen's later read counts.
 * `operation` spans several writes' step-ups: this one's cancellation
 * aborts it, and once aborted it answers every later one cancelled.
 */
export async function stepUpOn<T, C extends StepUpClient>(
  action: (cancelled: AbortSignal) => Promise<Result<T>>,
  options: StepUpOptions<C>,
  policy: () => Policy,
  operation?: AbortController,
): Promise<StepUpAnswer<T>> {
  const { client, access, signal } = options;
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const has = partsOf(options.parts);
  /** The state now, when it holds every field; `null` does not. */
  const stated = (): StateResponse | undefined => {
    const p = policy();
    return p.kind === "valid" ? p.state : undefined;
  };
  const provider = stated()?.oidc_provider ?? w.provider;
  const recognise =
    typeof (access as Partial<StepUpAccess<C>>).looksLikeTemporaryPassword === "function"
      ? (value: string): boolean => access.looksLikeTemporaryPassword(value)
      : undefined;
  const life = signal === undefined ? {} : { signal };
  // Aborts at the host's abort or the dialog's close.
  const latch = new AbortController();
  if (signal?.aborted === true || operation?.signal.aborted === true) {
    return { kind: "cancelled" };
  }
  latch.signal.addEventListener(
    "abort",
    () => {
      operation?.abort();
    },
    { once: true },
  );
  const onAbort = (): void => {
    latch.abort();
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  const opener =
    options.opener ??
    (document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
  installAnnouncer(life);
  installDialogs(life);
  installTooltips(life);

  let ui: Dialog | undefined;
  /** Methods the server turned away since the last `me()`. */
  const dropped = new Set<Method>();
  let webauthn: boolean | undefined;
  /** The press a later round's prompt answers with. */
  let chosen: StepUpChoice | undefined;
  /** The last press, whichever prompt took it. */
  let last: StepUpChoice | undefined;
  let offered: Offer = [];
  /** Only this page kept a passkey out of the offer. */
  let hidden = false;
  const over = new AbortController();
  let ended: StepUpAnswer<T> | undefined;
  let refusal: Result<T> | undefined;
  let replay: Result<T> | undefined;

  // After the abort, whatever a pending request or passkey answers, no
  // write, retry or navigation starts.
  const blocked = (): boolean => {
    if (!latch.signal.aborted) {
      return false;
    }
    ended = { kind: "cancelled" };
    return true;
  };
  // An absent state says nothing of the transport, so the server decides,
  // except for a value the recogniser reads as temporary on plain HTTP
  // (send's gate keeps that home); an invalid one sends no password, nor
  // does flagged plain HTTP with nothing to tell a temporary password.
  const passwordOk = (): boolean => {
    const p = policy();
    if (p.kind === "omitted") {
      return true;
    }
    const s = stated();
    return (
      s !== undefined &&
      passwordSendable(s, "ordinary") &&
      (recognise !== undefined || s.secure || s.temporary_password_https_only !== true)
    );
  };
  const wordsFor = (why: Exclude<Why, "ended">): string =>
    why === "temporary"
      ? w["signIn.looksTemporary"](httpsOriginOf(stated()?.https_origin))
      : w["stepUp.https"];
  const gate = (withheld: (why: Exclude<Why, "ended">) => void): Gate => ({
    policy: policy(),
    signal: latch.signal,
    ...(recognise === undefined ? {} : { recognise }),
    withheld,
  });
  const through = stepUpCalls(
    client,
    run,
    blocked,
    gate((why) => {
      ended = { kind: "failed", words: wordsFor(why) };
    }),
  );

  // A later round replays the first refusal, so withStepUp reads `me()` and
  // asks again without sending the action a second time.
  const act = async (): Promise<Result<T>> => {
    if (blocked()) {
      return refusal ?? ENDED;
    }
    if (replay !== undefined) {
      const answer = replay;
      replay = undefined;
      return answer;
    }
    const answer = await action(latch.signal);
    if (!answer.ok && !latch.signal.aborted && codeOf(answer) === "auth_recent_auth_required") {
      refusal = answer;
    }
    return answer;
  };

  const offerOf = async (m: MethodsView): Promise<Offer> => {
    if (blocked()) {
      return [];
    }
    const support = webauthn ?? (await access.passkeySupport()).webauthn;
    if (blocked()) {
      return [];
    }
    webauthn = support;
    const offer: Method[] = [];
    if (
      m.password &&
      m.password_login &&
      m.password_step_up !== false &&
      has("password") &&
      passwordOk()
    ) {
      offer.push("password");
    }
    if (m.totp?.usable === true && has("second-factor")) {
      offer.push("totp");
    }
    const passkey = m.passkey_count > 0 && m.passkeys_available && webauthn && has("passkeys");
    hidden = passkey && !passkeysWork("get");
    if (passkey && !hidden) {
      offer.push("passkey");
    }
    if (m.oidc_linked && m.oidc_available && has("single-sign-on")) {
      offer.push("oidc");
    }
    offered = offer.filter((o) => !dropped.has(o));
    return offered;
  };

  /** Offers what a fresh `me()` holds, less the dropped ways; failed
   *  when nothing is left. */
  const reoffer = async (d: Dialog): Promise<StepUpAnswer<T> | undefined> => {
    const me = await read(() => through.me());
    if (blocked()) {
      return { kind: "cancelled" };
    }
    if (!me.ok) {
      if (offered.length === 0) {
        d.say(generic(me, w));
      }
      return undefined;
    }
    const offer = await offerOf(me.data.methods);
    if (blocked()) {
      return { kind: "cancelled" };
    }
    d.offer(offer);
    return offered.length === 0 ? { kind: "failed", words: none() } : undefined;
  };

  const none = (): string => w[hidden ? "passkey.untrusted" : "stepUp.none"];

  const press = async (d: Dialog): Promise<StepUpChoice> => {
    const got = await d.next();
    last = blocked() ? "cancel" : got;
    return last;
  };

  /** Stops offering `m`, which the server turned away. */
  const drop = (d: Dialog, m: Method): void => {
    dropped.add(m);
    offered = offered.filter((o) => o !== m);
    d.offer(offered);
  };

  const prompt = async (methods: MethodsView): Promise<StepUpChoice> => {
    const offer = await offerOf(methods);
    if (blocked()) {
      return "cancel";
    }
    if (ui === undefined) {
      if (offer.length === 0) {
        ended = { kind: "failed", words: none() };
        return "cancel";
      }
      const opened = stepUpDialog(offer);
      ui = opened;
      whenRefused(() => {
        if (ui === opened) {
          drop(opened, "passkey");
        }
      }, over.signal);
      return press(ui);
    }
    ui.offer(offer);
    const pressed = chosen;
    chosen = undefined;
    if (pressed !== undefined && (pressed === "cancel" || offer.includes(pressed))) {
      return pressed;
    }
    ui.idle();
    return press(ui);
  };

  const signInAgain = async (): Promise<boolean> => {
    // Over plain HTTP a temporary password must not be sent: with no state
    // to say so, or no recogniser to check, only the sign-in page can. The
    // page's own sign-in also stands in for a form this host does not
    // mount or the app turned off.
    const known = stated();
    const flagged = known?.temporary_password_https_only === true;
    if (known !== undefined && passwordNeedsHttps(known)) {
      ended = { kind: "failed", words: w["stepUp.https"] };
      return false;
    }
    if (
      known === undefined ||
      (flagged && recognise === undefined) ||
      !has("password") ||
      !known.password_login
    ) {
      ended = { kind: "failed", words: w["stepUp.signInPage"] };
      return false;
    }
    const me = await read(() => through.me());
    if (blocked()) {
      return false;
    }
    if (!me.ok) {
      ended = { kind: "failed", words: generic(me, w).text, refusal: me };
      return false;
    }
    const username = me.data.user.username;
    ui?.close();
    const again = signInDialog(username);
    ui = again;
    for (;;) {
      if ((await press(again)) === "cancel") {
        ended = { kind: "cancelled" };
        return false;
      }
      const password = again.password();
      if (flagged && recognise?.(password) === true) {
        again.say({ tone: "warning", text: wordsFor("temporary") });
        again.idle();
        again.focus();
        continue;
      }
      let kept: Exclude<Why, "ended"> | undefined;
      let answer: Result<unknown> | null;
      try {
        answer = await run(
          "auth.sign_in",
          send(
            gate((why) => {
              kept = why;
            }),
            "fresh-sign-in",
            client,
            { username, password },
          ),
        );
      } catch {
        answer = null;
      }
      if (blocked()) {
        return false;
      }
      if (kept === "temporary") {
        again.say({ tone: "warning", text: wordsFor(kept) });
        again.idle();
        again.focus();
        continue;
      }
      if (kept !== undefined) {
        ended = { kind: "failed", words: w["stepUp.https"] };
        return false;
      }
      if (answer === null) {
        again.say({ tone: "danger", text: w["generic.server"] });
      } else if (answer.ok) {
        // A sign-in may answer a further step, which this dialog does not
        // hold.
        if (Object.hasOwn(answer.data as object, "pending")) {
          ended = { kind: "failed", words: w["stepUp.signInElsewhere"] };
          return false;
        }
        return true;
      } else {
        switch (codeOf(answer)) {
          case "auth_invalid_credentials":
            again.fieldError("password", w["stepUp.wrong"]);
            break;
          case "auth_password_login_disabled":
            ended = { kind: "failed", words: w["signIn.passwordOff"], refusal: answer };
            return false;
          default:
            refused(again, answer);
        }
      }
      again.idle();
    }
  };

  /** Shows a refusal no field takes. */
  const refused = (d: Dialog, r: Refusal): void => {
    const seconds = codeOf(r) === "auth_rate_limited" ? retryAfter(r) : undefined;
    if (seconds !== undefined && seconds > 0) {
      d.hold(seconds);
    } else {
      d.say(generic(r, w));
    }
  };

  /** What a refused step-up does: undefined keeps the dialog open, and
   *  "stale" keeps it once a fresh `me()` has redrawn its ways. */
  const failed = (
    d: Dialog,
    error: Refusal | PasskeyMiss,
  ): StepUpAnswer<T> | "stale" | undefined => {
    if ("kind" in error) {
      missed(d, error);
      return undefined;
    }
    switch (codeOf(error)) {
      case "auth_invalid_credentials":
        d.fieldError("password", w["stepUp.wrong"]);
        return undefined;
      case "auth_bad_request":
        d.fieldError("code", w["stepUp.codeFormat"]);
        return undefined;
      case "auth_code_invalid": {
        const reason = reasonOf(error);
        if (reason === "method_locked") {
          drop(d, "totp");
          d.say({
            tone: "danger",
            text: w["auth_code_invalid.method_locked"](offered.includes("passkey")),
          });
        } else {
          d.fieldError(
            "code",
            reason === "code_reused"
              ? w["auth_code_invalid.code_reused"]
              : w["auth_code_invalid.code_invalid"],
          );
        }
        return undefined;
      }
      case "auth_totp_disabled":
        drop(d, "totp");
        d.say({ tone: "warning", text: w.auth_totp_disabled });
        return undefined;
      case "auth_second_factor_unavailable":
        d.say({ tone: "warning", text: w.auth_second_factor_unavailable });
        return undefined;
      case "auth_password_login_disabled":
        drop(d, "password");
        d.say({ tone: "neutral", text: w["stepUp.passwordOff"] });
        return undefined;
      case "auth_second_factor_required":
        if (reasonOf(error) !== "second_factor_held") {
          refused(d, error);
          return undefined;
        }
        drop(d, "oidc");
        drop(d, "password");
        d.say({ tone: "neutral", text: w["stepUp.secondFactorHeld"] });
        return "stale";
      case "auth_https_required":
        return { kind: "failed", words: w["stepUp.https"], refusal: error };
      case "auth_required":
      case "auth_session_expired":
        return { kind: "failed", words: generic(error, w).text, refusal: error };
      default:
        refused(d, error);
        return undefined;
    }
  };

  const missed = (d: Dialog, miss: PasskeyMiss): void => {
    const said = passkeyMiss(noteRefusal(miss), w);
    if (said === undefined) {
      return;
    }
    if ("ok" in said) {
      refused(d, said);
    } else {
      d.say(said);
    }
  };

  const navigate =
    options.navigate ??
    ((url: string): void => {
      globalThis.location.assign(url);
    });
  const round = async (): Promise<StepUpResult<T> | null> => {
    try {
      return await access.withStepUp(through, act, {
        prompt,
        password: () => Promise.resolve(blocked() ? null : (ui?.password() ?? null)),
        code: () =>
          Promise.resolve(blocked() || ui === undefined ? null : (sixDigits(ui.code()) ?? null)),
        signInAgain,
        ...(options.redirect === undefined ? {} : { redirect: options.redirect }),
        navigate: (url) => {
          if (!blocked()) {
            navigate(url);
          }
        },
      });
    } catch {
      return null;
    }
  };

  /** The dialog's frame: its heading, the action's sentence, the notice
   *  slot and Cancel. Each dialog adds its fields and its primary. */
  function frame(title: string): {
    readonly dialog: HTMLDialogElement;
    readonly form: HTMLFormElement;
    readonly stack: HTMLElement;
    readonly notices: Slot;
    readonly footer: HTMLElement;
    readonly cancel: HTMLButtonElement;
    readonly own: AbortController;
    readonly until: { readonly signal: AbortSignal };
  } {
    // Ends at the dialog's close, so no handler, timer or confirm outlives it.
    const own = new AbortController();
    const until = {
      signal: signal === undefined ? own.signal : AbortSignal.any([signal, own.signal]),
    };
    const dialog = el("dialog", "cp-dialog");
    const form = accountForm();
    const head = el("header");
    const h = heading(2, title);
    head.append(h);
    dialog.setAttribute("aria-labelledby", h.id);
    const body = el("div", "cp-dialog-body");
    const stack = el("div", "cp-stack");
    const sentence = el("p", undefined, options.reason);
    sentence.id = `${h.id}-reason`;
    dialog.setAttribute("aria-describedby", sentence.id);
    const notices = slot(el("div"));
    notices.root.dataset["part"] = "notice";
    stack.append(sentence, notices.root);
    body.append(stack);
    const footer = el("footer");
    const cancel = el("button", "cp-button", w["stepUp.cancel"]);
    cancel.type = "button";
    footer.append(cancel);
    form.append(head, body, footer);
    dialog.append(form);
    return { dialog, form, stack, notices, footer, cancel, own, until };
  }

  /** The shared behaviour of both dialogs: presses, busy, close. */
  function control(f: ReturnType<typeof frame>, holdable: () => HTMLElement[]) {
    let waiter: ((c: StepUpChoice) => void) | undefined;
    const queued: StepUpChoice[] = [];
    let endPress: ((ok: boolean) => void) | undefined;
    let hold: Hold | undefined;
    let closing = false;
    /** What had focus as the dialog opened: the browser's close gives it
     *  focus back. */
    let before: Element | null = null;
    const busy = (): boolean => endPress !== undefined;
    const dismissed = (): boolean =>
      !closing && (!f.dialog.open || f.dialog.hasAttribute("data-cp-leaving"));

    const deliver = (choice: StepUpChoice): void => {
      if (waiter === undefined) {
        queued.push(choice);
      } else {
        const take = waiter;
        waiter = undefined;
        take(choice);
      }
    };
    /** Starts `choice`'s press; false while another press or a hold
     *  turns it away. */
    const press = (confirm: Confirm, choice: StepUpChoice): boolean => {
      if (busy() || hold?.active() === true || dismissed()) {
        return false;
      }
      f.notices.clear();
      f.cancel.setAttribute("aria-disabled", "true");
      void cycle(
        confirm,
        () =>
          new Promise<boolean>((resolve) => {
            endPress = resolve;
            deliver(choice);
          }),
        (ok) => ok,
      );
      return true;
    };
    f.cancel.addEventListener(
      "click",
      () => {
        if (!busy()) {
          closeDialog(f.dialog, "cancel");
        }
      },
      f.until,
    );
    holdDialog(f.dialog, busy, f.until);
    // An abort listener added to an aborted signal never runs: answer as
    // the abort would, with no dialog left open for good.
    if (signal?.aborted === true) {
      deliver("cancel");
    } else {
      f.dialog.addEventListener("close", () => {
        // The opener takes focus only from the dialog: from what is left
        // once it closes, or from where the browser's own close put it.
        const at = document.activeElement;
        const owned = at === null || at === document.body || at === before || f.dialog.contains(at);
        f.dialog.remove();
        f.own.abort();
        const end = endPress;
        endPress = undefined;
        end?.(false);
        if (owned && opener?.isConnected === true) {
          opener.focus();
        }
        if (!closing) {
          latch.abort();
          deliver("cancel");
        }
      });
      signal?.addEventListener(
        "abort",
        () => {
          closeDialog(f.dialog, "cancel");
        },
        { once: true },
      );
      document.body.append(f.dialog);
      before = document.activeElement;
      f.dialog.showModal();
    }
    return {
      press,
      dismissed,
      next: (): Promise<StepUpChoice> =>
        new Promise<StepUpChoice>((resolve) => {
          const first = queued.shift();
          if (first === undefined) {
            waiter = resolve;
          } else {
            resolve(first);
          }
        }),
      idle(): void {
        const end = endPress;
        endPress = undefined;
        f.cancel.removeAttribute("aria-disabled");
        end?.(false);
      },
      say(said: Said): void {
        f.notices.show(said.tone, said.text);
      },
      hold(seconds: number): void {
        hold = holdFor(
          seconds,
          f.notices,
          holdable(),
          { text: w.auth_rate_limited, again: w["stepUp.again"] },
          f.until.signal,
        );
      },
      close(): void {
        closing = true;
        const end = endPress;
        endPress = undefined;
        end?.(true);
        closeDialog(f.dialog, "done");
      },
    };
  }

  function stepUpDialog(first: Offer): Dialog {
    const f = frame(w["stepUp.title"]);
    const password = passwordField(
      { label: w["stepUp.password"], name: "password", autocomplete: "current-password" },
      w["password.show"],
    );
    enhanceReveal(password.reveal, password.input, f.until);
    const code = codeField({ label: w["stepUp.code"], help: w["stepUp.codeHelp"] });
    const methods = el("div", "cp-stack");
    methods.dataset["part"] = "methods";
    const rule = el("hr");
    const submit = actionButton(w["stepUp.confirm"], { primary: true, type: "submit" });
    const confirmSubmit = enhanceConfirm(submit, {
      busy: w["stepUp.busy"],
      done: false,
      ...f.until,
    });
    const toCode = actionButton(w["stepUp.useCode"]);
    const toPassword = actionButton(w["stepUp.usePassword"]);
    const passkey = actionButton(w["stepUp.usePasskey"], { icon: "key-round" });
    const confirmPasskey = enhanceConfirm(passkey, {
      busy: w["stepUp.passkeyBusy"],
      done: false,
      ...f.until,
    });
    const sso = actionButton(w["stepUp.useProvider"](provider), { icon: "log-in" });
    const confirmSso = enhanceConfirm(sso, { busy: w["stepUp.busy"], done: false, ...f.until });
    f.stack.append(password.root, code.root, rule, methods);
    f.footer.append(submit);
    const c = control(f, () => [submit, passkey, sso]);

    let offer: Offer = first;
    let mode: "password" | "totp" | undefined;
    const draw = (focus: boolean): void => {
      const fields = offer.filter(
        (m): m is "password" | "totp" => m === "password" || m === "totp",
      );
      if (mode === undefined || !fields.includes(mode)) {
        mode = fields[0];
      }
      password.root.hidden = mode !== "password";
      code.root.hidden = mode !== "totp";
      submit.hidden = mode === undefined;
      const others: HTMLElement[] = [];
      if (mode === "password" && offer.includes("totp")) {
        others.push(toCode);
      }
      if (mode === "totp" && offer.includes("password")) {
        others.push(toPassword);
      }
      if (offer.includes("passkey")) {
        others.push(passkey);
      }
      if (offer.includes("oidc")) {
        others.push(sso);
      }
      methods.replaceChildren(...others);
      rule.hidden = mode === undefined || others.length === 0;
      // One primary: the field's Confirm, or else the first method.
      for (const b of others) {
        delete b.dataset["variant"];
      }
      const lead = others[0];
      if (mode === undefined && lead !== undefined) {
        lead.dataset["variant"] = "primary";
      }
      if (focus) {
        (mode === "password" ? password.input : mode === "totp" ? code.input : lead)?.focus();
      }
    };
    const swap = (to: "password" | "totp"): void => {
      mode = to;
      f.notices.clear();
      draw(true);
    };
    toCode.addEventListener(
      "click",
      () => {
        swap("totp");
      },
      f.until,
    );
    toPassword.addEventListener(
      "click",
      () => {
        swap("password");
      },
      f.until,
    );
    passkey.addEventListener(
      "click",
      () => {
        c.press(confirmPasskey, "passkey");
      },
      f.until,
    );
    sso.addEventListener(
      "click",
      () => {
        c.press(confirmSso, "oidc");
      },
      f.until,
    );
    for (const input of [password.input, code.input]) {
      input.addEventListener(
        "input",
        () => {
          clearError(input);
        },
        f.until,
      );
    }
    // What a press checked is what it sends: a host may reset the form in
    // the submit's own task, before the write reads it.
    let taken = { password: "", code: "" };
    f.form.addEventListener(
      "submit",
      () => {
        if (c.dismissed()) {
          return;
        }
        if (mode === "password") {
          const value = password.input.value;
          if (value === "") {
            showError(password.input, w["stepUp.passwordEmpty"]);
            password.input.focus();
            return;
          }
          if (c.press(confirmSubmit, "password")) {
            taken = { ...taken, password: value };
          }
        } else if (mode === "totp") {
          const value = code.input.value;
          if (sixDigits(value) === undefined) {
            showError(code.input, w["stepUp.codeFormat"]);
            code.input.focus();
            return;
          }
          if (c.press(confirmSubmit, "totp")) {
            taken = { ...taken, code: value };
          }
        }
      },
      f.until,
    );
    draw(true);

    return {
      ...c,
      offer(next: Offer): void {
        const before = mode;
        const lost = methods.contains(document.activeElement);
        offer = next;
        draw(false);
        if (mode !== before || (lost && !methods.contains(document.activeElement))) {
          draw(true);
          if (!f.dialog.contains(document.activeElement)) {
            f.cancel.focus();
          }
        }
      },
      password: () => taken.password,
      code: () => taken.code,
      fieldError(which, text): void {
        const input = which === "password" ? password.input : code.input;
        if (input.closest(".cp-field")?.hasAttribute("hidden") === true) {
          c.say({ tone: "danger", text });
          return;
        }
        showError(input, text);
        input.focus();
        input.select();
      },
    };
  }

  function signInDialog(username: string): Dialog & { focus(): void } {
    const f = frame(w["stepUp.signInTitle"]);
    const name = field({
      label: w["signIn.username"],
      name: "username",
      autocomplete: "username",
      value: username,
    });
    name.input.readOnly = true;
    const password = passwordField(
      { label: w["signIn.password"], name: "password", autocomplete: "current-password" },
      w["password.show"],
    );
    enhanceReveal(password.reveal, password.input, f.until);
    const submit = actionButton(w["stepUp.signIn"], { primary: true, type: "submit" });
    const confirm = enhanceConfirm(submit, {
      busy: w["stepUp.signInBusy"],
      done: false,
      ...f.until,
    });
    f.stack.append(name.root, password.root);
    f.footer.append(submit);
    const c = control(f, () => [submit]);
    password.input.addEventListener(
      "input",
      () => {
        clearError(password.input);
      },
      f.until,
    );
    // What a press checked is what it sends, as in the step-up dialog.
    let taken = "";
    f.form.addEventListener(
      "submit",
      () => {
        if (c.dismissed()) {
          return;
        }
        const value = password.input.value;
        if (value === "") {
          showError(password.input, w["signIn.passwordEmpty"]);
          password.input.focus();
          return;
        }
        if (c.press(confirm, "password")) {
          taken = value;
        }
      },
      f.until,
    );
    password.input.focus();
    return {
      ...c,
      offer: () => undefined,
      focus: () => {
        password.input.focus();
      },
      password: () => taken,
      code: () => "",
      fieldError(_which, text): void {
        showError(password.input, text);
        password.input.focus();
        password.input.select();
      },
    };
  }

  const settle = (answer: StepUpAnswer<T>): StepUpAnswer<T> => {
    ui?.close();
    return answer;
  };

  try {
    return await flow();
  } finally {
    over.abort();
    signal?.removeEventListener("abort", onAbort);
  }

  async function flow(): Promise<StepUpAnswer<T>> {
    for (;;) {
      const out = await round();
      const end: StepUpAnswer<T> | undefined = blocked() ? { kind: "cancelled" } : ended;
      // A write that went through answers done even after the abort: its
      // answer may carry a secret shown nowhere else.
      if (end?.kind === "cancelled" && out?.kind === "done" && out.result.ok) {
        return settle(out);
      }
      if (end !== undefined) {
        return settle(end);
      }
      if (out === null) {
        if (ui === undefined) {
          return { kind: "failed", words: w["generic.server"] };
        }
        ui.say({ tone: "danger", text: w["generic.server"] });
      } else if (out.kind === "done" || out.kind === "redirecting") {
        return settle(out);
      } else if (out.kind === "cancelled") {
        // A dismissed passkey prompt answers as cancelled too: the dialog
        // stays for another way.
        if (ui === undefined || last === "cancel") {
          return settle({ kind: "cancelled" });
        }
      } else if (ui === undefined) {
        const error = out.error;
        return "kind" in error
          ? { kind: "failed", words: w["passkey.failed"] }
          : { kind: "failed", words: generic(error, w).text, refusal: error };
      } else {
        const final = failed(ui, out.error);
        const after = final === "stale" ? await reoffer(ui) : final;
        if (after !== undefined) {
          return settle(after);
        }
      }
      if (blocked()) {
        return settle({ kind: "cancelled" });
      }
      ui.idle();
      chosen = await press(ui);
      if (chosen === "cancel" || blocked()) {
        return settle({ kind: "cancelled" });
      }
      replay = refusal;
    }
  }
}
