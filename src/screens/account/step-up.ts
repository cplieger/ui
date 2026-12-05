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
import { send, stepUpRoute, type Gate, type Why } from "./credential/index.js";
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

/** Wraps the work an action hands its runner: as the runner calls it, it
 *  rejects unsent once the step-up is cancelled, a dialog close in the
 *  same task included, and otherwise marks the write as sent. */
export type Guard = <R>(work: () => Promise<R>) => () => Promise<R>;

type Method = "password" | "totp" | "passkey" | "oidc";
type Offer = readonly Method[];

const ENDED = { ok: false, status: 0, error: "step-up ended" } as const;

/** The reads `withStepUp` makes on its way to a step-up write. */
const READS: ReadonlySet<string | symbol> = new Set([
  "me",
  "stepUpPasskeyBegin",
  "oidcStartStepUp",
]);

/** `client` with its step-up writes run through `run` and `send`'s gate,
 *  for `withStepUp`, which calls them on the client it is given. A step-up
 *  call `blocked` answers true for, when its turn comes, rejects unsent; so
 *  does a read's answer, and an answer read after that reads as ended, so a
 *  helper resuming late opens no browser prompt. Every other method is the
 *  client's own, bound to it. */
function throughRun<C extends object>(
  client: C,
  run: Runner,
  blocked: () => boolean,
  gate: Gate,
): C {
  const stop = (): Promise<never> => Promise.reject(new Error("step-up ended"));
  return new Proxy(client, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop);
      if (typeof value !== "function") {
        return value;
      }
      const route = stepUpRoute(prop);
      const call = value as (...args: unknown[]) => unknown;
      if (route === undefined && !READS.has(prop)) {
        return call.bind(target);
      }
      if (route === undefined) {
        return (...args: unknown[]) =>
          blocked()
            ? stop()
            : Promise.resolve(call.apply(target, args)).then((v) =>
                blocked() ? stop() : typeof v === "object" && v !== null ? live(v, blocked) : v,
              );
      }
      const name = route === "step-up-code" ? "auth.step_up_code" : "auth.step_up";
      return (...args: unknown[]) =>
        run(
          name,
          send(
            gate,
            route,
            target as never,
            (route === "step-up-password" ? args[0] : args) as never,
          ),
        );
    },
  });
}

/** `answer`, reading as `ENDED` once `blocked` answers true. */
function live(answer: object, blocked: () => boolean): object {
  return new Proxy(answer, {
    get: (target, prop): unknown => Reflect.get(blocked() ? ENDED : target, prop),
  });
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
  /** Whether a close the flow did not ask for was accepted, as soon as it
   *  is: a native `close()` clears `open` before its close event. */
  dismissed(): boolean;
}

/**
 * Runs `action`; when the server asks for a recent sign-in, confirms it is
 * you with the methods the account holds and the host mounts, then runs
 * `action` once more. `action` gets a signal that aborts once the step-up is
 * cancelled, and a `Guard` for the work it hands a runner. The answer is
 * cancelled at that abort, except that a dialog close keeps the ok answer of
 * an `action` that returned or whose guarded write was sent.
 */
export function stepUp<T, C extends StepUpClient>(
  action: (cancelled: AbortSignal, guard: Guard) => Promise<Result<T>>,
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
  action: (cancelled: AbortSignal, guard: Guard) => Promise<Result<T>>,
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
  const latch = new AbortController();
  /** Settles the answer as cancelled, whatever wait is still pending. */
  const ending = Promise.withResolvers<StepUpAnswer<T>>();
  /** True while `action` runs: a dialog close then lets it answer. */
  let acting = false;
  /** Whether this run of `action` handed a guarded write, and whether its
   *  runner has sent it. */
  let write: "none" | "queued" | "sent" = "none";
  /** An ok answer `action` returned: a close after it still delivers it. */
  let committed: Result<T> | undefined;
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
    ending.resolve({ kind: "cancelled" });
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
  let ended: StepUpAnswer<T> | undefined;
  let refusal: Result<T> | undefined;
  let replay: Result<T> | undefined;

  // The host's abort closes the dialog even mid-press, with a runner,
  // request or passkey still pending: whatever that answers, no write,
  // retry or navigation starts after it. So does a close of the dialog.
  const blocked = (): boolean => {
    if (ui?.dismissed() === true) {
      latch.abort();
    }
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
    policy,
    alive: () => !blocked(),
    ...(recognise === undefined ? {} : { recognise }),
    withheld,
  });
  const through = throughRun(
    client,
    run,
    blocked,
    gate((why) => {
      ended = { kind: "failed", words: wordsFor(why) };
    }),
  );

  const guard: Guard =
    <R>(work: () => Promise<R>) =>
    (): Promise<R> => {
      if (blocked()) {
        return Promise.reject(new Error("step-up ended"));
      }
      write = "sent";
      return work();
    };
  const guarded: Guard = (work) => {
    write = "queued";
    return guard(work);
  };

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
    acting = true;
    write = "none";
    let answer: Result<T>;
    try {
      answer = await action(latch.signal, guarded);
    } finally {
      acting = false;
    }
    if (answer.ok) {
      committed = answer;
    }
    // A write the server took during a dialog close still shows its answer,
    // even while the access helper holds it.
    if (latch.signal.aborted) {
      ending.resolve(answer.ok ? { kind: "done", result: answer } : { kind: "cancelled" });
    }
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
    if (m.passkey_count > 0 && m.passkeys_available && webauthn && has("passkeys")) {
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
    return offered.length === 0 ? { kind: "failed", words: w["stepUp.none"] } : undefined;
  };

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
        ended = { kind: "failed", words: w["stepUp.none"] };
        return "cancel";
      }
      ui = stepUpDialog(offer);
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
        ended = {
          kind: "failed",
          words: kept === "https" ? w["stepUp.https"] : w["stepUp.signInPage"],
        };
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
    const said = passkeyMiss(miss, w);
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
      // The close event comes a task late: a write the host's runner frees
      // in between must already see the latch.
      const shut = new MutationObserver(() => {
        if (dismissed()) {
          latch.abort();
        }
      });
      shut.observe(f.dialog, { attributeFilter: ["open", "data-cp-leaving"] });
      f.dialog.addEventListener(
        "close",
        () => {
          shut.disconnect();
        },
        { once: true },
      );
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
        offer = next;
        draw(false);
        if (mode !== before) {
          draw(true);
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

  // A wait that never settles must not hold the answer past the end; a
  // running action holds it until its answer comes, unless the host ended
  // or the write it handed its runner never went.
  latch.signal.addEventListener(
    "abort",
    () => {
      if (committed !== undefined && signal?.aborted !== true) {
        ending.resolve({ kind: "done", result: committed });
      } else if (!acting || write === "queued") {
        ending.resolve({ kind: "cancelled" });
      }
    },
    { once: true },
  );
  try {
    return await Promise.race([flow(), ending.promise]);
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }

  async function flow(): Promise<StepUpAnswer<T>> {
    for (;;) {
      const out = await round();
      const end: StepUpAnswer<T> | undefined = blocked() ? { kind: "cancelled" } : ended;
      if (
        end?.kind === "cancelled" &&
        out?.kind === "done" &&
        out.result.ok &&
        signal?.aborted !== true
      ) {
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
