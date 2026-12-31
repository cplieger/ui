import type {
  AuthClient,
  LogEntryView,
  SecurityLogView,
  Settled,
  StateResponse,
} from "@cplieger/access";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { mountSecurityLog, type SecurityLogOptions } from "./log.js";
import {
  ALICE_USER,
  BACKUP,
  counting,
  everyMethod,
  Fake,
  meWith,
  MIKA,
  noSSO,
  ok,
  plainPage,
  refuse,
} from "./test-helpers/fake.js";
import { mount as mountScreen, useScreen } from "./test-helpers/security.js";
import { nextTask } from "./test-helpers/task.js";

type LogQuery = NonNullable<Parameters<AuthClient["adminSecurityLog"]>[0]>;

useScreen();

let life = new AbortController();
afterEach(() => {
  life.abort();
  life = new AbortController();
});

const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

const entry = (seq: number, rest: Partial<LogEntryView> = {}): LogEntryView => ({
  seq,
  at: `2026-11-${String(10 + (seq % 10)).padStart(2, "0")}T10:00:00Z`,
  occurred_at: `2026-11-${String(10 + (seq % 10)).padStart(2, "0")}T10:00:00Z`,
  class: "change",
  kind: "password_changed",
  user_id: 2,
  actor: { user_id: 2 },
  ...rest,
});

/** access's security-log route over `log` (its docs/security-log.md): every
 *  filter matches, `seqFrom` and `seqTo` are part of the page, newest first
 *  unless `sort` is "seq", at most `limit` entries (above 500 refused), a
 *  bound of 0 or past JSON's exact range refused, and every class's counts. */
function server(log: readonly LogEntryView[], evicted = 0) {
  return (q: LogQuery = {}): Settled<SecurityLogView> => {
    if ((q.limit ?? 50) > 500) {
      return refuse(400, "bad_query", "log_limit") as Settled<SecurityLogView>;
    }
    const bounds = [q.seqFrom ?? 1, q.seqTo ?? 1];
    if (bounds.some((b) => b < 1 || b > Number.MAX_SAFE_INTEGER)) {
      return refuse(400, "bad_query", "log_range") as Settled<SecurityLogView>;
    }
    const match = log.filter(
      (e) =>
        (q.kind === undefined || q.kind.includes(e.kind)) &&
        (q.user === undefined || e.user_id === q.user) &&
        (q.seqFrom === undefined || e.seq >= q.seqFrom) &&
        (q.seqTo === undefined || e.seq <= q.seqTo),
    );
    const sorted = match.toSorted((a, b) => (q.sort === "seq" ? a.seq - b.seq : b.seq - a.seq));
    const count = (c: string): number => log.filter((e) => e.class === c).length;
    return ok({
      entries: sorted.slice(0, q.limit ?? 50),
      classes: [
        { class: "change", count: count("change"), evicted },
        { class: "session", count: count("session"), evicted: 0 },
      ],
    });
  };
}

const range = (from: number, to: number): LogEntryView[] =>
  Array.from({ length: to - from + 1 }, (_, i) => entry(from + i));

interface Mounted {
  readonly fake: Fake;
  readonly region: HTMLElement;
  readonly queries: string[];
  readonly refresh: () => Promise<void>;
}

function mount(fake: Fake, options: Partial<Omit<SecurityLogOptions, "client">> = {}): Mounted {
  const region = document.createElement("div");
  document.body.append(region);
  const queries: string[] = [];
  const screen = mountSecurityLog(region, {
    client: fake.client,
    search: "",
    viewer: 1,
    onQuery: (p) => {
      queries.push(p.toString());
    },
    signal: life.signal,
    ...options,
  });
  return { fake, region, queries, refresh: () => screen.refresh() };
}

const rows = (region: HTMLElement): Promise<HTMLTableRowElement[]> =>
  vi.waitFor(() => {
    const r = [...region.querySelectorAll<HTMLTableRowElement>("tbody tr")];
    expect(r.length).toBeGreaterThan(0);
    return r;
  });

const seqs = (r: readonly HTMLTableRowElement[]): number[] =>
  r.map((x) => Number(x.dataset["seq"]));
const asked = (fake: Fake): (LogQuery | undefined)[] =>
  fake.named("adminSecurityLog").map((c) => c.args[0] as LogQuery | undefined);
const pagerLink = (region: HTMLElement, text: string): HTMLAnchorElement => {
  const a = [...region.querySelectorAll<HTMLAnchorElement>(".cp-pager a")].find(
    (x) => x.textContent === text,
  );
  expect(a, text).toBeDefined();
  return a!;
};
const said = (politeness: "polite" | "assertive"): string =>
  document.querySelector(`body > [data-cp-live-regions] [data-cp-politeness='${politeness}']`)
    ?.textContent ?? "";
const noticeText = (region: HTMLElement): string =>
  region.querySelector("[data-part='notice'] .cp-notice [data-part='body']")?.textContent ?? "";

