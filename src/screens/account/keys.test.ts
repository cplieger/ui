import type { KeyView } from "@cplieger/access";
import { describe, expect, it, vi } from "vitest";
import { server, userEvent } from "vitest/browser";

import { BACKUP, counting, Fake, meWith, MIKA, noAnswer, ok, refuse } from "./test-helpers/fake.js";
import {
  actions,
  answerQuestion,
  button,
  dialogOf,
  endScreen,
  errorOf,
  field,
  mount,
  noticeOf,
  press,
  tick,
  useScreen,
} from "./test-helpers/security.js";

useScreen();

const hour = (n: number): string => new Date(Date.now() + n * 3_600_000).toISOString();

const CI: KeyView = {
  ...BACKUP,
  id: 14,
  label: "ci",
  prefix: "rt_9fk",
  suffix: "q2Z",
  rights: [...counting("view", "delete"), { name: "users", counts: false }],
  previous_until: hour(0.5),
  lineage_ids: [14],
};
const CHILD: KeyView = {
  ...BACKUP,
  id: 15,
  label: "deploy",
  parent_key_id: 14,
  lineage_ids: [14, 15],
};
const OLD: KeyView = {
  ...BACKUP,
  id: 9,
  label: "old laptop",
  expires_at: "2026-11-03T10:00:00Z",
  lineage_ids: [9],
};
const UNNAMED: KeyView = { ...BACKUP, id: 3, label: "", rights: [], lineage_ids: [3] };

const KEY_PARTS = ["keys", "key-rotate"] as const;

/** The keys table's rows, once it is drawn. */
const keyRows = (region: HTMLElement): Promise<HTMLTableRowElement[]> =>
  vi.waitFor(() => {
    const rows = [...region.querySelectorAll<HTMLTableRowElement>("[data-part='keys'] tbody tr")];
    expect(rows.length).toBeGreaterThan(0);
    return rows;
  });

const keyRow = async (region: HTMLElement, label: string): Promise<HTMLTableRowElement> => {
  const rows = await keyRows(region);
  const row = rows.find((r) => r.cells[0]?.querySelector("span")?.textContent === label);
  expect(row, label).toBeDefined();
  return row as HTMLTableRowElement;
};

const keysSection = (region: HTMLElement): HTMLElement =>
  region.querySelector("[data-part='keys']")?.closest("section") as HTMLElement;

const stateOf = (row: HTMLTableRowElement): string =>
  row.querySelector(".cp-state")?.textContent ?? "";

/** The ⋯ button of a row's menu. */
const moreOf = (row: HTMLTableRowElement): HTMLButtonElement =>
  row.querySelector<HTMLButtonElement>("button[popovertarget]") as HTMLButtonElement;

/** Longer than a redraw waits to look again whether the table is left alone. */
const waited = (): Promise<void> => new Promise((done) => setTimeout(done, 300));

/** Opens Create API key… and answers its dialog. */
async function openCreate(region: HTMLElement): Promise<HTMLDialogElement> {
  await vi.waitFor(() => {
    expect(region.querySelector("[data-cp-action='key-create']")).not.toBeNull();
  });
  await userEvent.click(region.querySelector("[data-cp-action='key-create']") as HTMLElement);
  return dialogOf("Create an API key");
}

/** The boxes of the permissions, without the one that stands for all. */
const rightBoxes = (d: HTMLElement): HTMLInputElement[] => [
  ...d.querySelectorAll<HTMLInputElement>(".cp-choices input[name]"),
];

const allBox = (d: HTMLElement): HTMLInputElement =>
  d.querySelector<HTMLInputElement>(".cp-choices input:not([name])") as HTMLInputElement;

