/**
 * step-up.ts — "Confirm it is you": runs a write that needs a recent
 * sign-in through `@cplieger/access`'s `withStepUp`, asking in one
 * `.cp-dialog` with the methods the account holds, as
 * docs/guide/screens.md "Step-up" lists them.
 * @module
 */

import {
  authCode,
  authReason,
  continuation,
  parseMeResponse,
  passkeySupport,
  withStepUp,
  type AuthErr,
  type MeResponse,
  type MethodsView,
  type Settled,
  type StateResponse,
  type StepUpClient,
  type StepUpMethod,
  type StepUpResult,
} from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, showError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { closeDialog, holdDialog, installDialogs } from "../../overlays/dialog/dialog.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { generic, passkeyMiss, retryAfter, unsent, type PasskeyMiss, type Said } from "./answer.js";
import { codeField, codeWords, sixDigits, using } from "./code.js";
import { accountForm, actionButton, forgetting, heading, passwordField } from "./dom.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import { returnPath } from "./resume.js";
import { runDirect, type AccountAction, type Runner } from "./run.js";
import {
  cycle,
  ENDED,
  holdFor,
  opens,
  partsOf,
  read,
  slot,
  untilEnded,
  type Hold,
  type ScreenOptions,
} from "./screen.js";
import { wordsOf } from "./words.js";
import { isHTML } from "../../core/realm/realm.js";

export interface StepUpOptions extends Omit<ScreenOptions, "search"> {
  /** The app's `@cplieger/access` client. */
  readonly client: StepUpClient;
  /** The sentence naming the action, such as "Revoking an API key needs a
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
   *  reads it with access's `continuation.take(location.search)`. */
  readonly resume?: unknown;
  /** Takes focus as the dialog closes. Default: what had focus as it
   *  opened. */
  readonly opener?: HTMLElement;
}

export type StepUpAnswer<T> =
  /** The action's own answer, after at most one step-up. */
  | { readonly kind: "done"; readonly result: Settled<T> }
  /** The person cancelled; nothing ran again. */
  | { readonly kind: "cancelled" }
  /** Single sign-on: the page is leaving, and the action did not run again. */
  | { readonly kind: "redirecting" }
  /** The step-up cannot go on, in `words`; `refusal` is the answer that
   *  ended it, such as a session that ended. */
  | { readonly kind: "failed"; readonly words: string; readonly refusal?: AuthErr };

type Offer = readonly StepUpMethod[];
type Choice = StepUpMethod | "cancel";

/** The order the dialog offers the methods in. */
const METHODS: Offer = ["password", "password_and_code", "totp", "passkey", "oidc"];
/** Those a person confirms with in a field, each in one of the dialog's modes. */
type Typed = Exclude<StepUpMethod, "passkey" | "oidc">;

/** How long `resume` waits for the return: a provider round trip that
 *  may include signing in there. */
const HOLD_MS = 600_000;

/** The single sign-on start's answer when the tab could not hold the action
 *  for the return: no request is sent. */
const UNHELD = unsent("continuation not held");

/** Who is signed in, read past `me()`: a question of a step-up names nobody for
 *  a page that has no account yet. */
const meOf = (c: StepUpClient): Promise<Settled<MeResponse | undefined>> =>
  c.request("GET", `${c.prefix}/me` as `/${string}`, {
    decoder: (body) => {
      const me = parseMeResponse(body);
      if (me === undefined) {
        throw new TypeError("not a me answer");
      }
      return me;
    },
  });

/** `client` as `withStepUp` calls it: its writes go through `run`, and
 *  once `blocked` answers true every call rejects, at once if it waits then,
 *  so no write or browser prompt follows. A single sign-on start returns to
 *  `back()`, whatever `withStepUp` asks. */