describe("mountSecurityLog: the table", () => {
  it("names the provider from the state it is given, and says single sign-on with none", async () => {
    const log = [entry(10, { class: "session", kind: "signed_in", method: "oidc", user_id: 1 })];
    const what = async (state: StateResponse): Promise<string> => {
      const { region } = mount(new Fake().always("adminSecurityLog", server(log)), { state });
      const [row] = await rows(region);
      const text = row?.cells[1]?.textContent ?? "";
      region.remove();
      return text;
    };
    expect(await what({ ...everyMethod, oidc_provider: "Okta" })).toBe("Signed in with Okta");
    expect(await what(noSSO(everyMethod))).toBe("Signed in with single sign-on");
  });

  it("lists entries newest first with what, about whom, who and from where", async () => {
    const log = [
      entry(10, {
        class: "session",
        kind: "signed_in",
        method: "passkey",
        user_id: 1,
        ip: "192.0.2.10",
        actor: { user_id: 1, user_agent: FIREFOX },
      }),
      entry(11, {
        kind: "key_revoked",
        user_id: 1,
        actor: { user_id: 1, key_id: 14, label: "ci", key_suffix: "q2Z" },
      }),
      entry(12, {
        kind: "user_created",
        added: ["view", "delete"],
        user_id: 3,
        actor: { out_of_band: "socket" },
      }),
      entry(13, { kind: "method_locked", method: "password", actor: {} }),
    ];
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region } = mount(fake);
    const r = await rows(region);
    expect(seqs(r)).toEqual([13, 12, 11, 10]);
    const heads = [...region.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["When", "What", "Account", "Who", "From where", "Type"]);
    const text = (row: HTMLTableRowElement): string[] => [...row.cells].map((c) => c.textContent);
    expect(text(r[3]!)).toEqual([
      expect.any(String),
      "Signed in with a passkey",
      "You",
      "YouFirefox on Linux",
      "192.0.2.10",
      "Session",
    ]);
    expect(r[3]!.cells[0]!.querySelector("time")?.dateTime).toBe("2026-11-10T10:00:00.000Z");
    expect(r[3]!.cells[4]!.querySelector(".cp-mono")).not.toBeNull();
    expect(text(r[2]!).slice(1, 4)).toEqual(["API key revoked", "You", "API key ci…q2Z"]);
    expect(text(r[1]!).slice(1, 4)).toEqual([
      "Account created with View, Delete releases",
      "Person 3",
      "The app's own command",
    ]);
    expect(text(r[0]!)[1]).toBe(
      "Password sign-in turned off after too many failed attempts from unknown devices",
    );
    expect(text(r[0]!)[3]).toBe("The app");
    expect(region.querySelector("[data-part='counts']")?.textContent).toBe(
      "The log holds 3 changes and 1 session entries.",
    );
    expect(region.textContent).toContain("Failed sign-ins are not recorded.");
    // The pill sets its place through the CSSOM, which a strict policy allows.
    expect(region.querySelectorAll("[style]:not(.cp-pill)")).toHaveLength(0);
  });

  it("names the person of a sign-in, whose entry names only the browser, and the app of one with neither", async () => {
    const log = [
      entry(1, { class: "session", kind: "method_locked", method: "password", actor: {} }),
      entry(2, {
        class: "session",
        kind: "signed_in",
        method: "password",
        user_id: 1,
        actor: { user_agent: FIREFOX },
      }),
    ];
    const { region } = mount(new Fake().always("adminSecurityLog", server(log)));
    expect((await rows(region)).map((r) => r.cells[3]?.textContent)).toEqual([
      "YouFirefox on Linux",
      "The app",
    ]);
  });

  it("names somebody deleted since by what they were called at the entry", async () => {
    const log = [
      entry(1, { user_id: 8, username: "sam@home", actor: { user_id: 9, username: "kim@home" } }),
      entry(2, { user_id: 1, username: "old@home", actor: { user_id: 8 } }),
      entry(3, {
        class: "session",
        kind: "signed_in",
        user_id: 8,
        username: "sam@home",
        actor: { user_agent: FIREFOX },
      }),
    ];
    const { region } = mount(new Fake().always("adminSecurityLog", server(log)));
    const named = (await rows(region)).map((r) => [
      r.cells[2]?.textContent,
      r.cells[3]?.textContent,
    ]);
    expect(named).toEqual([
      ["sam@home", "sam@homeFirefox on Linux"],
      ["You", "Person 8"],
      ["sam@home", "kim@home"],
    ]);
  });

  it("says what a renamed account was called, and why a browser was forgotten", async () => {
    const log = [
      entry(1, { kind: "user_renamed", former_name: "sam@home", username: "sami@home" }),
      entry(2, { kind: "user_renamed" }),
      entry(3, { kind: "browser_forgotten", class: "session", session_ids: ["s1"] }),
      entry(4, { kind: "browser_forgotten", class: "session", detail: "failures", actor: {} }),
      ...["refused", "not_admitted", "unreachable"].map((detail, nth) =>
        entry(40 + nth, { kind: "provider_withdrew", detail, actor: {} }),
      ),
    ];
    const { region } = mount(new Fake().always("adminSecurityLog", server(log)));
    expect((await rows(region)).map((r) => r.cells[1]?.textContent)).toEqual([
      "No answer from single sign-on about them for a week",
      "Admitted no more by the app's rule for single sign-on",
      "Let in no more by single sign-on",
      "Browser forgotten after too many failed attempts",
      "Browser forgotten",
      "Account renamed",
      "Account renamed from sam@home",
    ]);
  });

  it("reads the first page for an address before the first entry, whose bound access refuses", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 3)));
    const { region, queries } = mount(fake, { search: "?before=1" });
    expect(seqs(await rows(region))).toEqual([3, 2, 1]);
    expect(asked(fake)).toEqual([{ limit: 51 }]);
    expect(queries).toEqual([""]);
  });

  it("asks for 50 entries and one more, newest first, by default", async () => {
    const fake = new Fake().always("adminSecurityLog", server([entry(1)]));
    const { region } = mount(fake);
    await rows(region);
    expect(asked(fake)[0]).toEqual({ limit: 51 });
  });

  // access's account.eventKinds, each by its class; sessions_expired is the
  // kind the log never holds.
  const CHANGES = [
    "provider_withdrew",
    "user_sessions_revoked",
    "password_set",
    "password_changed",
    "password_removed",
    "passkey_added",
    "passkey_removed",
    "oidc_linked",
    "oidc_unlinked",
    "setup_token_issued",
    "key_minted",
    "key_revoked",
    "key_rotated",
    "key_rights_changed",
    "key_paused",
    "key_resumed",
    "user_disabled",
    "user_enabled",
    "user_deleted",
    "rights_changed",
    "user_created",
    "user_renamed",
    "invite_issued",
    "invite_revoked",
    "method_locked",
    "method_reenabled",
    "owner_set",
    "owner_removed",
    "sso_mode_changed",
    "temporary_password_withdrawn",
    "temporary_password_set",
    "rights_synced",
    "totp_added",
    "totp_replaced",
    "totp_removed",
    "recovery_code_issued",
    "recovery_code_used",
    "recovery_code_replaced",
    "second_factor_reset",
    "user_approved",
    "registration_expired",
    "accounts_restored",
    "accounts_reset",
  ];
  const SESSIONS = [
    "signed_in",
    "session_revoked",
    "browser_forgotten",
    "stepped_up",
    "temporary_password_used",
    "oidc_not_admitted",
    "second_factor_failed",
  ];

  it("filters by each kind access logs, in its class, and by no other", async () => {
    const { region } = mount(new Fake().always("adminSecurityLog", server([entry(1)])));
    await rows(region);
    const groups = [...region.querySelectorAll("select optgroup")].map((g) => [
      (g as HTMLOptGroupElement).label,
      [...g.querySelectorAll("option")].map((o) => o.value).toSorted(),
    ]);
    expect(groups).toEqual([
      ["Changes", CHANGES.toSorted()],
      ["Sessions", SESSIONS.toSorted()],
    ]);
  });

  it("words the app's kinds, and shows an unknown kind as sent with its detail", async () => {
    const log = [
      entry(1, { kind: "tracker.url_changed", detail: "https://t.example" }),
      entry(2, { kind: "tracker.mode_off" }),
      entry(3, { kind: "tracker.other", detail: "flag" }),
    ];
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region } = mount(fake, {
      kinds: {
        "tracker.url_changed": (e) => `Address changed to ${e.detail ?? ""}`,
        "tracker.mode_off": "Password sign-in turned off",
      },
    });
    const r = await rows(region);
    expect(r.map((x) => x.cells[1]?.textContent)).toEqual([
      "tracker.otherflag",
      "Password sign-in turned off",
      "Address changed to https://t.example",
    ]);
    expect(r[0]?.cells[1]?.querySelector(".cp-mono")?.textContent).toBe("tracker.other");
  });

  it("names a single sign-on mode change's new and old mode when it carries them", async () => {
    const changed = { kind: "sso_mode_changed" } as const;
    const log = [
      entry(1, { ...changed, sso_mode: "for_linked", previous_sso_mode: "alongside" }),
      entry(2, { ...changed, sso_mode: "only" }),
      entry(3, changed),
    ];
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region } = mount(fake);
    const r = await rows(region);
    expect(r.map((x) => x.cells[1]?.textContent)).toEqual([
      "Single sign-on mode changed",
      "Single sign-on mode changed to Single sign-on only",
      "Single sign-on mode changed from Alongside to For linked accounts",
    ]);
  });

  it("words a session_revoked by its detail: a fresh sign-in, else a plain sign-out", async () => {
    const revoked = { class: "session", kind: "session_revoked", session_ids: ["s1"] } as const;
    const log = [
      entry(1, { ...revoked, detail: "signed_in_again" }),
      entry(2, { ...revoked, detail: "transport_changed" }),
    ];
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region } = mount(fake);
    const r = await rows(region);
    expect(r.map((x) => x.cells[1]?.textContent)).toEqual([
      "Signed out",
      "Signed out by a fresh sign-in",
    ]);
  });

  it("names people from the admin's users list, and offers them as a filter", async () => {
    const fake = new Fake()
      .always("adminSecurityLog", server([entry(1, { user_id: 2, actor: { user_id: 3 } })]))
      .answer(
        "adminUsers",
        ok([ALICE_USER, { ...ALICE_USER, id: 3, username: "sam", display_name: "Sam Ortiz" }]),
      );
    const { region, queries } = mount(fake);
    const [row] = await rows(region);
    expect([row?.cells[2]?.textContent, row?.cells[3]?.textContent]).toEqual([
      "alice",
      "Sam Ortiz",
    ]);
    const select = await vi.waitFor(() => {
      const s = [...region.querySelectorAll("select")].find((x) =>
        [...x.options].some((o) => o.text === "Everyone"),
      );
      expect(s).toBeDefined();
      return s!;
    });
    expect([...select.options].map((o) => o.text)).toEqual(["Everyone", "alice", "Sam Ortiz"]);
    await userEvent.selectOptions(select, "2");
    await vi.waitFor(() => {
      expect(asked(fake).at(-1)).toEqual({ limit: 51, user: 2 });
    });
    expect(queries.at(-1)).toBe("user=2");
  });

  it("asks for what one API key did, also one that is revoked since", async () => {
    const queries: string[] = [];
    const fake = new Fake().always("adminSecurityLog", server([entry(1)])).always(
      "adminKeys",
      ok([
        { ...BACKUP, id: 12, label: "nightly", username: "mika" },
        { ...BACKUP, id: 14, label: "deploy", username: "alice" },
      ]),
    );
    const { region } = mount(fake, {
      onQuery: (p) => {
        queries.push(p.toString());
      },
    });
    const find = (): HTMLSelectElement | undefined =>
      [...region.querySelectorAll("select")].find((x) => x.labels[0]?.textContent === "API key");
    await vi.waitFor(() => {
      expect([...(find()?.options ?? [])].map((o) => o.text)).toEqual([
        "With or without one",
        "deploy, alice",
        "nightly, mika",
      ]);
    });
    await userEvent.selectOptions(find()!, "12");
    await vi.waitFor(() => {
      expect(asked(fake).at(-1)).toEqual({ limit: 51, actorKey: 12 });
    });
    expect(queries.at(-1)).toBe("by_key=12");

    const gone = mount(fake, { search: "?by_key=9" });
    await rows(gone.region);
    expect(asked(fake).at(-1)).toEqual({ limit: 51, actorKey: 9 });
    await vi.waitFor(() => {
      const select = [...gone.region.querySelectorAll("select")].find(
        (x) => x.labels[0]?.textContent === "API key",
      );
      expect([select?.value, select?.selectedOptions[0]?.text]).toEqual(["9", "revoked API key 9"]);
    });
  });

  it("calls an API key revoked only once the list lacks it, and lets go of it where there is none", async () => {
    const filterOf = (region: HTMLElement): string[] => {
      const select = [...region.querySelectorAll("select")].find(
        (x) => x.labels[0]?.textContent === "API key",
      );
      return [...(select?.options ?? [])].map((o) => o.text);
    };
    const log = server([entry(1)]);
    const away = new Fake()
      .always("adminSecurityLog", log)
      .always("adminKeys", refuse(503, "accounts_unavailable"));
    const refused = mount(away, { search: "?by_key=9" });
    await rows(refused.region);
    await vi.waitFor(() => {
      expect(away.named("adminKeys")).toHaveLength(1);
    });
    await nextTask();
    expect(filterOf(refused.region)).toEqual(["With or without one", "API key 9"]);

    const fake = new Fake().always("adminSecurityLog", log).always("adminKeys", ok([]));
    const { region } = mount(fake, { search: "?by_key=9" });
    await vi.waitFor(() => {
      expect(filterOf(region)).toEqual(["With or without one", "revoked API key 9"]);
    });
    await userEvent.selectOptions(
      [...region.querySelectorAll("select")].find((x) => x.labels[0]?.textContent === "API key")!,
      "",
    );
    await vi.waitFor(() => {
      expect(asked(fake).at(-1)).toEqual({ limit: 51 });
    });
  });

  it("fixed to one account, still shows what one API key did there", async () => {
    const fake = new Fake().always("adminSecurityLog", server([entry(1, { user_id: 2 })]));
    const { region } = mount(fake, { user: 2, search: "?by_key=9" });
    await rows(region);
    expect(asked(fake)[0]).toEqual({ limit: 51, user: 2, actorKey: 9 });
    const select = [...region.querySelectorAll("select")].find(
      (x) => x.labels[0]?.textContent === "API key",
    );
    expect(select?.selectedOptions[0]?.text).toBe("API key 9");
  });

  it("fixed to one account, has no Account column and asks only for its entries", async () => {
    const fake = new Fake().always(
      "adminSecurityLog",
      server([entry(1, { user_id: 2 }), entry(2, { user_id: 4 })]),
    );
    const { region } = mount(fake, { user: 2, search: "?user=4" });
    const r = await rows(region);
    expect(seqs(r)).toEqual([1]);
    expect([...region.querySelectorAll("thead th")].map((th) => th.textContent)).not.toContain(
      "Account",
    );
    expect(asked(fake)[0]).toEqual({ limit: 51, user: 2 });
    expect(fake.named("adminUsers")).toHaveLength(0);
  });

  it("says how many older entries the size limit removed", async () => {
    const fake = new Fake().always("adminSecurityLog", server([entry(1)], 312));
    const { region } = mount(fake);
    await rows(region);
    expect(region.querySelector("[data-part='evicted'] .cp-notice")?.textContent).toBe(
      "312 older entries were removed.",
    );
  });
});

