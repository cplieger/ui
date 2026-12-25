/**
 * step-up.ts — "Confirm it is you": runs a write that needs a recent
 * sign-in through `@cplieger/access`'s `withStepUp`, asking in one
 * `.cp-dialog` with the methods the account holds, as
 * docs/guide/screens.md "Step-up" lists them.
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, showError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { closeDialog, holdDialog, installDialogs } from "../../overlays/dialog/dialog.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h, setAttr } from "../../core/tree/tree.js";
import {
  aboutRequest,
  codeOf,
  generic,
  oidcOffWords,
  passkeyMiss,
  reasonOf,
  retryAfter,
  type Said,
} from "./answer.js";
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
import { accountForm, actionButton, heading, passwordField } from "./dom.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import { returnPath } from "./resume.js";
import { runDirect, type Runner } from "./run.js";
import {
  cycle,
  ENDED,
  holdFor,
  ingest,
  partsOf,
  read,
  slot,
  untilEnded,
  type Hold,
  type Policy,
  type ScreenOptions,
  type Slot,
} from "./screen.js";
import { PLAIN, secureTransport, send, type Gate } from "./send.js";
import { wordsOf } from "./words.js";
import { isHTML } from "../../core/realm/realm.js";

export interface StepUpOptions<C extends StepUpClient> extends Omit<ScreenOptions, "search"> {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: StepUpAccess<C>;
  /** The sentence naming the action, such as "Revoking a key needs a
   *  recent sign-in." */
  readonly reason: string;
  /** The app's `state()` answer, whose `oidc_provider` names "Use
   *  Authelia" (default "Use single sign-on"). */
  readonly state?: StateResponse;
  /** Where a single sign-on step-up comes back: a canonical path on this
   *  origin of at most 480 bytes, with no query, fragment, control byte,
   *  encoded separator or dot segment, else a `RangeError`. Default: this
   *  page's path. */
  readonly redirect?: string;
  /** A JSON value a single sign-on step-up holds for its return, which
   *  reads it with `access.continuation.take(location.search)`. */
  readonly resume?: unknown;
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

const STOPPED = { ok: false, status: 0, error: "step-up ended" } as const;

/** How long `resume` waits for the return: a provider round trip that
 *  may include signing in there. */
const HOLD_MS = 600_000;

/** The single sign-on start's answer when the tab could not hold the action
 *  for the return: no request is sent. */
const UNHELD: Refusal = { ok: false, status: 0, error: "continuation not held" };

/** The client `withStepUp` is handed: the calls `@cplieger/access`'s
 *  `withStepUp` makes, each on `client` itself. Its step-up writes go
 *  through `run` and `send`'s gate; a read rejects once `blocked` answers
 *  true, at once if it waits then, so no write or browser prompt follows it. A
 *  single sign-on start returns to `back()`, whatever `withStepUp` asks. */
