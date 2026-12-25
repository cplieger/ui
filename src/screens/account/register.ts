/**
 * register.ts — the registration screen: a person creates their own
 * account, by password or passkey, while access's registration mode takes
 * new accounts, with each answer's words as docs/guide/screens.md "First
 * run and invites" lists them.
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, reportErrors, type FieldError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { h } from "../../core/tree/tree.js";
import {
  checkLength,
  codeOf,
  generic,
  genericAfter,
  passkeyMiss,
  passwordLengthOf,
  passwordMisfit,
  passwordWords,
  reasonOf,
  retryAfter,
  usernameWords,
  type Said,
} from "./answer.js";
import type {
  EnrolmentOutcome,
  PendingPasskeyOutcome,
  RegisterAccess,
  RegisterClient,
  Refusal,
  Result,
  SignInOutcome,
  SignedIn,
  StateResponse,
} from "./client.js";
import { accountForm, actionButton, field, heading, line, passwordField } from "./dom.js";
import { notice } from "../../feedback/notice/notice.js";
import { showRecoveryCode } from "./factor.js";
import { headingOr } from "./focus.js";
import { screenPart } from "./part.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import { continueSignIn } from "./pending.js";
import { runDirect, type AccountAction } from "./run.js";
import {
  cycle,
  holdFor,
  httpsEnd,
  httpsOriginOf,
  needsHttps,
  partsOf,
  readState,
  retryButton,
  slot,
  type Hold,
  type ScreenOptions,
} from "./screen.js";
import { secureTransport, send, watched } from "./send.js";
import { wordsOf } from "./words.js";
import { isTag } from "../../core/realm/realm.js";

export interface RegisterOptions<C extends RegisterClient> extends ScreenOptions {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: RegisterAccess<C>;
  /** The app's name, for "Create your Release tracker account". */
  readonly app: string;
  /** False leaves out the `<h1>`, for a host that heads the screen itself. */
  readonly heading?: boolean;
  /** The sign-in screen's path, linked under every state. Default
   *  "/sign-in". */
  readonly signInPath?: string;
  /** Runs once the account exists and is signed in. Default: navigate to
   *  "/". */
  readonly onSignedIn?: (signedIn: SignedIn) => void;
}

interface RegisterForm {
  readonly form: HTMLFormElement;
  readonly summary: HTMLElement;
  readonly username: HTMLInputElement;
  /** Absent when this page offers no password. */
  readonly password: HTMLInputElement | undefined;
  readonly confirm: Confirm | undefined;
}

type Answer = SignInOutcome | EnrolmentOutcome;

/** Fills `panel`, the gate page's `.cp-panel`, with the registration
 *  screen. */
