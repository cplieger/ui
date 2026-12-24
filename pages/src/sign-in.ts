/**
 * sign-in.ts: the sign-in, one conversation with the app. The page sends
 * what it knows, the app says what is still needed, and everything is sent
 * again with that, until the person is in. What is typed lives in this
 * closure alone, never in an address or a store, and ends with it.
 * @module
 */

import { announce, installAnnouncer } from "../../src/feedback/announce/announce.js";
import { clearError, showError } from "../../src/forms/form/form.js";
import { enhanceCopy } from "../../src/forms/copy/copy.js";
import { enhanceReveal } from "../../src/forms/secret/secret.js";
import { installPress } from "../../src/core/press/press.js";
import { installTooltips } from "../../src/overlays/tooltip/tooltip.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { qrCode } from "../../src/media/qr/qr.js";
import { authenticator, outside } from "./address.js";
import { button, glyph, h, sentence, uid, type Child } from "./draw.js";
import { looksLikeOneTimeCode } from "./one-time.js";
import type { Answer, Api, FieldFault } from "./screens.js";
import { langOf, speech, type Speech } from "./speech.js";
import { signInEnglish } from "./words.sign-in.en.js";

// ---- what the app says and hears (package door of cplieger/access) ----

interface Ways {
  readonly set_up: boolean;
  readonly passkeys: boolean;
  readonly service?: string;
  readonly service_only: boolean;
  /** The fewest characters of a password. */
  readonly password_min?: number;
}
interface PasskeyAsk {
  readonly options: string;
  readonly ticket: string;
  readonly ends: string;
}
interface Enrolment {
  readonly secret: string;
  readonly uri: string;
  readonly ticket: string;
  readonly passkey?: PasskeyAsk | null;
}
interface Step {
  readonly in: boolean;
  readonly needed: readonly string[];
  readonly enrolment?: Enrolment | null;
  readonly recovery_code?: string;
}
interface Sent {
  readonly name?: string;
  readonly password?: string;
  readonly new_password?: string;
  readonly second_factor?: string;
  readonly passkey?: { readonly ticket: string; readonly response: string };
  readonly new_second_factor?: {
    readonly ticket: string;
    readonly code?: string;
    readonly response?: string;
  };
}

export interface SignInApp {
  readonly name: string;
  /** The letter of the app's mark. */
  readonly letter: string;
  readonly api: Pick<Api, "call">;
}
export interface Asking {
  /** Why the page asks: at the start, because the sign-in ended while
   *  something was typed, or because a press needs a fresh one. */
  readonly why: "start" | "ended" | "fresh";
  /** The name of whoever signed in before. */
  readonly person?: string | undefined;
  /** What went wrong on the way back from the login service. */
  readonly trouble?: string | undefined;
}

interface Field {
  readonly root: HTMLElement;
  readonly input: HTMLInputElement;
}

/** Draws the sign-in into `host` and resolves once the person is in. Each
 *  step's title goes into `heading`, a dialog's own, else above the step. */
