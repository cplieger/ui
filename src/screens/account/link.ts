/**
 * link.ts — the forms of "Link this identity", the sign-in screen's view
 * after a single sign-on return that no account uses (the pending link):
 * the account this browser is signed in to, the owner's temporary password
 * under `sso: "only"`, and "Create a new account" when the answer offers it.
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { clearError, reportErrors, type FieldError } from "../../forms/form/form.js";
import { h } from "../../core/tree/tree.js";
import { codeOf, generic, oidcOffWords, reasonOf, usernameWords, type Said } from "./answer.js";
import type { MeView, PendingLinkView, Refusal, Result, SignInClient, SignedIn } from "./client.js";
import { accountForm, actionButton, field, heading, line } from "./dom.js";
import { notice } from "../../feedback/notice/notice.js";
import type { AccountAction } from "./run.js";
import { cycle, ENDED, read, readState, untilEnded, type Slot } from "./screen.js";
import { send as dispatch, sendable, watched } from "./send.js";
import type { AccountWords } from "./words.js";

export interface LinkContext {
  readonly client: SignInClient;
  readonly words: AccountWords;
  readonly provider: string;
  /** `PendingLinkView.attempt` of the identity the page shows: every write
   *  on it sends it. */
  readonly shown: string;
  readonly notices: Slot;
  /** Runs one write, answering null when the write itself failed. */
  readonly attempt: <T>(name: AccountAction, work: () => Promise<T>) => Promise<T | null>;
  /** Buttons a rate limit holds. */
  readonly holdable: HTMLElement[];
  /** Signed in, with the identity linked. */
  readonly done: (signedIn: SignedIn) => void;
  /** Back to the plain sign-in screen, saying why. */
  readonly reload: (said: Said) => void;
  /** Draws the link again from a fresh state, saying why. */
  readonly redraw: (said: Said) => void;
  /** Draws the link again as for a signed-out browser, saying why. */
  readonly signedOut: (said: Said) => void;
  /** Shows a refusal no form words itself. */
  readonly refused: (r: Refusal) => void;
  /** A hold, or a sign-in already taken: either stops a send. */
  readonly held: () => boolean;
  /** Marks a sign-in taken the moment its answer comes, so no other form
   *  sends while its button's busy state holds. */
  readonly take: () => void;
  /** Aborts once the screen took a sign-in; an answer after it draws nothing. */
  readonly taken: AbortSignal;
  /** Draws "This app needs HTTPS" in place of the link: the page is not
   *  HTTPS, where access refuses every credential route. */
  readonly https: () => void;
  readonly navigate: (url: string) => void;
  readonly signal?: AbortSignal;
}

/** The screen ended, or took a sign-in: an answer then draws nothing. */
const ended = (x: LinkContext): boolean => x.signal?.aborted === true || x.taken.aborted;

/** Aborts when the screen ends or takes a sign-in. */
const until = (x: LinkContext): AbortSignal =>
  x.signal === undefined ? x.taken : AbortSignal.any([x.signal, x.taken]);

/** The words for a pending link that cannot go on: its sign-in lapsed,
 *  or its read or the link flow's start was refused. */
export function lapsed(r: Refusal, w: AccountWords, provider: string): Said {
  switch (codeOf(r)) {
    case "auth_not_found":
      return { tone: "warning", text: w["link.expired"](provider) };
    case "auth_oidc_unavailable":
      return { tone: "danger", text: oidcOffWords(r, w) };
    default:
      return generic(r, w);
  }
}

/** A write answered `auth_not_found`: the identity it named ended, or a
 *  newer provider sign-in in this browser replaced it, which a fresh
 *  pending read tells apart. */
async function notFound(x: LinkContext, r: Refusal): Promise<void> {
  const now = await untilEnded(
    () =>
      read(
        (): Promise<Result<PendingLinkView>> =>
          x.client.oidcPending?.() ?? Promise.reject(new Error("no call")),
      ),
    until(x),
  );
  if (now === ENDED || ended(x)) {
    return;
  }
  if (now.ok && now.data.attempt !== x.shown) {
    x.redraw({ tone: "warning", text: x.words["link.replaced"] });
    return;
  }
  x.reload(lapsed(r, x.words, x.provider));
}

/** A refusal that says this browser has no session. */
export const signedOutBy = (r: Refusal): boolean =>
  codeOf(r) === "auth_session_expired" || codeOf(r) === "auth_required";