export function mountRegister<C extends RegisterClient>(
  panel: HTMLElement,
  options: RegisterOptions<C>,
): void {
  const { client, access, app } = options;
  const plainEnd = httpsEnd(options.signal);
  const signal = plainEnd.signal;
  if (signal.aborted) {
    return;
  }
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const has = partsOf(options.parts);
  const navigate =
    options.navigate ??
    ((url: string) => {
      location.assign(url);
    });
  const life = { signal };
  installAnnouncer(life);
  installTooltips(life);

  const stack = h("div", { class: "cp-stack" });
  const title = options.heading === false ? undefined : heading(1, w["registration.title"](app));
  if (title !== undefined) {
    title.tabIndex = -1;
    panel.setAttribute("aria-labelledby", title.id);
    stack.append(title);
  }
  const body = h("div", { class: "cp-stack" });
  const lead = headingOr(title, body);
  const notices = slot(h("div"), lead);
  notices.root.dataset["part"] = "notice";
  stack.append(notices.root, body);
  panel.replaceChildren(stack);

  let hold: Hold | undefined;
  // `taken` aborts the moment an answer makes the account, signed in or
  // waiting: from then no form sends, no read runs and no other answer
  // draws. The host is handed on once.
  const taken = new AbortController();
  let handed = false;
  const until = AbortSignal.any([signal, taken.signal]);
  const isTaken = (): boolean => taken.signal.aborted;
  const held = (): boolean => taken.signal.aborted || hold?.active() === true;
  let holdable: HTMLElement[] = [];
  let passwordLength = passwordLengthOf(undefined);
  let stated: StateResponse | undefined;
  let webauthn = false;

  const signedIn = (result: SignedIn): void => {
    taken.abort();
    if (handed) {
      return;
    }
    handed = true;
    if (options.onSignedIn === undefined) {
      navigate("/");
    } else {
      // The screen showed the code; the host never needs it.
      const { recovery_code: _, ...shown } = result;
      options.onSignedIn(shown);
    }
  };

  const attempt = async <T>(name: AccountAction, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await run(name, work);
    } catch {
      return null;
    }
  };

  /** A state with no form, in `into`: only why, and the way back to
   *  sign-in. Outside a draw `into` is the part's loan. */
  const settled = (
    icon: "circle-alert" | "clock",
    text: string,
    into: HTMLElement = body,
  ): void => {
    holdable = [];
    notices.clear();
    const box = h("div", { class: "cp-empty" });
    box.append(glyph(icon), h("p", {}, text), signInLink());
    into.replaceChildren(box);
  };
  const waiting = (): void => {
    taken.abort();
    settled("clock", w["pending.waiting"], part.lend());
  };

  const signInLink = (): HTMLAnchorElement => {
    const a = h("a", {}, w["registration.signIn"]);
    a.href = options.signInPath ?? "/sign-in";
    return a;
  };

  let said: Said | undefined;
  const https = (): void => {
    holdable = [];
    plainEnd.end();
    panel.removeAttribute("aria-busy");
    notices.clear();
    body.replaceChildren(needsHttps({ httpsOrigin: httpsOriginOf(stated?.https_origin) }, app, w));
  };
  const part = screenPart<{ readonly state: StateResponse; readonly webauthn: boolean }>({
    content: body,
    scope: stack,
    heading: lead,
    busy: panel,
    notices,
    signal,
    read: async () => {
      if (isTaken()) {
        return undefined;
      }
      const [state, support] = await Promise.all([readState(client), access.passkeySupport()]);
      if (isTaken()) {
        return undefined;
      }
      return state.ok
        ? { ok: true, data: { state: state.data, webauthn: support.webauthn } }
        : state;
    },
    // `said` stays for the draw Retry brings.
    refused: (r, again) => {
      if (codeOf(r) === "auth_https_required") {
        https();
        return;
      }
      notices.show("danger", genericAfter(said, r, w), retryButton(w["generic.retry"], again));
    },
    draw: ({ state: s, webauthn: can }) => {
      stated = s;
      const words = said;
      said = undefined;
      notices.clear();
      if (!s.secure || !secureTransport()) {
        https();
        return;
      }
      const mode = s.registration ?? "off";
      if (mode === "off") {
        settled("circle-alert", w.auth_registration_closed);
        return;
      }
      passwordLength = passwordLengthOf(s);
      webauthn = can;
      const password = s.password_login && has("password");
      const passkey = s.passkeys && has("passkeys") && can && passkeysWork("create");
      if (!password && !passkey) {
        settled("circle-alert", w["registration.noWay"]);
        return;
      }
      draw(mode === "approval", password, passkey);
      if (words !== undefined) {
        notices.show(words.tone, words.text);
      }
    },
  });
  const load = (next?: Said): Promise<boolean> => {
    said = next;
    return part.load();
  };

  /** The form `draw` drew last. */
  let shown: RegisterForm | undefined;
  const draw = (approval: boolean, password: boolean, passkey: boolean): void => {
    holdable = [];
    const f = registerForm(password);
    shown = f;
    const nodes: Node[] = [];
    if (approval) {
      nodes.push(line("cp-help", w["registration.approval"]));
    }
    nodes.push(f.form);
    if (passkey) {
      if (password) {
        nodes.push(h("hr"));
      }
      nodes.push(passkeyButton(f, !password));
    }
    nodes.push(line("cp-meta", signInLink()));
    body.replaceChildren(...nodes);
  };

  const registerForm = (withPassword: boolean): RegisterForm => {
    const form = accountForm("cp-stack");
    const summary = notice("danger", "");
    summary.hidden = true;
    const username = field({
      label: w["setup.username"],
      name: "username",
      autocomplete: "username",
      help: w["setup.usernameHelp"],
    });
    form.append(summary, username.root);
    let password: HTMLInputElement | undefined;
    let confirm: Confirm | undefined;
    if (withPassword) {
      const p = passwordField(
        {
          label: w["setup.password"],
          name: "password",
          autocomplete: "new-password",
          help: w["setup.passwordHelp"](passwordLength.min, passwordLength.max),
        },
        w["password.show"],
      );
      enhanceReveal(p.reveal, p.input, life);
      checkLength(p.input, passwordLength, w, life);
      const submit = actionButton(w["setup.submit"], { primary: true, type: "submit" });
      form.append(p.root, submit);
      holdable.push(submit);
      password = p.input;
      confirm = enhanceConfirm(submit, { busy: w["setup.busy"], done: w["setup.done"], ...life });
    }
    const parts: RegisterForm = { form, summary, username: username.input, password, confirm };
    for (const input of [parts.username, parts.password]) {
      input?.addEventListener(
        "input",
        () => {
          if (input.value.trim() !== "") {
            clearError(input);
          }
        },
        life,
      );
    }
    form.addEventListener(
      "submit",
      () => {
        if (!held()) {
          void byPassword(parts);
        }
      },
      life,
    );
    return parts;
  };

  /** Reports the empty fields, the password only when `password`; true
   *  when every field is ready to send. */
  const filled = (f: RegisterForm, password: boolean): boolean => {
    const empty: FieldError[] = [];
    if (f.username.value.trim() === "") {
      empty.push({ field: f.username, message: w["setup.usernameEmpty"] });
    }
    if (password && f.password !== undefined) {
      const misfit =
        f.password.value === ""
          ? w["setup.passwordEmpty"]
          : passwordMisfit(f.password.value, passwordLength, w);
      if (misfit !== undefined) {
        empty.push({ field: f.password, message: misfit });
      }
    }
    report(f, empty);
    return empty.length === 0;
  };

  const report = (f: RegisterForm, errors: readonly FieldError[]): void => {
    reportErrors(f.form, errors, { summary: f.summary, heading: w["form.summary"] });
  };

  /** An answer that made the account. `took` shows its recovery code even
   *  after the screen ended, since the person has no other copy. */
  const made = (
    a: Answer,
  ): a is Extract<Answer, { readonly signed_in: SignedIn } | { readonly waiting_approval: true }> =>
    "signed_in" in a || "waiting_approval" in a;

  /** Takes an answer that made the account; any other goes on to the
   *  pending steps. */
  const took = async (a: Answer, username: string, kept: () => Promise<void>): Promise<void> => {
    if (!made(a)) {
      continueSignIn(
        {
          client,
          access,
          words: w,
          run,
          body: part.lend(),
          notices,
          webauthn,
          username,
          passwordLength,
          https,
          has,
          // Under a second-factor rule the account exists only once the
          // enrolment finishes, so the password is kept with the browser then.
          finish: (result) => {
            taken.abort();
            if (!handed) {
              void kept().then(
                () => {
                  signedIn(result);
                },
                () => {
                  signedIn(result);
                },
              );
            }
          },
          take: () => {
            taken.abort();
          },
          restart: (again) => {
            void load(again);
          },
          waiting: () => {
            void kept().then(waiting, waiting);
          },
          // The attempt is spent: registration starts again from the form.
          ended: (r) => {
            void load().then((drew) => {
              if (drew && shown?.form.isConnected === true) {
                refused(r, shown);
              }
            });
          },
          // After `lend`, whose loan it ends.
          loan: part.life(),
          handed: taken.signal,
          ...life,
        },
        a,
      );
      return;
    }
    taken.abort();
    const code = "waiting_approval" in a ? a.recovery_code : a.signed_in.recovery_code;
    await kept().catch(() => undefined);
    if (code !== undefined) {
      await showRecoveryCode(code, w);
    }
    if (signal.aborted) {
      return;
    }
    if ("waiting_approval" in a) {
      waiting();
    } else {
      signedIn(a.signed_in);
    }
  };

  const byPassword = async (f: RegisterForm): Promise<void> => {
    if (f.password === undefined || f.confirm === undefined || !filled(f, true)) {
      return;
    }
    notices.clear();
    const request = { username: f.username.value, password: f.password.value };
    const kept = (): Promise<void> =>
      access.storePasswordCredential(request.username, request.password);
    const gate = watched({ signal: until });
    const got = await cycle(
      f.confirm,
      async () => {
        const answer: Result<Answer> | null = await attempt(
          "auth.register",
          send(gate, "register", client, request),
        );
        if (answer?.ok === true && made(answer.data)) {
          taken.abort();
        }
        return answer;
      },
      (answer) => answer?.ok === true && made(answer.data),
    );
    if (
      got === undefined ||
      (signal.aborted && !(got.answer?.ok === true && made(got.answer.data)))
    ) {
      return;
    }
    const answer = got.answer;
    if (answer?.ok === true) {
      await took(answer.data, request.username, kept);
    } else if (taken.signal.aborted) {
      return;
    } else if (gate.why() !== undefined) {
      https();
    } else if (answer === null) {
      notices.show("danger", w["generic.server"]);
    } else {
      refused(answer, f);
    }
  };

  /** Shows a refusal of either way in, on its field where it has one. */
  const refused = (r: Refusal, f: RegisterForm): void => {
    const code = codeOf(r);
    switch (code) {
      case "auth_username_taken":
        report(f, [{ field: f.username, message: w.auth_username_taken }]);
        return;
      case "auth_username_invalid":
        report(f, [{ field: f.username, message: usernameWords(r, w) }]);
        return;
      case "auth_password_rejected":
        if (f.password !== undefined) {
          report(f, [{ field: f.password, message: passwordWords(r, w, passwordLength) }]);
          return;
        }
        break;
      case "auth_registration_closed":
        settled("circle-alert", w.auth_registration_closed, part.lend());
        return;
      case "auth_registration_full":
        notices.show("warning", w.auth_registration_full);
        return;
      case "auth_sso_only":
        notices.show("danger", w.auth_sso_only);
        return;
      case "auth_forbidden":
        notices.show(
          "danger",
          reasonOf(r) === "no_usable_method"
            ? w["auth_forbidden.no_usable_method"]
            : w.auth_forbidden,
        );
        return;
      case "auth_breach_check_unavailable":
        notices.show("warning", w.auth_breach_check_unavailable);
        return;
      case "auth_origin_refused":
        notices.show("danger", w.auth_origin_refused);
        return;
      case "auth_https_required":
        https();
        return;
      case "auth_rate_limited": {
        const seconds = retryAfter(r);
        if (seconds !== undefined && seconds > 0) {
          hold = holdFor(
            seconds,
            notices,
            holdable,
            { text: w.auth_rate_limited, again: w["signIn.again"] },
            until,
          );
          return;
        }
        break;
      }
      default:
        break;
    }
    const why = generic(r, w);
    notices.show(why.tone, why.text);
  };

  const passkeyButton = (f: RegisterForm, primary: boolean): HTMLButtonElement => {
    const button = actionButton(w["setup.passkey"], { icon: "key-round", primary });
    holdable.push(button);
    whenRefused(() => {
      if (f.password === undefined) {
        settled("circle-alert", w["registration.noWay"], part.lend());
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
    }, part.life());
    const confirm = enhanceConfirm(button, {
      busy: w["setup.passkeyBusy"],
      done: w["setup.done"],
      ...life,
    });
    button.addEventListener(
      "click",
      () => {
        if (held() || !filled(f, false)) {
          return;
        }
        notices.clear();
        const request = { username: f.username.value };
        void cycle(
          confirm,
          () =>
            attempt("auth.register_passkey", () =>
              access.signUpWithPasskey(client, request).then(noteRefusal),
            ),
          (outcome) => outcome?.kind === "answered" && made(outcome.result),
          () => {
            taken.abort();
          },
        ).then(async (got) => {
          if (
            got === undefined ||
            (signal.aborted && !(got.answer?.kind === "answered" && made(got.answer.result)))
          ) {
            return;
          }
          const outcome: PendingPasskeyOutcome | null = got.answer;
          if (outcome?.kind === "answered") {
            await took(outcome.result, request.username, () => Promise.resolve());
          } else if (taken.signal.aborted) {
            return;
          } else if (outcome === null) {
            notices.show("danger", w["generic.server"]);
          } else {
            const why = passkeyMiss(outcome, w);
            if (why !== undefined && "ok" in why) {
              refused(why, f);
            } else if (why !== undefined) {
              notices.show(why.tone, why.text);
            }
          }
        });
      },
      life,
    );
    return button;
  };

  void load();
}
