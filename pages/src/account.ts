/**
 * account.ts: the page of one's own account: how one signs in, where one is
 * signed in, and one's keys. The same in every app, on the calls of
 * cplieger/access.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { enhanceRelativeTime } from "../../src/data/relative-time/relative-time.js";
import { showError } from "../../src/forms/form/form.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { loginService } from "./address.js";
import {
  button,
  failure,
  h,
  mark,
  select,
  ticks,
  uid,
  type ButtonLook,
  type Child,
} from "./draw.js";
import { at, foreign } from "./entry.js";
import type { Page, View } from "./run.js";
import type { Answer, FieldFault } from "./screens.js";
import {
  canPasskey,
  holdPage,
  makePasskey,
  secrets,
  type Enrolment,
  type PasskeyAsk,
} from "./secrets.js";
import type { Speech } from "./speech.js";
import { inWindow } from "./window.js";

interface Me {
  readonly name: string;
  readonly shown: string;
  readonly admin: boolean;
  readonly second_factor: boolean;
  readonly service: boolean;
}
interface Ways {
  readonly passkeys: boolean;
  readonly service?: string;
  readonly password_min: number;
}
interface Passkey {
  readonly id: number;
  readonly name: string;
  readonly made: string;
  readonly used: string | null;
}
interface Session {
  readonly id: number;
  readonly this: boolean;
  readonly seen: string;
  readonly from?: string;
  readonly browser: string;
}
interface Key {
  readonly id: number;
  readonly name: string;
  readonly hint: string;
  readonly asleep: boolean;
  readonly holds: readonly string[];
  readonly grave: readonly string[];
  readonly ends: string | null;
  readonly used: string | null;
}
interface Permission {
  readonly name: string;
  readonly about: string;
  readonly grave: boolean;
  readonly give_keys: boolean;
}

/** After how many days a key may end; 0 is never. */
const DAYS = [0, 30, 90, 365];

/** The browser and the system out of what a browser calls itself, or that
 *  text itself when it is an unknown one. */
export function browserOf(agent: string): { browser: string; system: string } | undefined {
  const browser = /\bEdg/.test(agent)
    ? "Edge"
    : /\bFirefox\/|\bFxiOS\//.test(agent)
      ? "Firefox"
      : /Chrome\/|\bCriOS\//.test(agent)
        ? "Chrome"
        : /\bSafari\//.test(agent)
          ? "Safari"
          : undefined;
  const system = /\biPhone\b/.test(agent)
    ? "iPhone"
    : /\biPad\b/.test(agent)
      ? "iPad"
      : /\bAndroid\b/.test(agent)
        ? "Android"
        : /\bWindows\b/.test(agent)
          ? "Windows"
          : /\bMac OS X\b/.test(agent)
            ? "Mac"
            : /\bLinux\b/.test(agent)
              ? "Linux"
              : undefined;
  return browser === undefined || system === undefined ? undefined : { browser, system };
}