/** A submit the rules refused until the provider signs the identity in
 *  again. */
const confirmRequired = (r: Refusal): boolean =>
  codeOf(r) === "auth_oidc_failed" && reasonOf(r) === "confirm_required";

/** A submit the admission rule refused; access cleared the pending
 *  identity, so the attempt ends. */
const notAdmitted = (r: Refusal): boolean =>
  codeOf(r) === "auth_forbidden" && reasonOf(r) === "not_admitted";

const denied = (w: AccountWords): Said => ({
  tone: "danger",
  text: w["auth_forbidden.not_admitted"],
});

/** Shows a refusal of a pending submit or the confirm's start, wording
 *  the identity's conflicts and a provider that is down. */
function refusedLink(x: LinkContext, r: Refusal): void {
  if (codeOf(r) === "auth_second_factor_required" && reasonOf(r) === "oidc_assurance") {
    noSecondFactor(x);
    return;
  }
  switch (codeOf(r)) {
    case "auth_identity_taken":
      x.notices.show("danger", x.words.auth_identity_taken);
      return;
    case "auth_already_linked":
      x.notices.show("danger", x.words.auth_already_linked);
      return;
    case "auth_oidc_unavailable":
      x.notices.show("danger", oidcOffWords(r, x.words));
      return;
    default:
      x.refused(r);
  }
}

/** A submit refused because the provider reported no second factor for
 *  the identity: access keeps it pending, so a confirm whose provider
 *  sign-in reports one lets the next submit through. */
function noSecondFactor(x: LinkContext): void {
  const { words: w, signal } = x;
  if (x.client.oidcStartConfirm === undefined) {
    x.reload({ tone: "warning", text: w["oidc.noSecondFactor"](x.provider) });
    return;
  }
  const life = signal === undefined ? {} : { signal };
  const go = actionButton(w["link.confirm"](x.provider));
  x.holdable.push(go);
  const confirm = enhanceConfirm(go, { busy: w["link.confirmBusy"], done: false, ...life });
  go.addEventListener(
    "click",
    () => {
      if (!x.held()) {
        void confirmPending(x, confirm);
      }
    },
    life,
  );
  x.notices.show("warning", w["link.noSecondFactor"](x.provider), go);
}

/** Sends the person to the provider to sign the pending identity in
 *  again; its return (`?oidc=confirmed`) draws the link afresh. */
async function confirmPending(x: LinkContext, confirm?: Confirm): Promise<void> {
  const work = (): Promise<Result<{ readonly url: string }> | null> =>
    x.attempt(
      "auth.pending_confirm",
      (): Promise<Result<{ readonly url: string }>> =>
        x.client.oidcStartConfirm?.({ attempt: x.shown }) ?? Promise.reject(new Error("no call")),
    );
  const answer =
    confirm === undefined
      ? await work()
      : (await cycle(confirm, work, (a) => a?.ok === true))?.answer;
  if (answer === undefined || ended(x)) {
    return;
  }
  if (answer?.ok === true) {
    x.navigate(answer.data.url);
  } else if (answer === null) {
    x.notices.show("danger", x.words["generic.server"]);
  } else if (codeOf(answer) === "auth_not_found") {
    await notFound(x, answer);
  } else {
    refusedLink(x, answer);
  }
}

/** A link's place while the identity's proof is not fresh: a link would
 *  answer `confirm_required`, so the provider confirms it first. */
export function confirmFirst(x: LinkContext): HTMLElement {
  const { words: w, signal } = x;
  const life = signal === undefined ? {} : { signal };
  const root = h("div", { class: "cp-stack" });
  const go = actionButton(w["link.confirm"](x.provider), { primary: true });
  x.holdable.push(go);
  const confirm = enhanceConfirm(go, { busy: w["link.confirmBusy"], done: false, ...life });
  go.addEventListener(
    "click",
    () => {
      if (!x.held()) {
        x.notices.clear();
        void confirmPending(x, confirm);
      }
    },
    life,
  );
  root.append(line("cp-help", w["link.confirmLine"](x.provider)), go);
  return root;
}

/** "Link to <username>": links the identity to the account this browser
 *  is signed in to, then goes on as that account. */