describe("mountSecurityLog: the address and the pages", () => {
  it("reads its view from the address", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 30)));
    const { region } = mount(fake, { search: "?order=oldest&kind=signed_in&user=2&before=20" });
    await vi.waitFor(() => {
      expect(asked(fake)[0]).toEqual({ limit: 51, kind: ["signed_in"], user: 2, seqTo: 19 });
    });
    expect(region.querySelector<HTMLInputElement>("input[value='oldest']")?.checked).toBe(true);
  });

  it("drops address values that name no view", async () => {
    const fake = new Fake().always("adminSecurityLog", server([entry(1)]));
    const { region } = mount(fake, {
      search: "?kind=Signed%20in&user=constructor&before=-3&after=1e3&order=sideways",
    });
    await rows(region);
    expect(asked(fake)[0]).toEqual({ limit: 51 });
  });

  it("spans the pager's range from the earliest instant to the latest, whatever their offsets", async () => {
    const log = [
      entry(1, { occurred_at: "2026-11-10T10:00:00+05:00" }),
      entry(2, { occurred_at: "2026-11-10T08:00:00.123456789Z" }),
    ];
    const { region } = mount(new Fake().always("adminSecurityLog", server(log)));
    await rows(region);
    const when = (ms: number): string =>
      new Date(ms)
        .toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
        .replace(/\s/g, "\u00a0");
    expect(region.querySelector(".cp-pager > span")?.textContent).toBe(
      `${when(Date.UTC(2026, 10, 10, 5))} to ${when(Date.UTC(2026, 10, 10, 8, 0, 0, 123))}`,
    );
  });

  it("pages back by the smallest seq shown, then forward by the largest, oldest first", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 12)));
    const { region, queries } = mount(fake, { limit: 5 });
    expect(seqs(await rows(region))).toEqual([12, 11, 10, 9, 8]);
    const newer = pagerLink(region, "Newer");
    expect(newer.getAttribute("aria-disabled")).toBe("true");
    expect(newer.hasAttribute("href")).toBe(false);
    expect(newer.getAttribute("role")).toBe("link");
    const older = pagerLink(region, "Older");
    expect(new URL(older.href).searchParams.get("before")).toBe("8");

    await userEvent.click(older);
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([7, 6, 5, 4, 3]);
    });
    expect(asked(fake).slice(-2)).toEqual([
      { limit: 6, seqTo: 7 },
      { limit: 1, seqFrom: 8 },
    ]);
    expect(queries.at(-1)).toBe("before=8");
    expect(document.activeElement?.textContent).toBe("Security log");

    await userEvent.click(pagerLink(region, "Newer"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([12, 11, 10, 9, 8]);
    });
    // Newer reached the newest end, which is read as the first page.
    expect(asked(fake).slice(-3)).toEqual([
      { limit: 6, sort: "seq", seqFrom: 8 },
      { limit: 1, seqTo: 7 },
      { limit: 6 },
    ]);
    expect(queries.at(-1)).toBe("");
  });

  it("reads oldest first with Earlier and Later", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 7)));
    const { region } = mount(fake, { limit: 5, search: "?order=oldest" });
    expect(seqs(await rows(region))).toEqual([1, 2, 3, 4, 5]);
    expect(asked(fake)[0]).toEqual({ limit: 6, sort: "seq" });
    expect(pagerLink(region, "Earlier").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(pagerLink(region, "Later"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([6, 7]);
    });
    expect(pagerLink(region, "Later").getAttribute("aria-disabled")).toBe("true");
  });

  it.each([
    ["newest first", "", "Older", [5, 4, 3, 2, 1], [6, 5, 4, 3, 2]],
    ["oldest first", "?order=oldest", "Later", [1, 2, 3, 4, 5], [1, 2, 3, 4, 5]],
  ])(
    "%s, a page of exactly the limit offers no next page, and one more entry offers it",
    async (_name, search, next, exact, more) => {
      const a = mount(new Fake().always("adminSecurityLog", server(range(1, 5))), {
        limit: 5,
        search,
      });
      expect(seqs(await rows(a.region))).toEqual(exact);
      expect(pagerLink(a.region, next).getAttribute("aria-disabled")).toBe("true");
      a.region.remove();

      const b = mount(new Fake().always("adminSecurityLog", server(range(1, 6))), {
        limit: 5,
        search,
      });
      expect(seqs(await rows(b.region))).toEqual(more);
      expect(pagerLink(b.region, next).hasAttribute("href")).toBe(true);
    },
  );

  it("a full Older page at the log's start offers no Older", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 10)));
    const { region } = mount(fake, { limit: 5 });
    expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    await userEvent.click(pagerLink(region, "Older"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([5, 4, 3, 2, 1]);
    });
    expect(pagerLink(region, "Older").getAttribute("aria-disabled")).toBe("true");
    expect(pagerLink(region, "Newer").hasAttribute("href")).toBe(true);
  });

  it("holds at most 499 entries a page, since access reads at most 500", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 600)));
    const { region } = mount(fake, { limit: 1000 });
    const r = await rows(region);
    expect(asked(fake)[0]).toEqual({ limit: 500 });
    expect(r).toHaveLength(499);
    expect(pagerLink(region, "Older").hasAttribute("href")).toBe(true);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses a limit of %s, which names no page size",
    (limit) => {
      const fake = new Fake().always("adminSecurityLog", server([entry(1)]));
      expect(() => mount(fake, { limit })).toThrow(RangeError);
      expect(fake.named("adminSecurityLog")).toHaveLength(0);
    },
  );

  it("changing the order or the kind starts at the first page", async () => {
    const fake = new Fake().always(
      "adminSecurityLog",
      server([...range(1, 3), entry(4, { kind: "signed_in", class: "session" })]),
    );
    const { region, queries } = mount(fake, { search: "?before=9" });
    await rows(region);
    await userEvent.click(region.querySelector<HTMLInputElement>("input[value='oldest']")!);
    await vi.waitFor(() => {
      expect(asked(fake).at(-1)).toEqual({ limit: 51, sort: "seq" });
    });
    expect(queries.at(-1)).toBe("order=oldest");
    const kind = region.querySelector<HTMLSelectElement>("select")!;
    await userEvent.selectOptions(kind, "signed_in");
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([4]);
    });
    expect(queries.at(-1)).toBe("order=oldest&kind=signed_in");
  });

  it("an address past the end shows the newest page and corrects the address", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(5, 8)));
    const replaced: boolean[] = [];
    const { region } = mount(fake, {
      search: "?after=40",
      onQuery: (_p, replace) => {
        replaced.push(replace);
      },
    });
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([8, 7, 6, 5]);
    });
    expect(replaced).toEqual([true]);
  });

  it("newest first, a bound past the newest entry shows the first page, offering no Newer", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 12)));
    const { region, queries } = mount(fake, { limit: 5, search: "?before=100" });
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([12, 11, 10, 9, 8]);
      expect(queries).toEqual([""]);
    });
    expect(pagerLink(region, "Newer").getAttribute("aria-disabled")).toBe("true");
    expect(pagerLink(region, "Older").getAttribute("aria-disabled")).toBeNull();
  });

  it("oldest first, a bound past the newest entry offers no Later", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 12)));
    const { region } = mount(fake, { limit: 5, search: "?order=oldest&before=100" });
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([8, 9, 10, 11, 12]);
    });
    expect(pagerLink(region, "Later").getAttribute("aria-disabled")).toBe("true");
    expect(pagerLink(region, "Earlier").getAttribute("aria-disabled")).toBeNull();
  });

  it.each(["after", "before"])(
    "reads a %s bound at the top of JSON's exact range as no bound, refusing nothing",
    async (side) => {
      const fake = new Fake().always("adminSecurityLog", server(range(1, 3)));
      const { region } = mount(fake, { search: `?${side}=${String(Number.MAX_SAFE_INTEGER)}` });
      await vi.waitFor(async () => {
        expect(seqs(await rows(region))).toEqual([3, 2, 1]);
      });
      expect(asked(fake)).toEqual([{ limit: 51 }]);
      expect(noticeText(region)).toBe("");
    },
  );
});

