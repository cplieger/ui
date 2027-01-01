/**
 * sessions.ts — Account and security's Sessions: a `.cp-table` of the
 * person's signed-in devices, this one first, each with Rename… and Sign
 * out, then the browsers the account knows and nobody is signed in on, each
 * with Forget, and a button for all others of both, as
 * docs/guide/screens.md "Account and security" says.
 * @module
 */

import { authCode, type AuthErr, type BrowserView, type SessionView } from "@cplieger/access";
import { parseInstant } from "@cplieger/httpwire";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { enhanceRelativeTime } from "../../data/relative-time/relative-time.js";
import { h } from "../../core/tree/tree.js";
import { rowActions, rowHead, type Action } from "./actions.js";
import { lost } from "./answer.js";
import { deviceName } from "./device.js";
import { readInstant } from "./instant.js";
import { actionButton, cell, cellStack, table, time } from "./dom.js";
import { screenPart, type Got } from "./part.js";
import { named } from "./rename.js";
import { cycle, question, read, slot } from "./screen.js";
import type { Ctx } from "./security.js";
import type { StepUpAnswer } from "./step-up.js";
import { isTag } from "../../core/realm/realm.js";

export interface SessionsSection {
  /** Reads the sessions again and redraws them. */
  refresh(focus?: string): Promise<void>;
}

interface Places {
  readonly sessions: readonly SessionView[];
  /** Empty where the app has no list of them, or why it cannot be read. */
  readonly browsers: readonly BrowserView[] | AuthErr;
}

