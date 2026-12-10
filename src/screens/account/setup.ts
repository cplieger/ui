/**
 * setup.ts — the first-run screen: the setup token, the first account by
 * password or passkey, and the passkey offer after a password setup, with
 * each answer's words as docs/design-account.md "First run and invites"
 * lists them.
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, reportErrors, type FieldError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import {
  checkLength,
  codeOf,
  generic,
  genericAfter,
  passwordLengthOf,
  passwordMisfit,
  passkeyMiss,
  passwordWords,
  reasonOf,
  retryAfter,
  usernameWords,
  type Said,
} from "./answer.js";
import type {
  PasswordAnswer,
  RegisterOutcome,
  Refusal,
  Result,
  SetupAccess,
  SetupClient,
  PasskeySignInOutcome,
  StateResponse,
} from "./client.js";
import {
  accountForm,
  actionButton,
  el,
  field,
  heading,
  line,
  notice,
  passwordField,
} from "./dom.js";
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
  retryButton,
  slot,
  type Hold,
  type ScreenOptions,
  readState,
} from "./screen.js";
import { secureTransport, send, watched } from "./send.js";
import { wordsOf } from "./words.js";

export interface SetupOptions<C extends SetupClient> extends ScreenOptions {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: SetupAccess<C>;
  /** The app's name, for "Set up Release tracker". */
  readonly app: string;
  /** Asks for the setup token, its help showing `command` whole, the host
   *  command that prints it, such as
   *  `docker exec <container> <app> setup-token`. The field starts with
   *  `value`, else the link's `#token=`. */
  readonly token?: { readonly command: string; readonly value?: string };
  /** False leaves out the `<h1>`, for a host step that heads the region
   *  itself. */
  readonly heading?: boolean;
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

interface SetupForm {
  readonly form: HTMLFormElement;
  readonly summary: HTMLElement;
  readonly token: HTMLInputElement | undefined;
  readonly username: HTMLInputElement;
  /** Absent when the host mounts no `password` part. */
  readonly password: HTMLInputElement | undefined;
  readonly confirm: Confirm | undefined;
}

/** Fills `region`, the gate page's panel or a host's step, with the setup
 *  screen. */