describe("mountSecurityLog: its states", () => {
  it("says the log is empty, and that a filter matched nothing with Clear filters", async () => {
    const fake = new Fake().always("adminSecurityLog", server([]));
    const { region, queries } = mount(fake, { search: "?kind=signed_in" });
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty")?.textContent).toBe(
        "Nothing matches these filters.Clear filters",
      );
    });
    await userEvent.click(region.querySelector<HTMLButtonElement>(".cp-empty button")!);
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty")?.textContent).toBe("Nothing has happened yet.");
    });
    expect(queries.at(-1)).toBe("");
  });

  it("says HTTPS is needed on a page access sends nothing from", async () => {
    const fake = new Fake().always("adminSecurityLog", plainPage);
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(region.querySelector("table, select, button")).toBeNull();
  });

  it("offers Retry on a failed read, which reads again", async () => {
    const fake = new Fake()
      .answer("adminSecurityLog", refuse(503, "accounts_unavailable"))
      .always("adminSecurityLog", server([entry(1)]));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(noticeText(region)).not.toBe("");
    });
    await userEvent.click(region.querySelector<HTMLButtonElement>("[data-part='notice'] button")!);
    expect(seqs(await rows(region))).toEqual([1]);
  });

  it.each([
    ["a refusal", refuse(503, "accounts_unavailable"), "[data-part='notice'] .cp-notice"],
    ["an empty page", server([]), ".cp-empty"],
  ])(
    "keeps what a newer load drew, %s, when an older load answers past the sketch's delay",
    async (_name, answer, drawn) => {
      const late = Promise.withResolvers<unknown>();
      const fake = new Fake().answer("adminSecurityLog", () => late.promise, answer);
      const { region } = mount(fake);
      const kind = region.querySelector<HTMLSelectElement>("select")!;
      kind.value = "signed_in";
      kind.dispatchEvent(new Event("change"));
      await vi.waitFor(() => {
        expect(region.querySelector(drawn)).not.toBeNull();
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      late.resolve(server([entry(1)])());
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(region.querySelector(drawn)).not.toBeNull();
      expect(region.querySelector(".cp-skeleton")).toBeNull();
      expect(region.querySelector("tbody tr")).toBeNull();
    },
  );

  it("words a kind the server does not know, and a refusal to a person without the permission", async () => {
    const fake = new Fake()
      .answer("adminSecurityLog", refuse(400, "bad_query", "log_kind"))
      .answer("adminSecurityLog", refuse(403, "auth_right_required"));
    const first = mount(fake, { search: "?kind=tracker.gone" });
    await vi.waitFor(() => {
      expect(noticeText(first.region)).toBe("This app does not record that kind of entry.");
    });
    const second = mount(fake);
    await vi.waitFor(() => {
      expect(noticeText(second.region)).toBe(
        "You do not have the permission to read the security log. Ask an admin.",
      );
    });
  });

  it("takes the entries and the filters away once the permission is gone, and gives them back with it", async () => {
    const fake = new Fake().always("adminSecurityLog", server([entry(1)]));
    const { region, refresh } = mount(fake);
    await rows(region);
    region.querySelector("select")?.focus();
    fake.always("adminSecurityLog", refuse(403, "auth_right_required"));
    await refresh();
    expect(noticeText(region)).toBe(
      "You do not have the permission to read the security log. Ask an admin.",
    );
    expect(region.querySelector("table, select, a, button")).toBeNull();
    expect(region.querySelector("[data-part='counts'], [data-part='evicted']")).toBeNull();
    expect(region.textContent).not.toContain("holds");
    expect(document.activeElement).toBe(region.querySelector("h2"));
    fake.always("adminSecurityLog", server([entry(1)]));
    await refresh();
    await rows(region);
    expect(region.querySelectorAll("select").length).toBeGreaterThan(0);
    expect(region.querySelector("[data-part='counts']")?.textContent).toContain("holds");
  });

  it("words a read refused for a key sent with the cookie, not as a bad page", async () => {
    const fake = new Fake().answer("adminSecurityLog", refuse(400, "auth_mixed_credentials"));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(noticeText(region)).toBe(
        "A script on this page sent an API key along with your sign-in, so the app refused it. Ask the app's admin.",
      );
    });
  });

  it("ends the screen when the session is gone", async () => {
    const reasons: string[] = [];
    const fake = new Fake().answer(
      "adminSecurityLog",
      refuse(401, "auth_session_expired", "transport_changed"),
    );
    mount(fake, {
      onSignedOut: ({ reason }) => {
        reasons.push(reason);
      },
    });
    await vi.waitFor(() => {
      expect(reasons).toEqual(["session-ended"]);
    });
  });
});