describe("mountSecurity: API keys", () => {
  it("takes what needs the permission away once it is gone, and keeps the keys and why", async () => {
    const fake = new Fake()
      .answer("keys", ok([BACKUP]))
      .always("keys", noAnswer)
      .answer("createKey", refuse(403, "auth_right_required"));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    await keyRow(region, "backup script");
    const d = await openCreate(region);
    await userEvent.fill(field(d, "label"), "ci");
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe(
        "You do not have the permission to do this. Ask an admin.",
      );
    });
    expect(region.querySelector("[data-cp-action='key-create']")).toBeNull();
    expect(actions(await keyRow(region, "backup script"))).toEqual(["Rename…", "Revoke…"]);
  });

  it("shows whoever may make none the keys they have, to pause and to revoke", async () => {
    const without = { ...MIKA, rights: counting("view") };
    const fake = new Fake()
      .always("me", ok(meWith({}, { user: without })))
      .always("keys", ok([BACKUP, { ...CI, paused: true }]));
    const { region } = mount(fake);
    expect(actions(await keyRow(region, "backup script"))).toEqual(["Rename…", "Pause", "Revoke…"]);
    expect(actions(await keyRow(region, "ci"))).toEqual(["Rename…", "Revoke…"]);
    expect(keysSection(region).checkVisibility()).toBe(true);
    expect(region.querySelector("[data-cp-action='key-create']")).toBeNull();
  });

  it("says when nobody knows whether a person who may make none has some", async () => {
    const without = { ...MIKA, rights: counting("view") };
    const fake = new Fake()
      .always("me", ok(meWith({}, { user: without })))
      .answer("keys", noAnswer)
      .always("keys", ok([BACKUP]));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(button(keysSection(region), "Retry").checkVisibility()).toBe(true);
    });
    await userEvent.click(button(keysSection(region), "Retry"));
    await keyRow(region, "backup script");
  });

  it("follows the permission when it goes and comes back while the page is open", async () => {
    const without = ok(meWith({}, { user: { ...MIKA, rights: counting("view") } }));
    const fake = new Fake().always("keys", ok([BACKUP]));
    const { region, screen } = mount(fake, { parts: [...KEY_PARTS] });
    await keyRow(region, "backup script");
    fake.always("me", without);
    await screen.refresh();
    expect(region.querySelector("[data-cp-action='key-create']")).toBeNull();
    expect(actions(await keyRow(region, "backup script"))).toEqual(["Rename…", "Revoke…"]);
    fake.always("me", ok(meWith()));
    await screen.refresh();
    expect(region.querySelector("[data-cp-action='key-create']")).not.toBeNull();
    expect(actions(await keyRow(region, "backup script"))).toEqual([
      "Rename…",
      "Rotate…",
      "Revoke…",
    ]);
  });

  it("shows nothing of keys to whoever may make none and has none", async () => {
    const without = { ...MIKA, rights: counting("view") };
    const fake = new Fake().always("me", ok(meWith({}, { user: without })));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(region.querySelector("[data-part='keys'] .cp-empty")).not.toBeNull();
    });
    const heading = [...region.querySelectorAll("h2")].find(
      (one) => one.textContent === "API keys",
    );
    expect(heading?.checkVisibility() ?? false).toBe(false);
  });

  it("lists each key with its ends, what it may do, dates and state", async () => {
    const fake = new Fake().answer("keys", ok([BACKUP, CI, CHILD, OLD, UNNAMED]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const backup = await keyRow(region, "backup script");
    // Word joiners hold the two ends together; a reader sees only them.
    expect(backup.cells[1]?.textContent).toBe("rt_exa\u2060…\u2060nce");
    expect(backup.cells[1]?.querySelector(".cp-mono")).not.toBeNull();
    expect(backup.cells[2]?.textContent).toBe("View");
    expect(backup.cells[3]?.textContent).toBe("Never");
    expect(backup.cells[4]?.querySelector("time")?.dateTime).toBe("2026-11-13T03:00:00.000Z");
    expect(stateOf(backup)).toBe("Active");
    expect(actions(backup)).toEqual(["Rename…", "Rotate…", "Revoke…"]);

    const ci = await keyRow(region, "ci");
    expect(
      [...(ci.cells[2]?.querySelectorAll(".cp-chip") ?? [])].map((c) => c.textContent),
    ).toEqual(["View", "Delete releases", "Manage users"]);
    expect([...(ci.cells[2]?.querySelectorAll("small") ?? [])].map((s) => s.textContent)).toEqual([
      "Has no effect: the user does not have it.",
    ]);
    expect(stateOf(ci)).toMatch(/^Retiring until /);
    expect(ci.querySelector(".cp-state")?.getAttribute("data-tone")).toBe("warning");
    expect(ci.textContent).toContain(
      "The old API key works until this machine first uses the new one",
    );

    expect((await keyRow(region, "deploy")).cells[0]?.textContent).toContain("Made with ci");
    const old = await keyRow(region, "old laptop");
    expect(stateOf(old)).toMatch(/^Expired /);
    expect(actions(old)).toEqual(["Rename…", "Revoke…"]);
    const unnamed = await keyRow(region, "Unnamed API key");
    expect(unnamed.cells[2]?.textContent).toBe("None");
    expect(region.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("makes the table's panel a named region with a tab stop only while the table is wider", async () => {
    const fake = new Fake().always("keys", ok([BACKUP, CI, CHILD]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    region.style.inlineSize = "1200px";
    await keyRows(region);
    const panel = keysSection(region).querySelector<HTMLElement>(".cp-panel")!;
    await vi.waitFor(() => {
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
      expect(panel.hasAttribute("role")).toBe(false);
    });
    expect(panel.hasAttribute("tabindex")).toBe(false);
    expect(panel.hasAttribute("aria-label")).toBe(false);
    region.style.inlineSize = "200px";
    await vi.waitFor(() => {
      expect(panel.getAttribute("role")).toBe("region");
    });
    expect(panel.getAttribute("aria-label")).toBe("API keys, table");
    expect(panel.tabIndex).toBe(0);
    region.style.inlineSize = "1200px";
    await vi.waitFor(() => {
      expect(panel.hasAttribute("role")).toBe(false);
    });
    expect(panel.hasAttribute("tabindex")).toBe(false);
  });

  it("keeps a focused panel's stop when its table fits, until focus leaves it", async () => {
    // The frame's first focus reads the keys again and draws a new panel.
    await userEvent.click(document.body);
    const fake = new Fake().always("keys", ok([BACKUP, CI, CHILD]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    region.style.inlineSize = "200px";
    await keyRows(region);
    const panel = keysSection(region).querySelector<HTMLElement>(".cp-panel")!;
    await vi.waitFor(() => {
      expect(panel.tabIndex).toBe(0);
    });
    panel.focus();
    expect(document.activeElement).toBe(panel);
    region.style.inlineSize = "1200px";
    await vi.waitFor(() => {
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
    });
    // Three frames: the observer's report, the shared read pass, then the
    // engines' focus fixup.
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    expect(document.activeElement).toBe(panel);
    expect(panel.getAttribute("role")).toBe("region");
    expect(panel.getAttribute("aria-label")).toBe("API keys, table");
    expect(panel.tabIndex).toBe(0);
    panel.blur();
    expect(panel.hasAttribute("role")).toBe(false);
    expect(panel.hasAttribute("aria-label")).toBe(false);
    expect(panel.hasAttribute("tabindex")).toBe(false);
  });

  it("keeps focus and the scroll on a focused panel the window's focus draws again", async () => {
    await userEvent.click(document.body);
    const fake = new Fake().always("keys", ok([BACKUP, CI, CHILD]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    region.style.inlineSize = "200px";
    await keyRows(region);
    const panel = keysSection(region).querySelector<HTMLElement>(".cp-panel")!;
    await vi.waitFor(() => {
      expect(panel.tabIndex).toBe(0);
    });
    panel.focus();
    // Inside the overflow: a position at its end would ask the redrawn
    // table to be as wide as this one to the pixel.
    panel.scrollLeft = Math.floor((panel.scrollWidth - panel.clientWidth) / 2);
    const left = panel.scrollLeft;
    expect(left).toBeGreaterThan(0);
    window.dispatchEvent(new FocusEvent("focus"));
    const again = await vi.waitFor(() => {
      const next = keysSection(region).querySelector<HTMLElement>(".cp-panel");
      expect(next).not.toBeNull();
      expect(next).not.toBe(panel);
      return next as HTMLElement;
    });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    expect(document.activeElement).toBe(again);
    expect(again.getAttribute("role")).toBe("region");
    expect(again.getAttribute("aria-label")).toBe("API keys, table");
    expect(again.tabIndex).toBe(0);
    expect(again.scrollLeft).toBe(left);
  });

  it("names a minting key that is gone by its id", async () => {
    const fake = new Fake().answer("keys", ok([CHILD]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    expect((await keyRow(region, "deploy")).cells[0]?.textContent).toContain(
      "Made with revoked API key 14",
    );
  });

  it("offers no Rotate without its part", async () => {
    const fake = new Fake().answer("keys", ok([BACKUP]));
    const { region } = mount(fake, { parts: ["keys"] });
    expect(actions(await keyRow(region, "backup script"))).toEqual(["Rename…", "Revoke…"]);
  });

  it("holds the empty state's Create API key, and the host's line in its place", async () => {
    const empty = mount(new Fake(), { parts: [...KEY_PARTS] });
    await vi.waitFor(() => {
      const box = empty.region.querySelector("[data-part='keys'] .cp-empty");
      expect(box?.textContent).toContain("No API keys yet.");
      expect(box?.querySelector("[data-cp-action='key-create']")).not.toBeNull();
    });
    empty.region.remove();
    const elsewhere = mount(new Fake().answer("keys", ok([BACKUP])), {
      parts: [...KEY_PARTS],
      keysCreatedElsewhere: { words: "An admin makes keys for you.", href: "/admin/keys" },
    });
    await keyRows(elsewhere.region);
    const link = elsewhere.region.querySelector<HTMLAnchorElement>("[data-part='keys'] p a");
    expect(link?.textContent).toBe("An admin makes keys for you.");
    expect(link?.getAttribute("href")).toBe("/admin/keys");
    expect(elsewhere.region.querySelector("[data-cp-action='key-create']")).toBeNull();
  });
});

describe("mountSecurity: a key's permissions, and a pause", () => {
  const parts = [...KEY_PARTS, "key-rights", "key-pause"] as const;
  const PAUSED = { ...CI, paused: true };

  it("changes what a key may do, starting from what counts now", async () => {
    const without = { ...MIKA, rights: counting("view", "delete", "api_keys") };
    const fake = new Fake()
      .always("me", ok(meWith({}, { user: without })))
      .answer("keys", ok([CI]))
      .always("keys", ok([{ ...CI, rights: counting("view") }]));
    const { region } = mount(fake, { parts });
    await press(await keyRow(region, "ci"), "Permissions…");
    const d = await dialogOf("Permissions of ci");
    const boxes = rightBoxes(d);
    expect(boxes.filter((b) => b.checked).map((b) => b.value)).toEqual(["view", "delete"]);
    // What it has without effect cannot be sent, so it goes, and the box says so.
    const users = boxes.find((b) => b.value === "users");
    expect(users?.disabled).toBe(true);
    expect(users?.closest("label")?.textContent).toContain(
      "The API key has this without effect. Saving removes it.",
    );
    await tick(d, "Delete releases");
    await userEvent.click(button(d, "Save permissions"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe("The permissions of ci are saved.");
    });
    expect(fake.named("setKeyRights").map(({ args }) => args)).toEqual([
      [14, { rights: ["view"] }],
    ]);
    const row = await keyRow(region, "ci");
    expect(row.querySelectorAll(".cp-chip")).toHaveLength(1);
    expect(document.activeElement).toBe(moreOf(row));
  });

  it("offers a key only what the key that made it has", async () => {
    const child = { ...CHILD, rights: counting("view") };
    const { region } = mount(new Fake().answer("keys", ok([CI, child])), { parts });
    await press(await keyRow(region, "deploy"), "Permissions…");
    const d = await dialogOf("Permissions of deploy");
    const row = (value: string): HTMLElement =>
      d.querySelector(`input[value="${value}"]`)?.closest("label") as HTMLElement;
    expect(row("delete").querySelector("input")?.disabled).toBe(false);
    expect(row("commands").querySelector("input")?.disabled).toBe(true);
    expect(row("commands").textContent).toContain(
      "The API key that made this one does not have it.",
    );
  });

  it("keeps the permissions open with what is wrong with them", async () => {
    const fake = new Fake()
      .answer("keys", ok([CI]))
      .answer("setKeyRights", refuse(403, "auth_forbidden", "right_not_held"));
    const { region } = mount(fake, { parts });
    await press(await keyRow(region, "ci"), "Permissions…");
    const d = await dialogOf("Permissions of ci");
    await tick(d, "View");
    await tick(d, "Delete releases");
    await userEvent.click(button(d, "Save permissions"));
    const first = rightBoxes(d)[0] as HTMLInputElement;
    expect(errorOf(first)).toBe("Choose at least one.");
    expect(fake.named("setKeyRights")).toHaveLength(0);
    await tick(d, "View");
    await userEvent.click(button(d, "Save permissions"));
    await vi.waitFor(() => {
      expect(errorOf(first)).toBe("You can give only permissions you have yourself.");
    });
    expect(d.open).toBe(true);
  });

  it("pauses a key with the keys made by it, and asks nothing", async () => {
    const fake = new Fake()
      .answer("keys", ok([CI, CHILD]))
      .always("keys", ok([PAUSED, { ...CHILD, paused_above: true }]));
    const { region } = mount(fake, { parts });
    await press(await keyRow(region, "ci"), "Pause");
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe(
        "ci is paused, and so is the API key made with it. Requests with them are refused until you resume ci.",
      );
    });
    expect(fake.named("pauseKey").map(({ args }) => args)).toEqual([[14]]);
    const row = await keyRow(region, "ci");
    expect(stateOf(row)).toBe("Paused");
    expect(actions(row)).toEqual(["Rename…", "Permissions…", "Resume", "Rotate…", "Revoke…"]);
    const child = await keyRow(region, "deploy");
    expect(stateOf(child)).toBe("Paused with ci");
    expect(actions(child)).toEqual(["Rename…", "Permissions…", "Pause", "Rotate…", "Revoke…"]);
  });

  it("resumes a key", async () => {
    const fake = new Fake().answer("keys", ok([PAUSED])).always("keys", ok([CI]));
    const { region } = mount(fake, { parts });
    await press(await keyRow(region, "ci"), "Resume");
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe("ci works again.");
    });
    expect(fake.named("resumeKey").map(({ args }) => args)).toEqual([[14]]);
    expect(stateOf(await keyRow(region, "ci"))).toMatch(/^Retiring until /);
  });

  it("says that a key resumed under a paused one still waits for it", async () => {
    const both = { ...CHILD, paused: true, paused_above: true };
    const fake = new Fake()
      .answer("keys", ok([PAUSED, both]))
      .always("keys", ok([PAUSED, { ...both, paused: false }]));
    const { region } = mount(fake, { parts });
    expect(stateOf(await keyRow(region, "deploy"))).toBe("Paused");
    await press(await keyRow(region, "deploy"), "Resume");
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe("deploy works again once you resume ci.");
    });
  });

  it("offers neither for an expired key", async () => {
    const { region } = mount(new Fake().answer("keys", ok([OLD])), { parts });
    expect(actions(await keyRow(region, "old laptop"))).toEqual(["Rename…", "Revoke…"]);
  });
});

describe("mountSecurity: Create API key", () => {
  it("refuses an empty label, and nothing ticked, before sending", async () => {
    const fake = new Fake();
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    const label = field(d, "label");
    expect(document.activeElement).toBe(label);
    await userEvent.click(button(d, "Create API key"));
    expect(errorOf(label)).toBe("Give it a name.");
    await userEvent.fill(label, "backup script");
    await tick(d, "View");
    await userEvent.click(button(d, "Create API key"));
    const first = rightBoxes(d)[0] as HTMLInputElement;
    expect(errorOf(first)).toBe("Choose at least one.");
    expect(document.activeElement).toBe(first);
    await tick(d, "View");
    expect(first.hasAttribute("aria-invalid")).toBe(false);
    expect(fake.named("createKey")).toHaveLength(0);
  });

  it.each([
    ["a label of spaces", "   ", "label_empty", "Give it a name."],
    ["an over-long label", "x".repeat(129), "label_too_long", "Use at most 128 characters."],
  ])("sends %s as typed and puts the refusal on the field", async (_, typed, reason, said) => {
    const fake = new Fake().answer("createKey", refuse(400, "invalid_body", reason));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    const label = field(d, "label");
    await userEvent.fill(label, typed);
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(errorOf(label)).toBe(said);
    });
    expect(fake.named("createKey").map((c) => (c.args[0] as { label: string }).label)).toEqual([
      typed,
    ]);
  });

  it("marks the label (Required) with aria-required, so the empty field opens valid", async () => {
    const fake = new Fake();
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    const label = field(d, "label");
    expect(label.required).toBe(false);
    expect(label.matches(":invalid")).toBe(false);
    expect(label.getAttribute("aria-required")).toBe("true");
    expect(label.labels?.[0]?.querySelector(".cp-required")?.textContent).toBe("(Required)");
    await userEvent.click(button(d, "Create API key"));
    expect(errorOf(label)).toBe("Give it a name.");
  });

  it("sends the label as typed, what is ticked and the lifetime, then shows the key once", async () => {
    const stored = { ...BACKUP, id: 20, label: "ci", rights: counting("delete", "users") };
    const fake = new Fake()
      .answer("keys", ok([]), ok([stored]))
      .answer("createKey", ok({ key: "rt_example_new_secret", details: stored }));
    const { region, ran } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    expect(d.querySelector("legend")?.textContent).toBe("What this API key may do");
    expect([...d.querySelectorAll(".cp-choices small")].map((s) => s.textContent)).toEqual([
      "See the releases.",
      "Delete a release for good.",
      "Have programs run on the machine.",
      "Invite, change and remove people.",
      "Create API keys.",
    ]);
    await userEvent.fill(field(d, "label"), "  ci ");
    await tick(d, "Manage users");
    await tick(d, "Delete releases");
    await userEvent.click(button(d, "Create API key"));
    const shown = await dialogOf("New API key for ci");
    expect(shown.querySelector("code")?.textContent).toBe("rt_example_new_secret");
    // A secret that fits its box is no stop, from the first layout (enhanceCopy).
    await expect.poll(() => shown.querySelector("code")?.hasAttribute("tabindex")).toBe(false);
    expect(fake.named("createKey")[0]?.args).toEqual([
      { label: "  ci ", rights: ["view", "delete", "users"], expires_in_days: 90 },
    ]);
    expect(ran).toEqual(["auth.api_key_create"]);
    await userEvent.click(button(shown, "Done"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe("ci is ready to use.");
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Actions for ci");
    });
  });

  it("makes a key that never expires with no lifetime", async () => {
    const fake = new Fake();
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    await userEvent.fill(field(d, "label"), "agent");
    await userEvent.selectOptions(d.querySelector("select") as HTMLSelectElement, "Never");
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(fake.named("createKey")[0]?.args).toEqual([{ label: "agent", rights: ["view"] }]);
    });
    await dialogOf("New API key for agent");
  });

  it("makes a key with no boxes in an app that names no permission", async () => {
    const fake = new Fake().always("rights", ok([]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    expect(d.querySelector(".cp-choices")).toBeNull();
    await userEvent.fill(field(d, "label"), "agent");
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(fake.named("createKey")[0]?.args).toEqual([
        { label: "agent", rights: [], expires_in_days: 90 },
      ]);
    });
    await dialogOf("New API key for agent");
  });

  it('opens with "View" alone ticked, and ends the key in 90 days unless told otherwise', async () => {
    const { region } = mount(new Fake(), { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    expect(
      rightBoxes(d)
        .filter((b) => b.checked)
        .map((b) => b.value),
    ).toEqual(["view"]);
    const end = d.querySelector("select") as HTMLSelectElement;
    expect([...end.options].map((o) => [o.value, o.text])).toEqual([
      ["1", "In 1 day"],
      ["7", "In 7 days"],
      ["30", "In 30 days"],
      ["90", "In 90 days"],
      ["365", "In 365 days"],
      ["0", "Never"],
    ]);
    expect(end.selectedOptions[0]?.text).toBe("In 90 days");
  });

  it('ticks nothing at first for a person without "View"', async () => {
    const fake = new Fake().always(
      "me",
      ok(meWith({}, { user: { ...MIKA, rights: counting("delete", "api_keys") } })),
    );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    expect(rightBoxes(d).filter((b) => b.checked)).toEqual([]);
  });

  it("offers what its person may give by the newest reading of the account", async () => {
    const less = { ...MIKA, rights: counting("delete", "api_keys") };
    const fake = new Fake().answer("me", ok(meWith())).always("me", ok(meWith({}, { user: less })));
    const { region, screen } = mount(fake, { parts: [...KEY_PARTS] });
    await openCreate(region).then((d) => userEvent.click(button(d, "Cancel")));
    await screen.refresh();
    const d = await openCreate(region);
    expect(
      rightBoxes(d)
        .filter((b) => !b.disabled)
        .map((b) => [b.value, b.checked]),
    ).toEqual([
      ["delete", false],
      ["api_keys", false],
    ]);
  });

  it('gives all its person may give with one press of "All of these"', async () => {
    const fake = new Fake().always(
      "me",
      ok(meWith({}, { user: { ...MIKA, rights: counting("view", "delete", "api_keys") } })),
    );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    const all = allBox(d);
    expect(all.closest("label")?.textContent).toBe("All of these");
    expect([all.checked, all.indeterminate]).toEqual([false, true]);
    await userEvent.click(all);
    expect([all.checked, all.indeterminate]).toEqual([true, false]);
    await userEvent.fill(field(d, "label"), "agent");
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(fake.named("createKey")[0]?.args).toEqual([
        { label: "agent", rights: ["view", "delete", "api_keys"], expires_in_days: 90 },
      ]);
    });
  });

  it('takes the error away once "All of these" ticks what was missing', async () => {
    const { region } = mount(new Fake(), { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    await userEvent.fill(field(d, "label"), "agent");
    await tick(d, "View");
    await userEvent.click(button(d, "Create API key"));
    const first = rightBoxes(d)[0] as HTMLInputElement;
    expect(errorOf(first)).toBe("Choose at least one.");
    await tick(d, "All of these");
    expect(first.hasAttribute("aria-invalid")).toBe(false);
  });

  it.each(["Create API key…", "Permissions…"])(
    "lets go of its boxes once %s closes",
    async (way) => {
      const fake = new Fake().always("keys", ok([CI]));
      const { region } = mount(fake, { parts: [...KEY_PARTS, "key-rights"] });
      const row = await keyRow(region, "ci");
      if (way === "Permissions…") {
        await press(row, way);
      }
      const d = await (way === "Permissions…" ? dialogOf("Permissions of ci") : openCreate(region));
      const all = allBox(d);
      const last = rightBoxes(d).at(-1) as HTMLInputElement;
      expect(last.checked).toBe(false);
      await userEvent.click(button(d, "Cancel"));
      await vi.waitFor(() => {
        expect(d.isConnected).toBe(false);
      });
      document.body.append(all, last);
      await userEvent.click(all);
      expect([all.checked, last.checked]).toEqual([true, false]);
      all.remove();
      last.remove();
    },
  );

  it('has no "All of these" over one permission alone', async () => {
    const fake = new Fake().always(
      "me",
      ok(meWith({}, { user: { ...MIKA, rights: counting("api_keys") } })),
    );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    expect(d.textContent).toContain("Create API keys.");
    expect(d.querySelector(".cp-choices")?.textContent).not.toContain("All of these");
  });

  it("warns under the permission that is as good as the whole machine", async () => {
    const { region } = mount(new Fake(), { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    const warned = [...d.querySelectorAll("label.cp-list-row")].filter(
      (c) => c.querySelector("[data-tone='warning']") !== null,
    );
    expect(warned.map((c) => c.querySelector("span span")?.textContent)).toEqual(["Run commands"]);
    expect(warned[0]?.textContent).toContain(
      "Whoever has this can in effect do everything this app can.",
    );
  });

  it("gives a key only what its person may do, and says so under the rest", async () => {
    const fake = new Fake().always(
      "me",
      ok(meWith({}, { user: { ...MIKA, rights: counting("view", "api_keys") } })),
    );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    const boxes = rightBoxes(d);
    expect(boxes.filter((b) => !b.disabled).map((b) => b.value)).toEqual(["view", "api_keys"]);
    expect(boxes[1]?.closest("label")?.textContent).toContain(
      "You can give only permissions you have yourself.",
    );
  });

  it("puts the app's line under a created and a rotated secret", async () => {
    const until = hour(1);
    const fake = new Fake()
      .always("keys", ok([BACKUP]))
      .answer("rotateKey", ok({ key: "rt_new", details: { ...BACKUP, previous_until: until } }));
    const notes: [string, string][] = [];
    const line = document.createElement("p");
    line.append(
      "Then run ",
      Object.assign(document.createElement("code"), { textContent: "version" }),
    );
    const { region } = mount(fake, {
      parts: [...KEY_PARTS],
      keyNote: (made, key) => {
        notes.push([made, key.label]);
        if (made === "create") {
          return "Put it in the client config as token.";
        }
        return line;
      },
    });
    await userEvent.fill(field(await openCreate(region), "label"), "agent");
    await userEvent.click(button(await dialogOf("Create an API key"), "Create API key"));
    const created = await dialogOf("New API key for agent");
    expect([...created.querySelectorAll("p.cp-help")].map((p) => p.textContent)).toContain(
      "Put it in the client config as token.",
    );
    await userEvent.click(button(created, "Done"));
    await expect.poll(() => created.isConnected).toBe(false);
    await press(await keyRow(region, "backup script"), "Rotate…");
    await answerQuestion("Rotate backup script?", "Rotate API key");
    const rotated = await dialogOf("New secret for backup script");
    expect(rotated.contains(line)).toBe(true);
    expect(notes).toEqual([
      ["create", "agent"],
      ["rotate", "backup script"],
    ]);
  });

  it("keeps the dialog on a taken label, a permission the app no longer has and an empty label's answer", async () => {
    const fake = new Fake().answer(
      "createKey",
      refuse(409, "auth_key_label_taken"),
      refuse(400, "auth_unknown_right"),
      refuse(400, "invalid_body", "label_empty"),
      refuse(503, "accounts_unavailable"),
    );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    const label = field(d, "label");
    await userEvent.fill(label, "Agent");
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(errorOf(label)).toBe("You already have an API key named Agent.");
    });
    await userEvent.fill(label, "Agent 2");
    await userEvent.click(button(d, "Create API key"));
    const first = rightBoxes(d)[0] as HTMLInputElement;
    await vi.waitFor(() => {
      expect(errorOf(first)).toBe(
        "This app no longer has one of these. Reload the page, then choose again.",
      );
    });
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(errorOf(label)).toBe("Give it a name.");
    });
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("The app cannot do this right now. Try again in a few seconds.");
    });
    expect(d.open).toBe(true);
  });

  it("closes on a final refusal and says it in the section", async () => {
    const fake = new Fake().answer(
      "createKey",
      refuse(401, "auth_key_invalid"),
      refuse(400, "invalid_body"),
    );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    let d = await openCreate(region);
    await userEvent.fill(field(d, "label"), "agent");
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe(
        "Your sign-in did not check out. Sign in again, then try once more.",
      );
    });
    d = await openCreate(region);
    await userEvent.fill(field(d, "label"), "agent");
    await userEvent.click(button(d, "Create API key"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe(
        "The server could not do this. Try again in a moment.",
      );
    });
  });

  it("asks to confirm it is you when the server wants a recent sign-in", async () => {
    const fake = new Fake().answer("createKey", refuse(401, "auth_recent_auth_required"));
    // Step-up offers only the ways whose routes the host mounts.
    const { region } = mount(fake, { parts: [...KEY_PARTS, "password"] });
    const d = await openCreate(region);
    await userEvent.fill(field(d, "label"), "agent");
    await userEvent.click(button(d, "Create API key"));
    const up = await dialogOf("Confirm it is you");
    expect(document.getElementById(up.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Creating an API key needs a recent sign-in.",
    );
    await userEvent.fill(field(up, "password"), "old words here");
    await userEvent.click(button(up, "Confirm"));
    await dialogOf("New API key for agent");
    expect(fake.named("createKey")).toHaveLength(2);
  });
});

