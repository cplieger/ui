/**
 * setup.ts — the first-run screen: the setup token, the first account by
 * password, and the passkey offer after it, with each answer's words as
 * docs/guide/screens.md "First run and invites" lists them.
 * @module
 */

import {
  authCode,
  authReason,
  registerPasskey,
  storePasswordCredential,
  type AuthErr,
  type AuthResult,
  type SetupPasswordRequest,
  type StateResponse,
} from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { notice } from "../../feedback/notice/notice.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h } from "../../core/tree/tree.js";
import { generic, passkeyMiss } from "./answer.js";
import { about, actionButton, addressField, line, passwordField } from "./dom.js";
import { showRecoveryCode } from "./factor.js";
import {
  clearing,
  emptyError,
  everyLink,
  gateForm,
  gateScreen,
  type GateForm,
  type GateOptions,
} from "./gate.js";
import { newPassword, passwordWords, type NewPassword } from "./password.js";
import { noteRefusal, passkeysWork } from "./passkey-page.js";
import { continueSignIn } from "./pending.js";
import { cycle, isOver, read, retryButton, untilEnded, writer } from "./screen.js";

export interface SetupOptions extends GateOptions {
  /** The app's name, for "Set up Release tracker". */
  readonly app: string;
  /** The host command that prints the setup token, such as
   *  `docker exec <container> <app> admin setup-token`, shown whole under the
   *  token's field, and what the field starts with, else the link's
   *  `#token=`. The screen shows the field only to a visitor access asks for
   *  the token. `known` is one that the server has taken already, such as for
   *  a look at the backups: it goes along without a field. */
  readonly token?: {
    readonly command?: string;
    readonly value?: string;
    readonly known?: string;
  };
  /** Whether to offer a passkey once a password setup is done; the host's
   *  gate, such as its relying party's origin matching this page. Absent:
   *  no offer. */
  readonly offerPasskey?: () => boolean | Promise<boolean>;
  /** Runs once the account exists. Default: navigate to "/". */
  readonly onDone?: () => void;
  /** Runs when setup was already done. Default: navigate to `signInPath`
   *  with `arrived=setup-complete`. */
  readonly onSetupComplete?: () => void;
  /** Default "/sign-in". */
  readonly signInPath?: string;
}

/** Whether `a` refused a setup for want of the setup token. */
const wantsToken = (a: AuthResult<unknown> | null | undefined): boolean =>
  a?.ok === false && authCode(a) === "auth_setup_token_required";

interface SetupForm extends GateForm {
  token: HTMLInputElement | undefined;
  readonly username: HTMLInputElement;
  readonly password: NewPassword;
  readonly confirm: Confirm;
}

/** Fills `region`, the gate page's panel or a host's step, with the setup
 *  screen. */
export function mountSetup(region: HTMLElement, options: SetupOptions): void {
  everyLink(options.signal, (signal, linked, spent) => {
    setupScreen(region, { ...options, signal }, linked, spent);
  });
}

