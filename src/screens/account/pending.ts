/**
 * pending.ts — the steps of a sign-in that needs more after its first
 * factor: a second factor, a credential of the person's
 * own after a temporary password, or a second factor set up there and
 * then. The ticket lives in this closure only, and each answer's newer
 * ticket replaces it.
 * @module
 */

import {
  authCode,
  authReason,
  loginSecondPasskey,
  loginSetPasskey,
  pendingPasskey,
  storePasswordCredential,
  type AuthCode,
  type AuthErr,
  type AuthResult,
  type EnrolledResponse,
  type EnrolmentOutcome,
  type PasskeyEnrolmentOutcome,
  type PasskeySignedInResponse,
  type PasskeyStepOutcome,
  type PasswordLengthView,
  type Pending,
  type PendingMethod,
  type PendingTOTPBeginResponse,
  type RegistrationOutcome,
  type SecondPasskeyOutcome,
  type SetPasskeyOutcome,
  type SignInOutcome,
  type WaitingApproval,
} from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { clearError, showError } from "../../forms/form/form.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { generic, passkeyMiss, type Said } from "./answer.js";
import { codeField, codeWords, groupedField, recoveryCode, sixDigits, using } from "./code.js";
import { accountForm, actionButton, forget, heading, sketch, type Field } from "./dom.js";
import { authenticatorKey, showRecoveryCode } from "./factor.js";
import type { GateScreen } from "./gate.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import { newPassword, passwordWords } from "./password.js";
import type { AccountAction } from "./run.js";
import { cycle, read, writer, type AccountPart } from "./screen.js";
import { isTag } from "../../core/realm/realm.js";

/** A sign-in, with what the step that ended it may add: the recovery code of
 *  an enrolment, or a passkey's warning. */
export type SignedIn = EnrolledResponse & PasskeySignedInResponse;

/** Any sign-in step's answer. */
export type StepAnswer =
  SignInOutcome | RegistrationOutcome | PasskeyStepOutcome | EnrolmentOutcome;

interface PendingSpec {
  /** The browser can run a passkey ceremony. */
  readonly webauthn: boolean;
  /** The name signing in, kept with a password the person chooses. Absent
   *  where the screen does not know it, an invite's: the browser then keeps
   *  no password a step chooses. */
  readonly username?: string;
  /** The bounds of a password the person chooses. */
  readonly passwordLength: PasswordLengthView;
  readonly finish: (signedIn: SignedIn) => void;
  /** A creating screen's: an enrolment finish refused for the attempt
   *  itself, which spends the ticket, ends the step and hands its refusal
   *  here. Absent, it reads as any refusal. */
  readonly ended?: (r: AuthErr) => void;
  /** Registration's: an enrolment that left the account waiting for an
   *  administrator ends the step here. Absent, it restarts saying so. */
  readonly waiting?: () => void;
}

/** An answer that ends the step's cycle: a session, or an account left
 *  waiting. A replaced temporary password ends on the sign-in form. */
const ends = (a: StepAnswer): boolean => "signed_in" in a || "waiting_approval" in a;

/** The recovery code `a` issued, whose one showing it is. */
export function issued(a: StepAnswer): string | undefined {
  if ("signed_in" in a) {
    const signedIn: SignedIn = a.signed_in;
    return signedIn.recovery_code;
  }
  if ("waiting_approval" in a) {
    const waiting: WaitingApproval = a;
    return waiting.recovery_code;
  }
  return "credential_set" in a ? a.credential_set.recovery_code : undefined;
}

/** Which credential replaced a temporary password. */
type SetBy = "password" | "passkey";

/** The part whose routes a pending method sends to. */
const partOf = (m: PendingMethod): AccountPart =>
  m === "password" ? "password" : m === "passkey" ? "passkeys" : "second-factor";

type PasskeyAnswer = SecondPasskeyOutcome | SetPasskeyOutcome | PasskeyEnrolmentOutcome;

/** What a sent step is, so its refusal marks the right field. */
interface Sent {
  readonly method: PendingMethod;
  readonly input?: HTMLInputElement;
  /** The words for a value the server could not read. */
  readonly format?: string;
  readonly hold?: readonly HTMLElement[];
}