export function accountView(page: Page, said: Speech, signal: AbortSignal): View {
  const { say } = said;
  const heading = h("h1", { tabindex: "-1" }, say("own.title"));
  const who = h("p", { class: "cp-meta" }, say("list.loading"));
  const trouble = h("div", {});
  const room = h("div", { class: "cp-page-sections" });
  const out = button(say("own.sign_out"), { icon: "log-out" });
  const root = h(
    "div",
    { class: "cp-stack cp-page-form" },
    h(
      "div",
      { class: "cp-heading-row" },
      h("div", {}, heading, who),
      h("div", { class: "cp-toolbar" }, out),
    ),
    trouble,
    room,
  );
  const complain = (words: string): void => {
    trouble.replaceChildren(notice("danger", words));
    announce(words, "assertive");
  };
  const send = async (call: string, input: object = {}): Promise<Answer> => page.send(call, input);
  /** Runs a call that changes something and reads the page again. */
  const change = async (call: string, input: object, done: string): Promise<void> => {
    trouble.replaceChildren();
    const a = await send(call, input);
    if (!a.ok) {
      complain(page.why(a));
      return;
    }
    announce(done);
    await read();
  };
  const press = (words: string, look: ButtonLook, act: () => Promise<void>): HTMLButtonElement => {
    const b = button(words, look);
    let runs = false;
    b.addEventListener("click", () => {
      if (runs) {
        return;
      }
      runs = true; // one press, one call
      b.setAttribute("aria-disabled", "true");
      void act().finally(() => {
        runs = false;
        b.removeAttribute("aria-disabled");
      });
    });
    return b;
  };
  /** Asks before something is taken away, then does it. */
  const ask =
    (title: string, lead: string, go: string, call: string, input: object, done: string) =>
    async (): Promise<void> => {
      const did = await inWindow(said, {
        title,
        body: () => [h("p", {}, lead)],
        go,
        danger: true,
        send: async () => {
          const a = await send(call, input);
          return a.ok ? undefined : page.why(a);
        },
      });
      if (did) {
        announce(done);
        await read();
        heading.focus({ preventScroll: true });
      }
    };
  /** Something the app shows only once. */
  const once = (title: string, lead: string, name: string, text: string): Promise<boolean> =>
    inWindow(said, {
      title,
      stays: true,
      go: say("sign.kept"),
      body: (life) => {
        holdPage(life);
        return [h("p", {}, lead), ...secrets(said, life).shown(name, text, text)];
      },
    });
  const fieldFault = (a: Answer, name: string): string | undefined => {
    const fault: FieldFault | undefined = a.ok
      ? undefined
      : a.refusal?.fields?.find((f) => f.path.replace(/^body\./, "") === name);
    if (fault === undefined) {
      return undefined;
    }
    const { code, min = 0, max = 0 } = fault;
    try {
      return say(`fault.${code}`, { min, max, code });
    } catch {
      return say("fault.other", { code });
    }
  };

  // ---- what one can change ----

  const changePassword = (min: number) => async (): Promise<void> => {
    let typed: HTMLInputElement | undefined;
    const did = await inWindow(said, {
      title: say("own.password_change"),
      go: say("own.password_go"),
      body: (life) => {
        const f = secrets(said, life).newPassword(min);
        typed = f.input;
        const name = h("input", {
          type: "text",
          autocomplete: "username",
          value: me?.name ?? "",
          hidden: "",
          readonly: "",
        });
        return [h("p", {}, say("own.changes_sign_out")), name, f.root];
      },
      send: async () => {
        const a = await send("me.password", { body: { password: typed?.value ?? "" } });
        const wrong = fieldFault(a, "password");
        if (wrong !== undefined && typed !== undefined) {
          showError(typed, wrong);
          typed.focus();
          announce(wrong, "assertive");
          return "";
        }
        return a.ok ? undefined : page.why(a);
      },
    });
    if (did) {
      announce(say("own.password_changed"));
      await read();
    }
  };
  const recovery = (code: string): Promise<boolean> =>
    once(say("sign.keep_title"), say("sign.keep"), say("sign.saved"), code);
  const addApp = async (): Promise<void> => {
    trouble.replaceChildren();
    const a = await send("me.authenticator");
    if (!a.ok) {
      complain(page.why(a));
      return;
    }
    const e = a.value as Enrolment;
    let typed: HTMLInputElement | undefined;
    let code = "";
    const did = await inWindow(said, {
      title: say("own.app_add"),
      go: say("form.save"),
      body: (life) => {
        const parts = secrets(said, life);
        const f = parts.appCode();
        typed = f.input;
        return [parts.appSetup(e, f)];
      },
      send: async () => {
        const answer = await send("me.authenticator_save", {
          body: { ticket: e.ticket, code: typed?.value.trim() ?? "" },
        });
        if (answer.ok) {
          code = (answer.value as { recovery_code: string }).recovery_code;
          return undefined;
        }
        if (answer.code === "wrong_second_factor" && typed !== undefined) {
          showError(typed, page.why(answer));
          typed.focus();
          typed.select();
          announce(page.why(answer), "assertive");
          return "";
        }
        return page.why(answer);
      },
    });
    if (did) {
      await recovery(code);
      await read();
    }
  };
  const newRecovery = async (): Promise<void> => {
    trouble.replaceChildren();
    const a = await send("me.recovery_code");
    if (a.ok) {
      await recovery((a.value as { recovery_code: string }).recovery_code);
    } else {
      complain(page.why(a));
    }
  };
  const addPasskey = async (): Promise<void> => {
    trouble.replaceChildren();
    const a = await send("me.passkey_begin");
    if (!a.ok) {
      complain(page.why(a));
      return;
    }
    const begun = a.value as PasskeyAsk;
    const response = await makePasskey(begun, signal);
    if (response === undefined) {
      complain(say("sign.passkey_none"));
      return;
    }
    await change(
      "me.passkey_save",
      { body: { ticket: begun.ticket, response } },
      say("own.passkey_added"),
    );
  };
  const toService = async (): Promise<void> => {
    const a = await send("me.service_link");
    const to = a.ok ? loginService((a.value as { url: string }).url) : undefined;
    if (to !== undefined) {
      location.assign(to);
    } else {
      complain(a.ok ? say("code.login_service_failed") : page.why(a));
    }
  };
  const permissionWords = (p: Permission): string => {
    const own = said.word("may", p.name);
    return own === p.name ? p.about.replace(/\.$/, "") : own;
  };
  const makeKey = async (): Promise<void> => {
    trouble.replaceChildren();
    const list = await send("permissions.list");
    if (!list.ok) {
      complain(page.why(list));
      return;
    }
    const may = (list.value as { items: readonly Permission[] }).items.filter((p) => p.give_keys);
    let form: HTMLElement | undefined;
    let made: { readonly secret: string } | undefined;
    const did = await inWindow(said, {
      title: say("own.key_make"),
      go: say("own.key_make"),
      body: (life) => {
        const name = secrets(said, life).field(
          "name",
          say("own.key_name"),
          say("own.key_name_help"),
          {
            maxlength: "64",
            autocomplete: "off",
            autocapitalize: "sentences",
          },
        );
        const part = (grave: boolean): Child => {
          const some = may.filter((p) => p.grave === grave);
          if (some.length === 0) {
            return false;
          }
          const id = uid("may");
          return h(
            "div",
            { role: "group", "aria-labelledby": id, class: "cp-stack", "data-gap": "tight" },
            h("h3", { id }, say(grave ? "own.key_grave" : "own.key_may")),
            grave && h("p", { class: "cp-help" }, say("own.key_grave_help")),
            ticks(
              grave ? "grave" : "holds",
              some.map((p) => ({ value: p.name, words: permissionWords(p), on: false })),
            ),
          );
        };
        const ends = uid("ends");
        const until = select(
          DAYS.map((n) => ({
            value: String(n),
            words: n === 0 ? say("own.key_never") : say("own.key_days", { days: n }),
          })),
          "0",
          { id: ends, name: "ends" },
        );
        form = h(
          "div",
          { class: "cp-stack" },
          name.root,
          h(
            "div",
            { class: "cp-field" },
            h("label", { class: "cp-label", for: ends }, say("own.key_ends")),
            until,
          ),
          part(false),
          part(true),
        );
        return [form];
      },
      send: async () => {
        const chosen = (name: string): string[] =>
          [...(form?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`) ?? [])]
            .filter((i) => i.checked)
            .map((i) => i.value);
        const name = form?.querySelector<HTMLInputElement>('input[name="name"]');
        const days = Number(form?.querySelector<HTMLSelectElement>("select")?.value ?? 0);
        const a = await send("keys.make", {
          body: {
            name: name?.value.trim() ?? "",
            holds: chosen("holds"),
            grave: chosen("grave"),
            ...(days > 0 ? { ends: new Date(Date.now() + days * 86_400_000).toISOString() } : {}),
          },
        });
        if (a.ok) {
          made = a.value as { secret: string };
          return undefined;
        }
        const wrong = fieldFault(a, "name") ?? (a.code === "name_taken" ? page.why(a) : undefined);
        if (wrong !== undefined && name != null) {
          showError(name, wrong);
          name.focus();
          announce(wrong, "assertive");
          return "";
        }
        return page.why(a);
      },
    });
    if (did && made !== undefined) {
      await once(say("own.key_made"), say("own.key_made_help"), say("own.key"), made.secret);
      await read();
    }
  };

  // ---- the page ----

  let me: Me | undefined;
  const setting = (
    name: string,
    help: string | undefined,
    ...ends: readonly Child[]
  ): HTMLElement =>
    h(
      "div",
      { class: "cp-setting" },
      h(
        "div",
        {},
        h("span", { class: "cp-label" }, name),
        help !== undefined && h("span", { class: "cp-help" }, help),
      ),
      h("div", { class: "cp-toolbar" }, ...ends),
    );
  const section = (
    title: string,
    lead: string | undefined,
    ...kids: readonly Child[]
  ): HTMLElement => {
    const id = uid("own");
    return h(
      "section",
      { class: "cp-stack", "aria-labelledby": id },
      h(
        "div",
        {},
        h("h2", { id }, title),
        lead !== undefined && h("p", { class: "cp-meta" }, lead),
      ),
      ...kids,
    );
  };
  const ago = (iso: string): HTMLTimeElement => {
    const t = h("time", { datetime: iso });
    enhanceRelativeTime(t, { signal });
    return t;
  };
  const rows = <T>(
    items: readonly T[],
    row: (x: T) => { title: string; facts: string; end?: Child; act?: Child },
  ): HTMLElement =>
    h(
      "ul",
      { class: "cp-list cp-page-list", role: "list" },
      ...items.map((x) => {
        const { title, facts, end, act } = row(x);
        return h(
          "li",
          {},
          h(
            "div",
            { class: "cp-list-row" },
            h("span", { class: "cp-cell-stack" }, h("bdi", {}, title), h("small", {}, facts)),
            h("span", { "data-part": "end" }, end),
            act,
          ),
        );
      }),
    );
  const small = (name: string, words: string): ButtonLook & { readonly name: string } => ({
    small: true,
    name: `${words}: ${name}`,
  });

  const draw = (
    ways: Ways,
    passkeys: readonly Passkey[],
    sessions: readonly Session[],
    keys: readonly Key[],
  ): void => {
    if (me === undefined) {
      return;
    }
    who.textContent = say(me.admin ? "own.who_admin" : "own.who", { name: me.name });
    const { service } = ways;
    const parts: readonly (HTMLElement | false)[] = [
      section(
        say("own.how"),
        undefined,
        h(
          "div",
          { class: "cp-panel" },
          setting(
            say("sign.password"),
            undefined,
            press(
              say("own.change"),
              small(say("sign.password"), say("own.change")),
              changePassword(ways.password_min),
            ),
          ),
          setting(
            say("own.app"),
            say("own.app_help"),
            mark(
              me.second_factor ? "success" : "neutral",
              say(me.second_factor ? "own.is_set" : "own.is_not_set"),
            ),
            press(
              say(me.second_factor ? "own.replace" : "own.add"),
              small(say("own.app"), say(me.second_factor ? "own.replace" : "own.add")),
              addApp,
            ),
            me.second_factor &&
              press(
                say("own.remove"),
                small(say("own.app"), say("own.remove")),
                ask(
                  say("own.app_remove"),
                  say("own.app_remove_why"),
                  say("own.remove"),
                  "me.authenticator_remove",
                  {},
                  say("own.app_removed"),
                ),
              ),
          ),
          setting(
            say("sign.saved"),
            say("own.saved_help"),
            press(say("own.make_new"), small(say("sign.saved"), say("own.make_new")), newRecovery),
          ),
          service !== undefined &&
            service !== "" &&
            setting(
              service,
              say("own.service_help"),
              mark(
                me.service ? "success" : "neutral",
                say(me.service ? "own.connected" : "own.not_connected"),
              ),
              me.service
                ? press(
                    say("own.disconnect"),
                    small(service, say("own.disconnect")),
                    ask(
                      say("own.service_end", { service }),
                      say("own.service_end_why"),
                      say("own.disconnect"),
                      "me.service_unlink",
                      {},
                      say("own.service_ended"),
                    ),
                  )
                : press(say("own.connect"), small(service, say("own.connect")), toService),
            ),
        ),
      ),
      (ways.passkeys || passkeys.length > 0) &&
        section(
          say("own.passkeys"),
          say("own.passkeys_help"),
          passkeys.length > 0 &&
            rows(passkeys, (k) => ({
              title: foreign(k.name),
              facts: say("own.made", { time: at(k.made, page.lang) }),
              end: k.used === null ? say("own.never_used") : ago(k.used),
              act: press(
                say("own.remove"),
                small(foreign(k.name), say("own.remove")),
                ask(
                  say("own.passkey_remove"),
                  say("own.passkey_remove_why", { name: foreign(k.name) }),
                  say("own.remove"),
                  "me.passkey_remove",
                  { id: k.id },
                  say("own.passkey_removed"),
                ),
              ),
            })),
          ways.passkeys &&
            canPasskey() &&
            h("div", {}, press(say("own.passkey_add"), { icon: "key-round" }, addPasskey)),
        ),
      section(
        say("own.where"),
        undefined,
        rows(sessions, (s) => {
          const b = browserOf(s.browser);
          const title =
            b === undefined
              ? foreign(s.browser) || say("own.unknown_browser")
              : say("own.browser", b);
          return {
            title,
            facts: s.from === undefined ? say("own.no_address") : foreign(s.from),
            end: s.this ? mark("success", say("own.this_one")) : ago(s.seen),
            act:
              !s.this &&
              press(say("own.sign_out"), small(title, say("own.sign_out")), () =>
                change("me.session_end", { id: s.id }, say("own.signed_out_there")),
              ),
          };
        }),
        sessions.length > 1 &&
          h(
            "div",
            {},
            press(say("own.sign_out_others"), {}, () =>
              change("me.sessions_end", {}, say("own.signed_out_there")),
            ),
          ),
      ),
      (keys.length > 0 || page.may("keys.make")) &&
        section(
          say("own.keys"),
          say("own.keys_help"),
          keys.length > 0 &&
            rows(keys, (k) => ({
              title: foreign(k.name),
              facts: say("own.key_facts", {
                hint: foreign(k.hint),
                count: k.holds.length + k.grave.length,
              }),
              end: k.asleep
                ? mark("warning", say("own.asleep"))
                : k.used === null
                  ? say("own.never_used")
                  : ago(k.used),
              act: press(
                say("own.withdraw"),
                small(foreign(k.name), say("own.withdraw")),
                ask(
                  say("own.key_withdraw"),
                  say("own.key_withdraw_why", { name: foreign(k.name) }),
                  say("own.withdraw"),
                  "me.withdraw",
                  { id: k.id },
                  say("own.key_withdrawn"),
                ),
              ),
            })),
          page.may("keys.make") &&
            h("div", {}, press(say("own.key_make"), { icon: "plus" }, makeKey)),
        ),
    ];
    room.replaceChildren(...parts.filter((x) => x !== false));
  };
  let turn = 0;
  const read = async (): Promise<void> => {
    const mine = ++turn;
    const all = await Promise.all([
      send("me.get"),
      send("session.ways"),
      send("me.passkeys"),
      send("me.sessions"),
      send("me.keys", { limit: 200 }),
    ]);
    if (signal.aborted || mine !== turn) {
      return;
    }
    const wrong = all.find((a) => !a.ok);
    if (wrong !== undefined) {
      const again = button(say("page.again"), { icon: "refresh-cw" });
      again.addEventListener("click", () => void read());
      room.replaceChildren(failure(say("page.failed"), page.why(wrong), again));
      announce(`${say("page.failed")} ${page.why(wrong)}`);
      return;
    }
    const [who_, ways, passkeys, sessions, keys] = all.map((a) => (a.ok ? a.value : undefined));
    me = who_ as Me;
    draw(
      ways as Ways,
      (passkeys as { items: readonly Passkey[] }).items,
      (sessions as { items: readonly Session[] }).items,
      (keys as { items: readonly Key[] }).items,
    );
  };
  out.addEventListener("click", () => {
    void send("session.end").then((a) => {
      if (a.ok || a.code === "sign_in_needed") {
        page.left();
      } else {
        complain(page.why(a));
      }
    });
  });
  page.hear("me.get", () => void read(), signal);
  void read();
  return { root, title: say("own.title") };
}
