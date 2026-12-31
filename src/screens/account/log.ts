/**
 * log.ts — the security log: one `.cp-table` of what succeeded and what
 * changed, filtered by kind and person, newest or oldest first, paged by
 * the entries' `seq` with Newer and Older, the view held in the address,
 * as docs/guide/screens.md "Security log" says. Account and security
 * shows it for the viewer; an admin's screen mounts it for everyone.
 * @module
 */

import {
  authCode,
  authReason,
  EVENT_KINDS,
  type AuthClient,
  type AuthErr,
  type AuthResult,
  type EventKind,
  type LogEntryView,
  type Right,
  type SecurityLogView,
  type StateResponse,
} from "@cplieger/access";
import { parseInstant } from "@cplieger/httpwire";

import { enhancePill } from "../../core/pill/pill.js";
import { announce, installAnnouncer } from "../../feedback/announce/announce.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { h } from "../../core/tree/tree.js";
import { rowHead } from "./actions.js";
import { genericSignedIn, needsSecure, unsent } from "./answer.js";
import { deviceName } from "./device.js";
import { cell, cellStack, heading, selectBox, table, time, accountId } from "./dom.js";
import { notice } from "../../feedback/notice/notice.js";
import { redrawKeepingFocus } from "./focus.js";
import { screenPart, type Got, type Part } from "./part.js";
import { rightLabel } from "./rights.js";
import {
  needsHttps,
  read,
  retryButton,
  slot,
  untilEnded,
  ENDED,
  type ScreenOptions,
} from "./screen.js";
import { endsSession, leaver, type SignedOutOptions } from "./signed-in.js";
import { wordsOf, type AccountWords } from "./words.js";

/** The calls the log makes. */
type LogClient = Pick<
  AuthClient,
  "adminKeys" | "adminSecurityLog" | "adminUsers" | "keys" | "rights"
>;
type LogQuery = NonNullable<Parameters<AuthClient["adminSecurityLog"]>[0]>;

/** The app's words for a kind, its own (`<app>.<name>`) or one of
 *  access's it words differently. */
export type LogKinds = Readonly<Record<string, string | ((entry: LogEntryView) => string)>>;

/** What the log takes, mounted alone or inside Account and security. */
export interface LogOptions {
  /** The app's words per kind, read before the library's. */
  readonly kinds?: LogKinds;
  /** Entries a page holds. Default 50, at most 499; a value that is not
   *  finite throws a `RangeError` at mount. */
  readonly limit?: number;
  /**
   * Writes the view into the address: `order=oldest`, `kind`, `user`,
   * `by_key`, and
   * `before` or `after` a `seq`. `replace` is true when the view corrects
   * an address: one that named no page, or a newest-first `after` that
   * reached the newest end, which is the first page. Default:
   * `history.pushState`, or `replaceState`, keeping every other parameter.
   */
  readonly onQuery?: (params: URLSearchParams, replace: boolean) => void;
}

export interface SecurityLogOptions extends ScreenOptions, SignedOutOptions, LogOptions {
  /** The app's `@cplieger/access` client. */
  readonly client: LogClient;
  /** The heading's level. Default 2. */
  readonly level?: number;
  /** The app's `state()` answer, whose `oidc_provider` names "Signed in
   *  with Authelia". Default: "single sign-on". */
  readonly state?: StateResponse;
  /** Only the entries about this account, with no Account filter. */
  readonly user?: number;
  /** The signed-in person's id: their entries read "You". */
  readonly viewer?: number;
}

export interface SecurityLogScreen {
  /** Reads the page shown again, from the same bound. When that page is the
   *  log's newest end, it says how many of the entries it draws were written
   *  since. During a read it waits for that read, and the calls made
   *  meanwhile share one. */
  refresh(): Promise<void>;
  /** Shows the view a query names, as Back does. The log follows
   *  `popstate` itself unless the host passes `onQuery`. */
  show(search: string): void;
}