/** The refusals of an enrolment's finish that end the attempt itself. */
const ATTEMPT_OVER: readonly (AuthCode | undefined)[] = [
  "auth_setup_token_required",
  "auth_setup_complete",
  "auth_username_taken",
  "auth_registration_closed",
];

/** Takes the answer of a sign-in's first step on `x`, whose body it borrows;
 *  a `pending` one draws its step there. */
export function continueSignIn(x: GateScreen, spec: PendingSpec, answer: StepAnswer): void {
  const { client, w, notices, held } = x;
  const body = x.part.lend();
  // A restart hands `body` back to the screen, so it ends the attempt:
  // every listener, timer and answer of it runs on `signal`.
  const over = new AbortController();
  const signal = AbortSignal.any([over.signal, x.part.life()]);
  const life = { signal };
  const stop = AbortSignal.any([signal, x.taken]);
  const attempt = writer(x.run, stop);
  let current: Pending | undefined;
  const ended = (): boolean => stop.aborted;
  let key: HTMLElement | undefined;
  /** Takes what was typed and the authenticator key out of a step that is
   *  over, which stays drawn while a dialog stands or the state is read. */
  const clean = (): void => {
    forget(body);
    key?.remove();
  };
  stop.addEventListener("abort", clean, { once: true });
  const restart = (said?: Said): void => {
    over.abort();
    void x.load(said);
  };

  const passkeys = (p: Pending): boolean =>
    spec.webauthn && passkeysWork(p.next === "second_factor" ? "get" : "create");
  /** The step's methods this page can run, in the server's order. */
  const runnable = (p: Pending): PendingMethod[] =>
    p.methods.filter((m) => x.has(partOf(m)) && (m !== "passkey" || passkeys(p)));

  /** Takes a step's answer. A sign-in is taken however the attempt
   *  ended, since the server already made its session, and a replaced
   *  temporary password still draws the form saying so unless the screen
   *  handed on or ended, since the temporary one no longer works. Once
   *  the attempt ended, a next step or a wait for approval is dropped. The
   *  recovery code an answer carries is shown either way, as that answer
   *  is the code's one showing. `set` names the credential a
   *  `credential_set` answer wrote. */
  const took = async (a: StepAnswer, set: SetBy = "password"): Promise<void> => {
    const code = issued(a);
    if (!("pending" in a)) {
      clean();
    }
    if ("credential_set" in a) {
      if (code !== undefined) {
        await showRecoveryCode(code, w);
      }
      if (!x.until.aborted) {
        restart({ tone: "success", text: w["pending.credentialSet"](set) });
      }
      return;
    }
    if ("signed_in" in a) {
      x.take();
      if (code !== undefined) {
        await showRecoveryCode(code, w);
      }
      if (!x.life.signal.aborted) {
        spec.finish(a.signed_in);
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
    if (spec.waiting === undefined) {
      restart({ tone: "neutral", text: w["pending.waiting"] });
    } else {
      over.abort();
      spec.waiting();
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
    x.say(said);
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
      body.querySelector<HTMLElement>("input, button")?.focus();
    }
  };

  const mark = (input: HTMLInputElement | undefined, words: string): void => {
    if (input === undefined) {
      notices.show("danger", words);
      return;
    }
    showError(input, words);
    input.focus();
    input.select();
  };

  const refused = (r: AuthErr, at: Sent): void => {
    const code = authCode(r);
    const reason = authReason(r);
    switch (code) {
      case "auth_token_invalid":
        restart({ tone: "warning", text: w["pending.timedOut"] });
        return;
      case "bad_body":
      case "invalid_body":
        mark(at.input, at.format ?? generic(r, w).text);
        return;
      case "auth_code_invalid":
        if (reason === "method_locked") {
          const passkey = current !== undefined && runnable(current).includes("passkey");
          drop(at.method, {
            tone: "danger",
            text: w[
              at.method === "recovery_code"
                ? "pending.recoveryLocked"
                : "auth_code_invalid.method_locked"
            ](passkey),
          });
          return;
        }
        mark(at.input, codeWords(r, sixDigits(at.input?.value ?? ""), w));
        return;
      case "auth_totp_disabled":
        drop("totp", generic(r, w));
        return;
      case "auth_passkeys_unavailable":
        drop("passkey", generic(r, w));
        return;
      case "auth_second_factor_unavailable":
        notices.show("warning", w["pending.unavailable"]);
        return;
      case "auth_password_rejected":
        mark(at.input, passwordWords(r, w, spec.passwordLength));
        return;
      case "auth_forbidden":
        if (reason === "no_usable_method") {
          restart({ tone: "danger", text: w["signIn.noUsableMethod"] });
          return;
        }
        break;
      default:
        break;
    }
    if (spec.ended !== undefined && ATTEMPT_OVER.includes(code)) {
      over.abort();
      spec.ended(r);
      return;
    }
    x.holdable = [...(at.hold ?? [])];
    x.refused(r);
  };

  /** Sends one step on `confirm`'s cycle and takes its answer. */
  const send = async (
    confirm: Confirm,
    name: AccountAction,
    call: () => Promise<AuthResult<StepAnswer>>,
    at: Sent,
    kept?: () => Promise<void>,
  ): Promise<void> => {
    if (held()) {
      return;
    }
    notices.clear();
    const got = await cycle(
      confirm,
      () => attempt(name, call),
      (a) => a?.ok === true && ends(a.data),
      (a) => {
        if (a?.ok === true && "signed_in" in a.data) {
          x.take();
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
    } else if (a === null) {
      x.refused(a);
    } else {
      refused(a, at);
    }
  };

  /** A button that runs a passkey step. */
  const passkeyButton = (
    text: string,
    primary: boolean,
    name: AccountAction,
    ceremony: () => Promise<PasskeyAnswer>,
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
              x.take();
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
            x.refused(o);
          } else if (o.kind === "answered") {
            await took(o.result, set);
          } else {
            const said = passkeyMiss(o, w);
            if (said !== undefined && "ok" in said) {
              refused(said, { method: "passkey", hold: [button] });
            } else if (said !== undefined) {
              x.say(said);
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
        if (!x.taken.aborted) {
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
      x.life,
    );
    return { form, submit };
  };

  const codeForm = (ticket: string): HTMLElement => {
    const f = codeField({ label: w["pending.code"], help: w["pending.codeHelp"] });
    const { form } = oneField(
      f,
      { text: w["pending.continue"], busy: w["pending.busy"] },
      (submit, confirm) => {
        const code = sixDigits(f.input.value);
        if (code === undefined) {
          mark(f.input, w["stepUp.codeFormat"]);
          return;
        }
        void send(
          confirm,
          "auth.sign_in_code",
          () => using(code, () => client.loginCode(ticket, code)),
          {
            method: "totp",
            input: f.input,
            format: w["stepUp.codeFormat"],
            hold: [submit],
          },
        );
      },
    );
    return form;
  };

  const secondFactor = (
    p: Pending,
    methods: readonly PendingMethod[],
    use?: PendingMethod,
  ): void => {
    const second = (primary: boolean): HTMLButtonElement =>
      passkeyButton(w["pending.usePasskey"], primary, "auth.sign_in_second_passkey", () =>
        loginSecondPasskey(client, p.ticket, life),
      );
    const chosen =
      use ?? (["totp", "passkey", "recovery_code"] as const).find((m) => methods.includes(m));
    const nodes: Node[] = [];
    let focus: HTMLElement | undefined;
    if (chosen === "totp") {
      const form = codeForm(p.ticket);
      nodes.push(form);
      focus = form.querySelector("input") ?? undefined;
    } else if (chosen === "recovery_code") {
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
            mark(f.input, w["pending.recoveryFormat"]);
            return;
          }
          void send(
            confirm,
            "auth.sign_in_recovery_code",
            () => client.loginRecoveryCode(p.ticket, code),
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
    } else if (chosen === "passkey") {
      const button = second(true);
      nodes.push(h("p", {}, w["pending.passkeyLine"]), button);
      focus = button;
    }
    const others = h("div", { class: "cp-cluster" });
    for (const m of methods) {
      if (m === chosen) {
        continue;
      }
      if (m === "passkey") {
        const b = second(false);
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
    const name = spec.username;
    const isPasskey = !methods.includes("password");
    const title = heading(2, w[isPasskey ? "pending.registerPasskey" : "pending.choose"]);
    const said = w[isPasskey ? "pending.choosePasskeyLine" : "pending.chooseLine"];
    const nodes: Node[] = [title, h("p", {}, said)];
    let focus: HTMLElement | undefined;
    if (methods.includes("password")) {
      const f = newPassword(w, spec.passwordLength, life, {
        label: w["pending.newPassword"],
        name: "new_password",
      });
      const { form } = oneField(
        f,
        { text: w["pending.save"], busy: w["pending.saveBusy"] },
        (submit, confirm) => {
          const password = f.input.value;
          const [misfit] = f.errors();
          if (misfit !== undefined) {
            mark(f.input, misfit.message);
            return;
          }
          void send(
            confirm,
            "auth.sign_in_set_password",
            () => client.loginSetPassword(p.ticket, password),
            { method: "password", input: f.input, hold: [submit] },
            name === undefined ? undefined : () => storePasswordCredential(name, password),
          );
        },
      );
      nodes.push(form);
      focus = f.input;
    }
    if (methods.includes("passkey")) {
      const alone = focus === undefined;
      if (!alone) {
        nodes.push(h("hr"));
      }
      const button = passkeyButton(
        alone ? w["pending.registerPasskey"] : w["pending.registerInstead"],
        alone,
        "auth.sign_in_set_passkey",
        () => loginSetPasskey(client, p.ticket, life),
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
    const title = heading(2, p.recovered === true ? w["pending.recovered"] : w["pending.enrol"]);
    title.tabIndex = -1;
    const nodes: Node[] = [title, h("p", {}, w["pending.enrolLine"])];
    if (p.recovered === true) {
      nodes.push(h("p", {}, w["pending.recoveredLine"]));
    }
    let slotForKey: HTMLElement | undefined;
    if (methods.includes("totp")) {
      slotForKey = h("div", { class: "cp-stack" });
      nodes.push(slotForKey);
    }
    let passkey: HTMLButtonElement | undefined;
    if (methods.includes("passkey")) {
      const alone = slotForKey === undefined;
      if (!alone) {
        nodes.push(h("hr"));
      }
      passkey = passkeyButton(w["pending.registerPasskey"], alone, "auth.enrol_passkey", () =>
        pendingPasskey(client, p.ticket, life),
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
    const showKey = (begun: AuthResult<PendingTOTPBeginResponse> | null): void => {
      into.removeAttribute("aria-busy");
      if (begun === null) {
        into.remove();
        x.refused(begun);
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
            mark(f.input, w["stepUp.codeFormat"]);
            return;
          }
          void send(confirm, "auth.enrol_totp", () => client.pendingTOTPFinish(p.ticket, code), {
            method: "totp",
            input: f.input,
            format: w["stepUp.codeFormat"],
            hold: [submit],
          });
        },
      );
      key = authenticatorKey(begun.data, w, signal);
      into.replaceChildren(h("p", {}, w["totp.scan"]), key, form);
      // Only while the person has not moved on from the heading.
      if (document.activeElement === title) {
        f.input.focus();
      }
    };
    into.replaceChildren(sketch());
    setAttr(into, "aria-busy", "true");
    // The back/forward cache keeps the page as `pagehide` leaves it, so the
    // key goes then, and none is drawn after it.
    let left = false;
    addEventListener(
      "pagehide",
      () => {
        left = true;
        into.replaceChildren();
      },
      life,
    );
    void attempt("auth.enrol_totp", () =>
      read(() => client.pendingTOTPBegin({ ticket: p.ticket })),
    ).then((begun) => {
      if (!gone() && !left) {
        showKey(begun);
      }
    });
  };

  const draw = (nodes: readonly Node[], focus: HTMLElement | undefined): void => {
    // What the step before asked for is out of the page, not only of sight.
    forget(body);
    body.replaceChildren(...nodes);
    focus?.focus();
  };

  const show = (p: Pending): void => {
    current = p;
    const methods = runnable(p);
    if (methods.length === 0) {
      const hidden = p.methods.includes("passkey") && spec.webauthn && x.has("passkeys");
      restart({ tone: "danger", text: w[hidden ? "passkey.refused" : "signIn.noUsableMethod"] });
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
