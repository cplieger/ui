/**
 * pending.ts — the steps of a sign-in that needs more after its first
 * factor: a second factor, a credential of the person's
 * own after a temporary password, or a second factor set up there and
 * then. The ticket lives in this closure only, and each answer's newer
 * ticket replaces it.
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { clearError, showError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { h, setAttr } from "../../core/tree/tree.js";
import {
  checkLength,
  codeOf,
  generic,
  passkeyMiss,
  passwordMisfit,
  passwordWords,
  reasonOf,
  retryAfter,
  type Said,
} from "./answer.js";
import type {
  EnrolmentOutcome,
  PasswordAnswer,
  PasswordLength,
  Pending,
  PendingAccess,
  PendingClient,
  PendingMethod,
  PendingPasskeyOutcome,
  Refusal,
  Result,
  SignInOutcome,
  SignedIn,
  TotpBegin,
} from "./client.js";
import { codeField, groupedField, recoveryCode, sixDigits } from "./code.js";
import { accountForm, actionButton, heading, passwordField, sketch, type Field } from "./dom.js";
import { authenticatorKey, showRecoveryCode } from "./factor.js";
import { noteRefusal, passkeysWork, whenRefused, type PasskeyUse } from "./passkey-page.js";
import type { AccountAction, Runner } from "./run.js";
import { cycle, holdFor, read, type AccountPart, type Hold, type Slot } from "./screen.js";
import { send as dispatch, sendable, watched } from "./send.js";
import type { AccountWords } from "./words.js";
import { isTag } from "../../core/realm/realm.js";

interface PendingContext<C extends PendingClient> {
  readonly client: C;
  readonly access: PendingAccess<C>;
  readonly words: AccountWords;
  readonly run: Runner;
  /** Where the step draws, in place of the sign-in form. */
  readonly body: HTMLElement;
  readonly notices: Slot;
  /** The browser can run a passkey ceremony. */
  readonly webauthn: boolean;
  /** The username signing in, kept with a password the person chooses.
   *  Absent where the screen does not know it, an invite's: the browser
   *  then keeps no password a step chooses. */
  readonly username?: string;
  /** The bounds of a password the person chooses. */
  readonly passwordLength: PasswordLength;
  /** Draws "This app needs HTTPS" in place of the step: access refused a
   *  step for want of HTTPS, or the page is not HTTPS. */
  readonly https: () => void;
  /** Whether the host mounts a part: a method of a part left out is never
   *  offered, whatever the ticket lists. */
  readonly has: (p: AccountPart) => boolean;
  readonly finish: (signedIn: SignedIn) => void;
  /** Marks the screen's sign-in taken, the moment a step's answer signs
   *  in: before the password is kept and before the recovery code shows. */
  readonly take: () => void;
  /** Back to the sign-in form, saying why. */
  readonly restart: (said?: Said) => void;
  /** Ends when the screen takes `body` back to draw in it. */
  readonly loan?: AbortSignal;
  /** A creating screen's: an enrolment finish refused for the attempt
   *  itself (`auth_setup_token_required`, `auth_setup_complete`,
   *  `auth_username_taken`, `auth_registration_closed`,
   *  `auth_registration_full`, each of which spends the ticket) ends the
   *  step and hands its refusal here. Absent, it reads as any refusal. */
  readonly ended?: (r: Refusal) => void;
  /** Registration's: an enrolment that left the account waiting for an
   *  administrator ends the step here. Absent, it restarts saying so. */
  readonly waiting?: () => void;
  /** Aborts once the screen took a sign-in, by this step or another way:
   *  the step then sends nothing and draws nothing. */
  readonly handed: AbortSignal;
  /** The screen's own life. */
  readonly signal?: AbortSignal;
}

type Answer = SignInOutcome | EnrolmentOutcome;

/** An answer that ends the step's cycle: a session, or an account left
 *  waiting. A replaced temporary password ends on the sign-in form. */