export function directLink(x: LinkContext, username: string): HTMLElement {
  const { words: w, signal } = x;
  const life = signal === undefined ? {} : { signal };
  const go = actionButton(w["link.direct"](username), { primary: true });
  x.holdable.push(go);
  const confirm = enhanceConfirm(go, { busy: w["link.busy"], done: w["link.done"], ...life });
  const send = async (): Promise<void> => {
    const got = await cycle(
      confirm,
      () =>
        x.attempt(
          "auth.pending_link",
          (): Promise<Result<MeView>> =>
            x.client.oidcLinkPending?.({ attempt: x.shown }) ??
            Promise.reject(new Error("no call")),
        ),
      (answer) => answer?.ok === true,
      x.take,
    );
    if (got === undefined || x.signal?.aborted === true) {
      return;
    }
    const answer = got.answer;
    if (answer?.ok === true) {
      x.done({ user: answer.data.user });
    } else if (ended(x)) {
      return;
    } else if (answer === null) {
      x.notices.show("danger", w["generic.server"]);
    } else if (codeOf(answer) === "auth_not_found") {
      await notFound(x, answer);
    } else if (codeOf(answer) === "auth_recent_auth_required") {
      // A step-up would rotate the session, which ends the pending identity.
      x.signedOut({ tone: "warning", text: w["link.notRecent"](username) });
    } else if (signedOutBy(answer)) {
      x.signedOut({ tone: "neutral", text: w["arrived.session-ended"] });
    } else if (confirmRequired(answer)) {
      await confirmPending(x);
    } else if (notAdmitted(answer)) {
      x.reload(denied(w));
    } else {
      refusedLink(x, answer);
    }
  };
  go.addEventListener(
    "click",
    () => {
      if (!x.held()) {
        x.notices.clear();
        void send();
      }
    },
    life,
  );
  return go;
}

const empty = (input: HTMLInputElement): boolean => input.value.trim() === "";

const clearOnInput = (inputs: readonly HTMLInputElement[], signal?: AbortSignal): void => {
  for (const input of inputs) {
    input.addEventListener(
      "input",
      () => {
        if (!empty(input)) {
          clearError(input);
        }
      },
      signal === undefined ? {} : { signal },
    );
  }
};

interface Form {
  readonly form: HTMLFormElement;
  readonly summary: HTMLElement;
}

function form(): Form {
  const f = accountForm("cp-stack");
  const summary = notice("danger", "");
  summary.hidden = true;
  f.append(summary);
  return { form: f, summary };
}

/** Under `sso: "only"`: the account's username and a temporary password
 *  the owner issued on the server, which link the identity and sign in. */
export function adminLinkForm(x: LinkContext): HTMLFormElement {
  const { client, words: w, signal } = x;
  const life = signal === undefined ? {} : { signal };
  const { form: f, summary } = form();
  const username = field({ label: w["link.username"], name: "username", autocomplete: "username" });
  const secret = field({
    label: w["link.temporary"],
    name: "temporary_password",
    type: "password",
    autocomplete: "one-time-code",
  });
  const submit = actionButton(w["link.submit"], { primary: true, type: "submit" });
  f.append(username.root, secret.root, submit);
  x.holdable.push(submit);
  const confirm = enhanceConfirm(submit, { busy: w["link.busy"], done: w["link.done"], ...life });
  clearOnInput([username.input, secret.input], signal);
  const report = (errors: readonly FieldError[]): void => {
    reportErrors(f, errors, { summary, heading: w["form.summary"] });
  };

  const send = async (): Promise<void> => {
    const errors: FieldError[] = [];
    if (empty(username.input)) {
      errors.push({ field: username.input, message: w["link.usernameEmpty"] });
    }
    if (secret.input.value === "") {
      errors.push({ field: secret.input, message: w["link.temporaryEmpty"] });
    }
    report(errors);
    if (errors.length > 0 || !sendable(client, "admin-link")) {
      return;
    }
    x.notices.clear();
    const gate = watched({
      signal: until(x),
    });
    const request = {
      attempt: x.shown,
      username: username.input.value,
      temporary_password: secret.input.value,
    };
    const got = await cycle(
      confirm,
      () => x.attempt("auth.pending_link_admin", dispatch(gate, "admin-link", client, request)),
      (answer) => answer?.ok === true,
      x.take,
    );
    if (got === undefined || x.signal?.aborted === true) {
      return;
    }
    const answer = got.answer;
    if (gate.why() !== undefined) {
      x.https();
    } else if (answer?.ok === true) {
      x.done(answer.data);
    } else if (ended(x)) {
      return;
    } else if (answer === null) {
      x.notices.show("danger", w["generic.server"]);
    } else if (codeOf(answer) === "auth_invalid_credentials") {
      // access answers a mode that is no longer "only" the same way.
      const state = await untilEnded(() => readState(client), until(x));
      if (state === ENDED || ended(x)) {
        return;
      }
      if (state.ok && (state.data.sso ?? "alongside") !== "only") {
        x.redraw({ tone: "warning", text: w["link.notNow"] });
        return;
      }
      x.notices.show("danger", w["link.wrong"]);
      secret.input.focus();
      secret.input.select();
    } else if (codeOf(answer) === "auth_not_found") {
      await notFound(x, answer);
    } else if (confirmRequired(answer)) {
      // The form comes back empty from the provider, and the page left may
      // stay in the back/forward cache.
      secret.input.value = "";
      await confirmPending(x);
    } else if (notAdmitted(answer)) {
      x.reload(denied(w));
    } else {
      refusedLink(x, answer);
    }
  };
  f.addEventListener(
    "submit",
    () => {
      if (!x.held()) {
        void send();
      }
    },
    life,
  );
  return f;
}