/** What the log reads from its screen. */
export interface LogCtx {
  readonly client: LogClient;
  readonly w: AccountWords;
  readonly provider: string;
  readonly options: LogOptions;
  readonly search: string;
  readonly user: number | undefined;
  readonly viewer: number | undefined;
  /** The app has one person, so no call answers who the others are. */
  readonly single?: boolean;
  readonly life: { readonly signal?: AbortSignal };
  /** What people and keys may do, for the entries that name it. Absent: the
   *  log reads it. */
  readonly rights?: readonly Right[];
  /** Ends the screen when a refusal says it cannot go on; true when it did. */
  readonly over: (r: AuthErr) => boolean;
  /** Runs instead of the refusal's notice when the viewer may not read
   *  the log. */
  readonly forbidden?: () => void;
}

const KEYS = ["order", "kind", "user", "by_key", "before", "after"] as const;

/** A page of the log as drawn. */
interface Page {
  /** The view it was read for. */
  readonly view: View;
  /** The answer whose counts it shows. */
  readonly log: SecurityLogView;
  readonly entries: readonly LogEntryView[];
  readonly past: boolean;
  readonly future: boolean;
  /** How many entries arrived since the page drawn before it, said as it
   *  draws. */
  readonly arrived: number;
}

interface View {
  readonly order: "newest" | "oldest";
  readonly kind?: string;
  readonly user?: number;
  /** Only what this API key did. */
  readonly key?: number;
  readonly before?: number;
  readonly after?: number;
}

/** access's kinds in the session class (its docs/security-log.md); every
 *  other is a change. */
const SESSION_KINDS: readonly EventKind[] = [
  "signed_in",
  "stepped_up",
  "session_revoked",
  "browser_forgotten",
  "second_factor_failed",
  "temporary_password_used",
  "oidc_not_admitted",
];
/** access tells it to the app and keeps no entry of it. */
const UNLOGGED: EventKind = "sessions_expired";

// access's rule for a kind: a library kind, or an app's `<app>.<name>`.
const KIND = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
const SEQ = /^[1-9]\d{0,15}$/;
// access's MaxLogPage: a page asks for one entry more than it shows.
const MAX_READ = 500;
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
// A row's time is two short lines, so the When column stays narrow.
const DAY: Intl.DateTimeFormatOptions = { dateStyle: "medium" };
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

/** A positive whole number the address holds, below the top of JSON's
 *  exact range, so a page's probe one past its bound stays in access's. */
function seqOf(value: string | null): number | undefined {
  return value !== null && SEQ.test(value) && Number(value) < Number.MAX_SAFE_INTEGER
    ? Number(value)
    : undefined;
}

function viewOf(search: string, fixedUser: boolean): View {
  const p = new URLSearchParams(search);
  const kind = p.get("kind");
  const user = fixedUser ? undefined : seqOf(p.get("user"));
  const key = seqOf(p.get("by_key"));
  const before = seqOf(p.get("before"));
  const after = before === undefined ? seqOf(p.get("after")) : undefined;
  return {
    order: p.get("order") === "oldest" ? "oldest" : "newest",
    ...(kind !== null && kind.length <= 64 && KIND.test(kind) ? { kind } : {}),
    ...(user === undefined ? {} : { user }),
    ...(key === undefined ? {} : { key }),
    ...(before === undefined ? {} : { before }),
    ...(after === undefined ? {} : { after }),
  };
}

function paramsOf(v: View): URLSearchParams {
  const p = new URLSearchParams();
  if (v.order === "oldest") {
    p.set("order", "oldest");
  }
  if (v.kind !== undefined) {
    p.set("kind", v.kind);
  }
  if (v.user !== undefined) {
    p.set("user", String(v.user));
  }
  if (v.key !== undefined) {
    p.set("by_key", String(v.key));
  }
  if (v.before !== undefined) {
    p.set("before", String(v.before));
  }
  if (v.after !== undefined) {
    p.set("after", String(v.after));
  }
  return p;
}

