/**
 * sessions.ts — Account and security's Sessions: a `.cp-table` of the
 * person's signed-in devices, this one first, each with Rename… and Sign
 * out, and "Sign out everywhere else…" naming the count, as
 * docs/guide/screens.md "Account and security" says.
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { enhanceRelativeTime } from "../../data/relative-time/relative-time.js";
import { h } from "../../core/tree/tree.js";
import { rowActions, rowHead, type Action } from "./actions.js";
import { codeOf, lost } from "./answer.js";
import type { Refusal, SecurityClient, SessionView } from "./client.js";
import { deviceName } from "./device.js";
import { readInstant } from "./instant.js";
import { actionButton, cell, cellStack, table, time } from "./dom.js";
import { screenPart } from "./part.js";
import { nameRefused } from "./rename.js";
import { cycle, question, read, retryButton, slot } from "./screen.js";
import type { Ctx } from "./security.js";
import type { StepUpAnswer } from "./step-up.js";
import { isTag } from "../../core/realm/realm.js";

export interface SessionsSection {
  /** Reads the sessions again and redraws them. */
  refresh(focus?: string): Promise<void>;
}

/** Fills `body` with the sessions, read from the client. */
export function drawSessions<C extends SecurityClient>(
  ctx: Ctx<C>,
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
  const part = screenPart<readonly SessionView[]>({
    content,
    heading,
    notices,
    signal: ctx.signal,
    read: () => read(() => client.sessions()),
    refused: (r, again) => {
      ctx.settle({ kind: "done", result: r }, notices, (x) => unavailable(x, again));
    },
    draw: (got) => {
      list = order(got);
      draw();
    },
  });
  const refresh = async (focus?: string): Promise<void> => {
    await part.refresh(focus);
  };

  /** Offers Retry on `auth_unavailable`, the one answer worth repeating. */
  const unavailable = (r: Refusal, again: () => unknown): null | undefined => {
    if (codeOf(r) !== "auth_unavailable") {
      return undefined;
    }
    notices.show("danger", w["generic.unavailable"], retryButton(w["generic.retry"], again));
    return null;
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
    const parts: Node[] = [t.root];
    const others = list.filter((s) => !s.current).length;
    if (others > 0) {
      const all = actionButton(w["sessions.others"], { icon: "log-out" });
      all.dataset["cpAction"] = "sessions-others";
      all.toggleAttribute("data-cp-asks", true);
      const confirm = enhanceConfirm(all, {
        busy: w["sessions.othersBusy"],
        done: false,
        ...ctx.life,
      });
      all.addEventListener(
        "click",
        () => {
          signOutOthers(others, all, confirm);
        },
        ctx.life,
      );
      const bar = h("div", { class: "cp-cluster" });
      bar.append(all);
      parts.push(bar);
    }
    content.replaceChildren(...parts);
  };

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
        if (a.kind === "cancelled" || a.kind === "redirecting") {
          return false;
        }
        if (a.kind === "failed") {
          return a.words;
        }
        if (a.result.ok) {
          return undefined;
        }
        const said = nameRefused(a.result, w);
        if (said !== undefined) {
          return said;
        }
        if (codeOf(a.result) === "auth_not_found") {
          edit.close();
        }
        settle(a, edit.retry);
        edit.noted(notices);
        return false;
      },
      ended: (saved) => {
        if (saved) {
          void refresh(`session-rename-${s.id}`);
        }
      },
    });
  }

  /** A session another device already ended: the list is read again. */
  function gone(r: Refusal): null | undefined {
    if (codeOf(r) !== "auth_not_found") {
      return undefined;
    }
    void refresh();
    return null;
  }

  function settle(a: StepUpAnswer<unknown>, again: () => unknown): boolean {
    const did = ctx.settle(a, notices, (r) => (gone(r) === null ? null : unavailable(r, again)));
    if (lost(a)) {
      void refresh();
    }
    return did;
  }

  function revoke(s: SessionView, name: string, opener: HTMLElement): void {
    notices.clear();
    const run = async (): Promise<void> => {
      const a = await ctx.write(
        "auth.session_revoke",
        w["security.recent"],
        () => client.revokeSession(s.id),
        `session-revoke-${s.id}`,
      );
      if (a.kind === "done" && a.result.ok) {
        if (s.current) {
          ctx.signedOut("signed-out");
          return;
        }
        notices.show("success", w["sessions.signedOut"](name));
        void refresh();
        return;
      }
      settle(a, run);
      if (opener.isConnected) {
        opener.focus();
      }
    };
    void run();
  }

  function signOutOthers(count: number, opener: HTMLElement, confirm: Confirm): void {
    notices.clear();
    void question(w["sessions.othersSentence"], {
      title: w["sessions.othersQuestion"],
      answer: w["sessions.othersAnswer"](count),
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
            ctx.write(
              "auth.sessions_revoke_others",
              w["security.recent"],
              () => client.revokeOtherSessions(),
              "sessions-others",
            ),
          (a) => a.kind === "done" && a.result.ok,
        );
        if (got === undefined) {
          return;
        }
        if (settle(got.answer, run)) {
          notices.show("success", w["sessions.othersDone"]);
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
function ago(iso: string, life: Ctx<SecurityClient>["life"]): Node {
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

/** When `s` was last active; before every instant when that is no wire
 *  instant. */
const seen = (s: SessionView): number => readInstant(s.last_activity) ?? Number.MIN_SAFE_INTEGER;

/** This device first, then the others by their last activity, newest
 *  first. */
function order(sessions: readonly SessionView[]): SessionView[] {
  return sessions.toSorted((a, b) => Number(b.current) - Number(a.current) || seen(b) - seen(a));
}