export function signIn(
  host: HTMLElement,
  heading: HTMLElement | undefined,
  app: SignInApp,
  said: Speech,
  asking: Asking,
  signal: AbortSignal,
): Promise<void> {
  const { say } = said;
  /** The page took the sign-in away while something was awaited. */
  const over = (): boolean => signal.aborted;
  const call = (name: string, input: object): Promise<Answer> =>
    app.api.call(name as never, input as never, { signal }) as Promise<Answer>;

  return new Promise((done) => {
    let ways: Ways = { set_up: true, passkeys: false, service_only: false };
    let sent: Sent = {};
    /** The first enrolment stays while the person scans it, though every
     *  answer brings another. */
    let kept: Enrolment | undefined;
    let busy = false;
    /** The passkey offer inside the name field, while it is open. */
    let offer: AbortController | undefined;
    signal.addEventListener("abort", () => {
      offer?.abort();
    });

    // ---- drawing ----

    const trouble = h("div", {});
    const complain = (words: string): void => {
      trouble.replaceChildren(notice("danger", words));
      announce(words, "assertive");
    };
    const field = (
      name: string,
      words: string,
      help: string | undefined,
      attrs: Readonly<Record<string, string | undefined>>,
    ): Field => {
      const id = uid("sign");
      const input = h("input", {
        class: "cp-input",
        id,
        name,
        type: "text",
        autocapitalize: "none",
        spellcheck: "false",
        "aria-required": "true",
        "aria-describedby": help === undefined ? undefined : `${id}-help`,
        ...attrs,
      });
      input.addEventListener("input", () => {
        clearError(input);
      });
      let control: HTMLElement = input;
      if (attrs["type"] === "password") {
        const show = h(
          "button",
          {
            class: "cp-button",
            "data-variant": "quiet",
            type: "button",
            "aria-label": say("sign.show"),
            "data-cp-tip": say("sign.show"),
          },
          glyph("eye"),
          h("span", {
            class: "cp-icon",
            "data-cp-icon": "eye-off",
            "data-part": "on",
            "aria-hidden": "true",
          }),
        );
        enhanceReveal(show, input, { signal });
        control = h("div", { class: "cp-input-wrap" }, input, show);
      }
      return {
        input,
        root: h(
          "div",
          { class: "cp-field" },
          h("label", { class: "cp-label", for: id }, words),
          control,
          help !== undefined && h("span", { class: "cp-help", id: `${id}-help` }, help),
        ),
      };
    };
    /** Whether every field holds something; else the first empty one says so. */
    const filled = (...fields: readonly Field[]): boolean => {
      const empty = fields.filter((f) => f.input.value.trim() === "");
      for (const f of empty) {
        showError(f.input, say("fault.required"));
      }
      empty[0]?.input.focus();
      return empty.length === 0;
    };
    /** One step: a heading, what went wrong, and a form. */
    const draw = (
      title: string,
      lead: Child,
      kids: readonly Child[],
      go: { readonly words: string; readonly send: () => void } | undefined,
      after: readonly Child[] = [],
    ): void => {
      const top = heading ?? h("h1", { tabindex: "-1", id: uid("sign") });
      top.textContent = title;
      trouble.replaceChildren();
      // Were its script gone, a posted form would not put a password into the address.
      const form = h(
        "form",
        { class: "cp-form", method: "post", novalidate: "", "aria-labelledby": top.id },
        ...kids,
        go !== undefined && button(go.words, { primary: true, type: "submit" }),
      );
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!busy) {
          go?.send();
        }
      });
      host.replaceChildren(
        h(
          "div",
          { class: "cp-stack" },
          heading === undefined && top,
          lead,
          trouble,
          form,
          ...after,
        ),
      );
      (form.querySelector<HTMLElement>("input:not([hidden])") ?? top).focus({
        preventScroll: true,
      });
    };
    /** The name for a password manager, in a step that does not ask for it. */
    const quietName = (): HTMLInputElement =>
      h("input", {
        type: "text",
        name: "username",
        autocomplete: "username",
        value: sent.name ?? "",
        hidden: "",
        readonly: "",
      });
    const notYou = (): HTMLElement =>
      h(
        "p",
        { class: "cp-meta" },
        ...sentence(said.parts("sign.not_you", { name: sent.name ?? "" }), {
          other: (kids) => {
            const b = button("", { quiet: true, small: true });
            b.replaceChildren(...kids);
            b.addEventListener("click", () => {
              start();
            });
            return b;
          },
        }),
      );

    // ---- sending ----

    const send = async (more: Sent): Promise<void> => {
      if (busy) {
        return;
      }
      busy = true;
      host.setAttribute("aria-busy", "true");
      const all: Sent = { ...sent, ...more };
      const a = await call("session.start", { body: all });
      busy = false;
      host.removeAttribute("aria-busy");
      if (over()) {
        return;
      }
      if (!a.ok) {
        await refused(a, all);
        return;
      }
      const step = a.value as Step;
      if (step.in) {
        sent = {};
        kept = undefined;
        if (step.recovery_code === undefined || step.recovery_code === "") {
          done();
        } else {
          keep(step.recovery_code);
        }
        return;
      }
      sent = all;
      kept ??= step.enrolment ?? undefined;
      next(step.needed);
    };

    let codeField: HTMLInputElement | undefined;
    let passwordField: HTMLInputElement | undefined;
    const wrong = (input: HTMLInputElement | undefined, words: string): void => {
      if (input?.isConnected !== true) {
        complain(words);
        return;
      }
      showError(input, words);
      input.focus();
      input.select();
      announce(words, "assertive");
    };
    const refused = async (a: Answer & { ok: false }, all: Sent): Promise<void> => {
      const words = said.why(a);
      if (a.refusal === undefined && a.code === "no_answer") {
        // It may have worked with only the answer lost.
        const me = await call("me.get", {});
        if (me.ok && asking.why === "start") {
          sent = {};
          if (all.new_second_factor === undefined) {
            done();
          } else {
            draw(say("sign.keep_title"), h("p", {}, say("sign.keep_lost")), [], {
              words: say("sign.next"),
              send: done,
            });
          }
          return;
        }
      }
      if (a.code === "wrong_sign_in") {
        const { name } = all;
        start(words, name);
        return;
      }
      if (a.code === "wrong_second_factor") {
        wrong(codeField, words);
        return;
      }
      const faults: readonly FieldFault[] = a.refusal?.fields ?? [];
      const at = (path: string): FieldFault | undefined =>
        faults.find((f) => f.path.replace(/^body\./, "") === path);
      const badPassword = at("new_password");
      if (badPassword !== undefined) {
        const { code, min = 0, max = 0 } = badPassword;
        let fault: string;
        try {
          fault = say(`fault.${code}`, { min, max, code });
        } catch {
          fault = say("fault.other", { code });
        }
        // A passkey made with it stays good: only the password is asked again.
        sent = all;
        wrong(passwordField, fault);
        return;
      }
      if (a.code === "enrolment_over" || at("new_second_factor.ticket") !== undefined) {
        kept = undefined;
        const { new_second_factor: _old, ...rest } = all;
        sent = rest;
        await send({});
        complain(say("code.enrolment_over"));
        return;
      }
      complain(words);
    };

    // ---- passkeys ----

    const canPasskey =
      "PublicKeyCredential" in globalThis &&
      "parseRequestOptionsFromJSON" in PublicKeyCredential &&
      "parseCreationOptionsFromJSON" in PublicKeyCredential;
    /** The browser's answer as the app takes it, or undefined when the
     *  person changed their mind or nothing fitted. */
    const answered = async (ask: () => Promise<Credential | null>): Promise<string | undefined> => {
      try {
        const c = await ask();
        return c === null ? undefined : JSON.stringify((c as PublicKeyCredential).toJSON());
      } catch {
        return undefined;
      }
    };
    /** Asks for a passkey, in the browser's window or among the names it
     *  offers in the name field. */
    const usePasskey = async (quietly?: AbortSignal): Promise<void> => {
      if (quietly === undefined) {
        offer?.abort(); // a browser runs one question at a time
      }
      const a = await call("session.passkey", {});
      if (over() || quietly?.aborted === true) {
        return;
      }
      if (!a.ok) {
        if (quietly === undefined) {
          complain(said.why(a));
        }
        return;
      }
      const ask = a.value as PasskeyAsk;
      const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(
        JSON.parse(ask.options) as PublicKeyCredentialRequestOptionsJSON,
      );
      const response = await answered(() =>
        navigator.credentials.get(
          quietly === undefined
            ? { publicKey, signal }
            : { publicKey, signal: quietly, mediation: "conditional" },
        ),
      );
      if (over()) {
        return;
      }
      if (response !== undefined) {
        await send({ passkey: { ticket: ask.ticket, response } });
      } else if (quietly === undefined) {
        complain(say("sign.passkey_none"));
      }
    };
    /** Offers passkeys among the names of the name field. The app's question
     *  ends after minutes, so it is asked anew when the field is entered. */
    const offerPasskeys = async (name: HTMLInputElement): Promise<void> => {
      if (!(await PublicKeyCredential.isConditionalMediationAvailable())) {
        return;
      }
      const ask = (): void => {
        offer?.abort();
        offer = new AbortController();
        void usePasskey(offer.signal);
      };
      let last = Date.now();
      name.addEventListener("focus", () => {
        if (Date.now() - last > 240_000) {
          last = Date.now();
          ask();
        }
      });
      ask();
    };

    // ---- the steps ----

    const service = async (more: {
      readonly name?: string;
      readonly code?: string;
    }): Promise<void> => {
      const a = await call("session.service", {
        body: {
          to: location.pathname + location.search,
          ...(asking.why === "fresh" ? { again: true } : {}),
          ...more,
        },
      });
      const to = a.ok ? outside((a.value as { url: string }).url) : undefined;
      if (to?.startsWith("https:") === true) {
        location.assign(to);
      } else {
        complain(a.ok ? say("code.login_service_failed") : said.why(a));
      }
    };
    const start = (wrongWords?: string, typed?: string): void => {
      sent = {};
      kept = undefined;
      const fixed = asking.why === "fresh" ? asking.person : undefined;
      const name = field("username", say("sign.name"), undefined, {
        autocomplete: "username webauthn",
        value: fixed ?? typed ?? asking.person,
        readonly: fixed === undefined ? undefined : "",
        enterkeyhint: "next",
        maxlength: "256",
      });
      const password = field("password", say("sign.password"), say("sign.password_help"), {
        type: "password",
        autocomplete: "current-password",
        enterkeyhint: "go",
        maxlength: "1024",
      });
      const help = password.root.querySelector(".cp-help");
      password.input.addEventListener("input", () => {
        if (help !== null) {
          help.textContent = say(
            looksLikeOneTimeCode(password.input.value) ? "sign.code_seen" : "sign.password_help",
          );
        }
      });
      const go = {
        words: say("sign.go"),
        send: () => {
          if (filled(name, password)) {
            offer?.abort();
            void send({ name: name.input.value.trim(), password: password.input.value });
          }
        },
      };
      const others: HTMLElement[] = [];
      if (ways.service !== undefined && ways.service !== "") {
        const b = button(say("sign.service", { service: ways.service }), {
          icon: "log-in",
          primary: ways.service_only,
        });
        b.addEventListener("click", () => void service({}));
        others.push(b);
      }
      if (ways.passkeys && canPasskey) {
        const b = button(say("sign.passkey"), { icon: "key-round" });
        b.addEventListener("click", () => void usePasskey());
        others.push(b);
      }
      const lead =
        asking.why === "start"
          ? !ways.set_up &&
            h(
              "p",
              {},
              ...sentence(said.parts("sign.first"), { command: (kids) => h("code", {}, ...kids) }),
            )
          : h("p", {}, say(asking.why === "ended" ? "sign.why_ended" : "sign.why_fresh"));
      draw(
        asking.why === "start" ? say("sign.title", { app: app.name }) : say("sign.title_again"),
        lead,
        [name.root, password.root],
        go,
        others.map((b) => h("div", {}, b)),
      );
      if (name.input.value !== "") {
        password.input.focus({ preventScroll: true });
      }
      if (wrongWords !== undefined) {
        complain(wrongWords);
      }
      if (ways.passkeys && canPasskey && asking.why === "start") {
        void offerPasskeys(name.input);
      }
    };

    const next = (needed: readonly string[]): void => {
      codeField = undefined;
      passwordField = undefined;
      const kids: Child[] = [quietName()];
      const checks: Field[] = [];
      const read: (() => Sent)[] = [];
      const after: Child[] = [];
      let title = say("sign.factor_title");
      let lead: Child = false;

      if (needed.includes("new_password")) {
        title = say("sign.join_title");
        const f = field(
          "new-password",
          say("sign.new_password"),
          say("sign.new_password_help", { min: ways.password_min ?? 15 }),
          {
            type: "password",
            autocomplete: "new-password",
            maxlength: "1024",
          },
        );
        passwordField = f.input;
        checks.push(f);
        kids.push(f.root);
        read.push(() => ({ new_password: f.input.value }));
      }
      if (needed.includes("second_factor")) {
        if (!needed.includes("new_password")) {
          title = say("sign.second_title");
        }
        const f = field("code", say("sign.second"), say("sign.second_help"), {
          autocomplete: "one-time-code",
          inputmode: "numeric",
          maxlength: "64",
        });
        codeField = f.input;
        // The saved code goes into the same field: only its words and the
        // keyboard change, since a phone's number pad has no letters.
        const lost = button(say("sign.lost"), { quiet: true, small: true });
        lost.addEventListener("click", () => {
          const label = f.root.querySelector("label");
          const help = f.root.querySelector(".cp-help");
          if (label !== null && help !== null) {
            label.textContent = say("sign.saved");
            help.textContent = say("sign.saved_help");
          }
          (heading ?? host.querySelector("h1"))?.replaceChildren(say("sign.saved_title"));
          f.input.inputMode = "text";
          f.input.autocomplete = "off";
          lost.remove();
          f.input.focus();
        });
        checks.push(f);
        kids.push(f.root);
        after.push(h("div", {}, lost));
        read.push(() => ({ second_factor: f.input.value.trim() }));
      }
      if (needed.includes("passkey")) {
        title = say("sign.passkey_title");
        const b = button(say("sign.passkey"), { icon: "key-round", primary: true });
        b.addEventListener("click", () => void usePasskey());
        kids.push(b);
      }
      if (needed.includes("new_second_factor") && kept !== undefined) {
        const e = kept;
        const second = uid("sign");
        const why = h("p", {}, say("sign.factor_why"));
        const group = (...parts: readonly Child[]): HTMLElement =>
          needed.includes("new_password")
            ? h(
                "div",
                { class: "cp-stack", role: "group", "aria-labelledby": second },
                h(heading === undefined ? "h2" : "h3", { id: second }, say("sign.factor")),
                why,
                ...parts,
              )
            : h("div", { class: "cp-stack" }, ...parts);
        if (!needed.includes("new_password")) {
          lead = why;
        }
        const f = field("code", say("sign.new_code"), undefined, {
          autocomplete: "one-time-code",
          inputmode: "numeric",
          maxlength: "64",
        });
        codeField = f.input;
        const byApp = appPart(e, f);
        const { passkey } = e;
        if (passkey != null && canPasskey) {
          const b = button(say("sign.make_passkey"), { icon: "key-round" });
          const state = h(
            "p",
            { class: "cp-help", id: uid("sign") },
            say("sign.make_passkey_help"),
          );
          b.setAttribute("aria-describedby", state.id);
          b.addEventListener("click", () => {
            void makePasskey(passkey, b, state);
          });
          const inApp = h("details", {}, h("summary", {}, say("sign.by_app")), byApp);
          kids.push(
            group(
              h("div", { class: "cp-stack", "data-gap": "tight" }, h("div", {}, b), state),
              inApp,
            ),
          );
          read.push(() =>
            f.input.value.trim() === ""
              ? {}
              : { new_second_factor: { ticket: e.ticket, code: f.input.value.trim() } },
          );
        } else {
          checks.push(f);
          kids.push(group(byApp));
          read.push(() => ({
            new_second_factor: { ticket: e.ticket, code: f.input.value.trim() },
          }));
        }
      }
      const onlyPasskey = needed.length === 1 && needed[0] === "passkey";
      after.push(notYou());
      if (needed.includes("new_password") && ways.service !== undefined && ways.service !== "") {
        const b = button(say("sign.join_service", { service: ways.service }), { icon: "log-in" });
        const { name, password } = sent;
        b.addEventListener("click", () => {
          void service({ ...(name && { name }), ...(password && { code: password }) });
        });
        after.unshift(h("div", {}, b));
      }
      draw(
        title,
        lead,
        kids,
        onlyPasskey
          ? undefined
          : {
              words: say("sign.next"),
              send: () => {
                if (filled(...checks)) {
                  void send(Object.assign({}, ...read.map((r) => r())) as Sent);
                }
              },
            },
        after,
      );
    };
    /** What an authenticator app takes: a picture, a link for the app on
     *  this device, and a text. */
    const appPart = (e: Enrolment, code: Field): HTMLElement => {
      const text = h("code", { id: uid("sign") }, e.secret.replace(/(.{4})(?=.)/g, "$1 "));
      const name = h("span", { class: "cp-label", id: uid("sign") }, say("sign.secret"));
      const to = authenticator(e.uri);
      const open =
        to === undefined
          ? false
          : h("a", { class: "cp-button", "data-size": "sm" }, say("sign.open_app"));
      if (open !== false && to !== undefined) {
        open.setAttribute("href", to);
      }
      return h(
        "div",
        { class: "cp-stack" },
        h("p", {}, say("sign.scan")),
        qrCode(e.uri),
        name,
        copyBox(text, name.id, () => e.secret),
        open !== false && h("div", {}, open),
        code.root,
      );
    };
    const copyBox = (text: HTMLElement, name: string, value: () => string): HTMLElement => {
      const copy = h(
        "button",
        { class: "cp-button cp-copy", type: "button" },
        glyph("copy"),
        h("span", {
          class: "cp-icon",
          "data-cp-icon": "check",
          "data-part": "done",
          "aria-hidden": "true",
        }),
        say("sign.copy"),
      );
      const box = h(
        "div",
        { class: "cp-code cp-page-secret", role: "group", "aria-labelledby": name },
        text,
        copy,
      );
      enhanceCopy(copy, {
        source: text,
        text: value,
        copied: say("sign.copied"),
        selected: (keys) => say("sign.copy_by_hand", { keys }),
        signal,
      });
      return box;
    };
    const makePasskey = async (
      ask: PasskeyAsk,
      b: HTMLButtonElement,
      state: HTMLElement,
    ): Promise<void> => {
      if (busy) {
        return;
      }
      const response = await answered(() =>
        navigator.credentials.create({
          publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(
            JSON.parse(ask.options) as PublicKeyCredentialCreationOptionsJSON,
          ),
          signal,
        }),
      );
      if (over()) {
        return;
      }
      if (response === undefined) {
        complain(say("sign.passkey_none"));
        return;
      }
      sent = { ...sent, new_second_factor: { ticket: ask.ticket, response } };
      state.textContent = say("sign.passkey_made");
      b.disabled = true;
      announce(say("sign.passkey_made"));
      // With the password there already nothing is left to do.
      b.closest("form")?.requestSubmit();
    };
    /** The recovery code, once. The person says that they kept it before
     *  the page goes on, and the browser asks before the tab is closed. */
    const keep = (code: string): void => {
      const stay = (e: BeforeUnloadEvent): void => {
        e.preventDefault();
      };
      addEventListener("beforeunload", stay, { signal });
      const text = h("code", { id: uid("sign") }, code);
      const name = h("span", { class: "cp-label", id: uid("sign") }, say("sign.saved"));
      draw(
        say("sign.keep_title"),
        h("p", {}, say("sign.keep")),
        [name, copyBox(text, name.id, () => code)],
        {
          words: say("sign.kept"),
          send: () => {
            removeEventListener("beforeunload", stay);
            host.replaceChildren();
            done();
          },
        },
      );
    };

    // ---- begin ----

    void (async () => {
      const a = await call("session.ways", {});
      if (over()) {
        return;
      }
      if (a.ok) {
        ways = a.value as Ways;
      }
      start(asking.trouble);
      if (!a.ok) {
        complain(said.why(a));
      }
    })();
  });
}