/** This page's address with the log's parameters set to `params`. */
function addressOf(params: URLSearchParams): URL {
  const url = new URL(location.href);
  for (const k of KEYS) {
    url.searchParams.delete(k);
  }
  for (const [k, v] of params) {
    url.searchParams.set(k, v);
  }
  return url;
}

const writeAddress = (params: URLSearchParams, replace: boolean): void => {
  const url = addressOf(params);
  if (replace) {
    history.replaceState(history.state, "", url);
  } else {
    history.pushState(history.state, "", url);
  }
};

/** `v` with no page bound: its first page. */
const first = (v: View): View => ({
  order: v.order,
  ...(v.kind === undefined ? {} : { kind: v.kind }),
  ...(v.user === undefined ? {} : { user: v.user }),
  ...(v.key === undefined ? {} : { key: v.key }),
});

/** Fills `region` with the security log under its own heading. */
export function mountSecurityLog(
  region: HTMLElement,
  options: SecurityLogOptions,
): SecurityLogScreen {
  const w = wordsOf(options.words);
  // A signal of the screen's own: a host listener that stops the abort
  // event cannot keep the end from the screen's waits.
  const life = options.signal === undefined ? {} : { signal: AbortSignal.any([options.signal]) };
  const leave = leaver(options);
  installAnnouncer(life);
  const root = h("section", { class: "cp-stack" });
  const headline = heading(options.level ?? 2, w["log.title"]);
  headline.tabIndex = -1;
  root.setAttribute("aria-labelledby", headline.id);
  const body = h("div", { class: "cp-stack" });
  root.append(headline, body);
  region.replaceChildren(root);
  return drawLog(
    {
      client: options.client,
      w,
      provider: options.state?.oidc_provider ?? w.provider,
      options,
      search: options.search ?? location.search,
      user: options.user,
      viewer: options.viewer,
      life,
      over: (r) => {
        if (needsSecure(r)) {
          region.replaceChildren(needsHttps(options.state?.https_origin, w["signIn.app"], w));
          return true;
        }
        return endsSession(r, leave);
      },
    },
    body,
    headline,
  );
}

/** Fills `body` with the log, named by `title`, which takes focus after a
 *  page change. */
