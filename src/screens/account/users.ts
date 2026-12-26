/**
 * users.ts — the admin's people: each person's role, owner badge, state,
 * ways in and the keys that reached them, with the row actions the
 * client has calls for; Add user… and Invite…; the waiting invites; and every
 * account's API keys, as docs/guide/screens.md "Admin" lists them.
 * @module
 */

import type { Confirm } from "../../buttons/confirm/confirm.js";
import { gate } from "../../content/link/link.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, showError } from "../../forms/form/form.js";
import { installDialogs } from "../../overlays/dialog/dialog.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { rowActions, rowHead, type Action } from "./actions.js";
import {
  codeOf,
  failedReturn,
  genericSignedIn,
  lost,
  reasonOf,
  usernameWords,
  type Said,
} from "./answer.js";
import type {
  AccountView,
  KeyView,
  Refusal,
  Result,
  SSOMode,
  StateResponse,
  StepUpReturnAccess,
  TokenView,
  UserView,
  UsersClient,
} from "./client.js";
import { formDialog } from "./dialogs.js";
import { redrawKeepingFocus } from "./focus.js";
import {
  cell,
  cellStack,
  clockAt,
  clockIf,
  field,
  heading,
  plainButton,
  stateMark,
  table,
  time,
  accountId,
} from "./dom.js";
import { notice } from "../../feedback/notice/notice.js";
import { drawKeys, type KeysSection } from "./keys.js";
import { leftAlone, screenPart } from "./part.js";
import { holding, reopen, resumed, returnPath } from "./resume.js";
import { runDirect, type AccountAction } from "./run.js";
import {
  cleanAddress,
  cycle,
  endsSession,
  httpsEnd,
  httpsOriginOf,
  latest,
  leaver,
  needsHttps,
  partsOf,
  question,
  read,
  retryButton,
  slot,
  type Policy,
  type ScreenOptions,
  type SignedOutOptions,
  type Slot,
  readState,
} from "./screen.js";
import { PLAIN, secureTransport } from "./send.js";
import { showSecret } from "./shown.js";
import { stepUpOn, type StepUpAnswer } from "./step-up.js";
import { wordsOf } from "./words.js";

