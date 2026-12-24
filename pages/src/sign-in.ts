/**
 * sign-in.ts: the sign-in, one conversation with the app. The page sends
 * what it knows, the app says what is still needed, and everything is sent
 * again with that, until the person is in. What is typed lives in this
 * closure alone, never in an address or a store, and ends with it.
 * @module
 */

import { announce, installAnnouncer } from "../../src/feedback/announce/announce.js";
import { clearError, showError } from "../../src/forms/form/form.js";
import { installPress } from "../../src/core/press/press.js";
import { installTooltips } from "../../src/overlays/tooltip/tooltip.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { loginService } from "./address.js";
import { button, h, sentence, uid, type Child } from "./draw.js";
import { looksLikeOneTimeCode } from "./one-time.js";
import type { Answer, Api, FieldFault } from "./screens.js";
import { solvePuzzle } from "./puzzle.js";
import {
  canPasskey,
  holdPage,
  makePasskey,
  secrets,
  takePasskey,
  type Enrolment,
  type Field,
  type PasskeyAsk,
} from "./secrets.js";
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
  /** A little work for a browser the app does not know. */
  readonly puzzle?: string;
}
interface Step {
  readonly in: boolean;
  readonly needed: readonly string[];
  readonly enrolment?: Enrolment | null;
  readonly recovery_code?: string;
  readonly puzzle?: string;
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
  /** Told while something stands there that is shown only once: nothing but
   *  the person may end the sign-in then. */
  readonly hold?: (on: boolean) => void;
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
  const { appCode, appSetup, field, filled, newPassword, shown } = secrets(said, signal);
  /** The page took the sign-in away while something was awaited. */
  const over = (): boolean => signal.aborted;
  const call = (name: string, input: object, stop = signal): Promise<Answer> =>
    app.api.call(name as never, input as never, { signal: stop }) as Promise<Answer>;

