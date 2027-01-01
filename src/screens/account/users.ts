/**
 * users.ts — the admin's people: what each person may do, owner badge,
 * state, ways in and who added them, with the row actions the
 * viewer may take; Add user… and Invite…; the waiting invites; and every
 * account's API keys, as docs/guide/screens.md "Admin" lists them.
 * @module
 */

import {
  authCode,
  authReason,
  belowKey,
  belowUser,
  treeUsers,
  type AuthErr,
  type AuthResult,
  type KeyView,
  type MakerView,
  type MeResponse,
  type Right,
  type Settled,
  type StateResponse,
  type TokenView,
  type TreeNode,
  type UserView,
} from "@cplieger/access";

import type { Confirm } from "../../buttons/confirm/confirm.js";
import { gate } from "../../content/link/link.js";
import { clearError, showError } from "../../forms/form/form.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { rowActions, rowHead, type Action } from "./actions.js";
import { failedReturn, generic, lost, noRight, rightGone } from "./answer.js";
import { formDialog, type FormDialog } from "./dialogs.js";
import { redrawKeepingFocus } from "./focus.js";
import {
  cell,
  cellStack,
  clockAt,
  addressField,
  heading,
  plainButton,
  selectField,
  stateMark,
  table,
  time,
  accountId,
  type Field,
} from "./dom.js";
import { notice } from "../../feedback/notice/notice.js";
import { drawKeys, type KeysSection } from "./keys.js";
import { leftAlone, screenPart, type Got } from "./part.js";
import { reopen } from "./resume.js";
import { givesAny, rightChips, rightLabel, rightsField, type RightsField } from "./rights.js";
import type { AccountAction } from "./run.js";
import { cycle, latest, question, read, slot, failedRead } from "./screen.js";
import { showSecret } from "./shown.js";
import { may, signedInScreen, type SignedInOptions } from "./signed-in.js";
import type { StepUpAnswer } from "./step-up.js";

export interface UsersOptions extends SignedInOptions {
  /** The app's invite page, which reads the link's `#token=`. Default
   *  "/invite"; a path that reads as no URL or as no page of this page's
   *  origin throws a `RangeError` at mount. */
  readonly invitePath?: string;
  /**
   * Writes the key filter into the address: `key`, or none for every
   * user. `replace` is true when it drops a filter that named no key.
   * Default: `history.pushState`, or `replaceState`, keeping every other
   * parameter; the screen then follows `popstate` itself.
   */
  readonly onQuery?: (params: URLSearchParams, replace: boolean) => void;
  /** The owners lacking the break-glass sign-in, as the app's
   *  `Service.BreakGlass` answered. Absent or empty, nothing is said. */
  readonly breakGlass?: readonly number[];
}

export interface UsersScreen {
  /** Reads the people, the invites and the keys again and redraws them. */
  refresh(): Promise<void>;
  /** Shows the filter a query names, as Back does. */
  show(search: string): void;
}

/** What one whole read of the Users screen draws. */
interface People {
  readonly viewer: MeResponse;
  readonly list: readonly UserView[];
  readonly tokens: readonly TokenView[];
  readonly state: StateResponse;
  readonly rights: readonly Right[];
  /** The key filter as the people were asked for. */
  readonly key: number | undefined;
}
const INVITE_LIFETIMES = [24, 72, 168, 336] as const;
const INVITE_LIFETIME = 168;
const WHEN: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
};

/** The key a query filters the people by, when it names one. */
function keyOf(search: string): number | undefined {
  const raw = new URLSearchParams(search).get("key");
  if (raw === null || !/^[1-9][0-9]*$/.test(raw)) {
    return undefined;
  }
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : undefined;
}

const paramsOf = (key: number | undefined): URLSearchParams =>
  new URLSearchParams(key === undefined ? {} : { key: String(key) });

/** `path` against this page; throws a `RangeError` where `gate` refuses
 *  it or it leads to another origin, so a bad path is found before an
 *  invite is issued. */
function inviteLink(path: string): URL {
  const url = gate(path, { base: new URL(location.href) })?.url;
  if (url?.origin !== location.origin) {
    throw new RangeError(`invitePath "${path}" is not a page of this app`);
  }
  return url;
}

/** This page's address with `key` as its key filter. */
function addressOf(key: number | undefined): string {
  const url = new URL(location.href);
  url.searchParams.delete("key");
  if (key !== undefined) {
    url.searchParams.set("key", String(key));
  }
  return url.pathname + url.search + url.hash;
}

const writeAddress = (params: URLSearchParams, replace: boolean): void => {
  const url = addressOf(keyOf(params.toString()));
  if (replace) {
    history.replaceState(history.state, "", url);
  } else {
    history.pushState(history.state, "", url);
  }
};

/** What a key list shows of each key in the people's rows: its label. */
const signature = (keys: readonly KeyView[]): string =>
  JSON.stringify(keys.map((k) => [k.id, k.label]));