const ends = (a: Answer): boolean => "signed_in" in a || "waiting_approval" in a;

/** Which credential replaced a temporary password. */
type SetBy = "password" | "passkey";

/** The part whose routes a pending method sends to. */
const partOf = (m: PendingMethod): AccountPart =>
  m === "password" ? "password" : m === "passkey" ? "passkeys" : "second-factor";

/** What a sent step is, so its refusal marks the right field. */
interface Sent {
  readonly method: PendingMethod;
  readonly input?: HTMLInputElement;
  /** The words for a value the server could not read. */
  readonly format?: string;
  readonly hold?: readonly HTMLElement[];
}

/** A password answer as a step's: a bare session is signed in. */
export function stepOf(d: PasswordAnswer): SignInOutcome {
  return "pending" in d || "signed_in" in d || "credential_set" in d ? d : { signed_in: d };
}

/** Takes the answer of a sign-in's first step; a `pending` one draws its
 *  step in `x.body`. */
export function continueSignIn<C extends PendingClient>(
  x: PendingContext<C>,
  answer: Answer,
): void {
  const { client, access, words: w, notices } = x;
  // A restart hands `x.body` back to the screen, so it ends the attempt:
  // every listener, timer and answer of it runs on `signal`.
  const over = new AbortController();
  const signal = AbortSignal.any(
    [over.signal, x.loan, x.signal].filter((s): s is AbortSignal => s !== undefined),
  );
  const life = { signal };
  const { take, finish: hand, handed: handedOn } = x;
  const stop = AbortSignal.any([signal, handedOn]);
  let current: Pending | undefined;
  let hold: Hold | undefined;
  const held = (): boolean => handedOn.aborted || hold?.active() === true;
  const gate = watched({ signal: stop });
  const ended = (): boolean => stop.aborted;
  const restart = (said?: Said): void => {
    over.abort();
    x.restart(said);
  };

  const useOf = (p: Pending): PasskeyUse => (p.next === "second_factor" ? "get" : "create");
  const passkeys = (p: Pending): boolean => x.webauthn && passkeysWork(useOf(p));
  const can = (p: Pending, m: PendingMethod): boolean => {
    if (!x.has(partOf(m))) {
      return false;
    }
    switch (p.next) {
      case "second_factor":
        return m === "totp"
          ? sendable(client, "pending-code")
          : m === "recovery_code"
            ? sendable(client, "recovery-code")
            : m === "passkey" && passkeys(p) && access.loginSecondPasskey !== undefined;
      case "set_credential":
        return m === "password"
          ? sendable(client, "set-credential")
          : m === "passkey" && passkeys(p) && access.loginSetPasskey !== undefined;
      case "enrol":
        return m === "totp"
          ? sendable(client, "pending-totp-begin") && sendable(client, "pending-totp-finish")
          : m === "passkey" && passkeys(p) && access.pendingPasskey !== undefined;
    }
  };
  /** The step's methods this page can run, in the server's order. */
  const runnable = (p: Pending): PendingMethod[] => p.methods.filter((m) => can(p, m));

  const attempt = async <T>(name: AccountAction, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await x.run(name, work);
    } catch {
      return null;
    }
  };

  const recoveryOf = (a: Answer): string | undefined =>
    "pending" in a
      ? undefined
      : "waiting_approval" in a
        ? a.recovery_code
        : "credential_set" in a
          ? a.credential_set.recovery_code
          : a.signed_in.recovery_code;

  /** Takes a step's answer. A sign-in is taken however the attempt
   *  ended, since the server already made its session, and a replaced
   *  temporary password still draws the form saying so unless the screen
   *  handed on or ended, since the temporary one no longer works. Once
   *  the attempt ended, a next step or a wait for approval is dropped. The
   *  recovery code an answer carries is shown either way, as that answer
   *  is the code's one showing. `set` names the credential a
   *  `credential_set` answer wrote. */
  const took = async (a: Answer, set: SetBy = "password"): Promise<void> => {
    const code = recoveryOf(a);
    if ("credential_set" in a) {
      if (code !== undefined) {
        await showRecoveryCode(code, w);
      }
      if (!handedOn.aborted && x.signal?.aborted !== true) {
        restart({ tone: "success", text: w["pending.credentialSet"](set) });
      }
      return;
    }
    if ("signed_in" in a) {
      take();
      if (code !== undefined) {
        await showRecoveryCode(code, w);
      }
      if (x.signal?.aborted !== true) {
        hand(a.signed_in);
      }
      return;
    }
    if (ended()) {
      if (code !== undefined) {
        await showRecoveryCode(code, w);
      }
      return;
    }
    if ("pending" in a) {
      notices.clear();
      show(a.pending);
      return;
    }
    if (code !== undefined) {
      await showRecoveryCode(code, w);
    }
    if (ended()) {
      return;
    }
    if (x.waiting === undefined) {
      restart({ tone: "neutral", text: w["pending.waiting"] });
    } else {
      over.abort();
      x.waiting();
    }
  };

  /** Draws `p` without `method`, saying why; back to the form when no
   *  method is left. */
  const drop = (method: PendingMethod, said: Said): void => {
    if (current === undefined) {
      return;
    }
    const p = { ...current, methods: current.methods.filter((m) => m !== method) };
    if (runnable(p).length === 0) {
      restart(said);
      return;
    }
    show(p);
    notices.show(said.tone, said.text);
  };

  /** Takes a passkey `button` the page can no longer run off the step,
   *  keeping the rest of it as it is, an enrolment's key included. */
  const retire = (button: HTMLButtonElement): void => {
    if (current === undefined || !button.isConnected) {
      return;
    }
    const methods = runnable(current);
    if (methods.length === 0) {
      restart({ tone: "danger", text: w["passkey.refused"] });
      return;
    }
    const focused = document.activeElement === button;
    if (current.next === "second_factor" && button.dataset["variant"] !== "quiet") {
      secondFactor(current, methods);
      return;
    }
    if (isTag(button.previousElementSibling, "hr")) {
      button.previousElementSibling.remove();
    }
    button.remove();
    if (focused) {
      x.body.querySelector<HTMLElement>("input, button")?.focus();
    }
  };

  const mark = (input: HTMLInputElement | undefined, words: string, tone: Said["tone"]): void => {
    if (input === undefined) {
      notices.show(tone, words);
      return;
    }
    showError(input, words);
    input.focus();
    input.select();
  };

  const refused = (r: Refusal, at: Sent): void => {
    const reason = reasonOf(r);
    switch (codeOf(r)) {
      case "auth_token_invalid":
        restart({ tone: "warning", text: w["pending.timedOut"] });
        return;
      case "auth_bad_request":
        mark(at.input, at.format ?? generic(r, w).text, "danger");
        return;
      case "auth_code_invalid": {
        if (reason === "method_locked") {
          const passkey = current !== undefined && runnable(current).includes("passkey");
          drop(at.method, {
            tone: "danger",
            text:
              at.method === "recovery_code"
                ? w["pending.recoveryLocked"](passkey)
                : w["auth_code_invalid.method_locked"](passkey),
          });
          return;
        }
        mark(
          at.input,
          reason === "code_reused"
            ? w["auth_code_invalid.code_reused"]
            : w["auth_code_invalid.code_invalid"],
          "danger",
        );
        return;
      }
      case "auth_rate_limited": {
        const seconds = retryAfter(r);
        if (seconds === undefined || seconds <= 0) {
          notices.show("warning", w["auth_rate_limited.later"]);
          return;
        }
        hold = holdFor(
          seconds,
          notices,
          at.hold ?? [],
          { text: w.auth_rate_limited, again: w["signIn.again"] },
          stop,
        );
        return;
      }
      case "auth_totp_disabled":
        drop("totp", { tone: "warning", text: w.auth_totp_disabled });
        return;
      case "auth_second_factor_unavailable":
        notices.show("warning", w["pending.unavailable"]);
        return;
      case "auth_password_rejected":
        mark(at.input, passwordWords(r, w, x.passwordLength), "danger");
        return;
      case "auth_password_login_disabled":
        drop("password", { tone: "neutral", text: w["pending.passwordOff"] });
        return;
      case "auth_https_required":
        over.abort();
        x.https();
        return;
      case "auth_origin_refused":
        notices.show("danger", w.auth_origin_refused);
        return;
      case "auth_forbidden":
        if (reason === "no_usable_method") {
          restart({ tone: "danger", text: w["signIn.noUsableMethod"] });
          return;
        }
        notices.show("danger", generic(r, w).text);
        return;
      case "auth_setup_token_required":
      case "auth_setup_complete":
      case "auth_username_taken":
      case "auth_registration_closed":
      case "auth_registration_full":
        if (x.ended !== undefined) {
          over.abort();
          x.ended(r);
          return;
        }
        break;
      default:
        break;
    }
    const said = generic(r, w);
    notices.show(said.tone, said.text);
  };

  /** Sends one step on `confirm`'s cycle and takes its answer. */
  const send = async (
    confirm: Confirm,
    name: AccountAction,
    call: () => Promise<Result<Answer>>,
    at: Sent,
    kept?: () => Promise<void>,
  ): Promise<void> => {
    if (held()) {
      return;
    }
    notices.clear();
    gate.clear();
    const got = await cycle(
      confirm,
      () => attempt(name, call),
      (a) => a?.ok === true && ends(a.data),
      (a) => {
        if (a?.ok === true && "signed_in" in a.data) {
          take();
        }
      },
    );
    if (got === undefined) {
      return;
    }
    const a = got.answer;
    if (a?.ok === true) {
      if ("signed_in" in a.data || "credential_set" in a.data) {
        await kept?.();
      }
      await took(a.data);
    } else if (ended()) {
      return;
    } else if (gate.why() !== undefined) {
      over.abort();
      x.https();
    } else if (a === null) {
      notices.show("danger", w["generic.server"]);
    } else {
      refused(a, at);
    }
  };

  /** A button that runs a passkey step. */
  const passkeyButton = (
    text: string,
    primary: boolean,
    name: AccountAction,
    ceremony: () => Promise<PendingPasskeyOutcome>,
    set?: SetBy,
  ): HTMLButtonElement => {
    const button = actionButton(text, { icon: "key-round", primary });
    const confirm = enhanceConfirm(button, {
      busy: w["pending.passkeyBusy"],
      done: w["pending.done"],
      ...life,
    });
    whenRefused(() => {
      retire(button);
    }, signal);
    button.addEventListener(
      "click",
      () => {
        if (held()) {
          return;
        }
        notices.clear();
        void cycle(
          confirm,
          () => attempt(name, () => ceremony().then(noteRefusal)),
          (o) => o?.kind === "answered" && ends(o.result),
          (o) => {
            if (o?.kind === "answered" && "signed_in" in o.result) {
              take();
            }
          },
        ).then(async (got) => {
          if (got === undefined) {
            return;
          }
          const o = got.answer;
          if (ended()) {
            if (o?.kind === "answered") {
              await took(o.result, set);
            }
            return;
          }
          if (o === null) {
            notices.show("danger", w["generic.server"]);
          } else if (o.kind === "answered") {
            await took(o.result, set);
          } else {
            const said = passkeyMiss(o, w);
            if (said !== undefined && "ok" in said) {
              refused(said, { method: "passkey", hold: [button] });
            } else if (said !== undefined) {
              notices.show(said.tone, said.text);
            }
          }
        });
      },
      life,
    );
    return button;
  };

  const quiet = (text: string, then: () => void): HTMLButtonElement => {
    const b = h("button", { class: "cp-button" }, text);
    b.type = "button";
    b.dataset["variant"] = "quiet";
    b.addEventListener(
      "click",
      () => {
        if (!handedOn.aborted) {
          then();
        }
      },
      life,
    );
    return b;
  };

  const startAgain = (): HTMLButtonElement =>
    quiet(w["pending.startAgain"], () => {
      restart();
    });

  /** A form of one field and its submit; `send` runs on a valid value. */
  const oneField = (
    f: Field,
    submitWords: { readonly text: string; readonly busy: string },
    onSubmit: (submit: HTMLButtonElement, confirm: Confirm) => void,
  ): { readonly form: HTMLFormElement; readonly submit: HTMLButtonElement } => {
    const form = accountForm("cp-stack");
    f.input.enterKeyHint = "done";
    const submit = actionButton(submitWords.text, { primary: true, type: "submit" });
    const confirm = enhanceConfirm(submit, {
      busy: submitWords.busy,
      done: w["pending.done"],
      ...life,
    });
    f.input.addEventListener(
      "input",
      () => {
        clearError(f.input);
      },
      life,
    );
    form.append(f.root, submit);
    // On the screen's life, not the attempt's: an ended step stays drawn
    // until the screen's read answers, and its form must not fall back to
    // the browser's own submit, which puts the code in the address.
    form.addEventListener(
      "submit",
      () => {
        if (!ended() && !held()) {
          onSubmit(submit, confirm);
        }
      },
      x.signal === undefined ? {} : { signal: x.signal },
    );
    return { form, submit };
  };

  const codeForm = (run: (code: string) => () => Promise<Result<Answer>>): HTMLElement => {
    const f = codeField({ label: w["pending.code"], help: w["pending.codeHelp"] });
    const { form } = oneField(
      f,
      { text: w["pending.continue"], busy: w["pending.busy"] },
      (submit, confirm) => {
        const code = sixDigits(f.input.value);
        if (code === undefined) {
          mark(f.input, w["stepUp.codeFormat"], "danger");
          return;
        }
        void send(confirm, "auth.sign_in_code", run(code), {
          method: "totp",
          input: f.input,
          format: w["stepUp.codeFormat"],
          hold: [submit],
        });
      },
    );
    return form;
  };

  const secondFactor = (
    p: Pending,
    methods: readonly PendingMethod[],
    use?: PendingMethod,
  ): void => {
    const totp = sendable(client, "pending-code");
    const recovery = sendable(client, "recovery-code");
    const second = access.loginSecondPasskey;
    const chosen =
      use ?? (["totp", "passkey", "recovery_code"] as const).find((m) => methods.includes(m));
    const nodes: Node[] = [];
    let focus: HTMLElement | undefined;
    if (chosen === "totp" && totp) {
      const form = codeForm((code) =>
        dispatch(gate, "pending-code", client, { ticket: p.ticket, code }),
      );
      nodes.push(form);
      focus = form.querySelector("input") ?? undefined;
    } else if (chosen === "recovery_code" && recovery) {
      const f = groupedField(
        { label: w["pending.recovery"], help: w["pending.recoveryHelp"] },
        signal,
      );
      const { form } = oneField(
        f,
        { text: w["pending.continue"], busy: w["pending.busy"] },
        (submit, confirm) => {
          const code = recoveryCode(f.input.value);
          if (code === undefined) {
            mark(f.input, w["pending.recoveryFormat"], "danger");
            return;
          }
          void send(
            confirm,
            "auth.sign_in_recovery_code",
            dispatch(gate, "recovery-code", client, { ticket: p.ticket, code }),
            {
              method: "recovery_code",
              input: f.input,
              format: w["pending.recoveryFormat"],
              hold: [submit],
            },
          );
        },
      );
      nodes.push(form);
      focus = f.input;
    } else if (chosen === "passkey" && second !== undefined) {
      const button = passkeyButton(
        w["pending.usePasskey"],
        true,
        "auth.sign_in_second_passkey",
        () => second(client, p.ticket),
      );
      nodes.push(h("p", {}, w["pending.passkeyLine"]), button);
      focus = button;
    }
    const others = h("div", { class: "cp-cluster" });
    for (const m of methods) {
      if (m === chosen) {
        continue;
      }
      if (m === "passkey" && second !== undefined) {
        const b = passkeyButton(w["pending.usePasskey"], false, "auth.sign_in_second_passkey", () =>
          second(client, p.ticket),
        );
        b.dataset["variant"] = "quiet";
        others.append(b);
      } else if (m === "recovery_code") {
        others.append(
          quiet(w["pending.useRecovery"], () => {
            notices.clear();
            secondFactor(p, methods, "recovery_code");
          }),
        );
      } else if (m === "totp") {
        others.append(
          quiet(w["pending.useCode"], () => {
            notices.clear();
            secondFactor(p, methods, "totp");
          }),
        );
      }
    }
    others.append(startAgain());
    nodes.push(others);
    draw(nodes, focus);
  };

  const setCredential = (p: Pending, methods: readonly PendingMethod[]): void => {
    const setPasskey = access.loginSetPasskey;
    const name = x.username;
    const title = heading(2, w["pending.choose"]);
    const nodes: Node[] = [title, h("p", {}, w["pending.chooseLine"])];
    let focus: HTMLElement | undefined;
    if (methods.includes("password") && sendable(client, "set-credential")) {
      const f = passwordField(
        {
          label: w["pending.newPassword"],
          name: "new_password",
          autocomplete: "new-password",
          help: w["setup.passwordHelp"](x.passwordLength.min, x.passwordLength.max),
        },
        w["password.show"],
      );
      enhanceReveal(f.reveal, f.input, life);
      checkLength(f.input, x.passwordLength, w, life);
      const { form } = oneField(
        f,
        { text: w["pending.save"], busy: w["pending.saveBusy"] },
        (submit, confirm) => {
          const password = f.input.value;
          const misfit =
            password === ""
              ? w["pending.newPasswordEmpty"]
              : passwordMisfit(password, x.passwordLength, w);
          if (misfit !== undefined) {
            mark(f.input, misfit, "danger");
            return;
          }
          void send(
            confirm,
            "auth.sign_in_set_password",
            dispatch(gate, "set-credential", client, { ticket: p.ticket, password }),
            { method: "password", input: f.input, hold: [submit] },
            name === undefined ? undefined : () => access.storePasswordCredential(name, password),
          );
        },
      );
      nodes.push(form);
      focus = f.input;
    }
    if (methods.includes("passkey") && setPasskey !== undefined) {
      const alone = focus === undefined;
      if (!alone) {
        nodes.push(h("hr"));
      }
      const button = passkeyButton(
        alone ? w["pending.registerPasskey"] : w["pending.registerInstead"],
        alone,
        "auth.sign_in_set_passkey",
        () => setPasskey(client, p.ticket),
        "passkey",
      );
      nodes.push(button);
      focus ??= button;
    }
    const foot = h("div", { class: "cp-cluster" });
    foot.append(startAgain());
    nodes.push(foot);
    draw(nodes, focus);
  };

  const enrol = (p: Pending, methods: readonly PendingMethod[]): void => {
    const totp = sendable(client, "pending-totp-begin") && sendable(client, "pending-totp-finish");
    const enrolPasskey = access.pendingPasskey;
    const title = heading(2, p.recovered === true ? w["pending.recovered"] : w["pending.enrol"]);
    title.tabIndex = -1;
    const nodes: Node[] = [title, h("p", {}, w["pending.enrolLine"])];
    if (p.recovered === true) {
      nodes.push(h("p", {}, w["pending.recoveredLine"]));
    }
    let slotForKey: HTMLElement | undefined;
    if (methods.includes("totp") && totp) {
      slotForKey = h("div", { class: "cp-stack" });
      nodes.push(slotForKey);
    }
    let passkey: HTMLButtonElement | undefined;
    if (methods.includes("passkey") && enrolPasskey !== undefined) {
      const alone = slotForKey === undefined;
      if (!alone) {
        nodes.push(h("hr"));
      }
      passkey = passkeyButton(w["pending.registerPasskey"], alone, "auth.enrol_passkey", () =>
        enrolPasskey(client, p.ticket),
      );
      nodes.push(passkey);
    }
    const foot = h("div", { class: "cp-cluster" });
    foot.append(startAgain());
    nodes.push(foot);
    draw(nodes, slotForKey === undefined ? passkey : title);
    if (slotForKey === undefined) {
      return;
    }
    const into = slotForKey;
    // A method dropped meanwhile redraws this attempt without `into`.
    const gone = (): boolean => ended() || current !== p || !into.isConnected;
    const showKey = (begun: Result<Pick<TotpBegin, "uri" | "text">> | null): void => {
      into.removeAttribute("aria-busy");
      if (begun === null) {
        into.remove();
        notices.show("danger", w["generic.server"]);
        return;
      }
      if (!begun.ok) {
        into.remove();
        refused(begun, { method: "totp" });
        return;
      }
      const f = codeField({ label: w["totp.code"], help: w["totp.codeHelp"] });
      const { form } = oneField(
        f,
        { text: w["totp.confirm"], busy: w["totp.busy"] },
        (submit, confirm) => {
          const code = sixDigits(f.input.value);
          if (code === undefined) {
            mark(f.input, w["stepUp.codeFormat"], "danger");
            return;
          }
          void send(
            confirm,
            "auth.enrol_totp",
            dispatch(gate, "pending-totp-finish", client, { ticket: p.ticket, code }),
            {
              method: "totp",
              input: f.input,
              format: w["stepUp.codeFormat"],
              hold: [submit],
            },
          );
        },
      );
      into.replaceChildren(
        h("p", {}, w["totp.scan"]),
        authenticatorKey(begun.data, w, signal),
        form,
      );
      // Only while the person has not moved on from the heading.
      if (document.activeElement === title) {
        f.input.focus();
      }
    };
    // Counts begins and page hides: an answer draws only if neither came
    // after its begin.
    let drawing = 0;
    const begin = (): void => {
      const mine = (drawing += 1);
      into.replaceChildren(sketch());
      setAttr(into, "aria-busy", "true");
      const sent = dispatch(gate, "pending-totp-begin", client, { ticket: p.ticket });
      void attempt("auth.enrol_totp", () => read(sent)).then((begun) => {
        if (!gone() && mine === drawing) {
          showKey(begun);
        }
      });
    };
    // The back/forward cache keeps the page as `pagehide` leaves it, so the
    // key goes then; a restored page begins again, which replaces the seed.
    addEventListener(
      "pagehide",
      () => {
        drawing += 1;
        into.replaceChildren();
      },
      life,
    );
    addEventListener(
      "pageshow",
      (e) => {
        if (e.persisted && !gone()) {
          begin();
        }
      },
      life,
    );
    begin();
  };

  const draw = (nodes: readonly Node[], focus: HTMLElement | undefined): void => {
    x.body.replaceChildren(...nodes);
    focus?.focus();
  };

  const show = (p: Pending): void => {
    current = p;
    hold = undefined;
    const methods = runnable(p);
    if (methods.length === 0) {
      const hidden = p.methods.includes("passkey") && x.webauthn && x.has("passkeys");
      restart({
        tone: "danger",
        text: w[hidden ? "passkey.untrusted" : "signIn.noUsableMethod"],
      });
      return;
    }
    switch (p.next) {
      case "second_factor":
        secondFactor(p, methods);
        return;
      case "set_credential":
        setCredential(p, methods);
        return;
      case "enrol":
        enrol(p, methods);
    }
  };

  void took(answer);
}
