/**
 * account.ts: the page of one's own account: how one signs in, where one is
 * signed in, and one's keys. The same in every app, on the calls of
 * cplieger/access.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { loginService } from "./address.js";
import { h, mark, select, uid, type Child } from "./draw.js";
import { at, foreign } from "./entry.js";
import { end } from "./device.js";
import { hasMessages } from "./messages.js";
import type { Page, View } from "./run.js";
import type { Answer } from "./screens.js";
import { canPasskey, makePasskey, secrets, type Enrolment, type PasskeyAsk } from "./secrets.js";
import {
  ago,
  atField,
  fault,
  permissionTicks,
  rows,
  section,
  setting,
  sheet,
  small,
  ticked,
  type Permission,
} from "./sheet.js";
import type { Speech } from "./speech.js";
import { inWindow } from "./window.js";

interface Me {
  readonly name: string;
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
export interface Key {
  readonly id: number;
  readonly person: number;
  readonly name: string;
  readonly hint: string;
  readonly asleep: boolean;
  readonly holds: readonly string[];
  readonly grave: readonly string[];
  readonly ends: string | null;
  readonly used: string | null;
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

export function accountView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  let me: Me | undefined;
  let turn = 0;
  const read = async (): Promise<void> => {
    const mine = ++turn;
    const all = await Promise.all([
      s.send("me.get"),
      s.send("session.ways"),
      s.send("me.passkeys"),
      s.send("me.sessions"),
      s.send("me.keys", { limit: 200 }),
    ]);
    if (signal.aborted || mine !== turn) {
      return;
    }
    s.show(all, () => {
      const [who, ways, passkeys, sessions, keys] = all.map((a) => (a.ok ? a.value : undefined));
      me = who as Me;
      s.meta.textContent = say(me.admin ? "own.who_admin" : "own.who", { name: me.name });
      return [
        howToSignIn(me, ways as Ways),
        passkeyPart(ways as Ways, (passkeys as { items: readonly Passkey[] }).items),
        sessionPart((sessions as { items: readonly Session[] }).items),
        keyPart((keys as { items: readonly Key[] }).items),
      ];
    });
  };
  const s = sheet(page, say("own.title"), read);
  const { ask, change, complain, once, press, send } = s;
  s.tools.append(
    press(say("own.sign_out"), { icon: "log-out" }, async () => {
      if (hasMessages(page)) {
        await end(page).catch(() => undefined); // no messages for somebody who left
      }
      const a = await send("session.end");
      if (a.ok || a.code === "sign_in_needed") {
        page.left();
      } else {
        complain(page.why(a));
      }
    }),
  );
  /** What a call gives, or undefined after saying why it gives nothing. */
  const got = async <T>(call: string): Promise<T | undefined> => {
    const a: Answer = await send(call);
    if (a.ok) {
      return a.value as T;
    }
    complain(page.why(a));
    return undefined;
  };

  // ---- how one signs in ----

  const changePassword = async (min: number): Promise<void> => {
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
        return a.ok ? undefined : (atField(typed, fault(said, a, "password")) ?? page.why(a));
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
    const e = await got<Enrolment>("me.authenticator");
    if (e === undefined) {
      return;
    }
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
        const a = await send("me.authenticator_save", {
          body: { ticket: e.ticket, code: typed?.value.trim() ?? "" },
        });
        if (a.ok) {
          code = (a.value as { recovery_code: string }).recovery_code;
          return undefined;
        }
        const here = a.code === "wrong_second_factor" ? page.why(a) : undefined;
        return atField(typed, here) ?? page.why(a);
      },
    });
    if (did) {
      await recovery(code);
      await read();
    }
  };
  const newRecovery = async (): Promise<void> => {
    const made = await got<{ recovery_code: string }>("me.recovery_code");
    if (made !== undefined) {
      await recovery(made.recovery_code);
    }
  };
  const toService = async (): Promise<void> => {
    const there = await got<{ url: string }>("me.service_link");
    if (there === undefined) {
      return;
    }
    const to = loginService(there.url);
    if (to === undefined) {
      complain(say("code.login_service_failed"));
    } else {
      location.assign(to);
    }
  };
  const howToSignIn = (who: Me, ways: Ways): HTMLElement => {
    const app = say("own.app");
    const add = say(who.second_factor ? "own.replace" : "own.add");
    const { service = "" } = ways;
    return section(
      say("own.how"),
      undefined,
      h(
        "div",
        { class: "cp-panel" },
        setting(
          say("sign.password"),
          undefined,
          press(say("own.change"), small(say("sign.password"), say("own.change")), () =>
            changePassword(ways.password_min),
          ),
        ),
        setting(
          app,
          say("own.app_help"),
          mark(
            who.second_factor ? "success" : "neutral",
            say(who.second_factor ? "own.is_set" : "own.is_not_set"),
          ),
          press(add, small(app, add), addApp),
          who.second_factor &&
            press(
              say("own.remove"),
              small(app, say("own.remove")),
              ask({
                title: say("own.app_remove"),
                lead: say("own.app_remove_why"),
                go: say("own.remove"),
                call: "me.authenticator_remove",
                input: {},
                done: say("own.app_removed"),
              }),
            ),
        ),
        setting(
          say("sign.saved"),
          say("own.saved_help"),
          press(say("own.make_new"), small(say("sign.saved"), say("own.make_new")), newRecovery),
        ),
        service !== "" &&
          setting(
            service,
            say("own.service_help"),
            mark(
              who.service ? "success" : "neutral",
              say(who.service ? "own.connected" : "own.not_connected"),
            ),
            who.service
              ? press(
                  say("own.disconnect"),
                  small(service, say("own.disconnect")),
                  ask({
                    title: say("own.service_end", { service }),
                    lead: say("own.service_end_why"),
                    go: say("own.disconnect"),
                    call: "me.service_unlink",
                    input: {},
                    done: say("own.service_ended"),
                  }),
                )
              : press(say("own.connect"), small(service, say("own.connect")), toService),
          ),
      ),
    );
  };

  // ---- passkeys ----

  const addPasskey = async (): Promise<void> => {
    const begun = await got<PasskeyAsk>("me.passkey_begin");
    if (begun === undefined) {
      return;
    }
    const response = await makePasskey(begun, signal);
    if (response === undefined) {
      complain(say("sign.passkey_none"));
      return;
    }
    const body = { ticket: begun.ticket, response };
    await change("me.passkey_save", { body }, say("own.passkey_added"));
  };
  const passkeyPart = (ways: Ways, passkeys: readonly Passkey[]): HTMLElement | false =>
    (ways.passkeys || passkeys.length > 0) &&
    section(
      say("own.passkeys"),
      say("own.passkeys_help"),
      passkeys.length > 0 &&
        rows(passkeys, (k) => {
          const name = foreign(k.name);
          return {
            title: h("bdi", {}, name),
            facts: say("own.made", { time: at(k.made, page.lang) }),
            end: k.used === null ? say("own.never_used") : ago(k.used, signal),
            act: press(
              say("own.remove"),
              small(name, say("own.remove")),
              ask({
                title: say("own.passkey_remove"),
                lead: say("own.passkey_remove_why", { name }),
                go: say("own.remove"),
                call: "me.passkey_remove",
                input: { id: k.id },
                done: say("own.passkey_removed"),
              }),
            ),
          };
        }),
      ways.passkeys &&
        canPasskey() &&
        h("div", {}, press(say("own.passkey_add"), { icon: "key-round" }, addPasskey)),
    );

  // ---- where one is signed in ----

  const sessionPart = (sessions: readonly Session[]): HTMLElement => {
    const signedOut = say("own.signed_out_there");
    return section(
      say("own.where"),
      undefined,
      rows(sessions, (x) => {
        const b = browserOf(x.browser);
        const name =
          b === undefined
            ? foreign(x.browser) || say("own.unknown_browser")
            : say("own.browser", b);
        return {
          title: h("bdi", {}, name),
          facts: x.from === undefined ? say("own.no_address") : foreign(x.from),
          end: x.this ? mark("success", say("own.this_one")) : ago(x.seen, signal),
          act:
            !x.this &&
            press(say("own.sign_out"), small(name, say("own.sign_out")), () =>
              change("me.session_end", { id: x.id }, signedOut),
            ),
        };
      }),
      sessions.length > 1 &&
        h(
          "div",
          {},
          press(say("own.sign_out_others"), {}, () => change("me.sessions_end", {}, signedOut)),
        ),
    );
  };

  // ---- keys ----

  const makeKey = async (): Promise<void> => {
    const list = await got<{ items: readonly Permission[] }>("permissions.list");
    if (list === undefined) {
      return;
    }
    let form: HTMLElement | undefined;
    let made: { readonly secret: string } | undefined;
    const did = await inWindow(said, {
      title: say("own.key_make"),
      go: say("own.key_make"),
      body: (life) => {
        const words = say("own.key_name");
        const name = secrets(said, life).field("name", words, say("own.key_name_help"), {
          maxlength: "64",
          autocomplete: "off",
          autocapitalize: "sentences",
        });
        const ends = uid("ends");
        const until = select(
          DAYS.map((days) => ({
            value: String(days),
            words: days === 0 ? say("own.key_never") : say("own.key_days", { days }),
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
          h("p", { class: "cp-help" }, say("own.key_grave_help")),
          permissionTicks(
            said,
            list.items.filter((p) => p.give_keys),
            new Set(),
          ),
        );
        return [form];
      },
      send: async () => {
        const name = form?.querySelector<HTMLInputElement>('input[name="name"]');
        const days = Number(form?.querySelector<HTMLSelectElement>("select")?.value ?? 0);
        const a = await send("keys.make", {
          body: {
            name: name?.value.trim() ?? "",
            holds: ticked(form, "holds"),
            grave: ticked(form, "grave"),
            ...(days > 0 ? { ends: new Date(Date.now() + days * 86_400_000).toISOString() } : {}),
          },
        });
        if (a.ok) {
          made = a.value as { secret: string };
          return undefined;
        }
        const here = fault(said, a, "name") ?? (a.code === "name_taken" ? page.why(a) : undefined);
        return atField(name, here) ?? page.why(a);
      },
    });
    if (did && made !== undefined) {
      await once(say("own.key_made"), say("own.key_made_help"), say("own.key"), made.secret);
      await read();
    }
  };
  const keyPart = (keys: readonly Key[]): HTMLElement | false =>
    (keys.length > 0 || page.may("keys.make")) &&
    section(
      say("own.keys"),
      say("own.keys_help"),
      keys.length > 0 &&
        rows(keys, (k) => {
          const name = foreign(k.name);
          return {
            title: h("bdi", {}, name),
            facts: keyFacts(said, k),
            end: keyState(said, k, signal),
            act: press(
              say("own.withdraw"),
              small(name, say("own.withdraw")),
              ask({
                title: say("own.key_withdraw"),
                lead: say("own.key_withdraw_why", { name }),
                go: say("own.withdraw"),
                call: "me.withdraw",
                input: { id: k.id },
                done: say("own.key_withdrawn"),
              }),
            ),
          };
        }),
      page.may("keys.make") && h("div", {}, press(say("own.key_make"), { icon: "plus" }, makeKey)),
    );

  page.hear("me.get", () => void read(), signal);
  void read();
  return { root: s.root, title: say("own.title") };
}

export const keyFacts = (said: Speech, k: Key): string =>
  said.say("own.key_facts", { hint: foreign(k.hint), count: k.holds.length + k.grave.length });
export const keyState = (said: Speech, k: Key, signal: AbortSignal): Child =>
  k.asleep
    ? mark("warning", said.say("own.asleep"))
    : k.used === null
      ? said.say("own.never_used")
      : ago(k.used, signal);