/** The sign-in as a page of its own, in the place of everything the page
 *  shows, which comes back when the person is in. */
export async function gate(app: SignInApp, said: Speech, asking: Asking): Promise<void> {
  const life = new AbortController();
  const panel = h("section", { class: "cp-panel" });
  const before = [...document.body.childNodes];
  const title = document.title;
  document.title = said.say("sign.title", { app: app.name });
  document.body.replaceChildren(
    h(
      "main",
      { class: "cp-gate" },
      h(
        "div",
        { class: "cp-wordmark" },
        h("span", { class: "cp-mark", "aria-hidden": "true" }, app.letter),
        app.name,
      ),
      panel,
    ),
  );
  await signIn(panel, undefined, app, said, asking, life.signal);
  life.abort();
  document.title = title;
  document.body.replaceChildren(...before);
}

/** The sign-in alone, for an app that draws its own pages: call it when the
 *  app answers `sign_in_needed`. The page is loaded anew once somebody is in. */
export async function signInPage(app: SignInApp): Promise<void> {
  const lang = langOf();
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar-XB" ? "rtl" : "ltr";
  document.documentElement.classList.add("cp");
  installPress();
  installAnnouncer();
  installTooltips();
  const back = new URL(location.href);
  const trouble = back.searchParams.get("sign_in");
  back.searchParams.delete("sign_in");
  history.replaceState(null, "", back);
  const said = speech(signInEnglish, lang);
  await gate(app, said, { why: "start", trouble: troubleOf(said, trouble) });
  location.reload();
}

/** What went wrong at the login service, out of the address it came back
 *  to: only a code this page has words for, since anybody can write a link. */
export function troubleOf(said: Speech, code: string | null): string | undefined {
  const known = [
    "login_service_failed",
    "login_service_down",
    "not_known_here",
    "name_taken",
    "identity_taken",
  ];
  return code !== null && known.includes(code) ? said.why({ ok: false, code }) : undefined;
}