export function mountSetup<C extends SetupClient>(
  region: HTMLElement,
  options: SetupOptions<C>,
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
  // Before anything else runs, so the token leaves the address bar at once.
  // A plain page leaves it there, for the person to open over HTTPS.
  const linked =
    options.token === undefined || !secureTransport()
      ? undefined
      : access.takeFragmentToken("token");
  installAnnouncer(life);
  installTooltips(life);

  const stack = el("div", "cp-stack");
  const title = options.heading === false ? undefined : heading(1, w["setup.title"](app));
  if (title !== undefined) {
    title.tabIndex = -1;
    region.setAttribute("aria-labelledby", title.id);
    stack.append(title);
  }
  const body = el("div", "cp-stack");
  const lead = headingOr(title, body);
  const notices = slot(el("div"), lead);
  notices.root.dataset["part"] = "notice";
  stack.append(notices.root, body);
  region.replaceChildren(stack);

  let hold: Hold | undefined;
  // `taken` aborts the moment an answer makes the account, before the
  // password is kept or the passkey offer answers: from then no form sends,
  // no read runs and no other answer draws. The host is handed on once.
  const taken = new AbortController();
  let handed = false;
  const until = AbortSignal.any([signal, taken.signal]);
  const isTaken = (): boolean => taken.signal.aborted;
  const held = (): boolean => taken.signal.aborted || hold?.active() === true;
  const ended = (): boolean => signal.aborted || handed;
  let holdable: HTMLElement[] = [];
  let passwordLength = passwordLengthOf(undefined);
  /** The last `state()` answer, for a further step's password route. */
  let stated: StateResponse | undefined;
  let webauthn = false;

  const done = (): void => {
    taken.abort();
    if (handed) {
      return;
    }
    handed = true;
    if (options.onDone === undefined) {
      navigate("/");
    } else {
      options.onDone();
    }
  };
  const alreadyDone = (): void => {
    taken.abort();
    if (handed) {
      return;
    }
    handed = true;
    if (options.onSetupComplete === undefined) {
      navigate(`${options.signInPath ?? "/sign-in"}?arrived=setup-complete`);
    } else {
      options.onSetupComplete();
    }
  };

  /** Runs one write, answering null when the write itself failed. */
  const attempt = async <T>(name: AccountAction, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await run(name, work);
    } catch {
      return null;
    }
  };

  /** What a write's answer leaves for the next draw to say. */
  let said: Said | undefined;
  /** "This app needs HTTPS" in place of the forms: access refuses every
   *  credential route over plain HTTP. */
  const https = (): void => {
    holdable = [];
    plainEnd.end();
    region.removeAttribute("aria-busy");
    notices.clear();
    body.replaceChildren(
      needsHttps(
        { httpsOrigin: httpsOriginOf(stated?.https_origin), reopen: options.token !== undefined },
        app,
        w,
      ),
    );
  };
  const part = screenPart<{ readonly state: StateResponse; readonly webauthn: boolean }>({
    content: body,
    scope: stack,
    heading: lead,
    busy: region,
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
      if (!s.setup_required) {
        body.replaceChildren();
        alreadyDone();
        return;
      }
      if (!s.secure || !secureTransport()) {
        https();
        return;
      }
      passwordLength = passwordLengthOf(s);
      webauthn = can;
      const passkey = has("setup-passkey") && s.passkeys && can && passkeysWork("create");
      if (!has("password") && !passkey) {
        body.replaceChildren();
        if (has("setup-passkey") && s.passkeys && can) {
          const shown = words ?? { tone: "danger", text: w["passkey.untrusted"] };
          notices.show(shown.tone, shown.text);
        } else {
          notices.show("neutral", w["setup.noWay"]);
        }
        return;
      }
      draw(passkey);
      if (words !== undefined) {
        notices.show(words.tone, words.text);
      }
    },
  });
  /** Reads `state()` and draws the screen from it, saying `next` over it. */
  const load = (next?: Said): Promise<boolean> => {
    said = next;
    return part.load();
  };

  /** The form `draw` drew last. */
  let shown: SetupForm | undefined;
  /** The token the last setup sent, for the form a further step draws. */
  let sent: string | undefined;
  const draw = (passkey: boolean): void => {
    holdable = [];
    const f = setupForm();
    shown = f;
    const nodes: Node[] = [f.form];
    if (passkey) {
      nodes.push(el("hr"), passkeyButton(f));
    }
    body.replaceChildren(...nodes);
  };

  const setupForm = (): SetupForm => {
    const withPassword = has("password");
    const form = accountForm("cp-stack");
    const summary = notice("danger", "");
    summary.hidden = true;
    form.append(summary);
    let token: HTMLInputElement | undefined;
    if (options.token !== undefined) {
      const value = sent ?? options.token.value ?? linked;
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
      const help = line("cp-help", `${w["setup.tokenHelp"]} `);
      help.append(el("code", "cp-mono", options.token.command));
      help.id = `${t.input.id}-help`;
      t.input.setAttribute("aria-describedby", help.id);
      t.input.classList.add("cp-mono");
      t.root.append(help);
      token = t.input;
      form.append(t.root);
    }
    const username = field({
      label: w["setup.username"],
      name: "username",
      autocomplete: "username",
      help: w["setup.usernameHelp"],
    });
    form.append(username.root);
    let password: HTMLInputElement | undefined;
    let confirm: Confirm | undefined;
    if (withPassword) {
      const f = passwordField(
        {
          label: w["setup.password"],
          name: "password",
          autocomplete: "new-password",
          help: w["setup.passwordHelp"](passwordLength.min, passwordLength.max),
        },
        w["password.show"],
      );
      enhanceReveal(f.reveal, f.input, life);
      checkLength(f.input, passwordLength, w, life);
      const submit = actionButton(w["setup.submit"], { primary: true, type: "submit" });
      form.append(f.root, submit);
      holdable.push(submit);
      password = f.input;
      confirm = enhanceConfirm(submit, { busy: w["setup.busy"], done: w["setup.done"], ...life });
    }
    const parts: SetupForm = {
      form,
      summary,
      token,
      username: username.input,
      password,
      confirm,
    };
    for (const input of [token, parts.username, parts.password]) {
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
          void setUp(parts);
        }
      },
      life,
    );
    return parts;
  };

  /** Reports the empty fields, and the password only when `password`;
   *  true when every field is ready to send. */
  const filled = (f: SetupForm, password: boolean): boolean => {
    const empty: FieldError[] = [];
    if (f.token?.value.trim() === "") {
      empty.push({ field: f.token, message: w["setup.tokenEmpty"] });
    }
    if (f.username.value.trim() === "") {
      empty.push({ field: f.username, message: w["setup.usernameEmpty"] });
    }
    const misfit =
      password && f.password !== undefined
        ? f.password.value === ""
          ? w["setup.passwordEmpty"]
          : passwordMisfit(f.password.value, passwordLength, w)
        : undefined;
    if (misfit !== undefined && f.password !== undefined) {
      empty.push({ field: f.password, message: misfit });
    }
    report(f, empty);
    return empty.length === 0;
  };

  const report = (f: SetupForm, errors: readonly FieldError[]): void => {
    reportErrors(f.form, errors, { summary: f.summary, heading: w["form.summary"] });
  };

  const tokenOf = (f: SetupForm): { readonly token?: string } => {
    if (f.token === undefined) {
      return {};
    }
    sent = f.token.value.trim();
    return { token: sent };
  };

  const setUp = async (f: SetupForm): Promise<void> => {
    // Without the password part the form sends nothing itself: Enter in
    // its one field is no setup.
    if (f.password === undefined || f.confirm === undefined || !filled(f, true)) {
      return;
    }
    notices.clear();
    const request = { ...tokenOf(f), username: f.username.value, password: f.password.value };
    const kept = (): Promise<void> =>
      access.storePasswordCredential(request.username, request.password);
    const gate = watched({ signal: until });
    const got = await cycle(
      f.confirm,
      async () => {
        const answer: Result<PasswordAnswer> | null = await attempt(
          "auth.setup",
          send(gate, "setup", client, request),
        );
        if (answer?.ok === true && !("pending" in answer.data)) {
          taken.abort();
          await kept().catch(() => undefined);
        }
        return answer;
      },
      (answer) => answer?.ok === true && !("pending" in answer.data),
    );
    if (got === undefined || signal.aborted) {
      return;
    }
    const answer = got.answer;
    if (answer?.ok === true && !("pending" in answer.data)) {
      // No offer once another way handed on while the password was kept.
      // A host gate that throws is no offer: the account exists either way.
      const offer =
        !handed &&
        has("passkeys") &&
        webauthn &&
        passkeysWork("create") &&
        (await Promise.resolve()
          .then(() => options.offerPasskey?.())
          .catch(() => false)) === true;
      if (ended()) {
        return;
      }
      if (offer) {
        offerPasskey();
      } else {
        done();
      }
      return;
    }
    if (taken.signal.aborted) {
      return;
    }
    if (gate.why() !== undefined) {
      https();
    } else if (answer === null) {
      notices.show("danger", w["generic.server"], resubmit(f));
    } else if (!answer.ok) {
      setupRefused(answer, f);
    } else if ("pending" in answer.data) {
      // Under a second-factor rule the account exists only once the
      // enrolment finishes, so the password is kept with the browser then.
      continueSignIn(
        {
          client,
          access,
          words: w,
          run,
          body: part.lend(),
          notices,
          webauthn,
          username: request.username,
          passwordLength,
          https,
          has,
          finish: () => {
            taken.abort();
            if (!handed) {
              void kept().then(done, done);
            }
          },
          take: () => {
            taken.abort();
          },
          restart: (said) => {
            void load(said);
          },
          // The attempt is spent: setup starts again from the form.
          ended: (r) => {
            void load().then((drew) => {
              if (drew && shown?.form.isConnected === true) {
                setupRefused(r, shown);
              }
            });
          },
          // After `lend`, whose loan it ends.
          loan: part.life(),
          handed: taken.signal,
          ...life,
        },
        answer.data,
      );
    }
  };

  const resubmit = (f: SetupForm): HTMLButtonElement =>
    retryButton(w["generic.retry"], () => {
      f.form.requestSubmit();
    });

  /** Shows a refusal of either setup; every typed value stays. */
  const setupRefused = (r: Refusal, f: SetupForm): void => {
    const code = codeOf(r);
    switch (code) {
      case "auth_setup_token_required":
      case "auth_token_invalid": {
        const words =
          code === "auth_token_invalid" ? w.auth_token_invalid : w.auth_setup_token_required;
        if (f.token === undefined) {
          notices.show("danger", words);
        } else {
          report(f, [{ field: f.token, message: words }]);
        }
        return;
      }
      case "auth_username_invalid":
        report(f, [{ field: f.username, message: usernameWords(r, w) }]);
        return;
      case "auth_password_rejected":
        if (f.password !== undefined) {
          report(f, [{ field: f.password, message: passwordWords(r, w, passwordLength) }]);
          return;
        }
        break;
      case "auth_breach_check_unavailable":
        notices.show("warning", w.auth_breach_check_unavailable);
        return;
      case "auth_setup_complete":
        alreadyDone();
        return;
      case "auth_https_required":
        https();
        return;
      case "auth_forbidden":
        if (reasonOf(r) === "no_usable_method") {
          notices.show("danger", w["auth_forbidden.no_usable_method"]);
          return;
        }
        break;
      case "auth_origin_refused":
        notices.show("danger", w.auth_origin_refused);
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
    const said = generic(r, w);
    notices.show(said.tone, said.text, resubmit(f));
  };

  const passkeyButton = (f: SetupForm): HTMLButtonElement => {
    const button = actionButton(w["setup.passkey"], { icon: "key-round" });
    holdable.push(button);
    whenRefused(() => {
      const focused = document.activeElement === button;
      if (f.password === undefined) {
        body.replaceChildren();
        return;
      }
      button.previousElementSibling?.remove();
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
        const request = { ...tokenOf(f), username: f.username.value };
        void cycle(
          confirm,
          () =>
            attempt("auth.setup_passkey", () =>
              access.setupWithPasskey(client, request).then(noteRefusal),
            ),
          (outcome) => outcome?.kind === "signed-in",
          () => {
            taken.abort();
          },
        ).then((got) => {
          if (got === undefined || signal.aborted) {
            return;
          }
          const outcome: PasskeySignInOutcome | null = got.answer;
          if (outcome?.kind === "signed-in") {
            done();
          } else if (taken.signal.aborted) {
            return;
          } else if (outcome === null) {
            notices.show("danger", w["generic.server"]);
          } else {
            const said = passkeyMiss(outcome, w);
            if (said !== undefined && "ok" in said) {
              setupRefused(said, f);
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

  /** The step after a password setup: Add a passkey, or Skip. */
  const offerPasskey = (): void => {
    notices.show("success", w["setup.created"]);
    const invitation = el("p", undefined, w["setup.offer"]);
    const add = actionButton(w["setup.offerAdd"], { icon: "key-round", primary: true });
    const skip = el("button", "cp-button", w["setup.offerSkip"]);
    skip.type = "button";
    // Skip ends the offer, so a passkey answering after it only shows the
    // recovery code it carries.
    const offer = new AbortController();
    skip.addEventListener(
      "click",
      () => {
        offer.abort();
        done();
      },
      life,
    );
    const confirm = enhanceConfirm(add, {
      busy: w["setup.offerBusy"],
      done: w["setup.offerDone"],
      ...life,
    });
    add.addEventListener(
      "click",
      () => {
        if (ended()) {
          return;
        }
        notices.clear();
        void cycle(
          confirm,
          () => attempt("auth.passkey_add", () => access.registerPasskey(client).then(noteRefusal)),
          (outcome) => outcome?.kind === "registered",
        ).then((got) => {
          if (got === undefined) {
            return;
          }
          const outcome: RegisterOutcome | null = got.answer;
          const left = (): boolean => ended() || offer.signal.aborted;
          if (outcome?.kind === "registered") {
            if (outcome.recovery_code === undefined) {
              if (!left()) {
                done();
              }
            } else {
              void showRecoveryCode(outcome.recovery_code, w).then(() => {
                if (!left()) {
                  done();
                }
              });
            }
          } else if (left()) {
            return;
          } else if (outcome === null) {
            notices.show("danger", w["generic.server"]);
          } else {
            const said = passkeyMiss(outcome, w);
            if (said !== undefined && !("ok" in said)) {
              notices.show(said.tone, said.text);
            } else if (said !== undefined && codeOf(said) === "auth_origin_refused") {
              notices.show("danger", w.auth_origin_refused);
            } else if (said !== undefined) {
              notices.show("danger", generic(said, w).text);
            }
          }
          if (!passkeysWork("create")) {
            invitation.remove();
            add.remove();
            skip.focus();
          }
        });
      },
      life,
    );
    const actions = el("div", "cp-cluster");
    actions.append(add, skip);
    part.lend().replaceChildren(invitation, actions);
    add.focus();
  };

  void load();
}