/** Fills `body` with the sessions, read from the client. */
export function drawSessions(
  ctx: Ctx,
  body: HTMLElement,
  heading: HTMLHeadingElement,
): SessionsSection {
  const { w, client, has } = ctx;
  const notices = slot(h("div"), heading);
  notices.root.dataset["part"] = "notice";
  const content = h("div", { class: "cp-stack" });
  content.dataset["part"] = "sessions";
  body.replaceChildren(notices.root, content);
  let list: readonly SessionView[] = [];
  let browsers: readonly BrowserView[] = [];
  /** The sessions and browsers that are going, and those that have gone: a
   *  row stands until the list is read again. */
  const leaving = new Set<string>();
  // A page Back brings back asks the server again, which says how it stands.
  addEventListener(
    "pageshow",
    () => {
      leaving.clear();
    },
    ctx.life,
  );
  const known = async (): Promise<Got<readonly BrowserView[]>> => {
    const none = { ok: true, data: [] } as const;
    const got = has("browsers") ? await read(() => client.browsers()) : none;
    return !got.ok && authCode(got) === "not_found" ? none : got;
  };
  const part = screenPart<Places>({
    content,
    heading,
    notices,
    signal: ctx.signal,
    read: async () => {
      const [sessions, all] = await Promise.all([read(() => client.sessions()), known()]);
      return sessions.ok
        ? { ok: true, data: { sessions: sessions.data, browsers: all.ok ? all.data : all } }
        : sessions;
    },
    refused: (r, again) => {
      ctx.unread(r, notices, again);
    },
    draw: (got) => {
      list = order(got.sessions);
      browsers = "ok" in got.browsers ? [] : got.browsers;
      draw();
      // A session can be ended all the same.
      if ("ok" in got.browsers) {
        ctx.unread(got.browsers, notices, () => {
          notices.clear();
          void refresh();
        });
      }
    },
  });
  const refresh = async (focus?: string): Promise<void> => {
    await part.refresh(focus);
  };

  const draw = (): void => {
    const t = table(
      heading,
      [
        { text: w["sessions.device"] },
        { text: w["sessions.method"], priority: "mid" },
        { text: w["sessions.signedIn"], priority: "low" },
        { text: w["sessions.lastActive"] },
        { text: w["sessions.address"], priority: "low" },
        { text: w["methods.actions"], col: "actions" },
      ],
      w["table.scroll"],
    );
    for (const s of list) {
      const name = deviceName(s, w);
      const nameNode = h("span", {}, name);
      const lines: (string | Node)[] = [];
      if (s.current) {
        lines.push(w["sessions.this"]);
      }
      if (s.trusted_device) {
        lines.push(w["sessions.trusted"]);
      }
      const actions: Action[] = [];
      if (has("session-rename")) {
        actions.push({
          text: w["sessions.rename"],
          key: `session-rename-${s.id}`,
          asks: true,
          label: w["sessions.renameLabel"](name),
          run: (opener) => {
            rename(s, nameNode, opener);
          },
        });
      }
      actions.push({
        text: w["sessions.signOut"],
        key: `session-revoke-${s.id}`,
        label: w["sessions.signOutLabel"](name),
        danger: true,
        run: (opener) => {
          revoke(s, name, opener);
        },
      });
      const browser = browsers.find((one) => one.id === s.browser_id);
      // Forgetting it ends the session of this page too, which that row does not say.
      if (browser !== undefined && (s.current || !browser.current)) {
        actions.push({
          text: w["browsers.signOutForget"],
          key: `browser-forget-${s.id}`,
          label: w["browsers.signOutForgetLabel"](name),
          danger: true,
          run: (opener) => {
            forget(browser, name, opener, `browser-forget-${s.id}`);
          },
        });
      }
      const controls = rowActions(ctx, name, actions);
      const at =
        s.auth_time === undefined ? w["sessions.signedInUnknown"] : ago(s.auth_time, ctx.life);
      const confirmed = confirmedAfter(s);
      const signedIn = cell(
        confirmed === undefined
          ? at
          : cellStack(at, line(w["sessions.confirmed"], ago(confirmed, ctx.life))),
      );
      signedIn.dataset["priority"] = "low";
      const last = ago(s.last_activity, ctx.life);
      const address = cell();
      address.dataset["priority"] = "low";
      if (s.last_ip !== undefined) {
        address.append(h("span", { class: "cp-mono" }, s.last_ip));
      }
      const method = cell(w["security.method"](s.method, ctx.provider));
      method.dataset["priority"] = "mid";
      const tr = h("tr");
      tr.append(
        rowHead(lines.length === 0 ? nameNode : cellStack(nameNode, ...lines)),
        method,
        signedIn,
        cell(last),
        address,
        controls,
      );
      t.body.append(tr);
    }
    const out = browsers
      .filter((one) => !one.signed_in)
      .toSorted((a, b) => parseInstant(b.last_used) - parseInstant(a.last_used));
    for (const one of out) {
      const name = deviceName(one, w);
      const first = cell(line(w["browsers.first"], ago(one.first_used, ctx.life)));
      first.dataset["priority"] = "low";
      const address = cell();
      address.dataset["priority"] = "low";
      if (one.last_ip !== undefined) {
        address.append(h("span", { class: "cp-mono" }, one.last_ip));
      }
      const method = cell();
      method.dataset["priority"] = "mid";
      const tr = h("tr");
      tr.append(
        rowHead(cellStack(h("span", {}, name), w["browsers.signedOut"])),
        method,
        first,
        cell(ago(one.last_used, ctx.life)),
        address,
        rowActions(ctx, name, [
          {
            text: w["browsers.forget"],
            key: `browser-forget-${one.id}`,
            label: w["browsers.forgetLabel"](name),
            run: (opener) => {
              forget(one, name, opener, `browser-forget-${one.id}`);
            },
          },
        ]),
      );
      t.body.append(tr);
    }
    const others = list.filter((s) => !s.current).length;
    const strangers = browsers.filter((one) => !one.current).length;
    const bar = h("div", { class: "cp-cluster" });
    if (others > 0) {
      bar.append(everyOther("sessions", others));
    }
    if (strangers > 0) {
      bar.append(everyOther("browsers", strangers));
    }
    content.replaceChildren(t.root, ...(bar.childElementCount > 0 ? [bar] : []));
  };

  /** The button that ends all others, of the sessions or of the browsers. */
  function everyOther(what: keyof Places, count: number): HTMLElement {
    const all = actionButton(w[`${what}.others`], {
      ...(what === "sessions" && { icon: "log-out" }),
    });
    all.dataset["cpAction"] = `${what}-others`;
    all.toggleAttribute("data-cp-asks", true);
    const confirm = enhanceConfirm(all, {
      busy: w[`${what}.othersBusy`],
      done: false,
      ...ctx.life,
    });
    all.addEventListener(
      "click",
      () => {
        endOthers(what, count, all, confirm);
      },
      ctx.life,
    );
    return all;
  }

  function rename(s: SessionView, node: HTMLElement, opener: HTMLElement): void {
    notices.clear();
    part.edit({
      name: node,
      value: s.label ?? "",
      label: w["sessions.renameLabel"](deviceName(s, w)),
      clearable: { placeholder: deviceName({ ...s, label: "" }, w) },
      button: opener,
      words: w,
      save: async (name, edit) => {
        const a = await ctx.write(
          "auth.session_rename",
          w["security.recent"],
          () => client.renameSession(s.id, { name }),
          `session-rename-${s.id}`,
        );
        return named(a, w, edit, notices, () => settle(a, edit.retry));
      },
      ended: (saved) => {
        if (saved) {
          void refresh(`session-rename-${s.id}`);
        }
      },
    });
  }

  function settle(a: StepUpAnswer<unknown>, again: () => unknown): boolean {
    const did = ctx.settle(a, notices, (r) => {
      if (authCode(r) !== "not_found") {
        return ctx.retried(notices, again)(r);
      }
      // Another device already ended it.
      void refresh();
      return null;
    });
    if (lost(a)) {
      void refresh();
    }
    return did;
  }

  function revoke(s: SessionView, name: string, opener: HTMLElement): void {
    const run = async (): Promise<void> => {
      if (leaving.has(s.id)) {
        return;
      }
      leaving.add(s.id);
      notices.clear();
      const a = await ctx.write(
        "auth.session_revoke",
        w["security.recent"],
        () => client.revokeSession(s.id),
        `session-revoke-${s.id}`,
      );
      if (a.kind === "done" && a.result.ok) {
        if (s.current) {
          ctx.leave("signed-out");
          return;
        }
        notices.show("success", w["sessions.signedOut"](name));
        void refresh();
        return;
      }
      leaving.delete(s.id);
      settle(a, run);
      if (opener.isConnected) {
        opener.focus();
      }
    };
    void run();
  }

  /** Ends the sessions on `one` too. */
  function forget(one: BrowserView, name: string, opener: HTMLElement, action: string): void {
    const run = async (): Promise<void> => {
      if (leaving.has(one.id)) {
        return;
      }
      leaving.add(one.id);
      notices.clear();
      const a = await ctx.write(
        "auth.browser_forget",
        w["security.recent"],
        () => client.forgetBrowser(one.id),
        action,
      );
      if (a.kind === "done" && a.result.ok) {
        if (one.current) {
          ctx.leave("signed-out");
          return;
        }
        notices.show("success", w["browsers.forgotten"](name));
        void refresh();
        return;
      }
      leaving.delete(one.id);
      settle(a, run);
      if (opener.isConnected) {
        opener.focus();
      }
    };
    void run();
  }

  function endOthers(
    what: keyof Places,
    count: number,
    opener: HTMLElement,
    confirm: Confirm,
  ): void {
    notices.clear();
    void question(w[`${what}.othersSentence`], {
      title: w[`${what}.othersQuestion`],
      answer: w[`${what}.othersAnswer`](count),
      cancel: w["security.cancel"],
      danger: true,
    }).then(async (yes) => {
      if (!yes) {
        opener.focus();
        return;
      }
      const run = async (): Promise<void> => {
        const got = await cycle(
          confirm,
          () =>
            what === "sessions"
              ? ctx.write(
                  "auth.sessions_revoke_others",
                  w["security.recent"],
                  () => client.revokeOtherSessions(),
                  "sessions-others",
                )
              : ctx.write(
                  "auth.browsers_forget_others",
                  w["security.recent"],
                  () => client.forgetOtherBrowsers(),
                  "browsers-others",
                ),
          (a) => a.kind === "done" && a.result.ok,
        );
        if (got === undefined) {
          return;
        }
        if (settle(got.answer, run)) {
          notices.show("success", w[`${what}.othersDone`]);
          await refresh();
          heading.focus();
        }
      };
      await run();
    });
  }

  void refresh();
  return { refresh };
}

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How long ago `iso` is, kept current; its date and time as plain text
 *  when HTML has no spelling for it. */
function ago(iso: string, life: Ctx["life"]): Node {
  const t = time(iso, WHEN);
  if (isTag(t, "time")) {
    enhanceRelativeTime(t, life);
  }
  return t;
}

/** `s.step_up_time` when it is an instant later than the sign-in, or the
 *  sign-in time is none. */
export function confirmedAfter(s: {
  readonly auth_time?: string;
  readonly step_up_time?: string;
}): string | undefined {
  const up = readInstant(s.step_up_time);
  const at = readInstant(s.auth_time);
  return up !== undefined && (at === undefined || up > at) ? s.step_up_time : undefined;
}

/** `label` and `when` as one line. */
function line(label: string, when: Node): HTMLSpanElement {
  const span = h("span", {}, `${label} `);
  span.append(when);
  return span;
}

/** This device first, then the others by their last activity, newest
 *  first. */
function order(sessions: readonly SessionView[]): SessionView[] {
  return sessions.toSorted(
    (a, b) =>
      Number(b.current) - Number(a.current) ||
      parseInstant(b.last_activity) - parseInstant(a.last_activity),
  );
}