describe("mountSecurityLog: refresh", () => {
  it("puts new entries on the first page on top, and says how many", async () => {
    const log = range(1, 3);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, refresh } = mount(fake, { limit: 4 });
    expect(seqs(await rows(region))).toEqual([3, 2, 1]);
    log.push(entry(4), entry(5));
    await refresh();
    expect(asked(fake).at(-1)).toEqual({ limit: 5 });
    expect(seqs(await rows(region))).toEqual([5, 4, 3, 2]);
    expect(pagerLink(region, "Older").getAttribute("aria-disabled")).toBeNull();
    await vi.waitFor(() => {
      expect(said("polite")).toBe("2 new entries");
    });
  });

  it("after a burst, shows the newest page and counts only the entries it shows", async () => {
    const log = range(1, 2);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, refresh } = mount(fake, { limit: 2 });
    expect(seqs(await rows(region))).toEqual([2, 1]);
    log.push(...range(3, 30));
    await refresh();
    expect(asked(fake).at(-1)).toEqual({ limit: 3 });
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([30, 29]);
      expect(said("polite")).toBe("2 new entries");
    });
  });

  it("says nothing of a burst whose newest page the server refused", async () => {
    const log = range(1, 2);
    let burst = false;
    const fake = new Fake().always("adminSecurityLog", (q: LogQuery = {}) =>
      burst && q.seqFrom === undefined ? refuse(503, "accounts_unavailable") : server(log)(q),
    );
    const { region, refresh } = mount(fake, { limit: 2 });
    expect(seqs(await rows(region))).toEqual([2, 1]);
    log.push(...range(3, 30));
    burst = true;
    await refresh();
    expect(asked(fake).at(-1)).toEqual({ limit: 3 });
    await vi.waitFor(() => {
      expect(noticeText(region)).toBe(
        "The app cannot do this right now. Try again in a few seconds.",
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(said("polite")).not.toContain("new entries");
    expect(seqs(await rows(region))).toEqual([2, 1]);
  });

  it("says nothing of a burst whose newest page a Kind change replaced", async () => {
    const log = [...range(1, 2)];
    const late = Promise.withResolvers<undefined>();
    let burst = false;
    const fake = new Fake().always("adminSecurityLog", async (q: LogQuery = {}) => {
      if (burst && q.seqFrom === undefined && q.kind === undefined) {
        await late.promise;
      }
      return server(log)(q);
    });
    const { region, refresh } = mount(fake, { limit: 2 });
    expect(seqs(await rows(region))).toEqual([2, 1]);
    log.push(...range(3, 30), entry(31, { kind: "signed_in", class: "session" }));
    burst = true;
    const done = refresh();
    await vi.waitFor(() => {
      expect(asked(fake).at(-1)).toEqual({ limit: 3 });
    });
    await userEvent.selectOptions(region.querySelector<HTMLSelectElement>("select")!, "signed_in");
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([31]);
    });
    late.resolve(undefined);
    await done;
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(said("polite")).not.toContain("new entries");
    expect(seqs(await rows(region))).toEqual([31]);
  });

  it("oldest first, adds new entries under the last page", async () => {
    const log = range(1, 3);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, refresh } = mount(fake, { limit: 5, search: "?order=oldest" });
    expect(seqs(await rows(region))).toEqual([1, 2, 3]);
    log.push(entry(4));
    await refresh();
    expect(seqs(await rows(region))).toEqual([1, 2, 3, 4]);
  });

  it("oldest first, a short page grown past the limit shows the limit and offers Later", async () => {
    const log = range(1, 3);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, refresh } = mount(fake, { limit: 5, search: "?order=oldest" });
    expect(seqs(await rows(region))).toEqual([1, 2, 3]);
    log.push(...range(4, 8));
    await refresh();
    expect(asked(fake).at(-1)).toEqual({ limit: 6, sort: "seq" });
    expect(seqs(await rows(region))).toEqual([1, 2, 3, 4, 5]);
    expect(pagerLink(region, "Later").hasAttribute("href")).toBe(true);
    await vi.waitFor(() => {
      expect(said("polite")).toBe("2 new entries");
    });
  });

  it("oldest first, the end page reached by Later shows a new entry on refresh", async () => {
    const log = range(1, 7);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, refresh } = mount(fake, { limit: 5, search: "?order=oldest" });
    expect(seqs(await rows(region))).toEqual([1, 2, 3, 4, 5]);
    await userEvent.click(pagerLink(region, "Later"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([6, 7]);
    });
    log.push(entry(8));
    await refresh();
    expect(asked(fake).slice(-2)).toEqual([
      { limit: 6, sort: "seq", seqFrom: 6 },
      { limit: 1, seqTo: 5 },
    ]);
    expect(seqs(await rows(region))).toEqual([6, 7, 8]);
    expect(pagerLink(region, "Later").getAttribute("aria-disabled")).toBe("true");
  });

  it("oldest first, Later offers no Earlier once every earlier entry was pruned", async () => {
    const log = range(1, 2);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region } = mount(fake, { limit: 1, search: "?order=oldest" });
    expect(seqs(await rows(region))).toEqual([1]);
    log.push(entry(3), entry(4));
    log.splice(0, 1);
    await userEvent.click(pagerLink(region, "Later"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([2]);
    });
    expect(asked(fake).slice(-2)).toEqual([
      { limit: 2, sort: "seq", seqFrom: 2 },
      { limit: 1, seqTo: 1 },
    ]);
    expect(pagerLink(region, "Earlier").getAttribute("aria-disabled")).toBe("true");
    expect(pagerLink(region, "Later").hasAttribute("href")).toBe(true);
  });

  it("oldest first, a full end page offers Later once one more entry comes", async () => {
    const log = range(1, 5);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, refresh } = mount(fake, { limit: 5, search: "?order=oldest" });
    expect(seqs(await rows(region))).toEqual([1, 2, 3, 4, 5]);
    expect(pagerLink(region, "Later").getAttribute("aria-disabled")).toBe("true");
    log.push(entry(6));
    await refresh();
    await vi.waitFor(() => {
      expect(pagerLink(region, "Later").hasAttribute("href")).toBe(true);
    });
    expect(seqs(await rows(region))).toEqual([1, 2, 3, 4, 5]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(said("polite")).not.toContain("new entr");
  });

  it("newest first, a short page reached by Newer is the first page, and takes new entries in", async () => {
    const log = range(1, 8);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const written: [string, boolean][] = [];
    const { region, refresh } = mount(fake, {
      limit: 5,
      search: "?after=5",
      onQuery: (p, replace) => {
        written.push([p.toString(), replace]);
      },
    });
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([8, 7, 6, 5, 4]);
    });
    expect(asked(fake)).toEqual([
      { limit: 6, sort: "seq", seqFrom: 6 },
      { limit: 1, seqTo: 5 },
      { limit: 6 },
    ]);
    expect(pagerLink(region, "Newer").getAttribute("aria-disabled")).toBe("true");
    expect(new URL(pagerLink(region, "Older").href).searchParams.get("before")).toBe("4");
    expect(written).toEqual([["", true]]);
    log.push(entry(9));
    await refresh();
    expect(asked(fake).at(-1)).toEqual({ limit: 6 });
    expect(seqs(await rows(region))).toEqual([9, 8, 7, 6, 5]);
    expect(pagerLink(region, "Newer").getAttribute("aria-disabled")).toBe("true");
    await vi.waitFor(() => {
      expect(said("polite")).toBe("1 new entry");
    });
  });

  it("newest first, a full page reached by Newer at the newest end takes new entries in", async () => {
    const log = range(1, 10);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, queries, refresh } = mount(fake, { limit: 5 });
    expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    await userEvent.click(pagerLink(region, "Older"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([5, 4, 3, 2, 1]);
    });
    await userEvent.click(pagerLink(region, "Newer"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    });
    expect(asked(fake).slice(-3)).toEqual([
      { limit: 6, sort: "seq", seqFrom: 6 },
      { limit: 1, seqTo: 5 },
      { limit: 6 },
    ]);
    expect(queries.at(-1)).toBe("");
    log.push(entry(11));
    await refresh();
    expect(asked(fake).at(-1)).toEqual({ limit: 6 });
    expect(seqs(await rows(region))).toEqual([11, 10, 9, 8, 7]);
    expect(pagerLink(region, "Newer").getAttribute("aria-disabled")).toBe("true");
    await vi.waitFor(() => {
      expect(said("polite")).toBe("1 new entry");
    });
  });

  it("newest first, Newer at the newest end offers no Older once the older entries were pruned", async () => {
    const log = range(1, 10);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region } = mount(fake, { limit: 5 });
    expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    await userEvent.click(pagerLink(region, "Older"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([5, 4, 3, 2, 1]);
    });
    log.splice(0, 5);
    await userEvent.click(pagerLink(region, "Newer"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    });
    expect(pagerLink(region, "Older").getAttribute("aria-disabled")).toBe("true");
  });

  it("newest first, a Newer page that reaches the newest end draws a full first page", async () => {
    const log = range(1, 10);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, queries } = mount(fake, { limit: 5 });
    expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    await userEvent.click(pagerLink(region, "Older"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([5, 4, 3, 2, 1]);
    });
    log.push(entry(11));
    await userEvent.click(pagerLink(region, "Newer"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    });
    expect(queries.at(-1)).toBe("after=5");
    expect(pagerLink(region, "Newer").hasAttribute("href")).toBe(true);
    await userEvent.click(pagerLink(region, "Newer"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([11, 10, 9, 8, 7]);
    });
    expect(new URLSearchParams(queries.at(-1)).has("after")).toBe(false);
    expect(pagerLink(region, "Newer").getAttribute("aria-disabled")).toBe("true");
  });

  it("oldest first, calls no old entry new when the size limit shifts a full first page", async () => {
    const log = range(1, 6);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, refresh } = mount(fake, { limit: 5, search: "?order=oldest" });
    expect(seqs(await rows(region))).toEqual([1, 2, 3, 4, 5]);
    log.shift();
    await refresh();
    expect(seqs(await rows(region))).toEqual([2, 3, 4, 5, 6]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(said("polite")).not.toContain("new entr");
  });

  it("calls no old entry new when the size limit removed the Older page shown", async () => {
    const log = range(1, 10);
    const fake = new Fake().always("adminSecurityLog", server(log));
    const { region, queries, refresh } = mount(fake, { limit: 5 });
    expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    await userEvent.click(pagerLink(region, "Older"));
    await vi.waitFor(async () => {
      expect(seqs(await rows(region))).toEqual([5, 4, 3, 2, 1]);
    });
    log.splice(0, 5);
    await refresh();
    expect(seqs(await rows(region))).toEqual([10, 9, 8, 7, 6]);
    expect(queries.at(-1)).toBe("");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(said("polite")).not.toContain("new entr");
  });

  it("reads once after a load, however many refreshes came during it", async () => {
    const log = range(1, 3);
    const fake = new Fake()
      .answer("adminSecurityLog", server([...log]))
      .always("adminSecurityLog", server(log));
    const release = fake.hold("adminSecurityLog");
    const { region, refresh } = mount(fake, { limit: 4 });
    await vi.waitFor(() => {
      expect(asked(fake)).toHaveLength(1);
    });
    const both = Promise.all([refresh(), refresh()]);
    log.push(entry(4));
    release();
    await both;
    expect(asked(fake)).toEqual([{ limit: 5 }, { limit: 5 }]);
    expect(seqs(await rows(region))).toEqual([4, 3, 2, 1]);
  });

  it("after a refused Older page, reads that page again and drops the notice", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 8)));
    const { region, refresh } = mount(fake, { limit: 5 });
    expect(seqs(await rows(region))).toEqual([8, 7, 6, 5, 4]);
    fake.answer("adminSecurityLog", refuse(503, "accounts_unavailable"));
    await userEvent.click(pagerLink(region, "Older"));
    await vi.waitFor(() => {
      expect(noticeText(region)).toBe(
        "The app cannot do this right now. Try again in a few seconds.",
      );
    });
    await refresh();
    expect(asked(fake).slice(-2)).toEqual([
      { limit: 6, seqTo: 3 },
      { limit: 1, seqFrom: 4 },
    ]);
    expect(seqs(await rows(region))).toEqual([3, 2, 1]);
    expect(noticeText(region)).toBe("");
  });
});