/** "Create a new account": its heading, line and form, the username filled
 *  with the provider's suggestion. */
export function createSection(x: LinkContext, pending: PendingLinkView): HTMLElement {
  const { client, words: w, signal } = x;
  const life = signal === undefined ? {} : { signal };
  const section = h("section", { class: "cp-stack" });
  const title = heading(2, w["link.create"]);
  section.setAttribute("aria-labelledby", title.id);
  const { form: f, summary } = form();
  const username = field({
    label: w["setup.username"],
    name: "new_username",
    autocomplete: "username",
    help: w["setup.usernameHelp"],
    ...(pending.suggested_username === undefined ? {} : { value: pending.suggested_username }),
  });
  const submit = actionButton(w["setup.submit"], { type: "submit" });
  f.append(username.root, submit);
  x.holdable.push(submit);
  const confirm = enhanceConfirm(submit, { busy: w["setup.busy"], done: w["setup.done"], ...life });
  clearOnInput([username.input], signal);
  const onField = (message: string): void => {
    reportErrors(f, [{ field: username.input, message }], { summary, heading: w["form.summary"] });
  };

  const send = async (): Promise<void> => {
    if (empty(username.input)) {
      onField(w["setup.usernameEmpty"]);
      return;
    }
    reportErrors(f, [], { summary, heading: w["form.summary"] });
    x.notices.clear();
    const request = { attempt: x.shown, username: username.input.value.trim() };
    const got = await cycle(
      confirm,
      () =>
        x.attempt(
          "auth.pending_create",
          (): Promise<Result<SignedIn>> =>
            client.oidcCreatePending?.(request) ?? Promise.reject(new Error("no call")),
        ),
      (answer) => answer?.ok === true,
      x.take,
    );
    if (got === undefined || x.signal?.aborted === true) {
      return;
    }
    const answer = got.answer;
    if (answer?.ok === true) {
      x.done(answer.data);
      return;
    }
    if (ended(x)) {
      return;
    }
    if (answer === null) {
      x.notices.show("danger", w["generic.server"]);
      return;
    }
    if (confirmRequired(answer)) {
      await confirmPending(x);
      return;
    }
    switch (codeOf(answer)) {
      case "auth_username_taken":
        onField(w.auth_username_taken);
        return;
      case "auth_username_invalid":
        onField(usernameWords(answer, w));
        return;
      case "auth_not_found":
        await notFound(x, answer);
        return;
      case "auth_forbidden":
        if (reasonOf(answer) === "provisioning_disabled") {
          section.remove();
          x.notices.show("danger", w["auth_forbidden.provisioning_disabled"]);
          return;
        }
        if (notAdmitted(answer)) {
          x.reload(denied(w));
          return;
        }
        refusedLink(x, answer);
        return;
      default:
        refusedLink(x, answer);
    }
  };
  f.addEventListener(
    "submit",
    () => {
      if (!x.held()) {
        void send();
      }
    },
    life,
  );
  section.append(title, line("cp-help", w["link.createLine"](x.provider)), f);
  return section;
}
