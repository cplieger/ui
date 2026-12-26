/**
 * keys.ts — the one API keys table: Account and security's own keys, with
 * Create key…, the scope picker, Rename… in place and Rotate…; and the
 * admin's every-account table, with each key's owner, origin, the people
 * it reached and its live invites. Both revoke.
 * @module
 */

import { enhanceRowDetail } from "../../data/table/table.js";
import { clearError, showError } from "../../forms/form/form.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h } from "../../core/tree/tree.js";
import { rowActions, rowHead, type Action } from "./actions.js";
import { codeOf, lost, reasonOf, retryAfter } from "./answer.js";
import type { KeyCreated, KeyView, Refusal, Result, SecurityClient, TokenView } from "./client.js";
import { formDialog, type FormDialog } from "./dialogs.js";
import {
  cell,
  cellStack,
  clockAt,
  clockIf,
  field,
  plainButton,
  stateMark,
  table,
  time,
  accountId,
} from "./dom.js";
import { instantDate, readInstant } from "./instant.js";
import { leftAlone, screenPart } from "./part.js";
import { nameRefused } from "./rename.js";
import { duration, holdFor, isHeld, question, retryButton, slot } from "./screen.js";
import type { Ctx } from "./security.js";
import { showSecret } from "./shown.js";
import type { StepUpAnswer } from "./step-up.js";

/** One scope a key may carry, as the host's app defines it. */
export interface KeyScope {
  /** The scope's name in access's `Rules.Scopes`. */
  readonly value: string;
  readonly label: string;
  /** What a key with it can do, under its label. */
  readonly line?: string;
}

/**
 * The scope picker of Create key…: an ordered level, one of `levels` or
 * none, then any of `permissions`. With either group, a key needs a level
 * or a permission.
 */
export interface KeyScopes {
  readonly levels?: readonly KeyScope[];
  readonly permissions?: readonly KeyScope[];
  /** Every key holds one of `levels`: no "No level" choice, and a key
   *  with permissions only is refused before sending. */
  readonly required?: boolean;
  /** The level checked when Create key… opens, one of `levels`' values.
   *  Default: none. */
  readonly initial?: string;
}

/**
 * The app's line under a new secret, such as where to put it, for a key
 * just created or rotated. A string is a muted line; a node goes as it is.
 * A note that throws is left out and the secret still shows.
 */
export type KeyNote = (made: "create" | "rotate", key: KeyView) => string | Node | undefined;

/** Throws a `RangeError` for scopes no picker can offer: `required` with
 *  no levels, or an `initial` that is not one of them. */
export function checkScopes(scopes: KeyScopes | undefined): void {
  const levels = scopes?.levels ?? [];
  if (scopes?.required === true && levels.length === 0) {
    throw new RangeError("scopes.required needs levels");
  }
  const initial = scopes?.initial;
  if (initial !== undefined && !levels.some((s) => s.value === initial)) {
    throw new RangeError(`scopes.initial "${initial}" is not one of the levels`);
  }
}

/** What a keys table reads from the screen it is part of. */
export type KeysCtx = Pick<
  Ctx<SecurityClient>,
  "w" | "has" | "signal" | "life" | "scopes" | "keysElsewhere" | "keyNote" | "write" | "settle"
>;

/** The calls a keys table makes. */
export interface KeyCalls {
  /** Answers undefined when a newer read of the same keys took over,
   *  which the table takes as no change; never rejects. */
  list(): Promise<Result<readonly KeyView[]> | undefined>;
  revoke(id: number): Promise<Result<void>>;
  /** The person's own keys: Create key…, Rename… and Rotate…. */
  readonly own?: {
    readonly create: SecurityClient["createKey"];
    readonly rename: SecurityClient["renameKey"];
    readonly rotate: SecurityClient["rotateKey"];
  };
  /** The admin's every-account table. */
  readonly admin?: KeysAdmin;
}