function stepUpCalls(
  client: StepUpClient,
  run: Runner,
  blocked: () => boolean,
  signal: AbortSignal,
  back: () => string | undefined,
): StepUpClient {
  const reads = async <T>(work: () => Promise<Settled<T>>): Promise<Settled<T>> => {
    const answer = await untilEnded(work, signal);
    if (blocked() || answer === ENDED) {
      throw new Error("step-up ended");
    }
    return answer;
  };
  const writes = <T>(name: AccountAction, work: () => Promise<T>): Promise<T> =>
    run(name, () => (blocked() ? Promise.reject(new Error("step-up ended")) : work()));
  return {
    prefix: client.prefix,
    request: (...call: Parameters<StepUpClient["request"]>) => reads(() => client.request(...call)),
    stepUpPasskeyBegin: () => reads(() => client.stepUpPasskeyBegin()),
    oidcStartStepUp: () => {
      const redirect = back();
      return redirect === undefined
        ? Promise.resolve(UNHELD)
        : reads(() => client.oidcStartStepUp({ redirect }));
    },
    stepUpPassword: (r) =>
      writes("auth.step_up", () =>
        r.code === undefined
          ? client.stepUpPassword(r)
          : using(r.code, () => client.stepUpPassword(r)),
      ),
    stepUpCode: (code) =>
      writes("auth.step_up_code", () => using(code, () => client.stepUpCode(code))),
    stepUpPasskeyFinish: (ceremony, credential) =>
      writes("auth.step_up", () => client.stepUpPasskeyFinish(ceremony, credential)),
  };
}

