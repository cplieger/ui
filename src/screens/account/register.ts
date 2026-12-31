/**
 * register.ts — the registration screen: a person creates their own
 * account, by password or passkey, while access's registration mode takes
 * new accounts, with each answer's words as docs/guide/screens.md "First
 * run and invites" lists them.
 * @module
 */

import {
  authCode,
  authReason,
  signUpWithPasskey,
  storePasswordCredential,
  type AuthErr,
  type SignedInResponse,
  type StateResponse,
} from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { h } from "../../core/tree/tree.js";
import { generic, passkeyMiss } from "./answer.js";
import { about, actionButton, addressField, line } from "./dom.js";
import { showRecoveryCode } from "./factor.js";
import {
  emptyError,
  everyVisit,
  gateForm,
  gateScreen,
  type GateForm,
  type GateOptions,
} from "./gate.js";
import { newPassword, passwordWords, type NewPassword } from "./password.js";
import { noteRefusal, passkeysNeedName, passkeysWork, whenRefused } from "./passkey-page.js";
import { continueSignIn, issued, type StepAnswer } from "./pending.js";
import { cycle } from "./screen.js";
import { isTag } from "../../core/realm/realm.js";

export interface RegisterOptions extends GateOptions {
  /** The app's name, for "Create your Release tracker account". */
  readonly app: string;
  /** The sign-in screen's path, linked under every state. Default
   *  "/sign-in". */
  readonly signInPath?: string;
  /** Runs once the account exists and is signed in. Default: navigate to
   *  "/". */
  readonly onSignedIn?: (signedIn: SignedInResponse) => void;
}

interface RegisterForm extends GateForm {
  readonly state: StateResponse;
  readonly webauthn: boolean;
  readonly username: HTMLInputElement;
  /** Absent when this page offers no password. */
  readonly password: NewPassword | undefined;
}

/** An answer that made the account, signed in or waiting. */
const made = (a: StepAnswer): boolean => "signed_in" in a || "waiting_approval" in a;

/** Fills `panel`, the gate page's `.cp-panel`, with the registration
 *  screen. */
export function mountRegister(panel: HTMLElement, options: RegisterOptions): void {
  everyVisit(options.signal, (signal) => {
    registerScreen(panel, { ...options, signal });
  });
}