function stepUpCalls<C extends object>(
  client: C,
  run: Runner,
  blocked: () => boolean,
  gate: Gate,
  back: () => string | undefined,
): C {
  const host = client as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const stop = (): Promise<never> => Promise.reject(new Error("step-up ended"));
  const read =
    (name: string) =>
    async (...args: unknown[]): Promise<unknown> => {
      const answer = await untilEnded(() => Promise.resolve(host[name]?.(...args)), gate.signal);
      return blocked() || answer === ENDED ? stop() : answer;
    };
  const calls = {
    me: read("me"),
    stepUpPasskeyBegin: read("stepUpPasskeyBegin"),
    oidcStartStepUp: () => {
      const redirect = back();
      return redirect === undefined
        ? Promise.resolve(UNHELD)
        : read("oidcStartStepUp")({ redirect });
    },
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
  /** `full`: the code is held but cannot confirm this write. */
  offer(methods: Offer, full: boolean): void;
  readonly password: () => string;
  readonly code: () => string;
  fieldError(which: "password" | "code", text: string): void;
  say(said: Said): void;
  hold(seconds: number): void;
  close(): void;
}

/**
 * Runs `action`; when the server asks for a recent sign-in, confirms it is you with the methods
 * the account holds, the host mounts and `withStepUp` accepts, then runs `action` once more.
 * `action` gets a signal that aborts once the host's signal aborts or the dialog closes; a write it
 * hands its runner after that abort is the host's. An ok answer `action` returns still comes back
 * after a dialog close. On a page `secureTransport` refuses, nothing runs and it fails with
 * `auth_https_required`.
 */
export function stepUp<T, C extends StepUpClient>(
  action: (cancelled: AbortSignal) => Promise<Result<T>>,
  options: StepUpOptions<C>,
): Promise<StepUpAnswer<T>> {
  const redirect = returnPath(options.redirect);
  const policy = ingest(options.state);
  return stepUpOn(action, { ...options, redirect }, () => policy);
}

/**
 * @internal `stepUp`, reading the state through `policy` for the
 * provider's name, so a screen's later read counts. `options.redirect`
 * is `returnPath`'s.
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
  const redirect = options.redirect ?? location.pathname;
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const has = partsOf(options.parts);
  /** The state now, when it holds every field; `null` does not. */
  const stated = (): StateResponse | undefined => {
    const p = policy();
    return p.kind === "valid" ? p.state : undefined;
  };
  const provider = stated()?.oidc_provider ?? w.provider;
  const life = signal === undefined ? {} : { signal };
  // Aborts at the host's abort or the dialog's close.
  const latch = new AbortController();
  if (signal?.aborted === true || operation?.signal.aborted === true) {
    return { kind: "cancelled" };
  }
  if (!secureTransport()) {
    return { kind: "failed", words: w["stepUp.https"], refusal: PLAIN };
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
    options.opener ?? (isHTML(document.activeElement) ? document.activeElement : undefined);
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
  /** The account's code could confirm here, but the write asks for a full
   *  sign-in, which `withStepUp` never offers a code for. */
  let needsFull = false;
  /** Only this page kept a passkey out of the offer. */
  let hidden = false;
  /** The last methods read hold a password lock: access answers a locked
   *  password, right or not, as plain `auth_invalid_credentials`. */
  let passwordLocked = false;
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
  /** The return path, naming the continuation that holds `resume`, or
   *  undefined when the tab cannot hold it, so single sign-on does not leave. */
  const back = (): string | undefined => {
    if (options.resume === undefined) {
      return redirect;
    }
    try {
      return `${redirect}?continue=${access.continuation.put(options.resume, HOLD_MS)}`;
    } catch {
      return undefined;
    }
  };
  // A page that is not HTTPS sends no proof: access refuses each.
  const through = stepUpCalls(
    client,
    run,
    blocked,
    {
      signal: latch.signal,
      withheld: () => {
        ended = { kind: "failed", words: w["stepUp.https"] };
      },
    },
    back,
  );

  // A later round replays the first refusal, so withStepUp reads `me()` and
  // asks again without sending the action a second time.
  const act = async (): Promise<Result<T>> => {
    if (blocked()) {
      return refusal ?? STOPPED;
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

  /** What `m` and this page offer, within `accepted` when a prompt names it. */
  const offerOf = async (m: MethodsView, accepted?: Offer): Promise<Offer> => {
    const support =
      webauthn === undefined
        ? await untilEnded(() => access.passkeySupport(), latch.signal)
        : { webauthn };
    if (blocked() || support === ENDED) {
      return [];
    }
    webauthn = support.webauthn;
    passwordLocked = m.locks.some((l) => l.method === "password" && (l.untrusted || l.trusted));
    const offer: Method[] = [];
    if (m.password && m.password_login && m.password_step_up !== false && has("password")) {
      offer.push("password");
    }
    const held = m.totp?.usable === true && has("second-factor");
    needsFull = held && refusal?.ok === false && reasonOf(refusal) === "full_sign_in";
    if (held && !needsFull) {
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
    offered = offer.filter((o) => (accepted?.includes(o) ?? true) && !dropped.has(o));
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
    d.offer(offer, needsFull);
    return offered.length === 0 ? { kind: "failed", words: none() } : undefined;
  };

  const none = (): string =>
    w[hidden ? "passkey.untrusted" : needsFull ? "stepUp.fullSignInNone" : "stepUp.none"];

  const press = async (d: Dialog): Promise<StepUpChoice> => {
    const got = await d.next();
    last = blocked() ? "cancel" : got;
    return last;
  };

  /** Stops offering `m`, which the server turned away. */
  const drop = (d: Dialog, m: Method): void => {
    dropped.add(m);
    offered = offered.filter((o) => o !== m);
    d.offer(offered, needsFull);
  };

  const prompt = async (methods: MethodsView, accepted: Offer): Promise<StepUpChoice> => {
    const offer = await offerOf(methods, accepted);
    if (blocked()) {
      return "cancel";
    }
    if (ui === undefined) {
      if (offer.length === 0) {
        ended = { kind: "failed", words: none() };
        return "cancel";
      }
      const opened = stepUpDialog(offer, needsFull);
      ui = opened;
      whenRefused(() => {
        if (ui === opened) {
          drop(opened, "passkey");
        }
      }, over.signal);
      return press(ui);
    }
    ui.offer(offer, needsFull);
    const pressed = chosen;
    chosen = undefined;
    if (pressed !== undefined && (pressed === "cancel" || offer.includes(pressed))) {
      return pressed;
    }
    ui.idle();
    return press(ui);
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
    if (error === UNHELD) {
      d.say({ tone: "warning", text: w["stepUp.noStorage"] });
      return undefined;
    }
    switch (codeOf(error)) {
      case "auth_invalid_credentials":
        d.fieldError("password", w[passwordLocked ? "stepUp.wrongOrLocked" : "stepUp.wrong"]);
        return undefined;
      case "auth_bad_request":
        if (aboutRequest(error)) {
          refused(d, error);
        } else {
          d.fieldError("code", w["stepUp.codeFormat"]);
        }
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
      case "auth_oidc_unavailable":
        d.say({ tone: "danger", text: oidcOffWords(error, w) });
        return undefined;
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
        redirect,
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
    readonly sentence: HTMLElement;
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
    const dialog = h("dialog", { class: "cp-dialog" });
    const form = accountForm();
    const head = h("header");
    const headline = heading(2, title);
    head.append(headline);
    dialog.setAttribute("aria-labelledby", headline.id);
    const body = h("div", { class: "cp-dialog-body" });
    const stack = h("div", { class: "cp-stack" });
    const sentence = h("p", {}, options.reason);
    sentence.id = `${headline.id}-reason`;
    toggleId(dialog, "aria-describedby", sentence.id, true);
    const notices = slot(h("div"));
    notices.root.dataset["part"] = "notice";
    stack.append(sentence, notices.root);
    body.append(stack);
    const footer = h("footer");
    const cancel = h("button", { class: "cp-button" }, w["stepUp.cancel"]);
    cancel.type = "button";
    footer.append(cancel);
    form.append(head, body, footer);
    dialog.append(form);
    return { dialog, form, stack, sentence, notices, footer, cancel, own, until };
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
      setAttr(f.cancel, "aria-disabled", "true");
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

  function stepUpDialog(first: Offer, firstFull: boolean): Dialog {
    const f = frame(w["stepUp.title"]);
    const fullLine = h("p", {}, w["stepUp.fullSignIn"]);
    fullLine.id = `${f.sentence.id}-full`;
    f.sentence.after(fullLine);
    const describe = (full: boolean): void => {
      setAttr(fullLine, "hidden", full ? null : "");
      toggleId(f.dialog, "aria-describedby", fullLine.id, full);
    };
    describe(firstFull);
    const password = passwordField(
      { label: w["stepUp.password"], name: "password", autocomplete: "current-password" },
      w["password.show"],
    );
    enhanceReveal(password.reveal, password.input, f.until);
    const code = codeField({ label: w["stepUp.code"], help: w["stepUp.codeHelp"] });
    const methods = h("div", { class: "cp-stack" });
    methods.dataset["part"] = "methods";
    const rule = h("hr");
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
      setAttr(password.root, "hidden", mode !== "password" ? "" : null);
      setAttr(code.root, "hidden", mode !== "totp" ? "" : null);
      setAttr(submit, "hidden", mode === undefined ? "" : null);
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
      setAttr(rule, "hidden", mode === undefined || others.length === 0 ? "" : null);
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
      offer(next: Offer, full: boolean): void {
        const before = mode;
        const lost = methods.contains(document.activeElement);
        offer = next;
        describe(full);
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