describe("mountSecurity: the security log section", () => {
  const LOG = [entry(1, { user_id: 1, actor: { user_id: 1 } }), entry(2, { user_id: 2 })];

  it("shows an admin the entries about them", async () => {
    const fake = new Fake().always("adminSecurityLog", server(LOG));
    const { region } = mountScreen(fake, {
      parts: ["security-log"],
      log: { onQuery: () => undefined },
    });
    const heading = await vi.waitFor(() => {
      const h = [...region.querySelectorAll("h2")].find((x) => x.textContent === "Security log");
      expect(h).toBeDefined();
      return h!;
    });
    expect(heading.closest("section")?.querySelector("[data-part='log']")).not.toBeNull();
    await vi.waitFor(() => {
      expect(asked(fake)[0]).toEqual({ limit: 51, user: 1 });
    });
  });

  it("shows everyone's with `everyone`, and in an app with one account", async () => {
    const fake = new Fake().always("adminSecurityLog", server(LOG));
    mountScreen(fake, {
      parts: ["security-log"],
      log: { everyone: true, onQuery: () => undefined },
    });
    await vi.waitFor(() => {
      expect(asked(fake)[0]).toEqual({ limit: 51 });
    });
    const single = new Fake()
      .always("adminSecurityLog", server(LOG))
      .always("me", ok(meWith({}, { single_user: true })));
    mountScreen(single, { parts: ["security-log"], log: { onQuery: () => undefined } });
    await vi.waitFor(() => {
      expect(asked(single)[0]).toEqual({ limit: 51 });
    });
  });

  it("has no log for a person who may not manage people, or whom the server refuses", async () => {
    const user = new Fake().always(
      "me",
      ok(meWith({}, { user: { ...MIKA, id: 2, rights: counting("view", "api_keys") } })),
    );
    const a = mountScreen(user, { parts: ["profile", "security-log"] });
    await vi.waitFor(() => {
      expect(a.region.textContent).toContain("Profile");
    });
    expect(a.region.textContent).not.toContain("Security log");
    expect(user.named("adminSecurityLog")).toHaveLength(0);

    const refused = new Fake().always("adminSecurityLog", refuse(403, "auth_right_required"));
    const b = mountScreen(refused, { parts: ["profile", "security-log"] });
    await vi.waitFor(() => {
      expect(refused.named("adminSecurityLog")).toHaveLength(1);
      expect(b.region.textContent).not.toContain("Security log");
    });
  });
});