describe("mountSecurity: Rename, Rotate and Revoke", () => {
  it("renames a key in its cell, a taken label kept on the field", async () => {
    const fake = new Fake()
      .answer("keys", ok([BACKUP]), ok([{ ...BACKUP, label: "nightly backup" }]))
      .answer("renameKey", refuse(409, "auth_key_label_taken"));
    const { region, ran } = mount(fake, { parts: [...KEY_PARTS] });
    await press(await keyRow(region, "backup script"), "Rename…");
    const input = region.querySelector<HTMLInputElement>("[data-part='keys'] input");
    expect(input?.getAttribute("aria-label")).toBe("Rename backup script");
    await userEvent.keyboard("{Control>}a{/Control}ci{Enter}");
    await vi.waitFor(() => {
      expect(errorOf(input as HTMLInputElement)).toBe("You already have an API key named ci.");
    });
    await userEvent.keyboard("{Control>}a{/Control}nightly backup{Enter}");
    await vi.waitFor(async () => {
      expect((await keyRows(region))[0]?.cells[0]?.textContent).toBe("nightly backup");
    });
    expect(fake.named("renameKey").map((c) => c.args)).toEqual([
      [12, { name: "ci" }],
      [12, { name: "nightly backup" }],
    ]);
    expect(ran).toEqual(["auth.api_key_rename", "auth.api_key_rename"]);
  });

  it("sends a renamed label longer than 128 characters that maps within them", async () => {
    const fake = new Fake().answer("keys", ok([BACKUP]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    await press(await keyRow(region, "backup script"), "Rename…");
    const input = region.querySelector<HTMLInputElement>("[data-part='keys'] input");
    const typed = `A${" ".repeat(127)}B`;
    await userEvent.fill(input as HTMLInputElement, typed);
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => {
      expect(fake.named("renameKey").map((c) => c.args)).toEqual([[12, { name: typed }]]);
    });
  });

  it("says a key is gone and reads the list again", async () => {
    const fake = new Fake()
      .answer("keys", ok([BACKUP]), ok([]))
      .answer("renameKey", refuse(404, "not_found"));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    await press(await keyRow(region, "backup script"), "Rename…");
    await userEvent.keyboard("{Control>}a{/Control}x{Enter}");
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe("This API key is gone.");
      expect(region.querySelector("[data-part='keys'] .cp-empty")).not.toBeNull();
    });
  });

  it("rotates after naming the key and the overlap, then shows the new secret once", async () => {
    const until = hour(0.75);
    const fake = new Fake()
      .answer("keys", ok([BACKUP]), ok([{ ...BACKUP, previous_until: until }]))
      .answer(
        "rotateKey",
        ok({ key: "rt_new_secret", details: { ...BACKUP, previous_until: until } }),
      );
    const { region, ran } = mount(fake, { parts: [...KEY_PARTS] });
    await press(await keyRow(region, "backup script"), "Rotate…");
    const q = await dialogOf("Rotate backup script?");
    expect(q.textContent).toContain("or for 1 hour.");
    expect(q.textContent).toContain("Lost or leaked? Revoke it instead.");
    await userEvent.click(button(q, "Rotate API key"));
    const shown = await dialogOf("New secret for backup script");
    expect(shown.querySelector("code")?.textContent).toBe("rt_new_secret");
    expect(shown.textContent).toContain("or as soon as the new one is used.");
    expect(fake.named("rotateKey")[0]?.args).toEqual([12]);
    expect(ran).toEqual(["auth.api_key_rotate"]);
    await userEvent.click(button(shown, "Done"));
    const row = await vi.waitFor(async () => {
      const r = await keyRow(region, "backup script");
      expect(stateOf(r)).toMatch(/^Retiring until /);
      return r;
    });
    await press(row, "Rotate…");
    const again = await dialogOf("Rotate backup script?");
    expect(again.textContent).toContain("or for 45 minutes.");
    expect(again.textContent).toContain("The secret from the last rotation stops working at once.");
  });

  it.each([
    ["none came", noAnswer, "The app is not answering."],
    ["none came in time", { ...noAnswer, code: "timeout" }, "The app is not answering."],
    ["it could not be read", { ...noAnswer, code: "decode" }, "The app is not answering."],
    [
      "it was no answer of the app",
      { ...noAnswer, code: "unexpected" },
      "The app is not answering.",
    ],
    ["a server in front of the app gave one", refuse(502), "The server could not do this."],
  ])("shows a key made though the answer got lost: %s", async (_why, answer, said) => {
    const fake = new Fake().answer("keys", ok([]), ok([BACKUP])).answer("createKey", answer);
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const d = await openCreate(region);
    await userEvent.fill(field(d, "label"), "backup script");
    await userEvent.click(button(d, "Create API key"));
    await keyRow(region, "backup script");
    expect(noticeOf(keysSection(region))).toContain(said);
  });

  it("warns that the old secret stops at once, after a rotation whose answer got lost", async () => {
    const fake = new Fake()
      .answer("keys", ok([BACKUP]), ok([{ ...BACKUP, previous_until: hour(0.75) }]))
      .answer("rotateKey", noAnswer);
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    await press(await keyRow(region, "backup script"), "Rotate…");
    await answerQuestion("Rotate backup script?", "Rotate API key");
    const row = await vi.waitFor(async () => {
      const r = await keyRow(region, "backup script");
      expect(stateOf(r)).toMatch(/^Retiring until /);
      return r;
    });
    await press(row, "Rotate…");
    const again = await dialogOf("Rotate backup script?");
    expect(again.textContent).toContain("The secret from the last rotation stops working at once.");
  });

  it("keeps that warning while the read after the lost answer has not answered, and drops it once one did", async () => {
    const pending = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("keys", ok([BACKUP]), () => pending.promise, ok([BACKUP, CHILD]))
      .answer("rotateKey", noAnswer);
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const warned = async (): Promise<boolean> => {
      await press(await keyRow(region, "backup script"), "Rotate…");
      const d = await dialogOf("Rotate backup script?");
      const says = d.textContent.includes(
        "The secret from the last rotation stops working at once.",
      );
      await answerQuestion("Rotate backup script?", "Cancel");
      return says;
    };
    await press(await keyRow(region, "backup script"), "Rotate…");
    await answerQuestion("Rotate backup script?", "Rotate API key");
    await vi.waitFor(() => {
      expect(fake.named("keys")).toHaveLength(2);
    });
    expect(await warned()).toBe(true);
    pending.resolve(refuse(503, "accounts_unavailable"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toContain("The app cannot do this right now.");
    });
    expect(await warned()).toBe(true);
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(async () => {
      expect(await keyRows(region)).toHaveLength(2);
    });
    expect(await warned()).toBe(false);
  });

  it("shows a rotated secret once when the step-up dialog is closed while the rotation is in flight", async () => {
    const fake = new Fake()
      .answer("keys", ok([BACKUP]))
      .answer(
        "rotateKey",
        refuse(401, "auth_recent_auth_required"),
        ok({ key: "rt_new_secret", details: BACKUP }),
      );
    const { region } = mount(fake, { parts: [...KEY_PARTS, "password"] });
    await press(await keyRow(region, "backup script"), "Rotate…");
    await userEvent.click(button(await dialogOf("Rotate backup script?"), "Rotate API key"));
    const up = await dialogOf("Confirm it is you");
    const release = fake.hold("rotateKey");
    await userEvent.fill(field(up, "password"), "old words here");
    await userEvent.click(button(up, "Confirm"));
    await vi.waitFor(() => {
      expect(fake.named("rotateKey")).toHaveLength(2);
    });
    up.close();
    release();
    const shown = await dialogOf("New secret for backup script");
    expect(shown.querySelector("code")?.textContent).toBe("rt_new_secret");
    expect(fake.named("rotateKey")).toHaveLength(2);
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(1);
    await userEvent.click(button(shown, "Done"));
  });

  it("shows a rotated secret once when the screen ends while the rotation is in flight", async () => {
    const fake = new Fake()
      .answer("keys", ok([BACKUP]))
      .answer("rotateKey", ok({ key: "rt_late_secret", details: BACKUP }));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    await press(await keyRow(region, "backup script"), "Rotate…");
    const release = fake.hold("rotateKey");
    await userEvent.click(button(await dialogOf("Rotate backup script?"), "Rotate API key"));
    await vi.waitFor(() => {
      expect(fake.named("rotateKey")).toHaveLength(1);
    });
    endScreen();
    release();
    const shown = await dialogOf("New secret for backup script");
    expect(shown.querySelector("code")?.textContent).toBe("rt_late_secret");
    await userEvent.click(button(shown, "Done"));
  });

  it("shows a created and a rotated secret without the app's line when that line throws", async () => {
    const fake = new Fake()
      .always("keys", ok([BACKUP]))
      .answer("rotateKey", ok({ key: "rt_new_secret", details: BACKUP }));
    const { region } = mount(fake, {
      parts: [...KEY_PARTS],
      keyNote: (made, key) => {
        if (made === "create") {
          throw new Error("no config path");
        }
        return key.previous_until === undefined
          ? undefined
          : `The old secret works until ${key.previous_until.slice(0, 10)}.`;
      },
    });
    await userEvent.fill(field(await openCreate(region), "label"), "agent");
    await userEvent.click(button(await dialogOf("Create an API key"), "Create API key"));
    const created = await dialogOf("New API key for agent");
    expect(created.querySelector("code")?.textContent).not.toBe("");
    expect(created.querySelector("p.cp-help")).toBeNull();
    await userEvent.click(button(created, "Done"));
    await press(await keyRow(region, "backup script"), "Rotate…");
    await answerQuestion("Rotate backup script?", "Rotate API key");
    const rotated = await dialogOf("New secret for backup script");
    expect(rotated.querySelector("code")?.textContent).toBe("rt_new_secret");
    expect(rotated.querySelector("p.cp-help")).toBeNull();
    expect(fake.named("createKey")).toHaveLength(1);
    expect(fake.named("rotateKey")).toHaveLength(1);
    await userEvent.click(button(rotated, "Done"));
  });

  it("words each refusal of a rotation, with Retry only when the app is unavailable", async () => {
    const fake = new Fake()
      .answer("keys", ok([BACKUP]))
      .answer(
        "rotateKey",
        refuse(403, "auth_forbidden", "key_expired"),
        refuse(503, "accounts_unavailable"),
        refuse(403, "person_required"),
      );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const rotate = async (): Promise<void> => {
      await press(await keyRow(region, "backup script"), "Rotate…");
      await answerQuestion("Rotate backup script?", "Rotate API key");
    };
    await rotate();
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe(
        "This API key has expired. Revoke it, or create a new one.",
      );
    });
    expect(keysSection(region).querySelector(".cp-notice button")).toBeNull();
    await rotate();
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe(
        "The app cannot do this right now. Try again in a few seconds.",
      );
    });
    await userEvent.click(button(keysSection(region), "Retry"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe(
        "Only a person's signed-in session can do this, not an API key.",
      );
    });
    expect(fake.named("rotateKey")).toHaveLength(3);
  });

  it("revokes after a danger question that counts the keys it minted", async () => {
    const fake = new Fake().answer("keys", ok([CI, CHILD, BACKUP]), ok([BACKUP]));
    const { region, ran } = mount(fake, { parts: [...KEY_PARTS] });
    await press(await keyRow(region, "ci"), "Revoke…");
    const q = await dialogOf("Revoke ci and the API key made with it?");
    expect(q.textContent).toContain("both its current and its previous secret");
    await userEvent.click(button(q, "Revoke API key"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe("ci is revoked.");
    });
    expect(fake.named("revokeKey")[0]?.args).toEqual([14]);
    expect(ran).toEqual(["auth.api_key_revoke"]);
    expect(await keyRows(region)).toHaveLength(1);
  });

  it("holds the pressed revoke in the continuation for a single sign-on step-up, never in the return path", async () => {
    const fake = new Fake()
      .answer("keys", ok([CI, CHILD, BACKUP]))
      .answer("revokeKey", refuse(403, "auth_recent_auth_required"));
    const { region, went } = mount(fake, {
      parts: [...KEY_PARTS, "single-sign-on"],
      redirect: "/settings/account",
    });
    await press(await keyRow(region, "ci"), "Revoke…");
    await userEvent.click(
      button(await dialogOf("Revoke ci and the API key made with it?"), "Revoke API key"),
    );
    await userEvent.click(button(await dialogOf("Confirm it is you"), "Use Authelia"));
    await vi.waitFor(() => {
      expect(went).toHaveLength(1);
    });
    expect(fake.named("continuation.put")[0]?.args[0]).toEqual({
      screen: "security",
      action: "key-revoke-14",
      user: 1,
    });
    expect(fake.named("oidcStartStepUp")[0]?.args).toEqual([
      { redirect: `/settings/account?continue=${"n".repeat(22)}` },
    ]);
  });

  it("offers the held revoke's question on the return, opens it only on Continue, and revokes nothing by itself", async () => {
    const fake = new Fake().answer("keys", ok([CI, CHILD, BACKUP]));
    fake.continued = { screen: "security", action: "key-revoke-14", user: 1 };
    const search = `?oidc=stepped_up&continue=${"n".repeat(22)}`;
    const { region } = mount(fake, { parts: [...KEY_PARTS], search });
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Identity confirmed.");
    });
    expect(fake.named("continuation.take")[0]?.args).toEqual([search]);
    await new Promise((done) => setTimeout(done, 50));
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(fake.named("revokeKey")).toHaveLength(0);
    await userEvent.click(button(region, "Continue: Revoke"));
    const q = await dialogOf("Revoke ci and the API key made with it?");
    expect(noticeOf(region)).toBe("");
    expect(fake.named("revokeKey")).toHaveLength(0);
    await userEvent.click(button(q, "Revoke API key"));
    await vi.waitFor(() => {
      expect(noticeOf(keysSection(region))).toBe("ci is revoked.");
    });
    expect(fake.named("revokeKey")).toHaveLength(1);
  });

  it("keeps a revoked API key gone when a read sent before the revoke answers after it", async () => {
    const late = Promise.withResolvers<unknown>();
    const fresh: KeyView = { ...BACKUP, id: 20, label: "ci" };
    const fake = new Fake().answer("keys", ok([fresh, BACKUP]), () => late.promise, ok([BACKUP]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const row = await keyRow(region, "ci");
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(fake.named("keys")).toHaveLength(2);
    });
    await press(row, "Revoke…");
    await answerQuestion("Revoke ci?", "Revoke API key");
    await vi.waitFor(async () => {
      expect(await keyRows(region)).toHaveLength(1);
    });
    late.resolve(ok([fresh, BACKUP]));
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("keys")).toHaveLength(3);
    expect(await keyRows(region)).toHaveLength(1);
    expect(noticeOf(keysSection(region))).toBe("ci is revoked.");
  });

  it("reads the keys again at a retiring key's end, and when the window gets focus", async () => {
    const fake = new Fake().answer(
      "keys",
      ok([{ ...BACKUP, previous_until: new Date(Date.now() + 300).toISOString() }]),
      ok([BACKUP]),
      ok([BACKUP]),
    );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    expect(stateOf(await keyRow(region, "backup script"))).toMatch(/^Retiring until /);
    await vi.waitFor(
      async () => {
        expect(stateOf(await keyRow(region, "backup script"))).toBe("Active");
      },
      { timeout: 5000 },
    );
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(fake.named("keys")).toHaveLength(3);
    });
  });

  it("opens a row's menu at a press the keys are read again under, and draws them once it closes", async () => {
    const again = Promise.withResolvers<unknown>();
    const fake = new Fake().answer("keys", ok([BACKUP]), () => again.promise);
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const more = moreOf(await keyRow(region, "backup script"));
    const r = more.getBoundingClientRect();
    const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    await server.commands.press(at, "down");
    window.dispatchEvent(new FocusEvent("focus"));
    again.resolve(ok([BACKUP, CHILD]));
    await waited();
    expect(more.isConnected).toBe(true);
    await server.commands.press(at, "up");
    const menu = document.getElementById(more.getAttribute("popovertarget") ?? "");
    await waited();
    expect(menu?.matches(":popover-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(async () => {
      expect(await keyRows(region)).toHaveLength(2);
    });
  });

  it("holds the keys back for a press while a second finger comes and goes", async () => {
    const fake = new Fake().answer("keys", ok([BACKUP]), ok([BACKUP, CHILD]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const more = moreOf(await keyRow(region, "backup script"));
    const r = more.getBoundingClientRect();
    const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    await server.commands.press(at, "down");
    for (const type of ["pointerdown", "pointerup"]) {
      const second = { pointerId: 99, pointerType: "touch", isPrimary: false, bubbles: true };
      keysSection(region).querySelector("table")?.dispatchEvent(new PointerEvent(type, second));
    }
    window.dispatchEvent(new FocusEvent("focus"));
    await waited();
    expect(more.isConnected).toBe(true);
    await server.commands.press(at, "up");
    await waited();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(async () => {
      expect(await keyRows(region)).toHaveLength(2);
    });
  });

  it("gives focus back to its row at a Cancel, though the keys were read again under the question", async () => {
    const fake = new Fake().answer("keys", ok([BACKUP]), ok([BACKUP, CHILD]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    await press(await keyRow(region, "backup script"), "Revoke…");
    await dialogOf("Revoke backup script?");
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(fake.named("keys")).toHaveLength(2);
    });
    await waited();
    await answerQuestion("Revoke backup script?", "Cancel");
    await vi.waitFor(async () => {
      expect(await keyRows(region)).toHaveLength(2);
    });
    expect(document.activeElement).toBe(moreOf(await keyRow(region, "backup script")));
  });

  it("reads the keys again when Rename… ends, after a retiring key's end passed during it", async () => {
    const fake = new Fake().answer(
      "keys",
      ok([{ ...BACKUP, previous_until: new Date(Date.now() + 500).toISOString() }]),
      ok([BACKUP]),
      ok([BACKUP]),
    );
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    const row = await keyRow(region, "backup script");
    expect(stateOf(row)).toMatch(/^Retiring until /);
    // The read at the end answers only once Rename… is open, however long
    // opening it takes.
    const release = fake.hold("keys");
    await press(row, "Rename…");
    await vi.waitFor(
      () => {
        expect(fake.named("keys")).toHaveLength(2);
      },
      { timeout: 5000 },
    );
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(stateOf(row)).toMatch(/^Retiring until /);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(async () => {
      expect(stateOf(await keyRow(region, "backup script"))).toBe("Active");
    });
    expect(fake.named("keys")).toHaveLength(3);
  });

  it("waits twice as long each time the server sends back an end this clock has passed", async () => {
    const past = { ...BACKUP, previous_until: new Date(Date.now() - 5000).toISOString() };
    const fake = new Fake().answer("keys", ok([BACKUP])).always("keys", ok([past]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    await keyRow(region, "backup script");
    const realWait = globalThis.setTimeout.bind(globalThis);
    const reads = (): number => fake.named("keys").length;
    const readsAfter = async (ms: number): Promise<number> => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let i = 0; i < 20; i++) {
        await new Promise((done) => realWait(done, 10));
      }
      return reads();
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      window.dispatchEvent(new FocusEvent("focus"));
      expect(await readsAfter(0)).toBe(2);
      expect(await readsAfter(999)).toBe(2);
      expect(await readsAfter(1)).toBe(3);
      expect(await readsAfter(1999)).toBe(3);
      expect(await readsAfter(1)).toBe(4);
      expect(await readsAfter(3999)).toBe(4);
      expect(await readsAfter(1)).toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads at a key's end still ahead when it comes before the past end's next ask", async () => {
    const past = { ...BACKUP, previous_until: new Date(Date.now() - 5000).toISOString() };
    let start = 0;
    const ahead = (): KeyView => ({
      ...CI,
      previous_until: new Date(start + 10_000).toISOString(),
    });
    const fake = new Fake().answer("keys", ok([BACKUP])).always("keys", () => ok([past, ahead()]));
    const { region } = mount(fake, { parts: [...KEY_PARTS] });
    await keyRow(region, "backup script");
    const realWait = globalThis.setTimeout.bind(globalThis);
    const readsAfter = async (ms: number): Promise<number> => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let i = 0; i < 20; i++) {
        await new Promise((done) => realWait(done, 10));
      }
      return fake.named("keys").length;
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      start = Date.now();
      window.dispatchEvent(new FocusEvent("focus"));
      // The past end is asked again at 1 s, 3 s and 7 s; the next ask, at
      // 15 s, would come after the other key's end at 10 s.
      expect(await readsAfter(0)).toBe(2);
      expect(await readsAfter(1000)).toBe(3);
      expect(await readsAfter(2000)).toBe(4);
      expect(await readsAfter(4000)).toBe(5);
      expect(await readsAfter(3999)).toBe(5);
      expect(await readsAfter(1)).toBe(6);
    } finally {
      vi.useRealTimers();
    }
  });
});