/** A follow of a link the screen shows in place: a plain left press. */
const inPlace = (e: MouseEvent): boolean =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** Fills `region` with the app's people, for an admin. */
export function mountUsers(region: HTMLElement, options: UsersOptions): UsersScreen {
  const invitePath = options.invitePath ?? "/invite";
  inviteLink(invitePath);
  const x = signedInScreen(region, options, {
    screen: "users",
    viewer: () => people.drawn()?.viewer.user.id,
    own: (r) => {
      switch (authCode(r)) {
        case "not_found":
          void refresh();
          return { tone: "neutral", text: w["users.gone"] };
        case "auth_tree_changed":
          void refresh();
          return { tone: "warning", text: w.auth_tree_changed };
        case "auth_last_method":
          return { tone: "danger", text: w["users.lastMethod"] };
        default:
          return undefined;
      }
    },
  });
  const { client, w, has, level, signal, life, back, again } = x;
  const breakGlass = new Set(options.breakGlass);
  const search = options.search ?? location.search;
  const onQuery = options.onQuery ?? writeAddress;

  const root = h("section", { class: "cp-stack" });
  const headline = heading(level, w["users.title"]);
  headline.tabIndex = -1;
  root.setAttribute("aria-labelledby", headline.id);
  const notices = slot(h("div"), headline);
  notices.root.dataset["part"] = "notice";
  const bar = h("div", { class: "cp-cluster" });
  bar.dataset["part"] = "users-bar";
  const content = h("div", { class: "cp-stack" });
  content.dataset["part"] = "users";
  root.append(headline, notices.root, bar, content);
  /** A return's notice the first draw shows: a failure names the state's
   *  provider, and a held action waits for the viewer. */
  let unsaid = back.kind === "error" || typeof again === "object";
  if (back.kind === "stepped_up" && again === undefined) {
    notices.show("success", w["stepUp.returned"]);
  }
  const invitesPart = part(w["invites.title"]);
  invitesPart.root.dataset["part"] = "invites";
  const keysPart = part(w["keys.everyTitle"]);
  keysPart.root.dataset["part"] = "admin-keys";
  region.replaceChildren(root);

  let list: readonly UserView[] = [];
  let keys: readonly KeyView[] = [];
  let tokens: readonly TokenView[] = [];
  let filter = keyOf(search);
  let rights: readonly Right[] = [];
  let state: StateResponse | undefined;
  let keysView: KeysSection | undefined;
  /** The key filter of the people drawn. */
  let shownKey: number | undefined;
  // `keys` takes the newest keys answer, the whole read's or the keys
  // table's own.
  const keyReads = latest(signal);
  /** Whether `keys` is the server's whole list, so a key missing from it
   *  is revoked; false while no keys read has answered. */
  let keysKnown = false;

  function part(title: string): {
    readonly root: HTMLElement;
    readonly heading: HTMLHeadingElement;
    readonly body: HTMLElement;
  } {
    const section = h("section", { class: "cp-stack" });
    const head = heading(level + 1, title);
    head.tabIndex = -1;
    section.setAttribute("aria-labelledby", head.id);
    const body = h("div", { class: "cp-stack" });
    section.append(head, body);
    return { root: section, heading: head, body };
  }

  const write = <T>(
    name: AccountAction,
    work: () => Promise<Settled<T>>,
    action: string,
  ): Promise<StepUpAnswer<T>> => x.write(name, w["users.recent"], work, action);

  /** `settle` for a write to the people or their invites. */
  const wrote = (answer: StepUpAnswer<unknown>): boolean => {
    const did = x.settle(answer, notices);
    const gone = rightGone(answer);
    if (gone !== undefined) {
      people.failed(gone);
    } else if (lost(answer)) {
      void refresh();
    }
    return did;
  };

  const failed = (r: AuthErr, retry: () => void): void => {
    if (noRight(r)) {
      redrawKeepingFocus(root, headline, () => {
        bar.replaceChildren();
        invitesPart.root.remove();
        keysPart.root.remove();
      });
      notices.show("danger", w["users.forbidden"]);
    } else {
      x.unread(r, notices, retry);
    }
  };

  /** Takes a keys answer: a refusal keeps the last list, no longer known
   *  whole. True when what a key's label reads as changed. */
  const takeKeys = (got: AuthResult<readonly KeyView[]>): boolean => {
    const before = keysKnown ? signature(keys) : undefined;
    if (got.ok) {
      keys = got.data;
    }
    keysKnown = got.ok;
    return (keysKnown ? signature(keys) : undefined) !== before;
  };

  /** Reads the viewer, the app's state, the people and, as mounted, the
   *  keys and invites that name them. A failed keys read keeps the last
   *  list, no longer known whole. */
  const readAll = async (): Promise<Got<People>> => {
    const key = filter;
    const none = { ok: true as const, data: [] };
    const [state, me, users, app, invites] = await Promise.all([
      read(() => client.state()),
      read(() => x.me()),
      read(() => client.adminUsers()),
      read(() => client.rights()),
      has("invites") || has("admin-keys") ? read(() => client.adminTokens()) : none,
      has("admin-keys") ? keyReads.run(() => read(() => client.adminKeys()), takeKeys) : undefined,
    ]);
    if (state.ok) {
      x.state = state.data;
    }
    return me.ok && users.ok && state.ok && app.ok && invites.ok
      ? {
          ok: true,
          data: {
            viewer: me.data,
            list: users.data,
            tokens: invites.data,
            state: state.data,
            rights: app.data,
            key,
          },
        }
      : failedRead(me, users, state, app, invites);
  };

  const people = screenPart<People>({
    content,
    scope: root,
    heading: headline,
    busy: region,
    notices,
    signal,
    read: readAll,
    refused: failed,
    draw: (got) => {
      ({ list, tokens, rights, state } = got);
      shownKey = got.key;
      drawPeople(got.viewer);
      drawEveryKey(got);
      if (unsaid) {
        unsaid = false;
        if (back.kind === "error") {
          const said = failedReturn(back.code, w, x.provider);
          notices.show(said.tone, said.text);
        } else if (typeof again === "object") {
          reopen(region, again, got.viewer.user.id, notices, x);
        }
      }
    },
  });

  /** Reads again and redraws, as `Part.refresh`. */
  async function refresh(focus?: string | null): Promise<void> {
    await people.refresh(focus);
  }

  /** Filters the people by the key `id`, or shows every one. */
  function follow(id: number | undefined, replace = false): void {
    filter = id;
    onQuery(paramsOf(id), replace);
    void refresh(null);
  }

  function show(search: string): void {
    const next = keyOf(search);
    if (next !== filter) {
      filter = next;
      void refresh(null);
    }
  }

  if (options.onQuery === undefined) {
    window.addEventListener(
      "popstate",
      () => {
        show(location.search);
      },
      life,
    );
  }

  /** A key's label. Once it is gone, "nightly (revoked)" by the label it had,
   *  or "revoked API key 12". */
  const keyLabel = (id: number, had?: string): string => {
    const k = keys.find((x) => x.id === id);
    if (k === undefined) {
      return keysKnown ? w["keys.revokedParent"](id, had) : (had ?? w["users.keyName"](id));
    }
    return k.label === "" ? w["keys.unnamed"] : k.label;
  };

  /** One step of the way a person came: a key's link, or who it was. */
  const maker = (m: MakerView): HTMLElement =>
    m.key === undefined
      ? h(
          "span",
          {},
          list.find((u) => u.id === m.user)?.username ??
            w["users.deletedPerson"](m.user ?? 0, m.name),
        )
      : keyLink(m.key, keyLabel(m.key, m.name));

  /** A link to the people added through the key `id`, which filters in
   *  place. */
  const keyLink = (id: number, text: string): HTMLAnchorElement => {
    const a = h("a", {}, text);
    a.href = addressOf(id);
    a.addEventListener(
      "click",
      (e) => {
        if (inPlace(e)) {
          e.preventDefault();
          follow(id);
        }
      },
      life,
    );
    return a;
  };

  /** The heading, the bar, the people and the invites: everything a key's
   *  label is shown in, but the keys table. */
  function drawPeople(me: MeResponse): void {
    headline.textContent =
      shownKey === undefined
        ? w["users.title"]
        : w["users.reachedTitle"](
            keyLabel(
              shownKey,
              list
                .flatMap((u) => u.made_by ?? [])
                .find((m) => m.key === shownKey && m.name !== undefined)?.name,
            ),
          );
    drawBar(me);
    const parts: Node[] = [];
    if (me.owner && breakGlass.has(me.user.id)) {
      parts.push(notice("warning", w["users.breakGlassYou"]));
    }
    if (shownKey !== undefined) {
      const all = h("a", {}, w["users.showAll"]);
      all.href = addressOf(undefined);
      all.addEventListener(
        "click",
        (e) => {
          if (inPlace(e)) {
            e.preventDefault();
            follow(undefined);
          }
        },
        life,
      );
      const back = h("p", { class: "cp-help" });
      back.append(all);
      parts.push(back);
    }
    const below =
      shownKey === undefined ? undefined : new Set(treeUsers(belowKey(list, keys, shownKey)));
    const shown = below === undefined ? list : list.filter((u) => below.has(u.id));
    if (shown.length === 0 && shownKey !== undefined) {
      parts.push(h("p", { class: "cp-meta" }, w["users.reachedNone"]));
    } else {
      const through = shown.some((u) => (u.made_by?.length ?? 0) > 0);
      const t = table(
        headline,
        [
          { text: w["users.person"] },
          { text: w["rights.title"], priority: "mid" },
          { text: w["users.signIn"], priority: "low" },
          ...(through ? [{ text: w["users.through"], priority: "low" as const }] : []),
          { text: w["users.state"] },
          { text: w["methods.actions"], col: "actions" },
        ],
        w["table.scroll"],
      );
      for (const u of shown) {
        t.body.append(row(u, actionsOf(u, me), through));
      }
      parts.push(t.root);
      if (!me.single_user) {
        parts.push(h("p", { class: "cp-help" }, w["users.onServer"](me.owner, givesPasswords())));
      }
    }
    content.replaceChildren(...parts);
    drawInvites(me);
  }

  function drawBar(me: MeResponse): void {
    bar.replaceChildren();
    // A new person gets at least one permission from who adds them.
    if (me.single_user || !givesAny(me, rights)) {
      setAttr(bar, "hidden", "");
      return;
    }
    bar.hidden = false;
    const add = plainButton(w["users.add"], "plus");
    add.dataset["cpAction"] = "user-add";
    add.toggleAttribute("data-cp-asks", true);
    add.addEventListener("click", () => {
      addUser(add, me);
    });
    const buttons = [add];
    if (has("invites")) {
      const invite = plainButton(w["users.invite"], "users");
      invite.dataset["cpAction"] = "user-invite";
      invite.toggleAttribute("data-cp-asks", true);
      invite.addEventListener("click", () => {
        inviteSomeone(invite, me);
      });
      buttons.push(invite);
    }
    bar.append(...buttons);
  }

  /** The live invites, the key filter's alone while it is set. */
  function drawInvites(me: MeResponse): void {
    if (!has("invites") || me.single_user) {
      invitesPart.root.remove();
      return;
    }
    const key = shownKey;
    const shown =
      key === undefined ? tokens : tokens.filter((t) => t.issuer_lineage?.includes(key) === true);
    if (shown.length === 0) {
      invitesPart.body.replaceChildren(h("p", { class: "cp-meta" }, w["invites.empty"]));
    } else {
      const t = table(
        invitesPart.heading,
        [
          { text: w["invites.kind"] },
          { text: w["invites.account"] },
          { text: w["rights.title"], priority: "mid" },
          { text: w["invites.made"], priority: "low" },
          { text: w["invites.until"] },
          { text: w["invites.by"], priority: "low" },
        ],
        w["table.scroll"],
      );
      for (const i of shown) {
        const by = i.issued_by_key;
        const tr = h("tr");
        const made = cell(time(i.created_at, WHEN));
        made.dataset["priority"] = "low";
        const given = cell((i.rights ?? []).map(rightLabel(rights)).join(", "));
        given.dataset["priority"] = "mid";
        const who = cell(
          by === undefined ? w["invites.bySession"] : keyLink(by, w["invites.byKey"](keyLabel(by))),
        );
        who.dataset["priority"] = "low";
        tr.append(
          rowHead(w["invites.purpose"](i.purpose)),
          cell(i.username ?? ""),
          given,
          made,
          cell(time(i.expires_at, WHEN)),
          who,
        );
        t.body.append(tr);
      }
      invitesPart.body.replaceChildren(t.root);
    }
    if (!invitesPart.root.isConnected) {
      content.after(invitesPart.root);
    }
  }

  // The keys table reads by itself when the window comes to the front, so the
  // press that brought it there may land on a person's row.
  const alone = leftAlone(root, signal);
  const relabel = async (): Promise<void> => {
    await alone();
    const me = people.drawn()?.viewer;
    if (me !== undefined && !signal.aborted) {
      redrawKeepingFocus(root, headline, () => {
        drawPeople(me);
      });
    }
  };

  /** Every account's keys, drawn once and read again after a change. */
  function drawEveryKey(got: People): void {
    if (!has("admin-keys")) {
      return;
    }
    if (!keysPart.root.isConnected) {
      root.append(keysPart.root);
    }
    if (keysView !== undefined) {
      void keysView.refresh();
      return;
    }
    keysView = drawKeys(
      {
        ...x,
        rights: got.rights,
        viewer: got.viewer,
        keysElsewhere: undefined,
        keyNote: undefined,
      },
      keysPart.body,
      keysPart.heading,
      {
        list: async () => {
          let keys: AuthResult<readonly KeyView[]> | undefined;
          await keyReads.run(
            () => read(() => client.adminKeys()),
            (answer) => {
              keys = answer;
              if (takeKeys(answer)) {
                void relabel();
              }
            },
          );
          return keys;
        },
        revoke: (id) => client.adminRevokeKey(id),
        admin: {
          reached: (id) => addressOf(id),
          follow: (id) => {
            follow(id);
          },
          invites: () => tokens,
          revoked: refresh,
          refused: (r) => {
            people.failed(r);
          },
        },
      },
    );
  }

  function row(u: UserView, actions: readonly Action[], through: boolean): HTMLTableRowElement {
    const name = h("span", { class: "cp-cluster" });
    name.append(h("span", {}, u.username));
    if (u.owner) {
      name.append(h("span", { class: "cp-chip" }, w["users.owner"]));
    }
    const lines = [
      ...(u.display_name === undefined || u.display_name === "" ? [] : [u.display_name]),
      ...(u.self === true ? [w["users.you"]] : []),
    ];
    const chips = u.owner
      ? h("span", { class: "cp-chip" }, w["rights.all"])
      : rightChips(u.rights, rights, w);
    const given = cell(
      u.methods?.rights_from_provider === true ? cellStack(chips, w["users.fromProvider"]) : chips,
    );
    given.dataset["priority"] = "mid";
    const m = u.methods;
    const ways = w["users.ways"]({
      password: m?.password ?? false,
      passkeys: m?.passkey_count ?? 0,
      totp: m?.totp ?? false,
      oidc: u.oidc_linked ? w["users.provider"](x.provider, u.oidc_name) : undefined,
    });
    const facts = [
      ...(m?.temporary_password === undefined
        ? []
        : [w["users.temporaryUntil"](clockAt(m.temporary_password.expires_at))]),
      ...(m?.local_methods_dormant === true ? [w["users.dormant"]] : []),
      ...(u.owner && breakGlass.has(u.id) ? [w["users.noBreakGlass"]] : []),
    ];
    const signIn = cell(facts.length === 0 ? ways : cellStack(ways, ...facts));
    signIn.dataset["priority"] = "low";
    const state =
      m?.waiting_approval === true
        ? stateMark("warning", "clock", w["users.waiting"])
        : !u.enabled
          ? stateMark("neutral", "circle-x", w["users.disabled"])
          : m?.away !== undefined
            ? cellStack(
                stateMark("warning", "circle-dashed", w["users.away"]),
                w["users.awayLine"](m.away, x.provider),
              )
            : stateMark("success", "circle-check", w["users.enabled"]);
    const controls = rowActions({ w, life }, u.username, actions);
    const tr = h("tr");
    tr.dataset["cpUser"] = String(u.id);
    tr.append(rowHead(lines.length === 0 ? name : cellStack(name, ...lines)), given, signIn);
    if (through) {
      const path = u.made_by ?? [];
      const way = cell();
      way.dataset["priority"] = "low";
      if (path.length > 0) {
        const crumbs = h("nav", { class: "cp-crumbs" });
        crumbs.setAttribute("aria-label", w["users.keyPath"](u.username));
        crumbs.append(...path.map(maker));
        way.append(crumbs);
      }
      tr.append(way);
    }
    tr.append(cell(state), controls);
    return tr;
  }

  /** What the viewer may do to `u`: only an owner changes an owner or
   *  somebody who manages people, and nobody acts on their own account here
   *  but to stop being an owner. */
  function actionsOf(u: UserView, me: MeResponse): Action[] {
    const name = u.username;
    const id = String(u.id);
    const self = u.self === true;
    const viewerOwner = me.owner && !me.single_user;
    const manages = u.owner || u.rights.some((r) => r.name === "users");
    const touch = !self && (!manages || viewerOwner);
    const actions: Action[] = [];
    if (touch && u.methods?.waiting_approval === true) {
      actions.push({
        text: w["users.approve"],
        key: `user-approve-${id}`,
        label: w["users.approveLabel"](name),
        busy: w["users.editBusy"],
        run: (opener, confirm) => {
          void approve(u, opener, confirm);
        },
      });
    }
    if (touch) {
      actions.push({
        text: w["users.edit"],
        key: `user-edit-${id}`,
        asks: true,
        label: w["users.editTitle"](name),
        run: (opener) => {
          edit(u, opener, me);
        },
      });
    }
    if (viewerOwner) {
      if (u.owner) {
        actions.push({
          text: w["users.removeOwner"],
          key: `user-owner-${id}`,
          asks: true,
          run: (opener) => {
            void setOwner(u, false, opener);
          },
        });
      } else if (!self && u.enabled) {
        actions.push({
          text: w["users.makeOwner"],
          key: `user-owner-${id}`,
          asks: true,
          run: (opener) => {
            void setOwner(u, true, opener);
          },
        });
      }
    }
    const m = u.methods;
    // access refuses one that its holder could do nothing with.
    const isOfUse =
      u.enabled &&
      m?.local_methods_dormant !== true &&
      // The login service helps those it manages, as long as the app has one.
      (!u.oidc_linked ||
        state?.oidc_provider === undefined ||
        m?.password === true ||
        (m?.passkey_count ?? 0) > 0);
    // Nobody helps somebody who may do more.
    const isAbove = u.owner || u.rights.some((r) => !may(me, r.name));
    if (touch && !isAbove && isOfUse && givesPasswords()) {
      actions.push({
        text: w["users.temporary"],
        key: `user-temporary-${id}`,
        asks: true,
        run: (opener) => {
          giveTemporary(u, opener);
        },
      });
    }
    if (touch && has("single-sign-on") && u.oidc_linked) {
      actions.push({
        text: w["users.unlink"],
        key: `user-unlink-${id}`,
        asks: true,
        danger: true,
        run: (opener) => {
          void ask(opener, {
            title: w["users.unlinkTitle"](name, x.provider),
            sentence: w["users.unlinkNext"](name, nextOf(u)),
            answer: w["users.unlinkAnswer"],
            action: "auth.admin_unlink_oidc",
            key: `user-unlink-${id}`,
            work: () => client.adminUnlinkOIDC(u.id),
            done: w["users.unlinked"](name, x.provider),
            focus: `user-edit-${id}`,
          });
        },
      });
    }
    if (touch) {
      actions.push({
        text: w["users.delete"],
        key: `user-delete-${id}`,
        asks: true,
        danger: true,
        run: (opener) => {
          void remove(u, opener);
        },
      });
    }
    return actions;
  }

  /** Whether an admin gives a temporary password here, and not the server alone. */
  const givesPasswords = (): boolean => has("admin-temporary-password");

  /** Gives `u` a temporary password, after saying what it ends, and shows it
   *  once. */
  function giveTemporary(u: UserView, opener: HTMLElement): void {
    notices.clear();
    const key = `user-temporary-${String(u.id)}`;
    const d = formDialog({
      words: w,
      title: w["users.temporaryTitle"](u.username),
      sentence: w["users.temporarySentence"],
      submit: w["users.temporaryAnswer"],
      busy: w["users.temporaryBusy"],
      done: false,
      opener,
      ...life,
    });
    d.submit.dataset["tone"] = "danger";
    const box = h("input", { class: "cp-checkbox" });
    box.type = "checkbox";
    box.checked = true;
    const choice = h("label", { class: "cp-list-row" });
    choice.append(box, h("span", {}, w["users.temporaryKeys"]));
    d.stack.append(choice);
    d.cancel.focus();
    d.form.addEventListener("submit", () => {
      if (d.held()) {
        return;
      }
      const kept = box.checked ? {} : { keep_keys: true };
      void sendForm(
        d,
        "auth.admin_temporary_password",
        key,
        () => client.adminTemporaryPassword(u.id, kept),
        undefined,
        (r) => {
          const why = w["users.temporaryRefused"](authReason(r));
          if (why === undefined) {
            return false;
          }
          void d.close().then(() => {
            notices.show("danger", why);
          });
          return true;
        },
      ).then(async (made) => {
        if (made === undefined) {
          return;
        }
        await showSecret(
          {
            title: w["users.temporaryShown"](u.username),
            line: w["users.temporaryLine"](clockAt(made.expires_at)),
            label: w["signIn.temporaryLabel"],
            secret: made.temporary_password,
          },
          w,
        );
        notices.show("success", w["users.temporaryMade"](u.username));
        await refresh(key);
      });
    });
  }

  /** What an unlinked person can do next, as the server's last-method
   *  guard counts it: an owner is exempt from the single sign-on mode, a
   *  non-owner under "only" keeps only a live temporary password, used to
   *  link single sign-on, and "none" is an unlink the server refuses. */
  function nextOf(u: UserView): "own" | "temporary" | "admin-link" | "none" {
    const m = u.methods;
    const temporary = m?.temporary_password !== undefined;
    if (state?.sso === "only" && !u.owner) {
      return temporary ? "admin-link" : "none";
    }
    if (m !== undefined && (m.password || m.passkey_count > 0)) {
      return "own";
    }
    return temporary ? "temporary" : "none";
  }

  async function approve(
    u: UserView,
    opener: HTMLElement,
    confirm: Confirm | undefined,
  ): Promise<void> {
    notices.clear();
    const work = (): Promise<StepUpAnswer<UserView>> =>
      write(
        "auth.admin_user_update",
        () => client.adminUpdateUser(u.id, { enabled: true }),
        `user-approve-${String(u.id)}`,
      );
    const got =
      confirm === undefined
        ? { answer: await work() }
        : await cycle(confirm, work, (a) => a.kind === "done" && a.result.ok);
    if (got !== undefined && wrote(got.answer)) {
      notices.show("success", w["users.approved"](u.username));
      await refresh(`user-edit-${String(u.id)}`);
    } else {
      opener.focus();
    }
  }

  async function ask(
    opener: HTMLElement,
    q: {
      readonly title: string;
      readonly sentence: string;
      readonly answer: string;
      readonly action: AccountAction;
      /** The asking control's `data-cp-action`. */
      readonly key: string;
      readonly work: () => Promise<Settled<unknown>>;
      readonly done: string;
      readonly focus?: string;
    },
  ): Promise<void> {
    notices.clear();
    const yes = await question(q.sentence, {
      title: q.title,
      answer: q.answer,
      cancel: w["security.cancel"],
      danger: true,
    });
    if (!yes) {
      opener.focus();
      return;
    }
    if (wrote(await write(q.action, q.work, q.key))) {
      notices.show("success", q.done);
      await refresh(q.focus);
    } else {
      opener.focus();
    }
  }

  /** Deletes `u`, with everybody added through them when the viewer says so
   *  and access would take them all. */
  async function remove(u: UserView, opener: HTMLElement): Promise<void> {
    const name = u.username;
    const tree = belowUser(list, keys, u.id);
    const ids = treeUsers(tree);
    const names = list.filter((p) => ids.includes(p.id)).map((p) => p.username);
    const about = {
      title: w["users.deleteTitle"](name),
      answer: w["users.deleteAnswer"],
      action: "auth.admin_user_delete",
      key: `user-delete-${String(u.id)}`,
    } as const;
    if (ids.length === 0 || u.owner || anyLocked(tree)) {
      await ask(opener, {
        ...about,
        sentence:
          ids.length === 0
            ? w["users.deleteSentence"]
            : `${w["users.deleteSentence"]} ${w["users.deleteStay"](name, names)}`,
        work: () => client.adminDeleteUsers({ users: [u.id] }),
        done: w["users.deleted"](name, 0),
      });
      return;
    }
    notices.clear();
    const whole = await askWhole(opener, name, names);
    if (whole === undefined) {
      return;
    }
    const answer = await write(
      about.action,
      () =>
        client.adminDeleteUsers(whole ? { users: [u.id, ...ids], whole: true } : { users: [u.id] }),
      about.key,
    );
    if (wrote(answer)) {
      const gone = answer.kind === "done" && answer.result.ok ? answer.result.data.users : [];
      notices.show("success", w["users.deleted"](name, gone.filter((id) => id !== u.id).length));
      await refresh();
    } else if (opener.isConnected) {
      opener.focus();
    }
  }

  /** Asks whether to delete `name` and, with a box, everybody added through
   *  them too: what the box says, or undefined for no. */
  async function askWhole(
    opener: HTMLElement,
    name: string,
    names: readonly string[],
  ): Promise<boolean | undefined> {
    const d = formDialog({
      words: w,
      title: w["users.deleteTitle"](name),
      sentence: w["users.deleteSentence"],
      submit: w["users.deleteAnswer"],
      busy: w["users.deleteAnswer"],
      done: false,
      opener,
      ...life,
    });
    d.submit.dataset["tone"] = "danger";
    const choice = h("label", { class: "cp-list-row" });
    const box = h("input", { class: "cp-checkbox" });
    box.type = "checkbox";
    const said = h("span", { class: "cp-cell-stack" });
    said.append(
      h("span", {}, w["users.deleteBelow"](name, names.length)),
      h("small", {}, names.join(", ")),
    );
    choice.append(box, said);
    const label = d.submit.querySelector(".cp-roll");
    box.addEventListener("change", () => {
      if (label !== null) {
        label.textContent = box.checked
          ? w["users.deleteAnswerAll"](names.length + 1)
          : w["users.deleteAnswer"];
      }
    });
    d.stack.append(choice);
    d.cancel.focus();
    let whole: boolean | undefined;
    d.form.addEventListener("submit", () => {
      if (!d.held()) {
        whole = box.checked;
        void d.close();
      }
    });
    await d.closed;
    return whole;
  }

  async function setOwner(u: UserView, owner: boolean, opener: HTMLElement): Promise<void> {
    notices.clear();
    const yes = await question(
      owner ? w["users.makeOwnerSentence"] : w["users.removeOwnerSentence"],
      {
        title: owner
          ? w["users.makeOwnerTitle"](u.username)
          : w["users.removeOwnerTitle"](u.username),
        answer: owner ? w["users.makeOwner"] : w["users.removeOwner"],
        cancel: w["security.cancel"],
      },
    );
    if (!yes) {
      opener.focus();
      return;
    }
    if (
      wrote(
        await write(
          "auth.admin_owner",
          () => client.adminSetOwner(u.id, { owner }),
          `user-owner-${String(u.id)}`,
        ),
      )
    ) {
      notices.show("success", w["users.ownerDone"](u.username, owner));
      await refresh(`user-owner-${String(u.id)}`);
    } else {
      opener.focus();
    }
  }

  function edit(u: UserView, opener: HTMLElement, me: MeResponse): void {
    notices.clear();
    const d = formDialog({
      words: w,
      title: w["users.editTitle"](u.username),
      submit: w["users.editSubmit"],
      busy: w["users.editBusy"],
      done: false,
      opener,
      ...life,
    });
    const held = u.rights.filter((r) => r.counts).map((r) => r.name);
    // An owner has every right, which no change gives or takes.
    const given = u.owner ? undefined : rightsField(me, rights, held, "person", w);
    if (given !== undefined) {
      d.stack.append(given.root);
      if (u.methods?.rights_from_provider === true) {
        given.root.append(h("p", { class: "cp-help" }, w["users.rightsSynced"]));
      }
    }
    const enabled = h("label", { class: "cp-list-row" });
    const box = h("input", { class: "cp-checkbox" });
    box.type = "checkbox";
    box.checked = u.enabled;
    box.id = accountId("user-enabled");
    enabled.append(box, h("span", {}, w["users.canSignIn"]));
    // Outside the label, whose flex row holds only the box and its words.
    const boxError = h("span", { class: "cp-field-error" });
    boxError.id = `${box.id}-error`;
    boxError.hidden = true;
    d.stack.append(enabled, boxError);
    box.addEventListener("change", () => {
      clearError(box);
    });
    d.stack.querySelector<HTMLInputElement>("input:not([disabled])")?.focus();

    d.form.addEventListener("submit", () => {
      if (d.held()) {
        return;
      }
      const chosen = given?.value() ?? held;
      const same = chosen.length === held.length && chosen.every((r) => held.includes(r));
      const change = {
        ...(same ? {} : { rights: chosen }),
        ...(box.checked === u.enabled ? {} : { enabled: box.checked }),
      };
      if (Object.keys(change).length === 0) {
        void d.close();
        return;
      }
      if (given !== undefined && !same && chosen.length === 0) {
        given.refuse(w["invalid_body.no_rights"]);
        return;
      }
      d.notices.clear();
      void sendForm(
        d,
        "auth.admin_user_update",
        `user-edit-${String(u.id)}`,
        () => client.adminUpdateUser(u.id, change),
        given,
        (r) => {
          if (authReason(r) !== "owner_needs_break_glass") {
            return false;
          }
          box.checked = false;
          showError(box, generic(r, w).text);
          box.focus();
          return true;
        },
      ).then(async (saved) => {
        if (saved !== undefined) {
          notices.show("success", w["users.saved"](u.username));
          await refresh(`user-edit-${String(u.id)}`);
        }
      });
    });
  }

  /** Runs `work`, a dialog's write, and closes the dialog on its answer: the
   *  data, or undefined. A refusal that names a box, or that `own` shows on a
   *  field, keeps the dialog open; any other shows in the screen's notices. */
  async function sendForm<T>(
    d: FormDialog,
    name: AccountAction,
    action: string,
    work: () => Promise<Settled<T>>,
    given: RightsField | undefined,
    own: (r: AuthErr) => boolean,
  ): Promise<T | undefined> {
    const got = await d.run(
      () => write(name, work, action),
      (a) => a.kind === "done" && a.result.ok,
    );
    const a = got?.answer;
    if (a === undefined || a.kind === "cancelled") {
      return undefined;
    }
    if (a.kind === "done" && !a.result.ok) {
      const r = a.result;
      if (own(r)) {
        return undefined;
      }
      const code = authCode(r);
      const reason = authReason(r);
      const names =
        code === "auth_unknown_right" || reason === "no_rights" || reason === "right_not_held";
      if (names && given !== undefined) {
        given.refuse(generic(r, w).text);
        return undefined;
      }
    }
    await d.close();
    if (a.kind === "done" && a.result.ok) {
      return a.result.data;
    }
    wrote(a);
    return undefined;
  }

  /** The dialog of a new account, with its name and what it may do; `send`
   *  runs once both are given. */
  function newAccount(
    opener: HTMLElement,
    me: MeResponse,
    words: {
      readonly title: string;
      readonly sentence?: string;
      readonly submit: string;
      readonly busy: string;
    },
    more: readonly HTMLElement[],
    send: (d: FormDialog, f: NewAccount) => void,
  ): void {
    notices.clear();
    const d = formDialog({ words: w, ...words, done: false, opener, ...life });
    const name = addressField(w, {
      autocomplete: "off",
      required: { label: w["form.requiredLabel"], help: w["form.requiredHelp"] },
    });
    const given = rightsField(me, rights, [], "person", w);
    d.stack.append(name.root, ...(given === undefined ? [] : [given.root]), ...more);
    name.input.addEventListener("input", () => {
      clearError(name.input);
    });
    name.input.focus();
    d.form.addEventListener("submit", () => {
      if (d.held()) {
        return;
      }
      const username = name.input.value.trim();
      const chosen = given?.value() ?? [];
      if (username === "") {
        showError(name.input, w["address.empty"]);
        name.input.focus();
      } else if (given !== undefined && chosen.length === 0) {
        given.refuse(w["invalid_body.no_rights"]);
      } else {
        d.notices.clear();
        send(d, { username, chosen, given, refused: onName(name) });
      }
    });
  }

  /** Shows a refused name on `f`; true when the refusal was one. */
  const onName =
    (f: Field) =>
    (r: AuthErr): boolean => {
      const code = authCode(r);
      if (code !== "auth_username_taken" && code !== "auth_username_invalid") {
        return false;
      }
      showError(f.input, generic(r, w).text);
      f.input.focus();
      return true;
    };

  /** Add user…: an account with no way in until the owner issues it a
   *  temporary password on the server. */
  function addUser(opener: HTMLElement, me: MeResponse): void {
    newAccount(
      opener,
      me,
      {
        title: w["users.addTitle"],
        ...(has("temporary-password")
          ? {
              sentence: w["users.addSentence"](
                has("invites"),
                givesPasswords() && state?.sso !== "only",
              ),
            }
          : {}),
        submit: w["users.addSubmit"],
        busy: w["users.addBusy"],
      },
      [],
      (d, f) => {
        const request = { username: f.username, rights: f.chosen };
        void sendForm(
          d,
          "auth.admin_user_create",
          "user-add",
          () => client.adminCreateUser(request),
          f.given,
          f.refused,
        ).then(async (u) => {
          if (u !== undefined) {
            notices.show("success", w["users.added"](u.username));
            await refresh(`user-edit-${String(u.id)}`);
          }
        });
      },
    );
  }

  /** Invite…: the account's name, what it may do and how long, then the
   *  link shown once. */
  function inviteSomeone(opener: HTMLElement, me: MeResponse): void {
    const [lastsField, lasts] = selectField(
      w["users.lasts"],
      "hours",
      INVITE_LIFETIMES.map((n) => [String(n), w["users.hours"](n)] as const),
      String(INVITE_LIFETIME),
    );
    newAccount(
      opener,
      me,
      {
        title: w["users.inviteTitle"],
        sentence: w["users.inviteSentence"],
        submit: w["users.inviteSubmit"],
        busy: w["users.inviteBusy"],
      },
      [lastsField],
      (d, f) => {
        const link = inviteLink(invitePath);
        const request = { username: f.username, rights: f.chosen, hours: Number(lasts.value) };
        void sendForm(
          d,
          "auth.admin_invite",
          "user-invite",
          () => client.adminInvite(request),
          f.given,
          f.refused,
        ).then(async (made) => {
          if (made === undefined) {
            return;
          }
          link.hash = `token=${encodeURIComponent(made.token)}`;
          await showSecret(
            {
              title: w["users.inviteShown"],
              line: w["users.inviteLine"](clockAt(made.expires_at)),
              label: w["users.inviteLabel"],
              secret: link.href,
            },
            w,
          );
          notices.show("success", w["users.invited"](f.username));
          await refresh("user-invite");
        });
      },
    );
  }

  void people.load();
  return { refresh: () => refresh(), show };
}

/** Whether somebody in `tree` cannot be deleted along with others. */
const anyLocked = (tree: readonly TreeNode[]): boolean =>
  tree.some((n) => n.locked !== undefined || anyLocked(n.below));

/** What the dialog of a new account hands on. */
interface NewAccount {
  readonly username: string;
  readonly chosen: readonly string[];
  readonly given: RightsField | undefined;
  /** Shows a refused name on its field; true when the refusal was one. */
  readonly refused: (r: AuthErr) => boolean;
}