function setupScreen(
  region: HTMLElement,
  options: SetupOptions,
  linked: string | undefined,
  spent: () => void,
): void {
  /** The form drawn last. */
  let shown: SetupForm | undefined;
  /** What the last setup sent, for the form a further step draws. */
  let sent: { readonly token?: string; readonly username: string } | undefined;
  /** The server does not take the known token any more. */
  let isSpent = false;

  const screen = gateScreen(region, options, {
    app: options.app,
    title: (w) => w["setup.title"](options.app),
    draw: ({ state, webauthn }, said) => {
      if (!state.setup_required) {
        x.body.replaceChildren();
        alreadyDone();
        return;
      }
      if (!has("password")) {
        x.body.replaceChildren();
        notices.show("neutral", w["setup.noWay"]);
        return;
      }
      x.holdable = [];
      shown = setupForm(state, webauthn);
      x.body.replaceChildren(
        ...(state.restored ? [notice("neutral", w["setup.restored"])] : []),
        shown.form,
      );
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

  const done = (): void => {
    x.leave(() => {
      if (options.onDone === undefined) {
        x.navigate("/");
      } else {
        options.onDone();
      }
    });
  };
  const alreadyDone = (): void => {
    x.leave(() => {
      if (options.onSetupComplete === undefined) {
        x.navigate(`${options.signInPath ?? "/sign-in"}?arrived=setup-complete`);
      } else {
        options.onSetupComplete();
      }
    });
  };

  /** The setup token's field, its help the host command that prints it. */
  const tokenField = () => {
    const { token } = options;
    const value = sent?.token ?? token?.value ?? linked;
    const t = passwordField(
      {
        label: w["setup.token"],
        name: "token",
        autocomplete: "off",
        ...(value === undefined ? {} : { value }),
      },
      w["setup.tokenShow"],
    );
    enhanceReveal(t.reveal, t.input, life);
    const help = line("cp-help", w["setup.tokenWhere"]);
    if (token?.command !== undefined) {
      help.replaceChildren(
        `${w["setup.tokenHelp"]} `,
        h("code", { class: "cp-mono" }, token.command),
      );
    }
    help.id = `${t.input.id}-help`;
    toggleId(t.input, "aria-describedby", help.id, true);
    t.input.classList.add("cp-mono");
    t.root.append(help);
    return t;
  };

  const setupForm = (state: StateResponse, webauthn: boolean): SetupForm => {
    const isKnown = options.token?.known !== undefined && !isSpent;
    const token = state.setup_token_required && !isKnown ? tokenField() : undefined;
    const username = addressField(w, {
      info: about(w, w["address.label"], w["address.help"]),
      ...(sent === undefined ? {} : { value: sent.username }),
    });
    const password = newPassword(w, state.password_length, life);
    const submit = actionButton(w["setup.submit"], { primary: true, type: "submit" });
    x.holdable.push(submit);
    const inputs = [username.input, password.input];
    const f: SetupForm = {
      ...gateForm(x, token === undefined ? inputs : [token.input, ...inputs], () =>
        setUp(f, state, webauthn),
      ),
      token: token?.input,
      username: username.input,
      password,
      confirm: enhanceConfirm(submit, { busy: w["setup.busy"], done: w["setup.done"], ...life }),
    };
    f.form.append(
      ...(token === undefined ? [] : [token.root]),
      username.root,
      password.root,
      ...x.trust(),
      submit,
    );
    return f;
  };

  /** Puts the token's field into `f` where it has none. */
  const showToken = (f: SetupForm): HTMLInputElement => {
    if (f.token === undefined) {
      const token = tokenField();
      f.token = token.input;
      clearing(token.input, life);
      f.username.closest(".cp-field")?.before(token.root);
    }
    return f.token;
  };
  /** Takes the token's field off `f`, with the rest as it stands. */
  const dropToken = (f: SetupForm): void => {
    const focused = document.activeElement === f.token;
    f.token?.closest(".cp-field")?.remove();
    f.token = undefined;
    if (focused) {
      f.username.focus();
    }
  };

  /** Marks what `f` lacks; true when it lacks nothing. */
  const whole = (f: SetupForm): boolean =>
    f.report([
      ...(f.token === undefined ? [] : emptyError(f.token, w["setup.tokenEmpty"])),
      ...emptyError(f.username, w["address.empty"]),
      ...f.password.errors(),
    ]);

  const setUp = async (f: SetupForm, state: StateResponse, webauthn: boolean): Promise<void> => {
    // The server may have stopped asking for the token while the form stood.
    const unsure = f.token?.value.trim() === "";
    if (!unsure && !whole(f)) {
      return;
    }
    notices.clear();
    let now: AuthResult<StateResponse> | undefined;
    let request: SetupPasswordRequest | undefined;
    const kept = async (): Promise<void> => {
      if (request !== undefined) {
        await storePasswordCredential(request.username, request.password);
      }
    };
    /** The token was used, so nothing here holds it on. */
    const used = (): void => {
      sent = undefined;
      spent();
    };
    const send = async () => {
      if (unsure) {
        now = await read(() => client.state());
        if (!now.ok) {
          return now;
        }
        if (!now.data.setup_token_required) {
          dropToken(f);
        }
        if (x.until.aborted || !now.data.setup_required || !whole(f)) {
          return undefined;
        }
      }
      const token = f.token?.value.trim() ?? (isSpent ? undefined : options.token?.known);
      sent = { ...(token === undefined ? {} : { token }), username: f.username.value };
      const body = { ...sent, password: f.password.input.value };
      request = body;
      return x.attempt("auth.setup", () => client.setupPassword(body));
    };
    const signsIn = (a: Awaited<ReturnType<typeof send>>): boolean =>
      a?.ok === true && "signed_in" in a.data;
    const got = await cycle(
      f.confirm,
      async () => {
        const answer = await send();
        if (signsIn(answer)) {
          x.take();
          used();
          await kept();
        } else if (f.token === undefined && wantsToken(answer)) {
          // The state's answer moved under the form, perhaps with more of it.
          now = await read(() => client.state());
        }
        return answer;
      },
      signsIn,
    );
    if (got === undefined || life.signal.aborted) {
      return;
    }
    const answer = got.answer;
    if (signsIn(answer)) {
      // A host gate that throws is no offer: the account exists either way.
      const offer =
        has("passkeys") &&
        state.passkeys &&
        webauthn &&
        passkeysWork("create") &&
        (await untilEnded(async () => options.offerPasskey?.(), life.signal).catch(() => false)) ===
          true;
      if (isOver(life.signal)) {
        return;
      }
      if (offer) {
        offerPasskey();
      } else {
        done();
      }
    } else if (x.taken.aborted) {
      return;
    } else if (now?.ok === true && !now.data.setup_required) {
      alreadyDone();
    } else if (answer === undefined) {
      return;
    } else if (answer?.ok === true) {
      // Under a second-factor rule the account exists only once the
      // enrolment finishes, so the password is kept with the browser then.
      continueSignIn(
        x,
        {
          webauthn,
          ...(request === undefined ? {} : { username: request.username }),
          passwordLength: state.password_length,
          finish: () => {
            used();
            void kept().then(done);
          },
          // The attempt is spent: setup starts again from the form.
          ended: (r) => {
            void x.load().then((drew) => {
              if (drew && shown?.form.isConnected === true) {
                refused(r, shown, state);
              }
            });
          },
        },
        answer.data,
      );
    } else {
      refused(answer, f, state);
    }
  };

  /** Shows a setup's refusal; every typed value stays. */
  const refused = (r: AuthErr | null, f: SetupForm, state: StateResponse): void => {
    const code = r === null ? undefined : authCode(r);
    if (r === null) {
      x.refused(r, resubmit(f));
      return;
    }
    switch (code) {
      case "auth_setup_token_required":
        f.report([{ field: showToken(f), message: w.auth_setup_token_required }]);
        return;
      case "auth_token_invalid":
        if (f.token === undefined) {
          if (options.token?.known === undefined || isSpent) {
            break;
          }
          isSpent = true;
          sent = undefined;
        }
        f.report([{ field: showToken(f), message: w["setup.tokenWrong"] }]);
        return;
      case "auth_username_invalid":
        f.report([{ field: f.username, message: generic(r, w).text }]);
        return;
      case "auth_password_rejected":
        f.report([
          { field: f.password.input, message: passwordWords(r, w, state.password_length) },
        ]);
        return;
      case "auth_setup_complete":
        alreadyDone();
        return;
      default:
        break;
    }
    // A server that cannot do it now may on a second try; a rule will not.
    x.refused(r, authReason(r) === undefined ? resubmit(f) : undefined);
  };

  const resubmit = (f: SetupForm): HTMLButtonElement =>
    retryButton(w["generic.retry"], () => {
      f.form.requestSubmit();
    });

  /** The step after a password setup: Add a passkey, or Skip. */
  const offerPasskey = (): void => {
    notices.show("success", w["setup.created"]);
    const invitation = h("p", {}, w["setup.offer"]);
    const add = actionButton(w["setup.offerAdd"], { icon: "key-round", primary: true });
    const skip = h("button", { class: "cp-button" }, w["setup.offerSkip"]);
    skip.type = "button";
    // Skip and a stored passkey end the offer, though both buttons stand until
    // the app takes over: Add then registers nothing, and a passkey answering
    // after Skip only shows the recovery code it carries.
    let left = false;
    const leave = (): void => {
      left = true;
      done();
    };
    skip.addEventListener("click", leave, life);
    const over = (): boolean => left || life.signal.aborted;
    const confirm = enhanceConfirm(add, {
      busy: w["setup.offerBusy"],
      done: w["setup.offerDone"],
      ...life,
    });
    add.addEventListener(
      "click",
      () => {
        if (over()) {
          return;
        }
        notices.clear();
        void cycle(
          confirm,
          () =>
            writer(x.run, life.signal)("auth.passkey_add", () =>
              registerPasskey(client).then(noteRefusal),
            ),
          (outcome) => outcome?.kind === "registered",
        ).then(async (got) => {
          const outcome = got?.answer;
          if (outcome === undefined) {
            return;
          }
          if (outcome?.kind === "registered") {
            if (outcome.recovery_code !== undefined) {
              await showRecoveryCode(outcome.recovery_code, w);
            }
            if (!over()) {
              leave();
            }
            return;
          }
          if (over()) {
            return;
          }
          const said =
            outcome === null
              ? { tone: "danger" as const, text: w["generic.server"] }
              : passkeyMiss(outcome, w);
          // The offer stood open past the time a sign-in counts as recent.
          const late =
            said !== undefined && "ok" in said && authCode(said) === "auth_recent_auth_required";
          if (late) {
            x.say({ tone: "warning", text: w["setup.offerLate"] });
          } else if (said !== undefined) {
            x.say("ok" in said ? generic(said, w) : said);
          }
          if (late || !passkeysWork("create")) {
            invitation.remove();
            add.remove();
            skip.focus();
          }
        });
      },
      life,
    );
    const actions = h("div", { class: "cp-cluster" });
    actions.append(add, skip);
    x.part.lend().replaceChildren(invitation, actions);
    add.focus();
  };

  void x.load();
}