export function drawLog(
  ctx: LogCtx,
  body: HTMLElement,
  title: HTMLHeadingElement,
): SecurityLogScreen {
  const { w, client } = ctx;
  const signal = ctx.life.signal;
  const ended = (): boolean => signal?.aborted === true;
  const asked = ctx.options.limit ?? 50;
  if (!Number.isFinite(asked)) {
    throw new RangeError(`limit ${String(asked)} is not a finite number`);
  }
  const limit = Math.min(MAX_READ - 1, Math.max(1, Math.trunc(asked)));
  const onQuery = ctx.options.onQuery ?? writeAddress;
  const kinds = ctx.options.kinds ?? {};
  const fixed = ctx.user !== undefined;
  const how = (method: string): string => w["security.method"](method, ctx.provider);

  const notices = slot(h("div"), title);
  notices.root.dataset["part"] = "notice";
  const filters = h("div", { class: "cp-cluster" });
  filters.dataset["part"] = "filters";
  const counts = h("p", { class: "cp-meta" });
  counts.dataset["part"] = "counts";
  const evicted = h("div");
  evicted.dataset["part"] = "evicted";
  const content = h("div", { class: "cp-stack" });
  content.dataset["part"] = "log";
  const help = h("p", { class: "cp-help" }, w["log.help"]);
  const whole = [filters, notices.root, counts, evicted, content, help];
  body.replaceChildren(...whole);

  let view = viewOf(ctx.search, fixed);
  const people = new Map<number, string>();
  let label = rightLabel(ctx.rights ?? []);

  /** `username` is what they were called at the entry, all that is left of
   *  somebody deleted since. */
  const nameOf = (id: number, username: string | undefined): string =>
    id === ctx.viewer ? w["log.you"] : (people.get(id) ?? username ?? w["log.person"](id));

  const kindWords = (e: LogEntryView): string | undefined => {
    if (Object.hasOwn(kinds, e.kind)) {
      const own = kinds[e.kind];
      return typeof own === "function" ? own(e) : own;
    }
    return w["log.kind"](e, how, label);
  };

  const kindLabel = (kind: string): string =>
    kindWords({ seq: 0, at: "", occurred_at: "", class: "change", kind, actor: {} }) ?? kind;

  // The filters ------------------------------------------------------------

  const kindSelect = h("select", { class: "cp-input" });
  kindSelect.id = accountId("log-kind");
  kindSelect.append(new Option(w["log.everyKind"], ""));
  const groups: [string, readonly string[]][] = [
    [
      w["log.groupOf"]("change"),
      EVENT_KINDS.map((k) => k.kind).filter((k) => k !== UNLOGGED && !SESSION_KINDS.includes(k)),
    ],
    [w["log.groupOf"]("session"), SESSION_KINDS],
    [w["log.appKinds"], Object.keys(kinds).filter((k) => k.includes(".") && KIND.test(k))],
  ];
  for (const [name, list] of groups) {
    if (list.length === 0) {
      continue;
    }
    const group = h("optgroup");
    group.label = name;
    for (const k of list) {
      group.append(new Option(kindLabel(k), k));
    }
    kindSelect.append(group);
  }
  kindSelect.addEventListener(
    "change",
    () => {
      const { kind: _, ...rest } = first(view);
      void go(kindSelect.value === "" ? rest : { ...rest, kind: kindSelect.value });
    },
    ctx.life,
  );
  filters.append(selectBox(w["log.filterKind"], kindSelect));

  const personSelect = h("select", { class: "cp-input" });
  personSelect.id = accountId("log-person");
  personSelect.addEventListener(
    "change",
    () => {
      const { user: _, ...rest } = first(view);
      const user = seqOf(personSelect.value);
      void go(user === undefined ? rest : { ...rest, user });
    },
    ctx.life,
  );
  const personField = selectBox(w["log.filterPerson"], personSelect);

  const keySelect = h("select", { class: "cp-input" });
  keySelect.id = accountId("log-key");
  keySelect.addEventListener(
    "change",
    () => {
      const { key: _, ...rest } = first(view);
      const key = seqOf(keySelect.value);
      void go(key === undefined ? rest : { ...rest, key });
    },
    ctx.life,
  );
  keySelect.append(new Option(w["log.anyKey"], ""));
  const keyField = selectBox(w["log.filterKey"], keySelect);
  /** The API keys there are have been read. */
  let isKeysRead = false;

  const order = h("div", { class: "cp-segmented" });
  order.setAttribute("role", "radiogroup");
  order.setAttribute("aria-label", w["log.order"]);
  const orderName = accountId("log-order");
  const radios = (["newest", "oldest"] as const).map((value) => {
    const radio = h("input");
    radio.type = "radio";
    radio.name = orderName;
    radio.value = value;
    const l = h("label");
    l.append(radio, w[value === "newest" ? "log.newestFirst" : "log.oldestFirst"]);
    order.append(l);
    radio.addEventListener(
      "change",
      () => {
        if (radio.checked) {
          void go({ ...first(view), order: value });
        }
      },
      ctx.life,
    );
    return radio;
  });
  filters.append(order);
  enhancePill(order, ctx.life);

  const syncFilters = (): void => {
    kindSelect.value = view.kind ?? "";
    if (kindSelect.value !== (view.kind ?? "")) {
      // A kind the list does not hold, such as one a newer server logs.
      kindSelect.append(new Option(view.kind ?? "", view.kind ?? ""));
      kindSelect.value = view.kind ?? "";
    }
    personSelect.value = view.user === undefined ? "" : String(view.user);
    const key = view.key === undefined ? "" : String(view.key);
    keySelect.value = key;
    if (key !== "" && keySelect.value !== key) {
      // An API key that is revoked since did what it did all the same.
      keySelect.append(
        new Option(w[isKeysRead ? "keys.revokedParent" : "users.keyName"](Number(key)), key),
      );
      keySelect.value = key;
      order.before(keyField);
    }
    for (const r of radios) {
      r.checked = r.value === view.order;
    }
  };

  /** Who the entries name, and what the rights they name are called. */
  const readNames = async (): Promise<void> => {
    const names = await untilEnded(
      () =>
        Promise.all([
          fixed || ctx.single === true ? undefined : read(() => client.adminUsers()),
          ctx.rights === undefined ? read(() => client.rights()) : undefined,
          fixed
            ? undefined
            : read(() => (ctx.single === true ? client.keys() : client.adminKeys())),
        ]),
      signal,
    );
    if (names === ENDED || ended()) {
      return;
    }
    const [got, rights, keys] = names;
    if (rights?.ok === true) {
      label = rightLabel(rights.data);
    }
    isKeysRead = keys?.ok === true;
    if (keys?.ok === true && (keys.data.length > 0 || view.key !== undefined)) {
      keySelect.replaceChildren(
        new Option(w["log.anyKey"], ""),
        ...keys.data
          .map((k) => new Option(w["log.keyOf"](k.label, k.username), String(k.id)))
          .sort((a, b) => a.text.localeCompare(b.text)),
      );
      order.before(keyField);
      syncFilters();
    }
    if (got?.ok !== true) {
      return;
    }
    for (const p of got.data) {
      people.set(
        p.id,
        p.display_name !== undefined && p.display_name !== "" ? p.display_name : p.username,
      );
    }
    personSelect.replaceChildren(new Option(w["log.everyone"], ""));
    for (const [id, name] of [...people].sort((a, b) => a[1].localeCompare(b[1]))) {
      personSelect.append(new Option(name, String(id)));
    }
    if (people.size > 0) {
      (keyField.isConnected ? keyField : order).before(personField);
      syncFilters();
    }
  };

  // Reading ----------------------------------------------------------------

  const query = (v: View, extra: LogQuery = {}): Promise<AuthResult<SecurityLogView>> =>
    read(() =>
      client.adminSecurityLog({
        limit: limit + 1,
        ...(v.kind === undefined ? {} : { kind: [v.kind] }),
        ...(ctx.user === undefined
          ? v.user === undefined
            ? {}
            : { user: v.user }
          : { user: ctx.user }),
        ...(v.key === undefined ? {} : { actorKey: v.key }),
        ...extra,
      }),
    );

  const ordered = (list: readonly LogEntryView[], order: View["order"]): LogEntryView[] =>
    list.toSorted((a, b) => (order === "newest" ? b.seq - a.seq : a.seq - b.seq));

  /** The page `v` names. It asks for one entry more than it shows, so the
   *  side it reads toward has a next page exactly when that entry came. A
   *  bounded page asks beside it for one entry past its bound's other side,
   *  which the size limit's pruning or a bound past the newest may empty. A
   *  read past the end, or a newest-first page at the newest end, is
   *  answered by reading the first page, so its rows, `past` and `future`
   *  come from that read; the address is corrected while `v` is the view.
   *  The view's own bounds are left out of its page, and access's are part
   *  of it. */
  const pageOf = async (v: View): Promise<Got<Page>> => {
    // Nothing is before the first entry, and access refuses a bound of 0.
    if (v.before === 1) {
      return firstPage(v);
    }
    const ascending = v.after !== undefined || (v.before === undefined && v.order === "oldest");
    // Both probes go once access's log read answers its cursors (its List
    // shape).
    const [got, older, newer] = await Promise.all([
      query(v, {
        ...(ascending ? { sort: "seq" } : {}),
        ...(v.before === undefined ? {} : { seqTo: v.before - 1 }),
        ...(v.after === undefined ? {} : { seqFrom: v.after + 1 }),
      }),
      v.after === undefined ? undefined : query(v, { seqTo: v.after, limit: 1 }),
      v.before === undefined ? undefined : query(v, { seqFrom: v.before, limit: 1 }),
      namesRead,
    ]);
    if (!got.ok) {
      return got;
    }
    if (older?.ok === false) {
      return older;
    }
    if (newer?.ok === false) {
      return newer;
    }
    const page = got.data.entries;
    const more = page.length > limit;
    const newestEnd =
      v.order === "newest" &&
      ((v.after !== undefined && !more) || newer?.data.entries.length === 0);
    if (newestEnd || (page.length === 0 && (v.before !== undefined || v.after !== undefined))) {
      return firstPage(v);
    }
    const shown = ordered(page, ascending ? "oldest" : "newest").slice(0, limit);
    return {
      ok: true,
      data: {
        view: v,
        log: got.data,
        entries: ordered(shown, v.order),
        past: older === undefined ? !ascending && more : older.data.entries.length > 0,
        future: ascending ? more : newer !== undefined && newer.data.entries.length > 0,
        arrived: 0,
      },
    };
  };

  /** `v`'s first page, for a bound that names none. */
  const firstPage = async (v: View): Promise<Got<Page>> => {
    if (ended()) {
      return unsent("not_run");
    }
    const at = first(v);
    if (view === v) {
      view = at;
      syncFilters();
      onQuery(paramsOf(at), true);
    }
    // The host's onQuery can end the screen.
    return ended() ? unsent("not_run") : pageOf(at);
  };

  /** `p` read again; `p` itself when nothing it shows changed. `arrived`
   *  counts the entries it draws that are newer than any `p` drew, only when
   *  `p` reached the newest end: on any other page the size limit's pruning
   *  shifts older entries in. */
  const since = async (p: Page): Promise<Got<Page>> => {
    const got = await pageOf(p.view);
    if (!got.ok) {
      return got;
    }
    const n = got.data;
    if (n.view === p.view && same(n, p)) {
      return { ok: true, data: p };
    }
    const top = p.entries.reduce((m, e) => Math.max(m, e.seq), 0);
    const arrived = p.future ? 0 : n.entries.filter((e) => e.seq > top).length;
    return { ok: true, data: { ...n, arrived } };
  };

  // Paging and refreshing build on the page drawn, so one read follows
  // another; a page of another view is read whole.
  const part: Part<Page> = screenPart<Page>({
    content,
    scope: body,
    heading: title,
    busy: body,
    notices,
    signal,
    follows: true,
    // `since` answers the page drawn when nothing it shows changed.
    unchanged: (p, drawn) => p === drawn,
    read: (): Promise<Got<Page>> => {
      const p = part.drawn();
      return p?.view === view ? since(p) : pageOf(view);
    },
    refused: (r, again) => {
      refused(r, again);
    },
    draw: (p) => {
      draw(p);
    },
  });

  const go = async (
    next: View,
    o: { readonly replace?: boolean; readonly focus?: boolean } = {},
  ): Promise<void> => {
    view = next;
    syncFilters();
    onQuery(paramsOf(next), o.replace === true);
    await part.load(o.focus === true ? null : undefined);
  };

  const refused = (r: AuthErr, again: () => void): void => {
    if (ctx.over(r)) {
      return;
    }
    switch (authCode(r)) {
      case "auth_right_required":
        if (ctx.forbidden === undefined) {
          redrawKeepingFocus(body, title, () => {
            body.replaceChildren(notices.root);
          });
          notices.show("danger", w["log.forbidden"]);
        } else {
          ctx.forbidden();
        }
        return;
      case "bad_query":
        if (authReason(r) === "log_kind") {
          notices.show("warning", w["log.unknownKind"], button(w["log.clear"], cleared));
          return;
        }
        notices.show(
          "warning",
          w["log.badPage"],
          button(w["log.newest"], () => void go(first(view))),
        );
        return;
      default: {
        const said = genericSignedIn(r, w);
        notices.show(said.tone, said.text, retryButton(w["generic.retry"], again));
      }
    }
  };

  const cleared = (): void => {
    void go({ order: view.order });
  };

  // Drawing ----------------------------------------------------------------

  const draw = (p: Page): void => {
    if (!content.isConnected) {
      body.replaceChildren(...whole);
    }
    const page = p.log;
    const fmt = new Intl.NumberFormat();
    const count = (c: string): number => page.classes.find((x) => x.class === c)?.count ?? 0;
    counts.textContent = w["log.counts"](fmt.format(count("change")), fmt.format(count("session")));
    const removed = page.classes.reduce((n, c) => n + c.evicted, 0);
    evicted.replaceChildren(
      ...(removed > 0 ? [notice("neutral", w["log.evicted"](fmt.format(removed)))] : []),
    );
    if (p.arrived > 0) {
      announce(w["log.arrived"](p.arrived));
    }
    if (p.entries.length === 0) {
      content.replaceChildren(empty(p.view));
      return;
    }
    const t = table(
      title,
      [
        { text: w["log.when"] },
        { text: w["log.what"] },
        ...(fixed ? [] : [{ text: w["log.account"], priority: "mid" as const }]),
        { text: w["log.who"] },
        { text: w["log.where"], priority: "low" },
        { text: w["log.type"], priority: "low" },
      ],
      w["table.scroll"],
    );
    for (const e of p.entries) {
      const tr = h("tr");
      tr.dataset["seq"] = String(e.seq);
      const what = kindWords(e);
      const where = cell();
      where.dataset["priority"] = "low";
      if (e.ip !== undefined && e.ip !== "") {
        where.append(h("span", { class: "cp-mono" }, e.ip));
      }
      const type = cell(h("span", { class: "cp-chip" }, w["log.classOf"](e.class)));
      type.dataset["priority"] = "low";
      tr.append(
        rowHead(cellStack(time(e.occurred_at, DAY), time(e.occurred_at, CLOCK))),
        cell(what ?? asSent(e)),
      );
      if (!fixed) {
        const about = cell(e.user_id === undefined ? "" : nameOf(e.user_id, e.username));
        about.dataset["priority"] = "mid";
        tr.append(about);
      }
      tr.append(who(e), where, type);
      t.body.append(tr);
    }
    t.root.append(pager(p));
    content.replaceChildren(t.root);
  };

  const who = (e: LogEntryView): HTMLTableCellElement => {
    const a = e.actor;
    if (a.out_of_band !== undefined && a.out_of_band !== "") {
      return cell(w["log.outOfBand"](a.out_of_band));
    }
    if (a.key_id !== undefined) {
      const name = w["log.key"](a.label);
      return cell(
        a.key_suffix === undefined || a.key_suffix === ""
          ? name
          : cellStack(name, h("span", { class: "cp-mono" }, `…${a.key_suffix}`)),
      );
    }
    // A sign-in's entries name the browser of the session it made, and no
    // person: that is the account the entry is about.
    const [person, username] =
      a.user_id === undefined
        ? [(a.user_agent ?? "") === "" ? undefined : e.user_id, e.username]
        : [a.user_id, a.username];
    if (person !== undefined) {
      const name = nameOf(person, username);
      const named = (a.label ?? "") !== "" || (a.user_agent ?? "") !== "";
      return cell(named ? cellStack(name, deviceName(a, w)) : name);
    }
    return cell(w["log.nobody"]);
  };

  const pager = ({ view: v, entries, past, future }: Page): HTMLElement => {
    const nav = h("nav", { class: "cp-pager" });
    nav.setAttribute("aria-label", w["log.pages"]);
    const times = entries
      .map((e) => e.occurred_at)
      .toSorted((a, b) => parseInstant(a) - parseInstant(b));
    const from = times[0];
    const to = times[times.length - 1];
    nav.append(
      h(
        "span",
        {},
        from === undefined || to === undefined
          ? ""
          : w["log.range"](time(from, WHEN).textContent, time(to, WHEN).textContent),
      ),
    );
    const seqs = entries.map((e) => e.seq);
    const low = Math.min(...seqs);
    const high = Math.max(...seqs);
    const base = first(v);
    const toPast = past ? { ...base, before: low } : undefined;
    const toFuture = future ? { ...base, after: high } : undefined;
    const links =
      v.order === "newest"
        ? [link(w["log.newer"], toFuture, "newer"), link(w["log.older"], toPast, "older")]
        : [link(w["log.earlier"], toPast, "older"), link(w["log.later"], toFuture, "newer")];
    nav.append(...links);
    return nav;
  };

  const link = (text: string, to: View | undefined, side: string): HTMLAnchorElement => {
    const a = h("a", { class: "cp-button" }, text);
    a.dataset["variant"] = "quiet";
    a.dataset["size"] = "sm";
    a.dataset["part"] = side;
    a.dataset["cpAction"] = `log-${side}`;
    if (to === undefined) {
      // A link with no href has no role to carry aria-disabled (ARIA 1.2).
      a.setAttribute("role", "link");
      a.setAttribute("aria-disabled", "true");
      return a;
    }
    const url = addressOf(paramsOf(to));
    a.href = url.pathname + url.search + url.hash;
    a.addEventListener(
      "click",
      (ev) => {
        if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) {
          return;
        }
        ev.preventDefault();
        void go(to, { focus: true });
      },
      ctx.life,
    );
    return a;
  };

  const empty = (v: View): HTMLElement => {
    const box = h("div", { class: "cp-empty" });
    const filtered = v.kind !== undefined || v.user !== undefined || v.key !== undefined;
    box.append(glyph("history"), h("p", {}, w[filtered ? "log.emptyFiltered" : "log.empty"]));
    if (filtered) {
      box.append(button(w["log.clear"], cleared));
    }
    return box;
  };

  function button(text: string, run: () => void): HTMLButtonElement {
    const b = h("button", { class: "cp-button" }, text);
    b.type = "button";
    b.addEventListener("click", run, { once: true, ...ctx.life });
    return b;
  }

  const show = (search: string): void => {
    const next = viewOf(search, fixed);
    if (paramsOf(next).toString() !== paramsOf(view).toString()) {
      view = next;
      syncFilters();
      void part.load();
    }
  };
  if (ctx.options.onQuery === undefined) {
    window.addEventListener(
      "popstate",
      () => {
        show(location.search);
      },
      ctx.life,
    );
  }

  syncFilters();
  const namesRead = readNames();
  void part.load();
  return {
    refresh: async () => {
      await part.refresh();
    },
    show,
  };
}

/** Whether two pages of one view show the same entries, sides and counts. */
function same(a: Page, b: Page): boolean {
  const counts = (p: Page): string =>
    p.log.classes.map((c) => `${c.class}:${String(c.count)}:${String(c.evicted)}`).join();
  return (
    a.past === b.past &&
    a.future === b.future &&
    a.entries.length === b.entries.length &&
    a.entries.every((e, i) => e.seq === b.entries[i]?.seq) &&
    counts(a) === counts(b)
  );
}

/** A kind with no words, as sent, with the app's detail under it. */
function asSent(e: LogEntryView): HTMLElement {
  const code = h("span", { class: "cp-mono" }, e.kind);
  return e.detail === undefined || e.detail === "" ? code : cellStack(code, e.detail);
}