interface Dialog {
  /** The next press: a method, or "cancel" once the person closes it. */
  next(): Promise<Choice>;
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
 * access offers for this page and the host mounts, then runs `action` once more. `action` gets a
 * signal that aborts once the host's signal aborts or the dialog closes; a write it hands its
 * runner after that abort is the host's. An ok answer `action` returns still comes back after a
 * dialog close.
 */
export function stepUp<T>(
  action: (cancelled: AbortSignal) => Promise<Settled<T>>,
  options: StepUpOptions,
): Promise<StepUpAnswer<T>> {
  return confirmed(action, options, returnPath(options.redirect));
}

async function confirmed<T>(
  action: (cancelled: AbortSignal) => Promise<Settled<T>>,
  options: StepUpOptions,
  redirect: string,
): Promise<StepUpAnswer<T>> {
  const { client, signal } = options;
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const has = partsOf(options.parts);
  const provider = options.state?.oidc_provider ?? w.provider;
  const life = signal === undefined ? {} : { signal };
  // Aborts at the host's abort or the dialog's close.
  const latch = new AbortController();
  if (signal?.aborted === true) {
    return { kind: "cancelled" };
  }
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
  const dropped = new Set<StepUpMethod>();
  /** The press a later round's prompt answers with. */
  let chosen: Choice | undefined;
  /** The last press, whichever prompt took it. */
  let last: Choice | undefined;
  let offered: Offer = [];
  /** The account's code could confirm here, but the write asks for a full
   *  sign-in, which `withStepUp` never offers a code for. */
  let needsFull = false;
  /** Only this page kept a passkey out of the offer. */
  let hidden = false;
  const over = new AbortController();
  let ended: StepUpAnswer<T> | undefined;
  let refusal: AuthErr | undefined;
  /** The first refusal that asked for a step-up, which a later round replays. */
  let asked: Settled<T> | undefined;
  let replay: Settled<T> | undefined;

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
      return `${redirect}?continue=${continuation.put(options.resume, HOLD_MS)}`;
    } catch {
      return undefined;
    }
  };
  const through = stepUpCalls(client, run, blocked, latch.signal, back);

  // A later round replays the first refusal, so withStepUp reads `me()` and
  // asks again without sending the action a second time.
  const act = async (): Promise<Settled<T>> => {
    if (blocked()) {
      return unsent("step-up ended");
    }
    if (replay !== undefined) {
      const answer = replay;
      replay = undefined;
      return answer;
    }
    const answer = await action(latch.signal);
    if (!answer.ok && !latch.signal.aborted && authCode(answer) === "auth_recent_auth_required") {
      refusal = answer;
      asked = answer;
    }
    return answer;
  };

  /** What access offers for this page, `m`, that the host mounts and the
   *  browser can run, less the methods the server turned away. */
  const offerOf = async (m: MethodsView | undefined): Promise<Offer> => {
    const support = await untilEnded(() => passkeySupport(), latch.signal);
    if (blocked() || support === ENDED) {
      return [];
    }
    const mounted: Readonly<Record<StepUpMethod, boolean>> = {
      password: has("password"),
      password_and_code: has("password") && has("second-factor"),
      totp: has("second-factor"),
      passkey: has("passkeys") && support.webauthn,
      oidc: has("single-sign-on"),
    };
    const full = refusal !== undefined && authReason(refusal) === "full_sign_in";
    const held = (o: StepUpMethod): boolean | undefined =>
      o === "password_and_code" ? full && m?.step_up_with_code : m?.step_up.includes(o);
    const offer = METHODS.filter((o) => held(o) === true && mounted[o]);
    needsFull = offer.includes("totp") && full;
    hidden = offer.includes("passkey") && !passkeysWork("get");
    offered = offer.filter(
      (o) => !dropped.has(o) && !(o === "totp" && needsFull) && !(o === "passkey" && hidden),
    );
    return offered;
  };

  /** Offers what a fresh `me()` holds, less the dropped ways; failed
   *  when nothing is left. */
  const reoffer = async (d: Dialog): Promise<StepUpAnswer<T> | undefined> => {
    const me = await read(() => meOf(through));
    if (blocked()) {
      return { kind: "cancelled" };
    }
    if (!me.ok) {
      if (offered.length === 0) {
        d.say(generic(me, w));
      }
      return undefined;
    }
    const offer = await offerOf(me.data?.methods);
    if (blocked()) {
      return { kind: "cancelled" };
    }
    d.offer(offer, needsFull);
    if (dropped.has("password") && !offer.includes("password_and_code")) {
      d.say({ tone: "neutral", text: w["stepUp.secondFactorHeld"] });
    }
    return offered.length === 0 ? { kind: "failed", words: none() } : undefined;
  };

  const none = (): string =>
    w[hidden ? "passkey.refused" : needsFull ? "stepUp.fullSignInNone" : "stepUp.none"];

  const press = async (d: Dialog): Promise<Choice> => {
    const got = await d.next();
    last = blocked() ? "cancel" : got;
    return last;
  };

  /** Stops offering `m`, which the server turned away, and with a code the
   *  password beside it. */
  const drop = (d: Dialog, m: StepUpMethod): void => {
    dropped.add(m);
    if (m === "totp") {
      dropped.add("password_and_code");
    }
    offered = offered.filter((o) => !dropped.has(o));
    // Without another way, "another way" would be a dead end.
    d.offer(offered, needsFull && offered.length > 0);
  };

  const prompt = async (methods: MethodsView): Promise<Choice> => {
    const offer = await offerOf(methods);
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
  const refused = (d: Dialog, r: AuthErr): void => {
    const seconds = authCode(r) === "rate_limited" ? retryAfter(r) : undefined;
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
    miss: AuthErr | PasskeyMiss,
  ): StepUpAnswer<T> | "stale" | undefined => {
    // A passkey's step the server refused counts as any other refusal.
    const error =
      "kind" in miss && miss.kind === "failed" && typeof miss.error !== "string"
        ? miss.error
        : miss;
    if ("kind" in error) {
      missed(d, error);
      return undefined;
    }
    if (error === UNHELD) {
      d.say({ tone: "warning", text: w["stepUp.noStorage"] });
      return undefined;
    }
    switch (authCode(error)) {
      case "auth_invalid_credentials":
        d.fieldError("password", w["stepUp.wrong"]);
        return undefined;
      case "invalid_body":
        d.fieldError("code", w["stepUp.codeFormat"]);
        return undefined;
      case "auth_code_invalid":
        if (authReason(error) === "method_locked") {
          drop(d, "totp");
          d.say({
            tone: "danger",
            text: w["auth_code_invalid.method_locked"](offered.includes("passkey")),
          });
        } else {
          d.fieldError("code", codeWords(error, sixDigits(d.code()), w));
        }
        return undefined;
      case "auth_totp_disabled":
        // The password counts alone from now on.
        if (offered.includes("password_and_code")) {
          offered = [...offered, "password"];
        }
        drop(d, "totp");
        refused(d, error);
        return "stale";
      case "auth_passkeys_unavailable":
        drop(d, "passkey");
        break;
      case "not_found":
        // The identity is no longer linked at this provider.
        drop(d, "oidc");
        d.say({ tone: "danger", text: w.auth_oidc_unavailable });
        return undefined;
      case "auth_second_factor_required":
        if (authReason(error) !== "second_factor_held") {
          break;
        }
        drop(d, "oidc");
        drop(d, "password");
        return "stale";
      case "auth_required":
      case "auth_session_expired":
        return { kind: "failed", words: generic(error, w).text, refusal: error };
      default:
        break;
    }
    if (error.code === "account_mismatch") {
      return { kind: "failed", words: generic(error, w).text, refusal: error };
    }
    refused(d, error);
    return undefined;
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

  const navigate = opens(options);
  const round = async (): Promise<StepUpResult<T> | null> => {
    try {
      return await withStepUp(through, act, {
        prompt,
        password: () => Promise.resolve(blocked() ? null : (ui?.password() ?? null)),
        code: () => {
          const digits = blocked() || ui === undefined ? undefined : sixDigits(ui.code());
          return Promise.resolve(digits ?? null);
        },
        signal: latch.signal,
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

  /** The dialog, open from here on: its fields, its ways and its presses. */
  function stepUpDialog(first: Offer, firstFull: boolean): Dialog {
    // Ends at the dialog's close, so no handler, timer or confirm outlives it.
    const own = new AbortController();
    const until = {
      signal: signal === undefined ? own.signal : AbortSignal.any([signal, own.signal]),
    };
    const dialog = h("dialog", { class: "cp cp-dialog" });
    const form = accountForm();
    const head = h("header");
    const headline = heading(2, w["stepUp.title"]);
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
    const cancel = h("button", { class: "cp-button" }, w["security.cancel"]);
    cancel.type = "button";
    footer.append(cancel);
    form.append(head, body, footer);
    dialog.append(form);
    const fullLine = h("p", {}, w["stepUp.fullSignIn"]);
    fullLine.id = `${sentence.id}-full`;
    sentence.after(fullLine);
    const describe = (full: boolean, isBoth: boolean): void => {
      fullLine.textContent = w[isBoth ? "stepUp.both" : "stepUp.fullSignIn"];
      setAttr(fullLine, "hidden", full ? null : "");
      toggleId(dialog, "aria-describedby", fullLine.id, full);
    };
    describe(firstFull, first.includes("password_and_code"));
    const password = passwordField(
      { label: w["stepUp.password"], name: "password", autocomplete: "current-password" },
      w["password.show"],
    );
    enhanceReveal(password.reveal, password.input, until);
    const code = codeField({ label: w["stepUp.code"], help: w["stepUp.codeHelp"] });
    const methods = h("div", { class: "cp-stack" });
    methods.dataset["part"] = "methods";
    const rule = h("hr");
    const submit = actionButton(w["stepUp.confirm"], { primary: true, type: "submit" });
    const confirmSubmit = enhanceConfirm(submit, {
      busy: w["stepUp.busy"],
      done: false,
      ...until,
    });
    const toCode = actionButton(w["stepUp.useCode"]);
    const toPassword = actionButton(w["stepUp.usePassword"]);
    const passkey = actionButton(w["stepUp.usePasskey"], { icon: "key-round" });
    const confirmPasskey = enhanceConfirm(passkey, {
      busy: w["stepUp.passkeyBusy"],
      done: false,
      ...until,
    });
    const sso = actionButton(w["stepUp.useProvider"](provider), { icon: "log-in" });
    const confirmSso = enhanceConfirm(sso, { busy: w["stepUp.busy"], done: false, ...until });
    stack.append(password.root, code.root, rule, methods);
    forgetting(dialog, until.signal);
    footer.append(submit);
    let offer: Offer = first;
    let mode: Typed | undefined;
    const draw = (focus: boolean): void => {
      const fields = offer.filter((m): m is Typed => m !== "passkey" && m !== "oidc");
      if (mode === undefined || !fields.includes(mode)) {
        mode = fields[0];
      }
      setAttr(password.root, "hidden", mode === undefined || mode === "totp" ? "" : null);
      setAttr(code.root, "hidden", mode === undefined || mode === "password" ? "" : null);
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
        (mode === undefined ? lead : mode === "totp" ? code.input : password.input)?.focus();
      }
    };
    const swap = (to: "password" | "totp"): void => {
      mode = to;
      notices.clear();
      draw(true);
    };
    toCode.addEventListener(
      "click",
      () => {
        swap("totp");
      },
      until,
    );
    toPassword.addEventListener(
      "click",
      () => {
        swap("password");
      },
      until,
    );
    passkey.addEventListener(
      "click",
      () => {
        press(confirmPasskey, "passkey");
      },
      until,
    );
    sso.addEventListener(
      "click",
      () => {
        press(confirmSso, "oidc");
      },
      until,
    );
    for (const input of [password.input, code.input]) {
      input.addEventListener(
        "input",
        () => {
          clearError(input);
        },
        until,
      );
    }
    // What a press checked is what it sends: a host may reset the form in
    // the submit's own task, before the write reads it.
    let taken = { password: "", code: "" };
    form.addEventListener(
      "submit",
      () => {
        if (dismissed()) {
          return;
        }
        if (mode === undefined) {
          return;
        }
        const typed = { password: password.input.value, code: code.input.value };
        const wrong = [
          ...(mode !== "totp" && typed.password === ""
            ? [[password.input, w["stepUp.passwordEmpty"]] as const]
            : []),
          ...(mode !== "password" && sixDigits(typed.code) === undefined
            ? [[code.input, w["stepUp.codeFormat"]] as const]
            : []),
        ];
        for (const [input, text] of wrong) {
          showError(input, text);
        }
        if (wrong[0] !== undefined) {
          wrong[0][0].focus();
        } else if (press(confirmSubmit, mode)) {
          taken = typed;
        }
      },
      until,
    );

    let waiter: ((c: Choice) => void) | undefined;
    const queued: Choice[] = [];
    let endPress: ((ok: boolean) => void) | undefined;
    let hold: Hold | undefined;
    let closing = false;
    /** What had focus as the dialog opened: the browser's close gives it
     *  focus back. */
    let before: Element | null = null;
    const busy = (): boolean => endPress !== undefined;
    const dismissed = (): boolean =>
      !closing && (!dialog.open || dialog.hasAttribute("data-cp-leaving"));

    const deliver = (choice: Choice): void => {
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
    const press = (confirm: Confirm, choice: Choice): boolean => {
      if (busy() || hold?.active() === true || dismissed()) {
        return false;
      }
      notices.clear();
      setAttr(cancel, "aria-disabled", "true");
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
    cancel.addEventListener(
      "click",
      () => {
        if (!busy()) {
          closeDialog(dialog, "cancel");
        }
      },
      until,
    );
    holdDialog(dialog, busy, until);
    // An abort listener added to an aborted signal never runs: answer as
    // the abort would, with no dialog left open for good.
    if (signal?.aborted === true) {
      deliver("cancel");
    } else {
      dialog.addEventListener("close", () => {
        // The opener takes focus only from the dialog: from what is left
        // once it closes, or from where the browser's own close put it.
        const at = document.activeElement;
        const owned = at === null || at === document.body || at === before || dialog.contains(at);
        dialog.remove();
        own.abort();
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
          closeDialog(dialog, "cancel");
        },
        { once: true },
      );
      document.body.append(dialog);
      before = document.activeElement;
      dialog.showModal();
    }
    draw(true);

    return {
      next: (): Promise<Choice> =>
        new Promise<Choice>((resolve) => {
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
        cancel.removeAttribute("aria-disabled");
        end?.(false);
      },
      say(said: Said): void {
        notices.show(said.tone, said.text);
      },
      hold(seconds: number): void {
        hold = holdFor(
          seconds,
          notices,
          [submit, passkey, sso],
          { text: w.rate_limited, again: w["stepUp.again"] },
          until.signal,
        );
      },
      close(): void {
        closing = true;
        const end = endPress;
        endPress = undefined;
        end?.(true);
        closeDialog(dialog, "done");
      },
      offer(next: Offer, full: boolean): void {
        const before = mode;
        const lost = methods.contains(document.activeElement);
        offer = next;
        describe(full, offer.includes("password_and_code"));
        draw(false);
        if (mode !== before || (lost && !methods.contains(document.activeElement))) {
          draw(true);
          if (!dialog.contains(document.activeElement)) {
            cancel.focus();
          }
        }
      },
      password: () => taken.password,
      code: () => taken.code,
      fieldError(which, text): void {
        const input = which === "password" ? password.input : code.input;
        if (input.closest(".cp-field")?.hasAttribute("hidden") === true) {
          notices.show("danger", text);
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
      replay = asked;
    }
  }
}