/** What the every-account table shows beside each key. */
interface KeysAdmin {
  /** The address of the people a key reached. */
  reached(id: number): string;
  /** Shows `reached(id)` in place. */
  follow(id: number): void;
  /** The live invites. */
  invites(): readonly TokenView[];
  /** Runs after a revoke, before the table is read again. */
  revoked(): Promise<void>;
}

export interface KeysSection {
  /** Reads the keys again and redraws them. */
  refresh(focus?: string): Promise<void>;
}

const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
const LIFETIMES = [30, 90, 365, 0] as const;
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
  const { w, has } = ctx;
  const { own, admin } = calls;
  const notices = slot(h("div"), heading);
  notices.root.dataset["part"] = "notice";
  const content = h("div", { class: "cp-stack" });
  content.dataset["part"] = "keys";
  body.replaceChildren(notices.root, content);
  const levels = ctx.scopes?.levels ?? [];
  const permissions = ctx.scopes?.permissions ?? [];
  const picked = levels.length > 0 || permissions.length > 0;
  const scopeLabel = new Map([...levels, ...permissions].map((s) => [s.value, s.label]));
  const levelValues = new Set(levels.map((s) => s.value));
  const levelRequired = ctx.scopes?.required === true;
  const initial = ctx.scopes?.initial;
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
      ctx.settle({ kind: "done", result: r }, notices, (x) => unavailable(x, again));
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
  ctx.signal?.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
    },
    { once: true },
  );

  /** Offers Retry on `auth_unavailable`, the one answer worth repeating. */
  const unavailable = (r: Refusal, again: () => unknown): null | undefined => {
    if (codeOf(r) !== "auth_unavailable") {
      return undefined;
    }
    notices.show("danger", w["generic.unavailable"], retryButton(w["generic.retry"], again));
    return null;
  };

  /** The key routes' own answers, then Retry, else the shared words. */
  const refused = (r: Refusal, again: () => unknown): null | undefined => {
    switch (codeOf(r)) {
      case "auth_not_found":
        notices.show("neutral", w["keys.gone"]);
        void refresh();
        return null;
      case "auth_invalid_credentials":
      case "auth_key_invalid":
        notices.show("danger", w["keys.signInAgain"]);
        return null;
      case "auth_body_too_large":
        notices.show("danger", w.auth_body_too_large);
        return null;
      case "auth_forbidden":
        notices.show(
          "danger",
          reasonOf(r) === "key_expired" ? w["keys.expiredRefused"] : w.auth_forbidden,
        );
        return null;
      case "person_required":
        notices.show("danger", w.person_required);
        return null;
      default:
        return unavailable(r, again);
    }
  };

  const settle = (a: StepUpAnswer<unknown>, again: () => unknown): void => {
    ctx.settle(a, notices, (r) => refused(r, again));
    if (lost(a)) {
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
    const scoped = picked || list.some((k) => k.scopes.length > 0);
    const invites = new Map(list.map((k) => [k.id, invitesOf(k.id)]));
    const detailed = [...invites.values()].some((i) => i.length > 0);
    const t = table(
      heading,
      [
        ...(detailed ? [{ text: w["keys.invites"], col: "expand" as const }] : []),
        { text: w["keys.label"] },
        ...(admin === undefined ? [] : [{ text: w["keys.owner"], priority: "mid" as const }]),
        { text: w["keys.key"], priority: "mid" },
        ...(scoped ? [{ text: w["keys.scopes"], priority: "low" as const }] : []),
        { text: w["keys.expires"], priority: "low" },
        { text: w["keys.lastUsed"], priority: "low" },
        { text: w["keys.state"] },
        { text: w["methods.actions"], col: "actions" },
      ],
      w["table.scroll"],
    );
    for (const k of list) {
      t.body.append(...row(k, now, scoped, detailed ? (invites.get(k.id) ?? []) : undefined));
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

  /** A link to the people the key `id` reached, shown in place. Every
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

  /** Create key…, or the host's line where keys are made elsewhere. */
  const createControl = (): Node[] => {
    if (own === undefined) {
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
        createKey(b, own.create);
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
    scoped: boolean,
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
    if (own !== undefined) {
      actions.push({
        text: w["keys.rename"],
        key: `key-rename-${String(k.id)}`,
        asks: true,
        label: w["keys.renameLabel"](name),
        run: (opener) => {
          rename(k, nameNode, opener, own.rename);
        },
      });
    }
    if (own !== undefined && has("key-rotate") && !expired) {
      actions.push({
        text: w["keys.rotate"],
        key: `key-rotate-${String(k.id)}`,
        asks: true,
        label: w["keys.rotateLabel"](name),
        run: (opener) => {
          void rotate(k, opener, own.rotate);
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
    } else if (typeof k.previous_until === "string") {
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
    if (scoped) {
      const chips = h("div", { class: "cp-cluster" });
      for (const s of k.scopes) {
        chips.append(h("span", { class: "cp-chip" }, scopeLabel.get(s) ?? s));
      }
      const scopes = cell(k.scopes.length === 0 ? w["keys.noScope"] : chips);
      scopes.dataset["priority"] = "low";
      cells.push(scopes);
    }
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

  /** "Minted by ci", taking focus to ci's row. */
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
            role: i.role,
            made: clockAt(i.created_at),
            until: clockAt(i.expires_at),
          }),
        ),
      );
    }
    return ul;
  };

  function createKey(opener: HTMLElement, create: SecurityClient["createKey"]): void {
    notices.clear();
    const d = formDialog({
      title: w["keys.createTitle"],
      submit: w["keys.createSubmit"],
      busy: w["keys.createBusy"],
      done: false,
      cancel: w["security.cancel"],
      opener,
      ...ctx.life,
    });
    const label = field({
      label: w["keys.label"],
      name: "label",
      autocomplete: "off",
      help: w["keys.labelHelp"],
      required: { label: w["form.requiredLabel"], help: w["form.requiredHelp"] },
    });
    const picker = scopePicker();
    const lifetime = lifetimeField();
    d.stack.append(label.root, ...(picker === undefined ? [] : [picker.root]), lifetime.root);
    label.input.addEventListener("input", () => {
      clearError(label.input);
    });
    label.input.focus();

    d.form.addEventListener("submit", () => {
      if (d.busy() || isHeld(d.submit)) {
        return;
      }
      // Sent as typed; rename.ts's submit says why.
      const text = label.input.value;
      if (text === "") {
        showError(label.input, w["keys.labelEmpty"]);
        label.input.focus();
        return;
      }
      const scopes = picker?.value() ?? [];
      if (picker !== undefined && scopes.length === 0) {
        picker.refuse(w[levelRequired ? "keys.levelNeeded" : "keys.scopeNeeded"]);
        return;
      }
      if (levelRequired && !scopes.some((s) => levelValues.has(s))) {
        picker?.refuse(w["keys.levelNeeded"]);
        return;
      }
      d.notices.clear();
      const days = Number(lifetime.select.value);
      const request = { label: text, scopes, ...(days > 0 ? { expires_in_days: days } : {}) };
      void d
        .run(
          () =>
            ctx.write("auth.api_key_create", w["keys.recent"], () => create(request), "key-create"),
          (a) => a.kind === "done" && a.result.ok,
        )
        .then(async (got) => {
          if (got === undefined) {
            return;
          }
          const made = await kept(d, got.answer, (r) => {
            switch (codeOf(r)) {
              case "auth_key_label_taken":
                showError(label.input, w.auth_key_label_taken(text));
                label.input.focus();
                label.input.select();
                return true;
              case "auth_unknown_scope": {
                const [only] = scopes;
                picker?.refuse(
                  w.auth_unknown_scope(
                    scopes.length === 1 && only !== undefined
                      ? (scopeLabel.get(only) ?? only)
                      : undefined,
                  ),
                );
                return picker !== undefined;
              }
              case "auth_bad_request": {
                const said =
                  reasonOf(r) === "label_empty" ? w["keys.labelEmpty"] : nameRefused(r, w);
                if (said === undefined) {
                  return false;
                }
                showError(label.input, said);
                label.input.focus();
                return true;
              }
              case "auth_unavailable":
                // Pressing Create key again is the retry.
                d.notices.show("danger", w["generic.unavailable"]);
                return true;
              default:
                return waited(d, r);
            }
          });
          if (made !== undefined) {
            await showSecret(
              {
                title: w["keys.createdTitle"](made.details.label),
                label: w["keys.secret"],
                secret: made.key,
                ...noted("create", made.details),
              },
              w,
            );
            notices.show("success", w["keys.created"](made.details.label));
            await refresh(`key-rename-${String(made.details.id)}`);
          }
        });
    });
  }

  /**
   * What a dialog's write answered: the new key, or undefined. A refusal
   * `stay` shows on a field keeps the dialog open; any other closes it and
   * shows in the section's notices.
   */
  async function kept(
    d: FormDialog,
    answer: StepUpAnswer<KeyCreated>,
    stay: (r: Refusal) => boolean,
  ): Promise<KeyCreated | undefined> {
    if (answer.kind === "cancelled") {
      return undefined;
    }
    if (answer.kind === "done" && !answer.result.ok && stay(answer.result)) {
      return undefined;
    }
    await d.close();
    if (answer.kind === "done" && answer.result.ok) {
      return answer.result.data;
    }
    settle(answer, () => undefined);
    return undefined;
  }

  /** Holds `d`'s primary for a rate limit's wait; false with no wait. */
  function waited(d: FormDialog, r: Refusal): boolean {
    const seconds = retryAfter(r);
    if (codeOf(r) !== "auth_rate_limited" || seconds === undefined || seconds <= 0) {
      return false;
    }
    holdFor(
      seconds,
      d.notices,
      [d.submit],
      { text: w.auth_rate_limited, again: w["stepUp.again"] },
      ctx.signal,
    );
    return true;
  }

  /** The level's radios and the permissions' boxes, in one `.cp-field`
   *  whose error names a missing or unknown scope. */
  function scopePicker():
    | {
        readonly root: HTMLElement;
        value(): string[];
        refuse(text: string): void;
      }
    | undefined {
    if (!picked) {
      return undefined;
    }
    const root = h("div", { class: "cp-field" });
    const inputs: HTMLInputElement[] = [];
    const group = (
      legend: string,
      type: "radio" | "checkbox",
      scopes: readonly (KeyScope | undefined)[],
    ): HTMLFieldSetElement => {
      const set = h("fieldset", { class: "cp-choices" });
      set.append(h("legend", { class: "cp-label" }, legend));
      const name = accountId("scope");
      for (const s of scopes) {
        const choice = h("label", { class: "cp-list-row" });
        const input = h("input", { class: type === "radio" ? "cp-radio" : "cp-checkbox" });
        input.type = type;
        input.name = name;
        input.value = s?.value ?? "";
        input.checked = type === "radio" && s !== undefined && s.value === initial;
        const words = h("span", { class: "cp-cell-stack" });
        words.append(h("span", {}, s?.label ?? w["keys.noLevel"]));
        if (s?.line !== undefined) {
          words.append(h("small", {}, s.line));
        }
        choice.append(input, words);
        set.append(choice);
        inputs.push(input);
      }
      return set;
    };
    if (levels.length > 0) {
      root.append(group(w["keys.level"], "radio", levelRequired ? levels : [undefined, ...levels]));
    }
    if (permissions.length > 0) {
      root.append(group(w["keys.permissions"], "checkbox", permissions));
    }
    const [first] = inputs;
    root.addEventListener("change", () => {
      if (first !== undefined) {
        clearError(first);
      }
    });
    return {
      root,
      value: () => inputs.filter((i) => i.checked && i.value !== "").map((i) => i.value),
      refuse: (text) => {
        if (first !== undefined) {
          showError(first, text);
          first.focus();
        }
      },
    };
  }

  function lifetimeField(): { readonly root: HTMLElement; readonly select: HTMLSelectElement } {
    const root = h("div", { class: "cp-field" });
    const select = h("select", { class: "cp-input" });
    select.id = accountId("expires");
    select.name = "expires_in_days";
    for (const days of LIFETIMES) {
      const o = h("option", {}, days === 0 ? w["keys.never"] : w["keys.days"](days));
      o.value = String(days);
      o.selected = days === LIFETIME;
      select.append(o);
    }
    const label = h("label", { class: "cp-label" }, w["keys.expiresIn"]);
    label.htmlFor = select.id;
    const box = h("div", { class: "cp-select" });
    box.append(select);
    root.append(label, box);
    return { root, select };
  }

  function rename(
    k: KeyView,
    node: HTMLElement,
    opener: HTMLElement,
    renameKey: SecurityClient["renameKey"],
  ): void {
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
          () => renameKey(k.id, { name }),
          `key-rename-${String(k.id)}`,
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
        if (codeOf(a.result) === "auth_key_label_taken") {
          return w.auth_key_label_taken(name);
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
          void refresh(`key-rename-${String(k.id)}`);
        }
      },
    });
  }

  async function rotate(
    k: KeyView,
    opener: HTMLElement,
    rotateKey: SecurityClient["rotateKey"],
  ): Promise<void> {
    notices.clear();
    const name = labelOf(k);
    const sentence = [
      w["keys.rotateSentence"](overlap ?? w["keys.overlap"]),
      ...(typeof k.previous_until === "string" || unsure.has(k.id) ? [w["keys.rotateAgain"]] : []),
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
    await send(k, rotateKey, opener);
  }

  async function send(
    k: KeyView,
    rotateKey: SecurityClient["rotateKey"],
    opener: HTMLElement,
  ): Promise<void> {
    const name = labelOf(k);
    const a = await ctx.write(
      "auth.api_key_rotate",
      w["keys.rotateRecent"],
      () => rotateKey(k.id),
      `key-rotate-${String(k.id)}`,
    );
    if (a.kind === "done" && a.result.ok) {
      const made = a.result.data;
      const until = made.details.previous_until;
      const ends = readInstant(until);
      const clock = until === undefined ? undefined : clockIf(until);
      if (ends !== undefined) {
        overlap = duration(Math.max(1, Math.round((ends - Date.now()) / MINUTE)) * 60, w);
      }
      await showSecret(
        {
          title: w["keys.rotatedTitle"](name),
          ...(clock === undefined ? {} : { line: w["keys.rotatedLine"](clock) }),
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
    settle(a, () => send(k, rotateKey, opener));
    if (opener.isConnected) {
      opener.focus();
    }
  }

  async function revoke(k: KeyView, opener: HTMLElement): Promise<void> {
    notices.clear();
    const name = labelOf(k);
    const minted = list.filter((c) => descends(c, k.id)).length;
    const yes = await question(
      admin === undefined
        ? w["keys.revokeSentence"]
        : w["keys.revokeAnySentence"](minted, invitesOf(k.id).length),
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

  /** Whether `c` was minted, at any depth, by the key `id` in the list. */
  function descends(c: KeyView, id: number): boolean {
    const seen = new Set<number>();
    let parent = c.parent_key_id;
    while (parent !== undefined && !seen.has(parent)) {
      if (parent === id) {
        return true;
      }
      seen.add(parent);
      parent = list.find((p) => p.id === parent)?.parent_key_id;
    }
    return false;
  }

  void refresh();
  return { refresh };
}
