/**
 * keys.ts — the one API keys table: Account and security's own keys, with
 * Create API key…, Rename… in place, Permissions…, Pause and Rotate…; and the admin's every-account
 * table, with each key's owner, origin, the people it added and its live
 * invites. Both revoke.
 * @module
 */

import {
  authCode,
  authReason,
  type AuthErr,
  type AuthResult,
  type KeyView,
  type RightView,
  type Settled,
  type TokenView,
} from "@cplieger/access";

import { enhanceRowDetail } from "../../data/table/table.js";
import { clearError, showError } from "../../forms/form/form.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h } from "../../core/tree/tree.js";
import { rowActions, rowHead, type Action } from "./actions.js";
import { generic, genericSignedIn, lost, noRight, rightGone } from "./answer.js";
import { formDialog, type FormDialog } from "./dialogs.js";
import {
  about,
  cell,
  cellStack,
  clockAt,
  field,
  plainButton,
  selectField,
  stateMark,
  table,
  time,
} from "./dom.js";
import { instantDate, readInstant } from "./instant.js";
import { leftAlone, screenPart } from "./part.js";
import { named } from "./rename.js";
import { rightChips, rightLabel, rightsField, type RightsField } from "./rights.js";
import { duration, question, slot } from "./screen.js";
import type { Ctx } from "./security.js";
import { showSecret } from "./shown.js";
import { may as holds, type OwnWords } from "./signed-in.js";
import type { StepUpAnswer } from "./step-up.js";

/**
 * The app's line under a new secret, such as where to put it, for a key
 * just created or rotated. A string is a muted line; a node goes as it is.
 * A note that throws is left out and the secret still shows.
 */
export type KeyNote = (made: "create" | "rotate", key: KeyView) => string | Node | undefined;

/** What a keys table reads from the screen it is part of. */
export type KeysCtx = Pick<
  Ctx,
  | "client"
  | "w"
  | "has"
  | "signal"
  | "life"
  | "rights"
  | "viewer"
  | "keysElsewhere"
  | "keyNote"
  | "write"
  | "settle"
  | "unread"
  | "retried"
>;

/** The calls a keys table makes. */
export interface KeyCalls {
  /** Answers undefined when a newer read of the same keys took over,
   *  which the table takes as no change; never rejects. */
  list(): Promise<AuthResult<readonly KeyView[]> | undefined>;
  revoke(id: number): Promise<Settled<void>>;
  /** Told at each draw whether there is anything to see: a person who may
   *  make no keys sees the part only for those they have. */
  readonly shown?: (isShown: boolean) => void;
  /** The admin's every-account table. Absent: the person's own keys, with
   *  Create API key… and what changes one. */
  readonly admin?: KeysAdmin;
}

/** What the every-account table shows beside each key. */
interface KeysAdmin {
  /** The address of the people added through a key. */
  reached(id: number): string;
  /** Shows `reached(id)` in place. */
  follow(id: number): void;
  /** The live invites. */
  invites(): readonly TokenView[];
  /** Runs after a revoke, before the table is read again. */
  revoked(): Promise<void>;
  /** Takes a refusal that says the viewer's permission is gone. */
  refused(r: AuthErr): void;
}

export interface KeysSection {
  /** Reads the keys again and redraws them. */
  refresh(focus?: string): Promise<void>;
  /** Says anew whether the person may make keys. */
  allow(mayMake: boolean): void;
}

const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
const LIFETIMES = [1, 7, 30, 90, 365, 0] as const;
const LIFETIME = 90;
const MINUTE = 60_000;
const DAY_MS = 86_400_000;