export interface UsersOptions<C extends UsersClient> extends ScreenOptions, SignedOutOptions {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: StepUpReturnAccess<C>;
  /** The app's name, for "Open Release tracker over HTTPS". */
  readonly app: string;
  /** The heading's level; the invites and keys sections take the next.
   *  Default 2. */
  readonly level?: number;
  /** Where a single sign-on step-up comes back: a canonical path on this
   *  origin of at most 480 bytes, with no query, fragment, control byte,
   *  encoded separator or dot segment, else a `RangeError`. Default: this
   *  page's path. */
  readonly redirect?: string;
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

const NOT_RUN: Refusal = { ok: false, status: 0, error: "not run" };

/** What one whole read of the Users screen draws. */
interface People {
  readonly viewer: AccountView;
  readonly list: readonly UserView[];
  readonly tokens: readonly TokenView[];
  readonly mode: SSOMode;
  readonly provider: string;
  readonly state: StateResponse;
  /** The key filter the people were read for. */
  readonly key: number | undefined;
}
const INVITE_LIFETIMES = [24, 72, 168, 336] as const;
const INVITE_LIFETIME = 168;
const ROLES = ["admin", "user"] as const;
const WHEN: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
};
const OWN_REASONS = new Set([
  "owner_target",
  "owner_role",
  "owner_needs_break_glass",
  "last_owner",
]);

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
export function mountUsers<C extends UsersClient>(
  region: HTMLElement,
  options: UsersOptions<C>,
): UsersScreen {
  const { client, access } = options;
  const plainEnd = httpsEnd(options.signal);
  const signal = plainEnd.signal;
  const invitePath = options.invitePath ?? "/invite";
  inviteLink(invitePath);
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const has = partsOf(options.parts);
  const breakGlass = new Set(options.breakGlass);
  let provider = w.provider;
  /** The last `state()` answer, which every password route reads as it
   *  sends. Nothing sends before the first read draws. */
  let policy: Policy = { kind: "invalid" };
  const level = options.level ?? 2;
  const life = { signal };
  const navigate =
    options.navigate ??
    ((url: string) => {
      location.assign(url);
    });
  const search = options.search ?? location.search;
  const redirect = returnPath(options.redirect);
  const back = access.readOIDCReturn(search);
  if (back.kind !== "none") {
    cleanAddress();
  }
  const again = resumed(access.continuation, search, "users");
  const onQuery = options.onQuery ?? writeAddress;
  const leave = leaver(options, navigate);
  installAnnouncer(life);
  installDialogs(life);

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
  const plain = (): void => {
    plainEnd.end();
    region.replaceChildren(needsHttps({ httpsOrigin }, options.app, w));
  };
  const invitesPart = part(w["invites.title"]);
  invitesPart.root.dataset["part"] = "invites";
  const keysPart = part(w["keys.everyTitle"]);
  keysPart.root.dataset["part"] = "admin-keys";
  region.replaceChildren(root);

  let list: readonly UserView[] = [];
  let keys: readonly KeyView[] = [];
  let tokens: readonly TokenView[] = [];
  let filter = keyOf(search);
  let mode: SSOMode = "alongside";
  let httpsOrigin: string | undefined;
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

  const attempt = async <T>(
    name: AccountAction,
    work: () => Promise<Result<T>>,
  ): Promise<Result<T>> => {
    try {
      return await run(name, work);
    } catch {
      return NOT_RUN;
    }
  };

  const write = <T>(
    name: AccountAction,
    work: () => Promise<Result<T>>,
    action: string,
    reason = w["users.recent"],
    operation?: AbortController,
  ): Promise<StepUpAnswer<T>> =>
    stepUpOn(
      () => attempt(name, work),
      {
        client,
        access,
        reason,
        run,
        resume: holding("users", action, people.drawn()?.viewer.user.id),
        ...(options.words === undefined ? {} : { words: options.words }),
        ...(options.parts === undefined ? {} : { parts: options.parts }),
        signal,
        ...(options.navigate === undefined ? {} : { navigate: options.navigate }),
        redirect,
      },
      () => policy,
      operation,
    );

  /** The users routes' own refusals, else the shared words; undefined when
   *  the answer only re-reads the list. */
  const wordsFor = (r: Refusal): Said | undefined => {
    if (r === NOT_RUN) {
      return { tone: "danger", text: w["generic.server"] };
    }
    const reason = reasonOf(r);
    switch (codeOf(r)) {
      case "auth_not_found":
        void refresh();
        return { tone: "neutral", text: w["users.gone"] };
      case "auth_forbidden":
        return {
          tone: "danger",
          text:
            reason !== undefined && OWN_REASONS.has(reason)
              ? w[`auth_forbidden.${reason}` as "auth_forbidden.owner_target"]
              : w.auth_forbidden,
        };
      case "auth_last_method":
        return { tone: "danger", text: w["users.lastMethod"] };
      default:
        return genericSignedIn(r, w);
    }
  };

  /**
   * Shows in `into` what a write answered; true when it succeeded. `own`
   * words a refusal first: null when it showed it itself, undefined to
   * leave it to the users words.
   */
  const settle = (
    answer: StepUpAnswer<unknown>,
    into: Slot = notices,
    own?: (r: Refusal) => Said | null | undefined,
  ): boolean => {
    const refusal =
      answer.kind === "done"
        ? answer.result
        : answer.kind === "failed"
          ? answer.refusal
          : undefined;
    if (refusal?.ok === false && codeOf(refusal) === "auth_https_required") {
      plain();
      return false;
    }
    switch (answer.kind) {
      case "cancelled":
      case "redirecting":
        return false;
      case "failed":
        if (answer.refusal === undefined || !endsSession(answer.refusal, leave)) {
          into.show("danger", answer.words);
        }
        return false;
      case "done":
        break;
    }
    const r = answer.result;
    if (r.ok) {
      return true;
    }
    if (!endsSession(r, leave)) {
      const mine = own?.(r);
      const said = mine === null ? undefined : (mine ?? wordsFor(r));
      if (said !== undefined) {
        into.show(said.tone, said.text);
      }
    }
    return false;
  };

  /** `settle` for a write to the people or their invites. */
  const wrote = (answer: StepUpAnswer<unknown>): boolean => {
    const did = settle(answer);
    if (lost(answer)) {
      void refresh();
    }
    return did;
  };

  const failed = (r: Refusal, again: () => void): void => {
    if (endsSession(r, leave)) {
      return;
    }
    if (codeOf(r) === "auth_forbidden") {
      notices.show("danger", w["users.forbidden"]);
      return;
    }
    if (codeOf(r) === "auth_https_required") {
      plain();
      return;
    }
    const said = genericSignedIn(r, w);
    notices.show(said.tone, said.text, retryButton(w["generic.retry"], again));
  };

  /** Takes a keys answer: a refusal keeps the last list, no longer known
   *  whole. True when what a key's label reads as changed. */
  const takeKeys = (got: Result<readonly KeyView[]>): boolean => {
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
  const readAll = async (): Promise<Result<People>> => {
    const key = filter;
    if (!secureTransport()) {
      const state = await readState(client);
      httpsOrigin = state.ok ? httpsOriginOf(state.data.https_origin) : undefined;
      return PLAIN;
    }
    const [state, me, users, tokenList] = await Promise.all([
      readState(client),
      read(() => client.me()),
      read(() => client.adminUsers(key === undefined ? undefined : { key })),
      has("invites") || has("admin-keys") ? read(() => client.adminTokens()) : undefined,
      has("admin-keys") ? keyReads.run(() => read(() => client.adminKeys()), takeKeys) : undefined,
    ]);
    if (state.ok) {
      httpsOrigin = httpsOriginOf(state.data.https_origin);
    }
    if (!me.ok || !users.ok || !state.ok || tokenList?.ok === false) {
      return !me.ok ? me : !users.ok ? users : !state.ok ? state : (tokenList as Refusal);
    }
    return {
      ok: true,
      data: {
        viewer: me.data,
        list: users.data,
        tokens: tokenList?.data ?? [],
        mode: state.data.sso ?? "alongside",
        provider: state.data.oidc_provider ?? w.provider,
        state: state.data,
        key,
      },
    };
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
      list = got.list;
      tokens = got.tokens;
      mode = got.mode;
      provider = got.provider;
      policy = { kind: "valid", state: got.state };
      shownKey = got.key;
      drawPeople(got.viewer);
      drawEveryKey();
      if (unsaid) {
        unsaid = false;
        if (back.kind === "error") {
          const said = failedReturn(back.code, w, provider);
          notices.show(said.tone, said.text);
        } else if (typeof again === "object") {
          reopen(region, again, got.viewer.user.id, notices, w, life, () => client.me());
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

  /** A key's label, or "revoked key 12" once it is gone. */
  const keyLabel = (id: number): string => {
    const k = keys.find((x) => x.id === id);
    if (k === undefined) {
      return keysKnown ? w["keys.revokedParent"](id) : w["users.keyName"](id);
    }
    return k.label === "" ? w["keys.unnamed"] : k.label;
  };

  /** A link to the people the key `id` reached, which filters in place. */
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
  function drawPeople(me: AccountView): void {
    headline.textContent =
      shownKey === undefined ? w["users.title"] : w["users.reachedTitle"](keyLabel(shownKey));
    drawBar(me);
    const parts: Node[] = [];
    if (me.owner === true && breakGlass.has(me.user.id)) {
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
    if (list.length === 0 && shownKey !== undefined) {
      parts.push(h("p", { class: "cp-meta" }, w["users.reachedNone"]));
    } else {
      const through = list.some((u) => (u.key_lineage?.length ?? 0) > 0);
      const t = table(
        headline,
        [
          { text: w["users.person"] },
          { text: w["users.role"], priority: "mid" },
          { text: w["users.signIn"], priority: "low" },
          ...(through ? [{ text: w["users.through"], priority: "low" as const }] : []),
          { text: w["users.state"] },
          { text: w["methods.actions"], col: "actions" },
        ],
        w["table.scroll"],
      );
      for (const u of list) {
        t.body.append(row(u, me, actionsOf(u, me), through));
      }
      parts.push(t.root);
      if (me.single_user !== true) {
        parts.push(h("p", { class: "cp-help" }, w["users.onServer"](me.owner === true)));
      }
    }
    content.replaceChildren(...parts);
    drawInvites(me);
  }

  function drawBar(me: AccountView): void {
    bar.replaceChildren();
    if (me.single_user === true) {
      setAttr(bar, "hidden", "");
      return;
    }
    bar.hidden = false;
    const add = plainButton(w["users.add"], "plus");
    add.dataset["cpAction"] = "user-add";
    add.toggleAttribute("data-cp-asks", true);
    add.addEventListener("click", () => {
      addUser(add);
    });
    const buttons = [add];
    if (has("invites")) {
      const invite = plainButton(w["users.invite"], "users");
      invite.dataset["cpAction"] = "user-invite";
      invite.toggleAttribute("data-cp-asks", true);
      invite.addEventListener("click", () => {
        inviteSomeone(invite);
      });
      buttons.push(invite);
    }
    bar.append(...buttons);
  }

  /** The live invites, the key filter's alone while it is set. */
  function drawInvites(me: AccountView): void {
    if (!has("invites") || me.single_user === true) {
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
          { text: w["users.role"], priority: "mid" },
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
        const role = cell(i.role === undefined ? "" : w["users.roleOf"](i.role));
        role.dataset["priority"] = "mid";
        const who = cell(
          by === undefined ? w["invites.bySession"] : keyLink(by, w["invites.byKey"](keyLabel(by))),
        );
        who.dataset["priority"] = "low";
        tr.append(
          rowHead(w["invites.purpose"](i.purpose)),
          cell(i.username ?? ""),
          role,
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
  function drawEveryKey(): void {
    if (!has("admin-keys")) {
      return;
    }
    if (keysView !== undefined) {
      void keysView.refresh();
      return;
    }
    keysView = drawKeys(
      {
        w,
        has,
        signal,
        life,
        scopes: undefined,
        keysElsewhere: undefined,
        keyNote: undefined,
        write: (name, reason, work, action) => write(name, work, action, reason),
        settle,
      },
      keysPart.body,
      keysPart.heading,
      {
        list: async () => {
          let got: Result<readonly KeyView[]> | undefined;
          await keyReads.run(
            () => read(() => client.adminKeys()),
            (answer) => {
              got = answer;
              if (takeKeys(answer)) {
                void relabel();
              }
            },
          );
          return got;
        },
        revoke: (id) => client.adminRevokeKey(id),
        admin: {
          reached: (id) => addressOf(id),
          follow: (id) => {
            follow(id);
          },
          invites: () => tokens,
          revoked: refresh,
        },
      },
    );
    root.append(keysPart.root);
  }

  function row(
    u: UserView,
    me: AccountView,
    actions: readonly Action[],
    through: boolean,
  ): HTMLTableRowElement {
    const name = h("span", { class: "cp-cluster" });
    name.append(h("span", {}, u.username));
    if (u.owner === true) {
      name.append(h("span", { class: "cp-chip" }, w["users.owner"]));
    }
    const lines = [
      ...(u.display_name === undefined || u.display_name === "" ? [] : [u.display_name]),
      ...(u.id === me.user.id ? [w["users.you"]] : []),
    ];
    const role = h("span", { class: "cp-chip" }, w["users.roleOf"](u.role));
    const roleCell = cell(
      u.methods?.role_from_provider === true ? cellStack(role, w["users.fromProvider"]) : role,
    );
    roleCell.dataset["priority"] = "mid";
    const m = u.methods;
    const ways = w["users.ways"]({
      password: m?.password ?? false,
      passkeys: m?.passkey_count ?? 0,
      totp: m?.totp ?? false,
      oidc: u.oidc_linked ? provider : undefined,
    });
    const facts = [
      ...(m?.temporary_password === undefined
        ? []
        : [w["users.temporaryUntil"](clockAt(m.temporary_password.expires_at))]),
      ...(m?.local_methods_dormant === true ? [w["users.dormant"]] : []),
      ...(u.owner === true && breakGlass.has(u.id) ? [w["users.noBreakGlass"]] : []),
    ];
    const signIn = cell(facts.length === 0 ? ways : cellStack(ways, ...facts));
    signIn.dataset["priority"] = "low";
    const state =
      m?.waiting_approval === true
        ? stateMark("warning", "clock", w["users.waiting"])
        : u.enabled
          ? stateMark("success", "circle-check", w["users.enabled"])
          : stateMark("neutral", "circle-x", w["users.disabled"]);
    const controls = rowActions({ w, life }, u.username, actions);
    const tr = h("tr");
    tr.dataset["cpUser"] = String(u.id);
    tr.append(rowHead(lines.length === 0 ? name : cellStack(name, ...lines)), roleCell, signIn);
    if (through) {
      const path = u.key_lineage ?? [];
      const keyCell = cell();
      keyCell.dataset["priority"] = "low";
      if (path.length > 0) {
        const crumbs = h("nav", { class: "cp-crumbs" });
        crumbs.setAttribute("aria-label", w["users.keyPath"](u.username));
        crumbs.append(...path.map((id) => keyLink(id, keyLabel(id))));
        keyCell.append(crumbs);
      }
      tr.append(keyCell);
    }
    tr.append(cell(state), controls);
    return tr;
  }

  /** What the viewer may do to `u`: an admin who is not an owner sees an
   *  owner and cannot change them, and nobody acts on their own account
   *  here but to stop being an owner. */
  function actionsOf(u: UserView, me: AccountView): Action[] {
    const name = u.username;
    const id = String(u.id);
    const self = u.id === me.user.id;
    const owner = u.owner === true;
    const viewerOwner = me.owner === true && me.single_user !== true;
    const touch = !self && (!owner || viewerOwner);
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
          edit(u, opener);
        },
      });
    }
    if (viewerOwner && client.adminSetOwner !== undefined) {
      if (owner) {
        actions.push({
          text: w["users.removeOwner"],
          key: `user-owner-${id}`,
          asks: true,
          run: (opener) => {
            void setOwner(u, false, opener);
          },
        });
      } else if (!self && u.role === "admin" && u.enabled) {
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
    if (touch && has("single-sign-on") && u.oidc_linked) {
      const unlink = client.adminUnlinkOIDC?.bind(client);
      if (unlink !== undefined) {
        actions.push({
          text: w["users.unlink"],
          key: `user-unlink-${id}`,
          asks: true,
          danger: true,
          run: (opener) => {
            void ask(opener, {
              title: w["users.unlinkTitle"](name, provider),
              sentence: w["users.unlinkNext"](name, nextOf(u)),
              answer: w["users.unlinkAnswer"],
              action: "auth.admin_unlink_oidc",
              key: `user-unlink-${id}`,
              work: () => unlink(u.id),
              done: w["users.unlinked"](name, provider),
              focus: `user-edit-${id}`,
            });
          },
        });
      }
    }
    if (touch) {
      actions.push({
        text: w["users.delete"],
        key: `user-delete-${id}`,
        asks: true,
        danger: true,
        run: (opener) => {
          void ask(opener, {
            title: w["users.deleteTitle"](name),
            sentence: w["users.deleteSentence"],
            answer: w["users.deleteAnswer"],
            action: "auth.admin_user_delete",
            key: `user-delete-${id}`,
            work: () => client.adminDeleteUser(u.id),
            done: w["users.deleted"](name),
          });
        },
      });
    }
    return actions;
  }

  /** What an unlinked person can do next, as the server's last-method
   *  guard counts it: an owner is exempt from the single sign-on mode, a
   *  non-owner under "only" keeps only a live temporary password, used to
   *  link single sign-on, and "none" is an unlink the server refuses. */
  function nextOf(u: UserView): "own" | "temporary" | "admin-link" | "none" {
    const m = u.methods;
    const temporary = m?.temporary_password !== undefined;
    if (mode === "only" && u.owner !== true) {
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
      readonly work: () => Promise<Result<unknown>>;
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

  async function setOwner(u: UserView, owner: boolean, opener: HTMLElement): Promise<void> {
    const set = client.adminSetOwner?.bind(client);
    if (set === undefined) {
      return;
    }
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
        await write("auth.admin_owner", () => set(u.id, { owner }), `user-owner-${String(u.id)}`),
      )
    ) {
      notices.show("success", w["users.ownerDone"](u.username, owner));
      await refresh(`user-owner-${String(u.id)}`);
    } else {
      opener.focus();
    }
  }

  function edit(u: UserView, opener: HTMLElement): void {
    notices.clear();
    const d = formDialog({
      title: w["users.editTitle"](u.username),
      submit: w["users.editSubmit"],
      busy: w["users.editBusy"],
      done: false,
      cancel: w["security.cancel"],
      opener,
      ...life,
    });
    const [roleField, select] = roleSelect(u.role);
    if (u.methods?.role_from_provider === true) {
      const help = h("p", { class: "cp-help" }, w["users.roleSynced"]);
      help.id = `${select.id}-help`;
      toggleId(select, "aria-describedby", help.id, true);
      roleField.append(help);
    }
    const [enabled, box] = choice(w["users.canSignIn"], u.enabled);
    box.id = accountId("user-enabled");
    // Outside the label, whose flex row holds only the box and its words.
    const boxError = h("span", { class: "cp-field-error" });
    boxError.id = `${box.id}-error`;
    boxError.hidden = true;
    d.stack.append(roleField, enabled, boxError);
    select.focus();
    select.addEventListener("change", () => {
      clearError(select);
    });
    box.addEventListener("change", () => {
      clearError(box);
    });

    d.form.addEventListener("submit", () => {
      if (d.busy()) {
        return;
      }
      const change = {
        ...(select.value === u.role ? {} : { role: select.value }),
        ...(box.checked === u.enabled ? {} : { enabled: box.checked }),
      };
      if (Object.keys(change).length === 0) {
        void d.close();
        return;
      }
      d.notices.clear();
      void d
        .run(
          () =>
            write(
              "auth.admin_user_update",
              () => client.adminUpdateUser(u.id, change),
              `user-edit-${String(u.id)}`,
            ),
          (a) => a.kind === "done" && a.result.ok,
        )
        .then(async (got) => {
          if (got === undefined) {
            return;
          }
          const a = got.answer;
          if (a.kind === "done" && !a.result.ok && reasonOf(a.result) === "owner_role") {
            showError(select, w["auth_forbidden.owner_role"]);
            select.focus();
            return;
          }
          if (
            a.kind === "done" &&
            !a.result.ok &&
            reasonOf(a.result) === "owner_needs_break_glass"
          ) {
            box.checked = false;
            showError(box, w["auth_forbidden.owner_needs_break_glass"]);
            box.focus();
            return;
          }
          if (a.kind === "cancelled") {
            return;
          }
          await d.close();
          if (wrote(a)) {
            notices.show("success", w["users.saved"](u.username));
            await refresh(`user-edit-${String(u.id)}`);
          }
        });
    });
  }

  /** Add user…: an account with no way in until the owner issues it a
   *  temporary password on the server. */
  function addUser(opener: HTMLElement): void {
    notices.clear();
    const d = formDialog({
      title: w["users.addTitle"],
      ...(has("temporary-password") ? { sentence: w["users.addSentence"](has("invites")) } : {}),
      submit: w["users.addSubmit"],
      busy: w["users.addBusy"],
      done: false,
      cancel: w["security.cancel"],
      opener,
      ...life,
    });
    const name = field({
      label: w["users.username"],
      name: "username",
      autocomplete: "off",
      required: { label: w["form.requiredLabel"], help: w["form.requiredHelp"] },
    });
    const [roleField, role] = roleSelect("user");
    d.stack.append(name.root, roleField);
    name.input.addEventListener("input", () => {
      clearError(name.input);
    });
    name.input.focus();

    d.form.addEventListener("submit", () => {
      if (d.busy()) {
        return;
      }
      const username = name.input.value.trim();
      if (username === "") {
        showError(name.input, w["setup.usernameEmpty"]);
        name.input.focus();
        return;
      }
      d.notices.clear();
      void d
        .run(
          () =>
            write(
              "auth.admin_user_create",
              () => client.adminCreateUser({ username, role: role.value }),
              "user-add",
            ),
          (a) => a.kind === "done" && a.result.ok,
        )
        .then(async (got) => {
          if (got === undefined || got.answer.kind === "cancelled") {
            return;
          }
          const made = got.answer;
          if (made.kind === "done" && !made.result.ok) {
            const r = made.result;
            const code = codeOf(r);
            if (code === "auth_username_taken" || code === "auth_username_invalid") {
              showError(
                name.input,
                code === "auth_username_taken" ? w.auth_username_taken : usernameWords(r, w),
              );
              name.input.focus();
              return;
            }
          }
          await d.close();
          if (made.kind !== "done" || !made.result.ok) {
            wrote(made);
            return;
          }
          const u = made.result.data;
          notices.show("success", w["users.added"](u.username));
          await refresh(`user-edit-${String(u.id)}`);
        });
    });
  }

  /** Invite…: the account's name, a role and how long, then the link
   *  shown once. */
  function inviteSomeone(opener: HTMLElement): void {
    notices.clear();
    const d = formDialog({
      title: w["users.inviteTitle"],
      sentence: w["users.inviteSentence"],
      submit: w["users.inviteSubmit"],
      busy: w["users.inviteBusy"],
      done: false,
      cancel: w["security.cancel"],
      opener,
      ...life,
    });
    const name = field({
      label: w["users.username"],
      name: "username",
      autocomplete: "off",
      required: { label: w["form.requiredLabel"], help: w["form.requiredHelp"] },
    });
    const [roleField, role] = roleSelect("user");
    const [lastsField, lasts] = hoursSelect("hours", INVITE_LIFETIMES, INVITE_LIFETIME);
    d.stack.append(name.root, roleField, lastsField);
    name.input.addEventListener("input", () => {
      clearError(name.input);
    });
    name.input.focus();

    d.form.addEventListener("submit", () => {
      if (d.busy()) {
        return;
      }
      const username = name.input.value.trim();
      if (username === "") {
        showError(name.input, w["setup.usernameEmpty"]);
        name.input.focus();
        return;
      }
      d.notices.clear();
      const link = inviteLink(invitePath);
      const request = { username, role: role.value, hours: Number(lasts.value) };
      void d
        .run(
          () => write("auth.admin_invite", () => client.adminInvite(request), "user-invite"),
          (a) => a.kind === "done" && a.result.ok,
        )
        .then(async (got) => {
          if (got === undefined || got.answer.kind === "cancelled") {
            return;
          }
          const a = got.answer;
          if (a.kind === "done" && !a.result.ok) {
            const code = codeOf(a.result);
            if (code === "auth_username_taken" || code === "auth_username_invalid") {
              showError(
                name.input,
                code === "auth_username_taken" ? w.auth_username_taken : usernameWords(a.result, w),
              );
              name.input.focus();
              return;
            }
          }
          await d.close();
          if (a.kind !== "done" || !a.result.ok) {
            wrote(a);
            return;
          }
          link.hash = `token=${encodeURIComponent(a.result.data.token)}`;
          const until = clockIf(a.result.data.expires_at);
          await showSecret(
            {
              title: w["users.inviteShown"],
              line:
                until === undefined ? w["users.inviteLineUntimed"] : w["users.inviteLine"](until),
              label: w["users.inviteLabel"],
              secret: link.href,
            },
            w,
          );
          notices.show("success", w["users.invited"](username));
          await refresh("user-invite");
        });
    });
  }

  /** The role field, `current` chosen; a role outside the library's two is
   *  kept as a choice. */
  function roleSelect(current: string): [HTMLElement, HTMLSelectElement] {
    const roles: readonly string[] = ROLES.includes(current as "admin")
      ? ROLES
      : [...ROLES, current];
    return selectField(
      w["users.role"],
      "role",
      roles.map((r) => [r, w["users.roleOf"](r)] as const),
      current,
    );
  }

  /** A field choosing a number of hours from `choices`. */
  function hoursSelect(
    name: string,
    choices: readonly number[],
    chosen: number,
  ): [HTMLElement, HTMLSelectElement] {
    return selectField(
      w["users.lasts"],
      name,
      choices.map((n) => [String(n), w["users.hours"](n)] as const),
      String(chosen),
    );
  }

  function selectField(
    text: string,
    name: string,
    choices: readonly (readonly [string, string])[],
    chosen: string,
  ): [HTMLElement, HTMLSelectElement] {
    const select = h("select", { class: "cp-input" });
    select.id = accountId(`user-${name}`);
    select.name = name;
    for (const [value, words] of choices) {
      select.append(new Option(words, value, false, value === chosen));
    }
    const root = h("div", { class: "cp-field" });
    const label = h("label", { class: "cp-label" }, text);
    label.htmlFor = select.id;
    const wrap = h("div", { class: "cp-select" });
    wrap.append(select);
    root.append(label, wrap);
    return [root, select];
  }

  /** A checkbox row worded `text`. */
  function choice(text: string, checked: boolean): [HTMLLabelElement, HTMLInputElement] {
    const label = h("label", { class: "cp-list-row" });
    const input = h("input", { class: "cp-checkbox" });
    input.type = "checkbox";
    input.checked = checked;
    const words = h("span", { class: "cp-cell-stack" });
    words.append(h("span", {}, text));
    label.append(input, words);
    return [label, input];
  }

  void people.load();
  return { refresh: () => refresh(), show };
}
