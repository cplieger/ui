/**
 * activity.ts — Account and security's "What happened on your account": the
 * newest entries about the person, for whoever may not read the whole log, and how
 * many tries have failed in a row in browsers the account does not know.
 * @module
 */

import {
  authCode,
  type ActivityEntryView,
  type ActivityView,
  type LogEntryView,
} from "@cplieger/access";

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { enhanceRelativeTime } from "../../data/relative-time/relative-time.js";
import { notice } from "../../feedback/notice/notice.js";
import { h } from "../../core/tree/tree.js";
import { isTag } from "../../core/realm/realm.js";
import { rowHead } from "./actions.js";
import { deviceName } from "./device.js";
import { actionButton, cell, cellStack, table, time } from "./dom.js";
import { screenPart } from "./part.js";
import { rightLabel } from "./rights.js";
import { cycle, read, slot } from "./screen.js";
import type { Ctx } from "./security.js";
import type { AccountWords } from "./words.js";

/** How many are read at first, and with each press. */
const SOME = 20;
/** The most that access gives in one answer. */
const MOST = 500;
/** Fewer wrong tries in a row are somebody's own typing. */
const MANY = 5;

/** One for each way in that somebody has tried many times in a row. */
const warningsIn = ({ failed_tries }: ActivityView, w: AccountWords): readonly HTMLElement[] =>
  failed_tries
    .filter(({ count, locked }) => !locked && count >= MANY)
    .map(({ count, method }) => notice("warning", w["activity.failed"](count, method)));

/** Warns in `into` of wrong tries on the person's own account, for whoever reads
 *  the whole log in place of this list: no entry of the log holds them. */
export async function warnOfTries({ client, w, signal }: Ctx, into: HTMLElement): Promise<void> {
  const got = await read(() => client.activity({ limit: 1 }));
  if (got.ok && !signal.aborted) {
    into.replaceChildren(...warningsIn(got.data, w));
  }
}

/** Fills `body`. `gone` is called where the app has no such list. */
export function drawActivity(
  ctx: Ctx,
  body: HTMLElement,
  heading: HTMLHeadingElement,
  gone: () => void,
): { refresh(): Promise<void> } {
  const { w, client } = ctx;
  const notices = slot(h("div"), heading);
  notices.root.dataset["part"] = "notice";
  const content = h("div", { class: "cp-stack" });
  content.dataset["part"] = "activity";
  body.replaceChildren(notices.root, content);
  /** How many are shown, and how many a press asks for. */
  let asked = SOME;
  const part = screenPart<{ readonly view: ActivityView; readonly most: number }>({
    content,
    heading,
    notices,
    signal: ctx.signal,
    read: async () => {
      const most = asked;
      // One more than is shown says whether there are more.
      const got = await read(() => client.activity({ limit: Math.min(most + 1, MOST) }));
      return got.ok ? { ok: true, data: { view: got.data, most } } : got;
    },
    refused: (r, again) => {
      if (authCode(r) === "not_found") {
        gone();
      } else {
        ctx.unread(r, notices, again);
      }
    },
    draw: ({ view: got, most }) => {
      const entries = got.entries.toSorted((a, b) => b.seq - a.seq).slice(0, most);
      const t = table(
        heading,
        [
          { text: w["activity.what"] },
          { text: w["activity.where"], priority: "mid" },
          { text: w["activity.when"] },
        ],
        w["table.scroll"],
      );
      t.body.append(...entries.map(rowOf));
      content.replaceChildren(
        ...warningsIn(got, w),
        entries.length === 0 ? h("p", { class: "cp-help" }, w["activity.none"]) : t.root,
        ...(got.entries.length > entries.length && most + 1 < MOST ? [more(most)] : []),
      );
    },
  });

  const label = rightLabel(ctx.rights);
  const rowOf = (e: ActivityEntryView): HTMLTableRowElement => {
    const entry: LogEntryView = { ...e, class: "change", actor: {} };
    const words = w["log.kind"](entry, (m) => w["security.method"](m, ctx.provider), label);
    const place = [
      e.by === "key"
        ? w["activity.key"]
        : e.by === "admin"
          ? w["activity.admin"]
          : e.by === "server"
            ? w["activity.server"]
            : (e.user_agent ?? "") === ""
              ? ""
              : deviceName(e, w),
      ...(e.by === "key" && e.label !== undefined ? [e.label] : []),
      ...(e.ip === undefined ? [] : [h("span", { class: "cp-mono" }, e.ip)]),
    ].filter((one) => one !== "");
    const [first, ...rest] = place;
    const where = first === undefined ? cell() : cell(cellStack(first, ...rest));
    where.dataset["priority"] = "mid";
    const at = time(e.occurred_at, { dateStyle: "medium", timeStyle: "short" });
    if (isTag(at, "time")) {
      enhanceRelativeTime(at, ctx.life);
    }
    const row = h("tr");
    row.append(rowHead(h("span", {}, words ?? w["activity.other"])), where, cell(at));
    return row;
  };

  function more(most: number): HTMLElement {
    const button = actionButton(w["activity.more"]);
    button.dataset["cpAction"] = "activity-more";
    const confirm = enhanceConfirm(button, {
      busy: w["activity.moreBusy"],
      done: false,
      ...ctx.life,
    });
    button.addEventListener(
      "click",
      () => {
        asked = most + SOME;
        void cycle(
          confirm,
          () => part.refresh("activity-more"),
          () => false,
        );
      },
      ctx.life,
    );
    const bar = h("div", { class: "cp-cluster" });
    bar.append(button);
    return bar;
  }

  void part.refresh();
  return {
    refresh: async () => {
      await part.refresh();
    },
  };
}