/** Fills `body` with the keys `calls` reads. */
export function drawKeys(
  ctx: KeysCtx,
  body: HTMLElement,
  heading: HTMLHeadingElement,
  calls: KeyCalls,
): KeysSection {
  const { client, w, has, rights } = ctx;
  const { admin } = calls;
  const own = admin === undefined;
  /** Without the right, a person's keys go on working, and they can still
   *  rename, pause and revoke them. */
  let mayMake = own && holds(ctx.viewer, "api_keys");
  const notices = slot(h("div"), heading);
  notices.root.dataset["part"] = "notice";
  const content = h("div", { class: "cp-stack" });
  content.dataset["part"] = "keys";
  body.replaceChildren(notices.root, content);
  let list: readonly KeyView[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A past end the server still sent, and the wait before asking again:
  // its clock is behind this one, so the wait doubles rather than polling.
  let pastEnd: number | undefined;
  let pastWait = 0;
  // How long the previous secret worked after the last rotation here, which
  // the app sets and only a rotation's answer tells.
  let overlap: string | undefined;
  const noted = (made: "create" | "rotate", key: KeyView): { help?: string | Node } => {
    let help: string | Node | undefined;
    try {
      help = ctx.keyNote?.(made, key);
    } catch {
      // The secret is already issued and shows only once.
      return {};
    }
    return help === undefined ? {} : { help };
  };

  /** The keys whose last rotation got no answer, until the list is read. */
  const unsure = new Set<number>();

  const labelOf = (k: KeyView): string => (k.label === "" ? w["keys.unnamed"] : k.label);

  // Reads overlap: focus, the timer, every key action.
  const part = screenPart<readonly KeyView[]>({
    content,
    heading,
    notices,
    signal: ctx.signal,
    read: () => calls.list(),
    refused: (r, again) => {
      if (!noRight(r)) {
        calls.shown?.(true);
      }
      ctx.unread(r, notices, again);
    },
    draw: (got) => {
      list = got;
      unsure.clear();
      draw();
    },
  });
  const refresh = async (focus?: string): Promise<void> => {
    await part.refresh(focus);
  };
  // The press that brings the window to the front lands while the keys are
  // read again for it.
  const alone = leftAlone(content, ctx.signal);
  const look = (): void => {
    void part.refresh(undefined, alone);
  };

  /** The soonest previous secret's end, when the row goes Active again. */
  const schedule = (): void => {
    clearTimeout(timer);
    const ends = list.map((k) => readInstant(k.previous_until)).filter((t) => t !== undefined);
    if (ends.length === 0) {
      pastEnd = undefined;
      return;
    }
    const now = Date.now();
    const soonest = Math.min(...ends);
    const left = soonest - now;
    let wait = left + 1000;
    if (left < 0) {
      pastWait = soonest === pastEnd ? Math.min(pastWait * 2, MINUTE) : 1000;
      pastEnd = soonest;
      const ahead = ends.filter((t) => t >= now);
      wait = Math.min(pastWait, ahead.length === 0 ? pastWait : Math.min(...ahead) - now + 1000);
    } else {
      pastEnd = undefined;
    }
    timer = setTimeout(look, Math.min(wait, DAY_MS));
  };

  window.addEventListener("focus", look, ctx.life);
  ctx.signal.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
    },
    { once: true },
  );

  /** The key routes' own answers, then Retry, else the shared words. */
  const refused = (r: AuthErr, again: () => unknown): ReturnType<OwnWords> => {
    if (authCode(r) === "not_found") {
      void refresh();
      return { tone: "neutral", text: w["keys.gone"] };
    }
    return authReason(r) === "key_expired"
      ? { tone: "danger", text: w["keys.expiredRefused"] }
      : ctx.retried(notices, again)(r);
  };

  const settle = (a: StepUpAnswer<unknown>, again: () => unknown): void => {
    ctx.settle(a, notices, (r) => refused(r, again));
    const gone = rightGone(a);
    if (gone !== undefined) {
      if (admin === undefined) {
        allow(false);
      } else {
        admin.refused(gone);
      }
    } else if (lost(a)) {
      // An admin's lost revoke may have ended invites too, which the people
      // part reads; its draw reads the keys again.
      void (admin === undefined ? refresh() : admin.revoked());
    }
  };

  const draw = (): void => {
    schedule();
    const now = Date.now();
    const parts: Node[] = [];
    const create = createControl();
    calls.shown?.(mayMake || list.length > 0);
    if (list.length === 0) {
      const empty = h("div", { class: "cp-empty" });
      empty.append(
        glyph("key-round"),
        h("p", {}, admin === undefined ? w["keys.empty"] : w["keys.noneAnywhere"]),
        ...create,
      );
      content.replaceChildren(empty);
      return;
    }
    parts.push(...create);
    const invites = new Map(list.map((k) => [k.id, invitesOf(k.id)]));
    const detailed = [...invites.values()].some((i) => i.length > 0);
    const t = table(
      heading,
      [
        ...(detailed ? [{ text: w["keys.invites"], col: "expand" as const }] : []),
        { text: w["keys.label"] },
        ...(admin === undefined ? [] : [{ text: w["keys.owner"], priority: "mid" as const }]),
        { text: w["keys.key"], priority: "mid" },
        { text: w["rights.title"], priority: "low" },
        { text: w["keys.expires"], priority: "low" },
        { text: w["keys.lastUsed"], priority: "low" },
        { text: w["keys.state"] },
        { text: w["methods.actions"], col: "actions" },
      ],
      w["table.scroll"],
    );
    for (const k of list) {
      t.body.append(...row(k, now, detailed ? (invites.get(k.id) ?? []) : undefined));
    }
    parts.push(t.root);
    content.replaceChildren(...parts);
    const tableEl = t.root.querySelector("table");
    if (detailed && tableEl !== null) {
      enhanceRowDetail(tableEl, ctx.life);
    }
  };

  /** The live invites `id` or a key it minted issued. */
  const invitesOf = (id: number): readonly TokenView[] =>
    admin?.invites().filter((i) => i.issuer_lineage?.includes(id) === true) ?? [];

  /** A link to the people added through the key `id`, shown in place. Every
   *  row's link has the same words, so `key`, unseen, tells their targets
   *  apart. */
  const reachedLink = (id: number, key: string): HTMLAnchorElement => {
    const a = h("a", {}, w["keys.reached"]);
    a.append(h("span", { class: "cp-visually-hidden" }, w["keys.reachedKey"](key)));
    a.href = admin?.reached(id) ?? "";
    a.addEventListener(
      "click",
      (e) => {
        if (admin !== undefined && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          admin.follow(id);
        }
      },
      ctx.life,
    );
    return a;
  };

  /** Create API key…, or the host's line where keys are made elsewhere. */
  const createControl = (): Node[] => {
    if (!mayMake) {
      return [];
    }
    if (ctx.keysElsewhere !== undefined) {
      const p = h("p", { class: "cp-help" });
      const a = h("a", {}, ctx.keysElsewhere.words);
      a.href = ctx.keysElsewhere.href;
      p.append(a);
      return [p];
    }
    const b = plainButton(w["keys.create"], "plus");
    b.dataset["cpAction"] = "key-create";
    b.toggleAttribute("data-cp-asks", true);
    b.addEventListener(
      "click",
      () => {
        createKey(b);
      },
      ctx.life,
    );
    const bar = h("div", { class: "cp-cluster" });
    bar.append(b);
    return [bar];
  };

  /** `k`'s row, and with `invites` its detail row when it has any. */
  const row = (
    k: KeyView,
    now: number,
    invites: readonly TokenView[] | undefined,
  ): HTMLTableRowElement[] => {
    const name = labelOf(k);
    const nameNode = h("span", {}, name);
    const ends = readInstant(k.expires_at);
    const expired = k.expires_at !== undefined && ends !== undefined && ends <= now;
    const lines: (string | Node)[] = [];
    const parent =
      k.parent_key_id === undefined ? undefined : list.find((p) => p.id === k.parent_key_id);
    if (k.parent_key_id !== undefined) {
      const minted = w["keys.mintedBy"](
        parent === undefined ? w["keys.revokedParent"](k.parent_key_id) : labelOf(parent),
      );
      lines.push(parent === undefined || admin === undefined ? minted : parentLink(parent, minted));
    } else if (admin !== undefined) {
      lines.push(w["keys.bySession"]);
    }
    if (admin !== undefined) {
      lines.push(reachedLink(k.id, name));
    }
    const actions: Action[] = [];
    if (own) {
      actions.push({
        text: w["keys.rename"],
        key: `key-rename-${String(k.id)}`,
        asks: true,
        label: w["keys.renameLabel"](name),
        run: (opener) => {
          rename(k, nameNode, opener);
        },
      });
    }
    if (mayMake && has("key-rights") && !expired && rights.length > 0) {
      actions.push({
        text: w["keys.rights"],
        key: `key-rights-${String(k.id)}`,
        asks: true,
        label: w["keys.rightsLabel"](name),
        run: (opener) => {
          permissions(k, opener);
        },
      });
    }
    if (own && has("key-pause") && !expired && (mayMake || !k.paused)) {
      const does = k.paused ? "resume" : "pause";
      actions.push({
        text: w[`keys.${does}`],
        key: `key-pause-${String(k.id)}`,
        label: w[`keys.${does}Label`](name),
        run: (opener) => {
          void pause(k, opener);
        },
      });
    }
    if (mayMake && has("key-rotate") && !expired) {
      actions.push({
        text: w["keys.rotate"],
        key: `key-rotate-${String(k.id)}`,
        asks: true,
        label: w["keys.rotateLabel"](name),
        run: (opener) => {
          void rotate(k, opener);
        },
      });
    }
    actions.push({
      text: w["keys.revoke"],
      key: `key-revoke-${String(k.id)}`,
      asks: true,
      label: w["keys.revokeLabel"](name),
      danger: true,
      run: (opener) => {
        void revoke(k, opener);
      },
    });
    const controls = rowActions(ctx, name, actions);

    let state: Node;
    if (expired) {
      state = stateMark(
        "neutral",
        "clock",
        w["keys.expired"](instantDate(k.expires_at).toLocaleDateString(undefined, DAY)),
      );
    } else if (k.paused || k.paused_above) {
      const by = k.paused ? undefined : pausedAbove(k);
      state = stateMark(
        "neutral",
        "pause",
        by === undefined ? w["keys.paused"] : w["keys.pausedWith"](labelOf(by)),
      );
    } else if (k.previous_until !== undefined) {
      const until = clockAt(k.previous_until);
      state = cellStack(
        stateMark("warning", "timer", w["keys.retiring"](until)),
        w["keys.retiringLine"](until),
      );
    } else {
      state = stateMark("success", "circle-check", w["keys.active"]);
    }

    // Word joiners keep the key's two ends on one line.
    const key = cell(h("span", { class: "cp-mono" }, `${k.prefix}\u2060…\u2060${k.suffix}`));
    key.dataset["priority"] = "mid";
    const head = rowHead(lines.length === 0 ? nameNode : cellStack(nameNode, ...lines));
    head.id = rowIdOf(k.id);
    head.tabIndex = -1;
    const cells: HTMLTableCellElement[] = [];
    let detail: HTMLTableRowElement | undefined;
    if (invites !== undefined) {
      const expand = cell();
      expand.dataset["col"] = "expand";
      if (invites.length > 0) {
        detail = h("tr");
        detail.id = `${head.id}-invites`;
        detail.dataset["part"] = "detail";
        detail.hidden = true;
        const td = h("td");
        td.append(inviteList(invites));
        detail.append(td);
        const open = h("button", { class: "cp-button" });
        open.type = "button";
        open.dataset["variant"] = "quiet";
        open.dataset["size"] = "sm";
        open.setAttribute("aria-expanded", "false");
        toggleId(open, "aria-controls", detail.id, true);
        open.setAttribute("aria-label", w["keys.invitesOf"](name, invites.length));
        open.append(glyph("chevron-right"));
        expand.append(open);
      }
      cells.push(expand);
    }
    cells.push(head);
    if (admin !== undefined) {
      const owner = cell(k.username ?? "");
      owner.dataset["priority"] = "mid";
      cells.push(owner);
    }
    cells.push(key);
    const may = cell(rightChips(k.rights, rights, w));
    may.dataset["priority"] = "low";
    cells.push(may);
    const expires = cell(k.expires_at === undefined ? w["keys.never"] : time(k.expires_at, DAY));
    expires.dataset["priority"] = "low";
    const used = cell(k.last_used_at === undefined ? w["keys.notUsed"] : time(k.last_used_at, DAY));
    used.dataset["priority"] = "low";
    cells.push(expires, used, cell(state), controls);
    const across = detail?.cells[0];
    if (across !== undefined) {
      across.colSpan = cells.length;
    }
    const tr = h("tr");
    tr.append(...cells);
    return detail === undefined ? [tr] : [tr, detail];
  };

  const rowIdOf = (id: number): string => `${heading.id}-key-${String(id)}`;

  /** "Made with ci", taking focus to ci's row. */
  const parentLink = (parent: KeyView, text: string): HTMLAnchorElement => {
    const a = h("a", {}, text);
    a.href = `#${rowIdOf(parent.id)}`;
    a.addEventListener(
      "click",
      (e) => {
        const target = document.getElementById(rowIdOf(parent.id));
        if (target !== null) {
          e.preventDefault();
          target.focus();
        }
      },
      ctx.life,
    );
    return a;
  };

  /** The live invites under a key, never their secrets. */
  const inviteList = (invites: readonly TokenView[]): HTMLElement => {
    const label = rightLabel(rights);
    const ul = h("ul", { class: "cp-stack" });
    // WebKit reads a list drawn with no markers as a group unless its role
    // says list: https://scottohara.me/blog/2019/01/12/lists-and-safari.html
    ul.setAttribute("role", "list");
    ul.dataset["gap"] = "tight";
    for (const i of invites) {
      ul.append(
        h(
          "li",
          {},
          w["keys.inviteLine"]({
            purpose: i.purpose,
            username: i.username,
            rights: (i.rights ?? []).map(label).join(", "),
            made: clockAt(i.created_at),
            until: clockAt(i.expires_at),
          }),
        ),
      );
    }
    return ul;
  };

  function createKey(opener: HTMLElement): void {
    notices.clear();
    const d = formDialog({
      words: w,
      title: w["keys.createTitle"],
      submit: w["keys.createSubmit"],
      busy: w["keys.createBusy"],
      done: false,
      opener,
      ...ctx.life,
    });
    const label = field({
      label: w["keys.label"],
      name: "label",
      autocomplete: "off",
      info: about(w, w["keys.label"], w["keys.labelHelp"]),
      required: { label: w["form.requiredLabel"], help: w["form.requiredHelp"] },
    });
    const gone = new AbortController();
    void d.closed.then(() => {
      gone.abort();
    });
    const may = rightsField(
      ctx.viewer,
      rights,
      holds(ctx.viewer, "view") ? ["view"] : [],
      "key",
      w,
      { signal: gone.signal },
    );
    const [lifetimeField, lifetime] = selectField(
      w["keys.expiresIn"],
      "expires_in_days",
      LIFETIMES.map((n) => [String(n), n === 0 ? w["keys.never"] : w["keys.days"](n)] as const),
      String(LIFETIME),
    );
    d.stack.append(label.root, ...(may === undefined ? [] : [may.root]), lifetimeField);
    label.input.addEventListener("input", () => {
      clearError(label.input);
    });
    label.input.focus();

    d.form.addEventListener("submit", () => {
      if (d.held()) {
        return;
      }
      // Sent as typed; rename.ts's submit says why.
      const text = label.input.value;
      if (text === "") {
        showError(label.input, w["invalid_body.label_empty"]);
        label.input.focus();
        return;
      }
      const chosen = may?.value() ?? [];
      if (may !== undefined && chosen.length === 0) {
        may.refuse(w["invalid_body.no_rights"]);
        return;
      }
      d.notices.clear();
      const days = Number(lifetime.value);
      const request = {
        label: text,
        rights: chosen,
        ...(days > 0 ? { expires_in_days: days } : {}),
      };
      void d
        .run(
          () =>
            ctx.write(
              "auth.api_key_create",
              w["keys.recent"],
              () => client.createKey(request),
              "key-create",
            ),
          (a) => a.kind === "done" && a.result.ok,
        )
        .then(async (got) => {
          if (got === undefined) {
            return;
          }
          const made = await kept(d, got.answer, (r) => {
            const code = authCode(r);
            const reason = authReason(r);
            if (code === "auth_key_label_taken" || reason?.startsWith("label_") === true) {
              showError(
                label.input,
                code === "auth_key_label_taken" ? w.auth_key_label_taken(text) : generic(r, w).text,
              );
              label.input.focus();
              label.input.select();
              return true;
            }
            return stays(d, may, r);
          });
          if (made !== undefined) {
            await showSecret(
              {
                title: w["keys.createdTitle"](made.data.details.label),
                label: w["keys.secret"],
                secret: made.data.key,
                ...noted("create", made.data.details),
              },
              w,
            );
            notices.show("success", w["keys.created"](made.data.details.label));
            await refresh(`key-rename-${String(made.data.details.id)}`);
          }
        });
    });
  }

  /** Shows in `d` a refusal it can stay open for: one of the boxes `may`,
   *  or a wait, after which its own button is the retry. */
  function stays(d: FormDialog, may: RightsField | undefined, r: AuthErr): boolean {
    const code = authCode(r);
    const reason = authReason(r);
    if (
      may !== undefined &&
      (code === "auth_unknown_right" || reason === "no_rights" || reason === "right_not_held")
    ) {
      may.refuse(generic(r, w).text);
      return true;
    }
    if (code === "accounts_unavailable") {
      d.notices.show("danger", genericSignedIn(r, w).text);
      return true;
    }
    return d.waits(r);
  }

  /**
   * What a dialog's write answered: its data, or undefined for a refusal. One
   * that `stay` shows keeps the dialog open; any other closes it and shows in
   * the section's notices.
   */
  async function kept<T>(
    d: FormDialog,
    answer: StepUpAnswer<T>,
    stay: (r: AuthErr) => boolean,
  ): Promise<{ readonly data: T } | undefined> {
    if (answer.kind === "cancelled") {
      return undefined;
    }
    if (answer.kind === "done" && !answer.result.ok && stay(answer.result)) {
      return undefined;
    }
    await d.close();
    if (answer.kind === "done" && answer.result.ok) {
      return { data: answer.result.data };
    }
    settle(answer, () => undefined);
    return undefined;
  }

  function permissions(k: KeyView, opener: HTMLElement): void {
    notices.clear();
    const name = labelOf(k);
    const maker = list.find((p) => p.id === k.parent_key_id);
    const named = (some: readonly RightView[]): string[] => some.map((r) => r.name);
    const gone = new AbortController();
    const may = rightsField(ctx.viewer, rights, named(k.rights.filter((r) => r.counts)), "key", w, {
      signal: gone.signal,
      idle: named(k.rights.filter((r) => !r.counts)),
      ...(maker !== undefined && { within: named(maker.rights) }),
    });
    if (may === undefined) {
      return;
    }
    const d = formDialog({
      words: w,
      title: w["keys.rightsTitle"](name),
      sentence: w["keys.rightsSentence"](mintedBy(k)),
      submit: w["keys.rightsSubmit"],
      busy: w["keys.rightsBusy"],
      done: false,
      opener,
      ...ctx.life,
    });
    void d.closed.then(() => {
      gone.abort();
    });
    d.stack.append(may.root);
    d.form.addEventListener("submit", () => {
      if (d.held()) {
        return;
      }
      const chosen = may.value();
      if (chosen.length === 0) {
        may.refuse(w["invalid_body.no_rights"]);
        return;
      }
      d.notices.clear();
      const action = `key-rights-${String(k.id)}`;
      void d
        .run(
          () =>
            ctx.write(
              "auth.api_key_rights",
              w["keys.rightsRecent"],
              () => client.setKeyRights(k.id, { rights: chosen }),
              action,
            ),
          (a) => a.kind === "done" && a.result.ok,
        )
        .then(async (got) => {
          const done =
            got === undefined ? undefined : await kept(d, got.answer, (r) => stays(d, may, r));
          if (done !== undefined) {
            notices.show("success", w["keys.rightsSaved"](name));
            await refresh(action);
          }
        });
    });
  }

  /** Switches `k` off, or on again. */
  async function pause(k: KeyView, opener: HTMLElement): Promise<void> {
    notices.clear();
    const action = `key-pause-${String(k.id)}`;
    const a = await (k.paused
      ? ctx.write(
          "auth.api_key_resume",
          w["keys.resumeRecent"],
          () => client.resumeKey(k.id),
          action,
        )
      : ctx.write("auth.api_key_pause", w["security.recent"], () => client.pauseKey(k.id), action));
    if (a.kind === "done" && a.result.ok) {
      const by = pausedAbove(k);
      notices.show(
        "success",
        k.paused
          ? w["keys.resumeDone"](labelOf(k), by === undefined ? undefined : labelOf(by))
          : w["keys.pauseDone"](labelOf(k), mintedBy(k)),
      );
      await refresh(action);
      return;
    }
    settle(a, () => pause(k, opener));
    if (opener.isConnected) {
      opener.focus();
    }
  }

  function rename(k: KeyView, node: HTMLElement, opener: HTMLElement): void {
    notices.clear();
    part.edit({
      name: node,
      value: k.label,
      label: w["keys.renameLabel"](labelOf(k)),
      button: opener,
      words: w,
      save: async (name, edit) => {
        const a = await ctx.write(
          "auth.api_key_rename",
          w["security.recent"],
          () => client.renameKey(k.id, { name }),
          `key-rename-${String(k.id)}`,
        );
        if (a.kind === "done" && !a.result.ok && authCode(a.result) === "auth_key_label_taken") {
          return w.auth_key_label_taken(name);
        }
        return named(a, w, edit, notices, () => {
          settle(a, edit.retry);
        });
      },
      ended: (saved) => {
        if (saved) {
          void refresh(`key-rename-${String(k.id)}`);
        }
      },
    });
  }

  async function rotate(k: KeyView, opener: HTMLElement): Promise<void> {
    notices.clear();
    const name = labelOf(k);
    const sentence = [
      w["keys.rotateSentence"](overlap ?? w["keys.overlap"]),
      ...(k.previous_until !== undefined || unsure.has(k.id) ? [w["keys.rotateAgain"]] : []),
      w["keys.rotateLeaked"],
    ].join(" ");
    const yes = await question(sentence, {
      title: w["keys.rotateQuestion"](name),
      answer: w["keys.rotateAnswer"],
      cancel: w["security.cancel"],
    });
    if (!yes) {
      opener.focus();
      return;
    }
    await send(k, opener);
  }

  async function send(k: KeyView, opener: HTMLElement): Promise<void> {
    const name = labelOf(k);
    const a = await ctx.write(
      "auth.api_key_rotate",
      w["keys.rotateRecent"],
      () => client.rotateKey(k.id),
      `key-rotate-${String(k.id)}`,
    );
    if (a.kind === "done" && a.result.ok) {
      const made = a.result.data;
      const until = made.details.previous_until;
      const ends = readInstant(until);
      if (ends !== undefined) {
        overlap = duration(Math.max(1, Math.round((ends - Date.now()) / MINUTE)) * 60, w);
      }
      await showSecret(
        {
          title: w["keys.rotatedTitle"](name),
          ...(until === undefined ? {} : { line: w["keys.rotatedLine"](clockAt(until)) }),
          label: w["keys.secret"],
          secret: made.key,
          ...noted("rotate", made.details),
        },
        w,
      );
      await refresh(`key-rotate-${String(k.id)}`);
      return;
    }
    if (lost(a)) {
      unsure.add(k.id);
    }
    settle(a, () => send(k, opener));
    if (opener.isConnected) {
      opener.focus();
    }
  }

  async function revoke(k: KeyView, opener: HTMLElement): Promise<void> {
    notices.clear();
    const name = labelOf(k);
    const minted = mintedBy(k);
    const yes = await question(
      admin === undefined
        ? w["keys.revokeSentence"]
        : w["keys.revokeAnySentence"](
            minted,
            invitesOf(k.id).length,
            has("admin-temporary-password"),
          ),
      {
        title: w["keys.revokeQuestion"](name, minted),
        answer: w["keys.revokeAnswer"],
        cancel: w["security.cancel"],
        danger: true,
        ...(admin === undefined
          ? {}
          : { link: { text: w["keys.reachedBy"](name), href: admin.reached(k.id) } }),
      },
    );
    if (!yes) {
      opener.focus();
      return;
    }
    const run = async (): Promise<void> => {
      const a = await ctx.write(
        admin === undefined ? "auth.api_key_revoke" : "auth.admin_key_revoke",
        w["keys.revokeRecent"],
        () => calls.revoke(k.id),
        `key-revoke-${String(k.id)}`,
      );
      if (a.kind === "done" && a.result.ok) {
        notices.show("success", w["keys.revoked"](name));
        await admin?.revoked();
        await refresh();
        heading.focus();
        return;
      }
      settle(a, run);
      if (opener.isConnected) {
        opener.focus();
      }
    };
    await run();
  }

  /** The nearest key above `k` that is switched off by itself. */
  const pausedAbove = (k: KeyView): KeyView | undefined =>
    k.lineage_ids
      .slice(0, -1)
      .toReversed()
      .flatMap((id) => list.find((p) => p.id === id && p.paused) ?? [])[0];

  /** How many keys were made with `k`, at any depth. */
  const mintedBy = (k: KeyView): number =>
    list.filter((c) => c.id !== k.id && c.lineage_ids.includes(k.id)).length;

  const allow = (now: boolean): void => {
    if (mayMake !== now) {
      mayMake = now;
      part.redraw();
    }
  };

  void refresh();
  return { refresh, allow };
}