  return new Promise((done) => {
    let ways: Ways = { set_up: true, passkeys: false, service_only: false };
    let sent: Sent = {};
    /** The first enrolment stays while the person scans it, though every
     *  answer brings another. */
    let kept: Enrolment | undefined;
    let busy = false;
    /** The step that is being sent. Beginning again calls it off. */
    let running = new AbortController();
    /** An answer was lost after something new was sent, so it may be saved. */
    let maybe = false;
    /** The recovery code is asked for, not the code of an app. */
    let recovery = false;
    /** The browser's question for a passkey: one at a time, and only for the
     *  step it belongs to. */
    let picking = new AbortController();
    signal.addEventListener("abort", () => {
      picking.abort();
    });
    // The browser may bring the page back out of its cache as it was left,
    // with what was typed: then it begins again.
    addEventListener(
      "pageshow",
      (e) => {
        if (e.persisted) {
          start();
        }
      },
      { signal },
    );

    // ---- drawing ----

    const trouble = h("div", {});
    const complain = (words: string): void => {
      trouble.replaceChildren(notice("danger", words));
      announce(words, "assertive");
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
      picking.abort();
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
      const first = [...form.querySelectorAll<HTMLElement>("input:not([hidden])")];
      const field = first.find((x) => x.closest("details:not([open])") === null);
      (field ?? top).focus();
      if (field !== undefined && (heading !== undefined || asking.why !== "start" || sent.name)) {
        announce(title); // the focus says the field alone
      }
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

    /** The work the app asks of a browser it does not know: begun while the
     *  person types, and good for one sending. */
    let work: Promise<string | undefined> | undefined;
    const begin = (task: string | undefined): void => {
      if (task !== undefined && task !== "") {
        work = solvePuzzle(task, signal).catch(() => undefined);
      }
    };
    /** Sends a step, and once more when only the work was missing. */
    const post = async (all: Sent, until: AbortSignal): Promise<Answer> => {
      for (let round = 1; ; round += 1) {
        let puzzle: string | undefined;
        if (all.password !== undefined && work !== undefined) {
          const slow = setTimeout(() => {
            trouble.replaceChildren(h("p", { class: "cp-meta" }, say("sign.puzzle")));
            announce(say("sign.puzzle"));
          }, 1000);
          puzzle = await work;
          work = undefined;
          clearTimeout(slow);
        }
        const body = puzzle === undefined ? all : { ...all, puzzle };
        const a = await call("session.start", { body }, until);
        const step = a.ok ? (a.value as Step) : undefined;
        begin(step?.puzzle);
        if (step?.needed.join() !== "puzzle" || until.aborted) {
          return a;
        }
        if (round === 3) {
          return { ok: false, code: "puzzle_unsolved" };
        }
      }
    };

    const send = async (more: Sent): Promise<void> => {
      if (busy) {
        return;
      }
      busy = true;
      trouble.replaceChildren();
      host.setAttribute("aria-busy", "true");
      const all: Sent = { ...sent, ...more };
      const mine = new AbortController();
      running = mine;
      const a = await post(all, AbortSignal.any([signal, mine.signal]));
      if (over() || mine.signal.aborted) {
        return;
      }
      busy = false;
      host.removeAttribute("aria-busy");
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

    const hasEnrolment = (): boolean => kept !== undefined;
    let codeField: HTMLInputElement | undefined;
    let passwordField: HTMLInputElement | undefined;
    const wrong = (input: HTMLInputElement | undefined, words: string): void => {
      if (input?.isConnected !== true) {
        complain(words);
        return;
      }
      const there = document.activeElement === input;
      showError(input, words);
      input.focus();
      input.select();
      if (there) {
        announce(words, "assertive"); // else the focus says it
      }
    };
    const refused = async (a: Answer & { ok: false }, all: Sent): Promise<void> => {
      const words = said.why(a);
      if (a.refusal === undefined) {
        // It may have worked with only the answer lost. Then the person is
        // in, as themself; where they were in before, only a fresh one counts.
        const me = await call("me.get", {});
        const now = me.ok ? (me.value as { name: string; fresh_until: string | null }) : undefined;
        if (
          now !== undefined &&
          (all.name === undefined || now.name === all.name.toLowerCase()) &&
          (asking.why !== "fresh" || Date.parse(now.fresh_until ?? "") > Date.now())
        ) {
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
        // Not in: the step stays, with what was typed, to be sent again.
        maybe ||= all.new_password !== undefined || all.new_second_factor !== undefined;
        complain(words);
        return;
      }
      if (a.code === "use_login_service") {
        const there = say("sign.use_service", { service: ways.service ?? "" });
        if (looksLikeOneTimeCode(all.password ?? "")) {
          // Whoever was invited joins with their account over there.
          sent = all;
          draw(say("sign.join_title"), h("p", {}, there), [], undefined, [
            joinByService(),
            notYou(),
          ]);
        } else {
          start(there, all.name);
        }
        return;
      }
      if (a.code === "wrong_sign_in") {
        start(maybe ? say("sign.maybe_changed") : words, all.name);
        return;
      }
      if (a.code === "wrong_second_factor") {
        wrong(codeField, recovery ? say("sign.saved_wrong") : words);
        return;
      }
      const faults: readonly FieldFault[] = a.refusal.fields ?? [];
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
        const { new_second_factor: old, ...rest } = all;
        sent = rest;
        await send({});
        if (hasEnrolment()) {
          complain(say(old?.code === undefined ? "sign.passkey_late" : "code.enrolment_over"));
        }
        return;
      }
      complain(words);
    };

    // ---- passkeys ----

    /** Asks for a passkey, in the browser's window or, `quietly`, among the
     *  names it offers in the name field, and sends it with `more`. */
    const usePasskey = async (quietly: boolean, more: () => Sent = () => ({})): Promise<void> => {
      picking.abort();
      const mine = new AbortController();
      picking = mine;
      const gone = (): boolean => mine.signal.aborted;
      const a = await call("session.passkey", {});
      if (gone()) {
        return;
      }
      if (!a.ok) {
        if (!quietly) {
          complain(said.why(a));
        }
        return;
      }
      const ask = a.value as PasskeyAsk;
      const response = await takePasskey(ask, mine.signal, quietly);
      if (gone()) {
        return;
      }
      if (response !== undefined) {
        await send({ ...more(), passkey: { ticket: ask.ticket, response } });
      } else if (!quietly) {
        complain(say("sign.passkey_none"));
      }
    };
    /** Offers passkeys among the names of the name field. The app's question
     *  ends after minutes, so it is asked anew when the field is entered. */
    const offerPasskeys = async (name: HTMLInputElement): Promise<void> => {
      if (!(await PublicKeyCredential.isConditionalMediationAvailable()) || !name.isConnected) {
        return;
      }
      let last = Date.now();
      name.addEventListener("focus", () => {
        if (Date.now() - last > 240_000) {
          last = Date.now();
          void usePasskey(true);
        }
      });
      void usePasskey(true);
    };

    // ---- the steps ----

    /** Goes to the login service. From a page that holds something it opens
     *  in a tab of its own, which tells this one when the person is in. */
    const service = async (more: {
      readonly name?: string;
      readonly code?: string;
    }): Promise<void> => {
      const stays = asking.why !== "start";
      // Opened within the press, or the browser takes it for an advertisement.
      const tab = stays ? open("about:blank", "_blank") : null;
      const here = location.pathname + location.search;
      const a = await call("session.service", {
        body: {
          to: stays || here.length > 500 ? "/" : here,
          ...(asking.why === "fresh" ? { again: true } : {}),
          ...more,
        },
      });
      const to = a.ok ? loginService((a.value as { url: string }).url) : undefined;
      if (over() || to === undefined) {
        tab?.close();
        if (!over()) {
          complain(a.ok ? say("code.login_service_failed") : said.why(a));
        }
        return;
      }
      if (stays) {
        if (tab === null) {
          complain(say("sign.no_tab"));
        } else {
          tab.sessionStorage.setItem(WENT, "tab");
          tab.location.replace(to);
          trouble.replaceChildren(notice("neutral", say("sign.in_tab")));
          announce(say("sign.in_tab"));
        }
        return;
      }
      sessionStorage.setItem(WENT, "1");
      location.assign(to);
    };
    /** For whoever was invited: their one-time code goes to the service. */
    const joinByService = (): HTMLElement => {
      const b = button(say("sign.join_service", { service: ways.service ?? "" }), {
        icon: "log-in",
      });
      const { name, password } = sent;
      b.addEventListener("click", () => {
        void service({ ...(name && { name }), ...(password && { code: password }) });
      });
      return h("div", {}, b);
    };
    const start = (wrongWords?: string, typed?: string): void => {
      running.abort();
      busy = false;
      maybe = false;
      host.removeAttribute("aria-busy");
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
        const once = looksLikeOneTimeCode(password.input.value);
        // A password manager must not keep it as the password.
        password.input.autocomplete = once ? "one-time-code" : "current-password";
        if (help !== null) {
          help.textContent = say(once ? "sign.code_seen" : "sign.password_help");
        }
      });
      const go = {
        words: say("sign.go"),
        send: () => {
          if (filled(name, password)) {
            void send({ name: name.input.value.trim(), password: password.input.value });
          }
        },
      };
      const others: HTMLElement[] = [];
      let first: HTMLElement | undefined;
      if (ways.service !== undefined && ways.service !== "") {
        const b = button(say("sign.service", { service: ways.service }), {
          icon: "log-in",
          primary: ways.service_only,
        });
        b.addEventListener("click", () => void service({}));
        if (ways.service_only) {
          first = h("div", {}, b); // the way for everybody but an admin
        } else {
          others.push(b);
        }
      }
      if (ways.passkeys && canPasskey()) {
        const b = button(say("sign.passkey"), { icon: "key-round" });
        b.addEventListener("click", () => void usePasskey(false));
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
      if (first !== undefined) {
        // Everybody but an admin takes the login service: its button comes
        // first, and the fields are folded away.
        const form = host.querySelector("form");
        const own = h("details", {}, h("summary", {}, say("sign.own")));
        own.open = wrongWords !== undefined && typed !== undefined;
        form?.replaceWith(own);
        own.append(form ?? "");
        own.before(first);
        (own.open ? password.input : first.querySelector("button"))?.focus();
      } else if (name.input.value !== "") {
        password.input.focus();
      }
      if (wrongWords !== undefined) {
        complain(wrongWords);
      }
      if (ways.passkeys && canPasskey() && asking.why === "start") {
        void offerPasskeys(name.input);
      }
    };

    /** `recovering`: the recovery code is asked for from the start. */
    const next = (needed: readonly string[], recovering = false): void => {
      codeField = undefined;
      passwordField = undefined;
      recovery = recovering;
      const kids: Child[] = [quietName()];
      const checks: Field[] = [];
      const read: (() => Sent)[] = [];
      const after: Child[] = [];
      let title = say("sign.factor_title");
      let lead: Child = false;

      if (needed.includes("new_password")) {
        title = say("sign.join_title");
        const f = newPassword(ways.password_min ?? 15);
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
        const saved = (): void => {
          const label = f.root.querySelector("label");
          const help = f.root.querySelector(".cp-help");
          if (label !== null && help !== null) {
            label.textContent = say("sign.saved");
            help.textContent = say("sign.saved_help");
          }
          recovery = true;
          clearError(f.input);
          f.input.value = "";
          f.input.inputMode = "text";
          f.input.autocomplete = "off";
          lost.remove();
        };
        lost.addEventListener("click", () => {
          saved();
          (heading ?? host.querySelector("h1"))?.replaceChildren(say("sign.saved_title"));
          announce(say("sign.saved_title"));
          f.input.focus();
        });
        if (recovering) {
          title = say("sign.saved_title");
          saved();
        }
        checks.push(f);
        kids.push(f.root);
        if (!recovering) {
          after.push(h("div", {}, lost));
        }
        read.push(() => ({ second_factor: f.input.value.trim() }));
      }
      if (needed.includes("passkey")) {
        title = say("sign.passkey_title");
        // The app takes the recovery code in the place of a passkey too.
        const instead = needed.map((n) => (n === "passkey" ? "second_factor" : n));
        if (!canPasskey()) {
          next(instead, true);
          return;
        }
        const lost = button(say("sign.lost_passkey"), { quiet: true, small: true });
        lost.addEventListener("click", () => {
          next(instead, true);
        });
        after.push(h("div", {}, lost));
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
        const f = appCode();
        codeField = f.input;
        const byApp = appSetup(e, f);
        const { passkey } = e;
        if (passkey != null && canPasskey()) {
          const b = button(say("sign.make_passkey"), { icon: "key-round" });
          const state = h(
            "p",
            { class: "cp-help", id: uid("sign") },
            say("sign.make_passkey_help"),
          );
          b.setAttribute("aria-describedby", state.id);
          b.addEventListener("click", () => {
            void addPasskey(passkey, b, state);
          });
          // Two ways of the same worth: the person knows which they have.
          const way = (words: string, ...parts: readonly Child[]): HTMLElement =>
            h(
              "details",
              { name: `${second}-way` },
              h("summary", {}, words),
              h("div", { class: "cp-page-entry cp-stack" }, ...parts),
            );
          kids.push(
            group(
              h("p", { class: "cp-meta" }, say("sign.choose_lead")),
              h(
                "div",
                { class: "cp-accordion" },
                way(say("sign.by_app"), byApp),
                way(say("sign.by_passkey"), state, h("div", {}, b)),
              ),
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
      const byPasskey = needed.includes("passkey");
      if (asking.why !== "fresh") {
        after.push(notYou());
      }
      // Only somebody new joins with the login service: a code for a lost
      // password leaves the second step, and the account, as they are.
      const isNew = needed.includes("new_password") && needed.includes("new_second_factor");
      if (isNew && ways.service !== undefined && ways.service !== "") {
        after.unshift(joinByService());
      }
      draw(
        title,
        lead,
        kids,
        {
          words: say(byPasskey ? "sign.passkey" : "sign.next"),
          send: () => {
            if (!filled(...checks)) {
              return;
            }
            const more = (): Sent => Object.assign({}, ...read.map((r) => r())) as Sent;
            if (byPasskey) {
              void usePasskey(false, more);
            } else if (
              needed.includes("new_second_factor") &&
              (more().new_second_factor ?? sent.new_second_factor) === undefined
            ) {
              complain(say("sign.choose"));
            } else {
              void send(more());
            }
          },
        },
        after,
      );
    };
    const addPasskey = async (
      ask: PasskeyAsk,
      b: HTMLButtonElement,
      state: HTMLElement,
    ): Promise<void> => {
      if (busy) {
        return;
      }
      const response = await makePasskey(ask, signal);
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
      const release = holdPage(signal);
      asking.hold?.(true);
      draw(
        say("sign.keep_title"),
        h("p", {}, say("sign.keep")),
        shown(say("sign.saved"), code, code),
        {
          words: say("sign.kept"),
          send: () => {
            release();
            asking.hold?.(false);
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
        begin(ways.puzzle);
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
export async function gate(
  app: SignInApp,
  said: Speech,
  asking: Asking,
  signal: AbortSignal,
): Promise<void> {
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
  const back = (): void => {
    document.title = title;
    document.body.replaceChildren(...before);
  };
  signal.addEventListener("abort", back, { once: true });
  await signIn(panel, undefined, app, said, asking, signal);
}

/** The sign-in alone, for an app that draws its own pages: call it when the
 *  app answers `sign_in_needed`. The page is loaded anew once somebody is in. */
export function signInPage(app: SignInApp): Promise<void> {
  onPage ??= signInOnPage(app); // every refused call asks for it
  return onPage;
}
let onPage: Promise<void> | undefined;
async function signInOnPage(app: SignInApp): Promise<void> {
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
  const how = {
    why: "start",
    trouble: fromService() === undefined ? undefined : troubleOf(said, trouble),
  } as const;
  await gate(app, said, how, new AbortController().signal);
  location.reload();
}

/** Remembers in this tab that the person went to the login service. */
const WENT = "cp-service";
/** Whether this tab comes back from there, asked once: only then an address
 *  may say how it went, since anybody can write a link. "tab" is one that
 *  was opened for it beside a page that waits. */
export function fromService(): string | undefined {
  try {
    const went = sessionStorage.getItem(WENT) ?? undefined;
    sessionStorage.removeItem(WENT);
    return went;
  } catch {
    return undefined;
  }
}
/** What went wrong at the login service, out of the address it came back
 *  to: only a code this page has words for. */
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