describe("mountSecurityLog: once it ends", () => {
  it("reads no first page and moves no address when a bounded page answers after the end", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 8)));
    const release = fake.hold("adminSecurityLog");
    const { refresh, queries } = mount(fake, { limit: 5, search: "?after=5" });
    await vi.waitFor(() => {
      expect(asked(fake)).toHaveLength(2);
    });
    const refreshed = refresh();
    life.abort();
    await refreshed;
    release();
    await nextTask();
    expect([asked(fake).length, queries]).toEqual([2, []]);
  });

  it("moves no address when Clear filters is pressed after the end", async () => {
    const fake = new Fake().always("adminSecurityLog", server([]));
    const { region, queries } = mount(fake, { search: "?kind=signed_in" });
    const clear = await vi.waitFor(() => {
      const b = region.querySelector<HTMLButtonElement>(".cp-empty button");
      expect(b).not.toBeNull();
      return b!;
    });
    life.abort();
    clear.click();
    await nextTask();
    expect([queries, asked(fake).length]).toEqual([[], 1]);
  });

  it("settles its refresh at its end even when a host listener stops the abort event first", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 8)));
    fake.hold("adminSecurityLog");
    life.signal.addEventListener("abort", (e) => {
      e.stopImmediatePropagation();
    });
    const { refresh } = mount(fake);
    await vi.waitFor(() => {
      expect(asked(fake)).toHaveLength(1);
    });
    const refreshed = refresh();
    life.abort();
    await expect(refreshed).resolves.toBeUndefined();
  });

  it("reads no first page when the host ends it from the address change", async () => {
    const fake = new Fake().always("adminSecurityLog", server(range(1, 8)));
    const written: string[] = [];
    mount(fake, {
      limit: 5,
      search: "?after=5",
      onQuery: (p) => {
        written.push(p.toString());
        life.abort();
      },
    });
    await vi.waitFor(() => {
      expect(written).toEqual([""]);
    });
    await nextTask();
    expect(asked(fake)).toHaveLength(2);
  });
});