function registerScreen(panel: HTMLElement, options: RegisterOptions): void {
  /** The form drawn last. */
  let shown: RegisterForm | undefined;

  const screen = gateScreen(panel, options, {
    app: options.app,
    title: (w) => w["registration.title"](options.app),
    draw: ({ state, webauthn }, said) => {
      if (state.registration === "off") {
        settled("circle-alert", w.auth_registration_closed);
        return;
      }
      const password = has("password") && !state.owner_passwords_only;
      const passkey = state.passkeys && has("passkeys") && webauthn && passkeysWork("create");
      if (!password && !passkey) {
        const byAddress = passkeysNeedName({ state, has, webauthn });
        settled("circle-alert", w[byAddress ? "passkey.byAddress" : "registration.noWay"]);
        return;
      }
      x.holdable = [];
      const f = registerForm(state, webauthn, password);
      shown = f;
      const nodes: Node[] = [f.form];
      if (state.registration === "approval") {
        nodes.unshift(line("cp-help", w["registration.approval"]));
      }
      if (passkey) {
        if (password) {
          nodes.push(h("hr"));
        }
        nodes.push(passkeyButton(f, !password));
      }
      nodes.push(line("cp-meta", signInLink()));
      x.body.replaceChildren(...nodes);
      if (said !== undefined) {
        x.say(said);
      }
    },
  });
  if (screen === undefined) {
    return;
  }
  const x = screen;
  const { client, w, has, notices, life } = x;

  const signedIn = (result: SignedInResponse): void => {
    x.leave(() => {
      if (options.onSignedIn === undefined) {
        x.navigate("/");
      } else {
        // The screen showed the recovery code; the host never needs it.
        const { user, session_id } = result;
        options.onSignedIn({ user, session_id });
      }
    });
  };

  /** A state with no form: only why, and the way back to sign-in. */
  const settled = (icon: "circle-alert" | "clock", text: string): void => {
    x.settle(icon, text, signInLink());
  };
  const waiting = (): void => {
    x.take();
    settled("clock", w["pending.waiting"]);
  };

  const signInLink = (): HTMLAnchorElement => {
    const a = h("a", {}, w["registration.signIn"]);
    a.href = options.signInPath ?? "/sign-in";
    return a;
  };

  const registerForm = (
    state: StateResponse,
    webauthn: boolean,
    withPassword: boolean,
  ): RegisterForm => {
    const username = addressField(w, {
      info: about(w, w["address.label"], w["address.help"]),
    });
    const password = withPassword ? newPassword(w, state.password_length, life) : undefined;
    let confirm: Confirm | undefined;
    const f: RegisterForm = {
      ...gateForm(
        x,
        password === undefined ? [username.input] : [username.input, password.input],
        () => (confirm === undefined ? undefined : byPassword(f, confirm)),
      ),
      state,
      webauthn,
      username: username.input,
      password,
    };
    f.form.append(username.root, ...(password === undefined ? [] : [password.root]), ...x.trust());
    if (password !== undefined) {
      const submit = actionButton(w["setup.submit"], { primary: true, type: "submit" });
      x.holdable.push(submit);
      confirm = enhanceConfirm(submit, { busy: w["setup.busy"], done: w["setup.done"], ...life });
      f.form.append(submit);
    }
    return f;
  };

  /** Takes an answer that made the account, showing its recovery code even
   *  after the screen ended, since the person has no other copy; any other
   *  goes on to the pending steps. `kept` keeps the password. */
  const took = async (
    a: StepAnswer,
    f: RegisterForm,
    username: string,
    kept: () => Promise<void>,
  ): Promise<void> => {
    if (made(a)) {
      x.take();
      await kept();
      const code = issued(a);
      if (code !== undefined) {
        await showRecoveryCode(code, w);
      }
      if (life.signal.aborted) {
        return;
      }
      if ("signed_in" in a) {
        signedIn(a.signed_in);
      } else {
        waiting();
      }
      return;
    }
    continueSignIn(
      x,
      {
        webauthn: f.webauthn,
        username,
        passwordLength: f.state.password_length,
        // Under a second-factor rule the account exists only once the
        // enrolment finishes, so the password is kept with the browser then.
        finish: (result) =>
          void kept().then(() => {
            signedIn(result);
          }),
        waiting: () => void kept().then(waiting),
        // The attempt is spent: registration starts again from the form.
        ended: (r) => {
          void x.load().then((drew) => {
            if (drew && shown?.form.isConnected === true) {
              refused(r, shown);
            }
          });
        },
      },
      a,
    );
  };

  const byPassword = async (f: RegisterForm, confirm: Confirm): Promise<void> => {
    const { password } = f;
    const ready = f.report([
      ...emptyError(f.username, w["address.empty"]),
      ...(password?.errors() ?? []),
    ]);
    if (!ready || password === undefined) {
      return;
    }
    notices.clear();
    const request = { username: f.username.value, password: password.input.value };
    const got = await cycle(
      confirm,
      () => x.attempt("auth.register", () => client.registerPassword(request)),
      (answer) => answer?.ok === true && made(answer.data),
      x.take,
    );
    const answer = got?.answer;
    if (answer === undefined) {
      return;
    }
    if (answer?.ok === true && (made(answer.data) || !x.until.aborted)) {
      await took(answer.data, f, request.username, () =>
        storePasswordCredential(request.username, request.password),
      );
    } else if (answer?.ok !== true && !x.until.aborted) {
      refused(answer, f);
    }
  };

  /** Shows a refusal of either way in, on its field where it has one. */
  const refused = (r: AuthErr | null, f: RegisterForm): void => {
    const code = r === null ? undefined : authCode(r);
    if (r !== null && (code === "auth_username_taken" || code === "auth_username_invalid")) {
      f.report([{ field: f.username, message: generic(r, w).text }]);
    } else if (r !== null && code === "auth_password_rejected" && f.password !== undefined) {
      const message = passwordWords(r, w, f.state.password_length);
      f.report([{ field: f.password.input, message }]);
    } else if (r !== null && code === "auth_registration_closed" && authReason(r) !== "full") {
      settled("circle-alert", w.auth_registration_closed);
    } else {
      x.refused(r);
    }
  };

  const passkeyButton = (f: RegisterForm, primary: boolean): HTMLButtonElement => {
    const button = actionButton(w["setup.passkey"], { icon: "key-round", primary });
    x.holdable.push(button);
    whenRefused(() => {
      if (f.password === undefined) {
        settled("circle-alert", w["registration.noWay"]);
        return;
      }
      const focused = document.activeElement === button;
      if (isTag(button.previousElementSibling, "hr")) {
        button.previousElementSibling.remove();
      }
      button.remove();
      if (focused) {
        f.username.focus();
      }
    }, x.part.life());
    const confirm = enhanceConfirm(button, {
      busy: w["setup.passkeyBusy"],
      done: w["setup.done"],
      ...life,
    });
    button.addEventListener(
      "click",
      () => {
        if (x.held() || !f.report(emptyError(f.username, w["address.empty"]))) {
          return;
        }
        notices.clear();
        const request = { username: f.username.value };
        void cycle(
          confirm,
          () =>
            x.attempt("auth.register_passkey", () =>
              signUpWithPasskey(client, request).then(noteRefusal),
            ),
          (outcome) => outcome?.kind === "answered" && made(outcome.result),
          x.take,
        ).then(async (got) => {
          const outcome = got?.answer;
          if (outcome === undefined) {
            return;
          }
          if (outcome?.kind === "answered" && (made(outcome.result) || !x.until.aborted)) {
            await took(outcome.result, f, request.username, () => Promise.resolve());
            return;
          }
          if (x.until.aborted) {
            return;
          }
          const why =
            outcome === null || outcome.kind === "answered" ? null : passkeyMiss(outcome, w);
          if (why === null || (why !== undefined && "ok" in why)) {
            refused(why, f);
          } else if (why !== undefined) {
            x.say(why);
          }
        });
      },
      life,
    );
    return button;
  };

  void x.load();
}
