import type { KeyView, StateResponse, TokenView, UserView } from "@cplieger/access";
import { afterEach, describe, expect, it, vi } from "vitest";
import { server, userEvent } from "vitest/browser";

import {
  ALICE_USER,
  BACKUP,
  counting,
  everyMethod,
  Fake,
  meWith,
  MIKA,
  noAnswer,
  noSSO,
  ok,
  plainPage,
  refuse,
} from "./test-helpers/fake.js";
import {
  actions,
  answerQuestion,
  button,
  clockFrom,
  dialogOf,
  englishAt,
  errorOf,
  noticeOf,
  press,
  tick,
  useScreen,
} from "./test-helpers/security.js";
import type { AccountAction } from "./run.js";
import { mountAccessSettings } from "./settings.js";
import { mountUsers, type UsersOptions, type UsersScreen } from "./users.js";
import { defaultAccountWords } from "./words.js";

useScreen();

let life = new AbortController();
afterEach(() => {
  life.abort();
  life = new AbortController();
});

const WAYS = ALICE_USER.methods!;
const ME: UserView = {
  ...ALICE_USER,
  id: 1,
  username: "mika",
  owner: true,
  self: true,
  methods: { ...WAYS, passkey_count: 1, totp: false },
};
const SAM: UserView = {
  ...ALICE_USER,
  id: 3,
  username: "sam",
  display_name: "Sam Ortiz",
  oidc_linked: true,
  oidc_name: "sam@example.org",
  methods: {
    ...WAYS,
    password: false,
    totp: false,
    rights_from_provider: true,
    local_methods_dormant: true,
    temporary_password: { expires_at: "2099-01-01T18:00:00Z" },
  },
};
const ROBIN: UserView = {
  ...ALICE_USER,
  id: 4,
  username: "robin",
  enabled: false,
  methods: { ...WAYS, passkey_count: 2, totp: false, waiting_approval: true },
};

const STATE: StateResponse = {
  ...noSSO(everyMethod),
  setup_required: false,
  passkeys: true,
  oidc_provider: "Authelia",
  secure: true,
};

/** An owner viewer, over HTTPS, in a multi-user app. */
const owner = meWith({}, { owner: true, single_user: false });

function mount(
  fake: Fake,
  options: Partial<Omit<UsersOptions, "client" | "access">> = {},
): {
  readonly region: HTMLElement;
  readonly ran: AccountAction[];
  readonly screen: UsersScreen;
} {
  const region = document.createElement("div");
  document.body.append(region);
  const ran: AccountAction[] = [];
  const screen = mountUsers(region, {
    client: fake.client,
    app: "Release tracker",
    run: (name, work) => {
      ran.push(name);
      return work();
    },
    navigate: () => undefined,
    signal: life.signal,
    ...options,
  });
  return { region, ran, screen };
}

const people = (...list: UserView[]): Fake =>
  new Fake().always("me", ok(owner)).always("adminUsers", ok(list));

const rowsOf = (region: HTMLElement): Promise<HTMLTableRowElement[]> =>
  vi.waitFor(() => {
    const rows = [...region.querySelectorAll<HTMLTableRowElement>("tbody tr")];
    expect(rows.length).toBeGreaterThan(0);
    return rows;
  });

const rowOf = async (region: HTMLElement, name: string): Promise<HTMLTableRowElement> => {
  const row = (await rowsOf(region)).find(
    (r) => r.cells[0]?.querySelector("span span")?.textContent === name,
  );
  expect(row, name).toBeDefined();
  return row!;
};

describe("mountUsers", () => {
  it("names the provider from the state's oidc_provider", async () => {
    const { region } = mount(
      people(ME, ALICE_USER, SAM).always("state", ok({ ...STATE, oidc_provider: "Okta" })),
    );
    const [, , sam] = await rowsOf(region);
    expect(sam?.cells[2]?.textContent).toMatch(/^Okta/);
  });

  it("lists what each person may do, the owner badge, state and ways in", async () => {
    const { region } = mount(people(ME, ALICE_USER, SAM, ROBIN));
    const [mika, alice, sam, robin] = await rowsOf(region);
    expect(mika?.cells[0]?.querySelector(".cp-chip")?.textContent).toBe("Owner");
    expect(mika?.cells[0]?.textContent).toContain("You");
    expect(mika?.cells[1]?.textContent).toBe("Everything");
    expect(alice?.cells[1]?.textContent).toBe("View");
    expect(alice?.cells[2]?.textContent).toBe("Password, Authenticator app");
    expect(alice?.cells[3]?.textContent).toBe("Enabled");
    expect(sam?.cells[0]?.textContent).toContain("Sam Ortiz");
    expect(sam?.cells[1]?.textContent).toBe("Viewfrom the identity provider");
    const samWays = [...(sam?.cells[2]?.querySelectorAll("small") ?? [])].map((s) => s.textContent);
    expect(sam?.cells[2]?.textContent).toMatch(/^Authelia as sam@example\.org/);
    expect(samWays[0]).toMatch(/^Temporary password until /);
    expect(samWays[1]).toBe("Local sign-in dormant");
    expect(robin?.cells[2]?.textContent).toBe("Password, 2 passkeys");
    expect(robin?.cells[3]?.textContent).toBe("Waiting for approval");
    expect(region.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("lists a person who was approved though the answer got lost", async () => {
    const fake = new Fake()
      .always("me", ok(owner))
      .answer("adminUsers", ok([ME, ROBIN]))
      .always("adminUsers", ok([ME, { ...ROBIN, enabled: true, methods: WAYS }]))
      .answer("adminUpdateUser", noAnswer);
    const { region } = mount(fake);
    await press(await rowOf(region, "robin"), "Approve");
    await vi.waitFor(async () => {
      expect((await rowOf(region, "robin")).cells[3]?.textContent).toBe("Enabled");
    });
    expect(region.textContent).toContain("The app is not answering.");
  });

  it("draws the newest of two reads, whichever answers last", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .always("me", ok(owner))
      .answer("adminUsers", ok([ME, ALICE_USER]), () => late.promise)
      .always("adminUsers", ok([ME]));
    const { region, screen } = mount(fake);
    await rowOf(region, "alice");
    const first = screen.refresh();
    await screen.refresh();
    expect(await rowsOf(region)).toHaveLength(1);
    late.resolve(ok([ME, ALICE_USER]));
    await first;
    expect(fake.named("adminUsers")).toHaveLength(3);
    expect(await rowsOf(region)).toHaveLength(1);
    expect(region.textContent).not.toContain("alice");
  });

  it("leaves focus where it is when the host refreshes", async () => {
    const outside = document.createElement("input");
    document.body.append(outside);
    const fake = people(ME, ALICE_USER);
    const { region, screen } = mount(fake);
    await rowOf(region, "alice");
    outside.focus();
    await screen.refresh();
    expect(fake.named("adminUsers")).toHaveLength(2);
    expect(document.activeElement).toBe(outside);
  });

  it("returns focus to the edited row when a newer read answers for its save", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = people(ME, ALICE_USER);
    const { region, screen } = mount(fake);
    await press(await rowOf(region, "alice"), "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "Delete releases");
    fake.answer("adminUsers", () => late.promise);
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(fake.named("adminUsers")).toHaveLength(2);
    });
    await screen.refresh();
    const alice = await rowOf(region, "alice");
    await vi.waitFor(() => {
      expect(alice.contains(document.activeElement)).toBe(true);
    });
    late.resolve(ok([ME, ALICE_USER]));
  });

  it("keeps the newest answer drawn while an older load waits past the sketch's delay", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = people(ME, ALICE_USER).answer("adminUsers", () => late.promise);
    const { region, screen } = mount(fake);
    await screen.refresh();
    await rowOf(region, "alice");
    // Past the skeleton's 150 ms show delay, while the first load waits.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(region.querySelector(".cp-skeleton")).toBeNull();
    late.resolve(ok([ME]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(region.querySelector(".cp-skeleton")).toBeNull();
    await rowOf(region, "alice");
  });

  it("offers an owner every action, and nothing on their own row but Remove owner", async () => {
    const { region } = mount(people(ME, ALICE_USER));
    expect(actions(await rowOf(region, "mika"))).toEqual(["Remove owner"]);
    expect(actions(await rowOf(region, "alice"))).toEqual([
      "Edit…",
      "Make owner",
      "Temporary password…",
      "Delete…",
    ]);
  });

  it.each([
    [
      true,
      "To help an owner who cannot sign in, reset a second factor or replace a single sign-on link, use the app's admin socket on the server.",
    ],
    [
      false,
      "To reset a second factor or replace a single sign-on link, ask the owner to reset the account on the server.",
    ],
  ])(
    "says once under the table, to an owner %s, where the server's own resets are made",
    async (isOwner, said) => {
      const fake = people(ME, ALICE_USER, SAM).always(
        "me",
        ok(meWith({}, { owner: isOwner, single_user: false })),
      );
      const { region } = mount(fake);
      for (const name of ["alice", "sam"]) {
        const row = await rowOf(region, name);
        expect(actions(row)).not.toContain("Reset second factor…");
        expect(row.textContent).not.toContain(said);
      }
      const lines = [...region.querySelectorAll("p.cp-help")].filter((p) => p.textContent === said);
      expect(lines).toHaveLength(1);
      expect(lines[0]?.previousElementSibling?.querySelector("table")).not.toBeNull();
    },
  );

  const YOU_BREAK_GLASS =
    "Add a password and, where the app requires a second factor, an authenticator app, so you can sign in while the proxy is down. Until then, a temporary password issued on the server's admin socket gets you in.";
  const NO_BREAK_GLASS =
    "No sign-in while the proxy is down: needs a temporary password from the server";
  const OTHER_OWNER: UserView = {
    ...ALICE_USER,
    id: 5,
    username: "kai",
    owner: true,
  };

  it("tells a listed owner viewing the list how to get the break-glass sign-in, and marks each listed owner's row", async () => {
    const fake = people(ME, OTHER_OWNER, ALICE_USER);
    const { region } = mount(fake, { breakGlass: [1, 5] });
    const mika = await rowOf(region, "mika");
    const said = region.querySelector<HTMLElement>(".cp-notice");
    expect(said?.textContent).toBe(YOU_BREAK_GLASS);
    expect(said?.dataset["tone"]).toBe("warning");
    expect(said?.compareDocumentPosition(region.querySelector("table")!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(mika.cells[2]?.textContent).toContain(NO_BREAK_GLASS);
    expect((await rowOf(region, "kai")).cells[2]?.textContent).toContain(NO_BREAK_GLASS);
    expect((await rowOf(region, "alice")).cells[2]?.textContent).not.toContain(NO_BREAK_GLASS);
  });

  it("marks only the listed owner's row for a viewer the break-glass answer leaves out", async () => {
    const fake = people(ME, OTHER_OWNER);
    const { region } = mount(fake, { breakGlass: [5] });
    expect((await rowOf(region, "mika")).cells[2]?.textContent).not.toContain(NO_BREAK_GLASS);
    expect((await rowOf(region, "kai")).cells[2]?.textContent).toContain(NO_BREAK_GLASS);
    expect(region.textContent).not.toContain(YOU_BREAK_GLASS);
  });

  it("marks no row that is not an owner's, though the answer lists it", async () => {
    const fake = people(ME, ALICE_USER);
    const { region } = mount(fake, { breakGlass: [2] });
    expect((await rowOf(region, "alice")).cells[2]?.textContent).not.toContain(NO_BREAK_GLASS);
  });

  it.each([
    ["without the option", {}],
    ["with an empty answer", { breakGlass: [] }],
  ])("says nothing of the break-glass sign-in %s", async (_, options) => {
    const fake = people(ME, OTHER_OWNER);
    const { region } = mount(fake, options);
    await rowOf(region, "kai");
    expect(region.textContent).not.toContain("proxy is down");
    expect(region.querySelector(".cp-notice")).toBeNull();
  });

  it("says nothing of the server's resets in an app with one account", async () => {
    const fake = people(ME).always("me", ok(meWith({}, { owner: true, single_user: true })));
    const { region } = mount(fake);
    await rowOf(region, "mika");
    expect(region.textContent).not.toContain("admin socket");
  });

  it("gives somebody a temporary password, says what it ends, and shows it once", async () => {
    const given = { temporary_password: "ABCD-EFGH-JKLM-NPQR", expires_at: "2099-01-01T18:00:00Z" };
    const fake = people(ME, ALICE_USER).always("adminTemporaryPassword", ok(given));
    const { region, ran } = mount(fake);
    for (const isKept of [false, true]) {
      await press(await rowOf(region, "alice"), "Temporary password…");
      const d = await dialogOf("Give alice a temporary password?");
      expect(d.textContent).toContain("Their password stops working now");
      const box = d.querySelector<HTMLInputElement>("input[type=checkbox]")!;
      expect(box.labels?.[0]?.textContent).toBe("End their API keys and open invitations too");
      expect(box.checked).toBe(true);
      if (isKept) {
        await userEvent.click(box);
      }
      await userEvent.click(button(d, "Make one"));
      const shown = await dialogOf("Temporary password for alice");
      expect(shown.textContent).toContain("Hand it over in person or by phone. It works once");
      expect(shown.querySelector("code")?.textContent).toBe(given.temporary_password);
      await userEvent.click(button(shown, "Copy"));
      await userEvent.click(button(shown, "Done"));
      await vi.waitFor(() => {
        expect(noticeOf(region)).toBe("alice has a temporary password.");
      });
      expect(document.body.textContent).not.toContain(given.temporary_password);
    }
    expect(fake.named("adminTemporaryPassword").map(({ args }) => args)).toEqual([
      [ALICE_USER.id, {}],
      [ALICE_USER.id, { keep_keys: true }],
    ]);
    expect(ran).toEqual(["auth.admin_temporary_password", "auth.admin_temporary_password"]);
  });

  it("offers none for somebody who may do more", async () => {
    const some = meWith({}, { user: { ...MIKA, rights: counting("view", "users") } });
    const held = { ...ALICE_USER, rights: counting("view", "commands") };
    const { region } = mount(people(ME, held).always("me", ok(some)));
    expect(actions(await rowOf(region, "alice"))).toEqual(["Edit…", "Delete…"]);
  });

  it("offers none to whom it would be of no use, and says why the server refuses one", async () => {
    const linked = { ...SAM, id: 5, username: "kim", methods: { ...WAYS, password: false } };
    const fake = people(ME, ALICE_USER, SAM, ROBIN, linked).answer(
      "adminTemporaryPassword",
      refuse(403, "auth_forbidden", "right_not_held"),
    );
    const { region } = mount(fake);
    for (const name of ["mika", "sam", "robin", "kim"]) {
      expect(actions(await rowOf(region, name)), name).not.toContain("Temporary password…");
    }
    await press(await rowOf(region, "alice"), "Temporary password…");
    await userEvent.click(button(await dialogOf("Give alice a temporary password?"), "Make one"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "They may do more than you, so you cannot help them. Ask an owner.",
      );
    });
    fake.answer("adminTemporaryPassword", refuse(403, "auth_forbidden", "no_usable_method"));
    await press(await rowOf(region, "alice"), "Temporary password…");
    await userEvent.click(button(await dialogOf("Give alice a temporary password?"), "Make one"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toContain("It has to be reset on the server first.");
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("offers one to whom the login service managed, once the app has none any more", async () => {
    const linked = { ...SAM, id: 5, username: "kim", methods: { ...WAYS, password: false } };
    const { oidc_provider: _, ...none } = STATE;
    const { region } = mount(people(ME, linked).always("state", ok(none)));
    expect(actions(await rowOf(region, "kim"))).toContain("Temporary password…");
  });

  it("lets an owner make an enabled person an owner, after asking", async () => {
    const fake = people(ME, ALICE_USER);
    const { region, ran } = mount(fake);
    await press(await rowOf(region, "alice"), "Make owner");
    await answerQuestion("Make alice an owner?", "Make owner");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("alice is an owner.");
    });
    expect(fake.named("adminSetOwner")[0]?.args).toEqual([2, { owner: true }]);
    expect(ran).toEqual(["auth.admin_owner"]);
    expect(fake.named("adminUsers").length).toBeGreaterThan(1);
  });

  it("shows an admin who is not an owner the owners, with no way to change them", async () => {
    const fake = people(ME, ALICE_USER).always("me", ok(meWith({}, { owner: false })));
    const { region } = mount(fake);
    const row = await rowOf(region, "mika");
    expect(row.cells[0]?.querySelector(".cp-chip")?.textContent).toBe("Owner");
    expect(actions(row)).toEqual([]);
    expect(actions(await rowOf(region, "alice"))).toEqual([
      "Edit…",
      "Temporary password…",
      "Delete…",
    ]);
  });

  it("lets only an owner change somebody who manages people", async () => {
    const lead = { ...ALICE_USER, id: 8, username: "lee", rights: counting("view", "users") };
    const seen = async (isOwner: boolean): Promise<string[]> => {
      const { region } = mount(people(ME, lead).always("me", ok(meWith({}, { owner: isOwner }))));
      const offered = actions(await rowOf(region, "lee"));
      region.remove();
      return offered;
    };
    expect(await seen(false)).toEqual([]);
    expect(await seen(true)).toEqual(["Edit…", "Make owner", "Temporary password…", "Delete…"]);
  });

  it("lets somebody who is no owner give only what they have, and never Manage users", async () => {
    const some = meWith({}, { user: { ...MIKA, rights: counting("view", "users") } });
    const held = { ...ALICE_USER, rights: counting("view", "commands") };
    const fake = people(ME, held).always("me", ok(some));
    const { region } = mount(fake);
    await press(await rowOf(region, "alice"), "Edit…");
    const d = await dialogOf("Edit alice");
    const boxes = [...d.querySelectorAll<HTMLInputElement>(".cp-choices input")];
    expect(boxes.map((b) => [b.value, b.checked, b.disabled])).toEqual([
      ["view", true, false],
      ["delete", false, true],
      ["commands", true, false],
      ["users", false, true],
      ["api_keys", false, true],
    ]);
    expect(boxes[1]?.closest("label")?.textContent).toContain(
      "You can give only permissions you have yourself.",
    );
    expect(boxes[3]?.closest("label")?.textContent).toContain("Only an owner gives or takes this.");
    await tick(d, "Run commands");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(fake.named("adminUpdateUser")[0]?.args).toEqual([2, { rights: ["view"] }]);
    });
  });

  it("takes Can sign in from a person who has no permission, sending that alone", async () => {
    const none = { ...ALICE_USER, rights: [] };
    const fake = people(ME, none);
    const { region } = mount(fake);
    await press(await rowOf(region, "alice"), "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "Can sign in");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(fake.named("adminUpdateUser")[0]?.args).toEqual([2, { enabled: false }]);
    });
  });

  it("asks for a permission once every one was taken from a person who had some", async () => {
    const fake = people(ME, ALICE_USER);
    const { region } = mount(fake);
    await press(await rowOf(region, "alice"), "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "View");
    await userEvent.click(button(d, "Save"));
    expect(errorOf(d.querySelector<HTMLInputElement>(".cp-choices input")!)).toBe(
      "Choose at least one.",
    );
    expect(fake.named("adminUpdateUser")).toHaveLength(0);
  });

  it("compares permissions as sets: one unticked and ticked again changes nothing, in whatever order they came", async () => {
    const held = { ...ALICE_USER, rights: counting("commands", "view") };
    const fake = people(ME, held);
    const { region } = mount(fake);
    await press(await rowOf(region, "alice"), "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "View");
    await tick(d, "View");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(document.querySelector("dialog[open]")).toBeNull();
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("adminUpdateUser")).toHaveLength(0);
  });

  it("offers no Add user and no Invite to somebody who can give nothing", async () => {
    const lone = meWith({}, { user: { ...MIKA, rights: counting("users") } });
    const { region } = mount(people(ME, ALICE_USER).always("me", ok(lone)));
    await rowOf(region, "alice");
    const bar = region.querySelector<HTMLElement>("[data-part='users-bar']")!;
    expect(bar.querySelectorAll("button")).toHaveLength(0);
    expect(bar.hidden).toBe(true);
  });

  it("offers both in an app that has no permissions to give", async () => {
    const plain = meWith({}, { user: { ...MIKA, rights: counting("users") } });
    const { region } = mount(people(ME).always("me", ok(plain)).always("rights", ok([])));
    await rowOf(region, "mika");
    expect(button(region, "Add user…")).toBeDefined();
    expect(button(region, "Invite…")).toBeDefined();
  });

  it("offers no owner actions in an app with one account", async () => {
    const fake = people(ME).always("me", ok(meWith({}, { owner: true, single_user: true })));
    const { region } = mount(fake);
    expect(actions(await rowOf(region, "mika"))).toEqual([]);
  });

  it.each([
    [
      "owner_needs_break_glass",
      "An owner needs a password, with an authenticator app or a recovery code when the app requires a second factor.",
    ],
    ["last_owner", "This is the last owner. Make someone else an owner first."],
  ])("words the owner refusal %s", async (reason, said) => {
    const fake = people(ME).answer("adminSetOwner", refuse(403, "auth_forbidden", reason));
    const { region } = mount(fake);
    await press(await rowOf(region, "mika"), "Remove owner");
    await answerQuestion("Remove mika as an owner?", "Remove owner");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(said);
    });
  });

  it("offers a linked person Unlink single sign-on under a single sign-on mode", async () => {
    const fake = people(ME, SAM).always("state", ok({ ...STATE, sso: "for_linked" as const }));
    const { region } = mount(fake);
    expect(actions(await rowOf(region, "sam"))).toEqual([
      "Edit…",
      "Make owner",
      "Unlink single sign-on…",
      "Delete…",
    ]);
  });

  const OWN_WAY: UserView = { ...SAM, methods: WAYS };
  const NO_WAY: UserView = { ...SAM, methods: { ...WAYS, password: false } };
  it.each([
    ["alongside", SAM, "then signs in with their temporary password."],
    ["alongside", OWN_WAY, "own password or passkey"],
    ["only", SAM, "only by linking single sign-on with their temporary password"],
    [
      "alongside",
      NO_WAY,
      "It works only while sam keeps another way to sign in. The owner replaces a link on the server.",
    ],
    [
      "only",
      OWN_WAY,
      "It works only while sam keeps another way to sign in. The owner replaces a link on the server.",
    ],
  ] as const)("says under %s what an unlinked person can do next", async (mode, user, next) => {
    const fake = people(ME, user).always("state", ok({ ...STATE, sso: mode }));
    const { region, ran } = mount(fake);
    await press(await rowOf(region, "sam"), "Unlink single sign-on…");
    const d = await dialogOf("Unlink sam from Authelia?");
    expect(d.textContent).toContain(next);
    await userEvent.click(button(d, "Unlink"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("sam is unlinked from Authelia.");
    });
    expect(ran).toEqual(["auth.admin_unlink_oidc"]);
  });

  it("words an unlink the server refuses as the account's last way in", async () => {
    const fake = people(ME, NO_WAY).answer("adminUnlinkOIDC", refuse(409, "auth_last_method"));
    const { region } = mount(fake);
    await press(await rowOf(region, "sam"), "Unlink single sign-on…");
    await userEvent.click(button(await dialogOf("Unlink sam from Authelia?"), "Unlink"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "This account would have no way to sign in. The owner replaces its link on the server.",
      );
    });
  });

  it("approves a waiting registration by enabling it", async () => {
    const fake = people(ME, ROBIN);
    const { region, ran } = mount(fake);
    const row = await rowOf(region, "robin");
    await press(row, "Approve");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("robin can sign in now.");
    });
    expect(fake.named("adminUpdateUser")[0]?.args).toEqual([4, { enabled: true }]);
    expect(ran).toEqual(["auth.admin_user_update"]);
  });

  it("changes what a person may do, and keeps a refusal of it on the boxes", async () => {
    const fake = people(ME, ALICE_USER).answer(
      "adminUpdateUser",
      refuse(403, "auth_forbidden", "right_not_held"),
    );
    const { region } = mount(fake);
    await press(await rowOf(region, "alice"), "Edit…");
    const d = await dialogOf("Edit alice");
    const first = d.querySelector<HTMLInputElement>(".cp-choices input")!;
    expect(d.querySelector("legend")?.textContent).toBe("What this person may do");
    await tick(d, "Delete releases");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(errorOf(first)).toBe("You can give only permissions you have yourself.");
    });
    expect(fake.named("adminUpdateUser")[0]?.args).toEqual([2, { rights: ["view", "delete"] }]);
    await tick(d, "Delete releases");
    await tick(d, "View");
    await userEvent.click(button(d, "Save"));
    expect(errorOf(first)).toBe("Choose at least one.");
    expect(fake.named("adminUpdateUser")).toHaveLength(1);
  });

  it("says so when the app dropped a permission since the form opened", async () => {
    const fake = people(ME, ALICE_USER).answer(
      "adminUpdateUser",
      refuse(400, "auth_unknown_right"),
    );
    const { region } = mount(fake);
    await press(await rowOf(region, "alice"), "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "Delete releases");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(errorOf(d.querySelector<HTMLInputElement>(".cp-choices input")!)).toBe(
        "This app no longer has one of these. Reload the page, then choose again.",
      );
    });
  });

  it("says a person was deleted elsewhere, and reads the list again", async () => {
    const fake = people(ME, ALICE_USER).answer("adminUpdateUser", refuse(404, "not_found"));
    const { region } = mount(fake);
    await press(await rowOf(region, "alice"), "Edit…");
    const reads = fake.named("adminUsers").length;
    const d = await dialogOf("Edit alice");
    await tick(d, "Delete releases");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(defaultAccountWords["users.gone"]);
      expect(fake.named("adminUsers").length).toBeGreaterThan(reads);
    });
  });

  it("says a permission the app no longer has counts for nothing, and lets a change drop it", async () => {
    const old = { ...ALICE_USER, rights: [...counting("view"), { name: "export", counts: false }] };
    const fake = people(ME, old);
    const { region } = mount(fake);
    const row = await rowOf(region, "alice");
    expect(row.cells[1]?.textContent).toBe("ViewexportHas no effect: this app no longer has it.");
    await press(row, "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "Delete releases");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(fake.named("adminUpdateUser")[0]?.args).toEqual([2, { rights: ["view", "delete"] }]);
    });
  });

  it("keeps an owner's sign-in off when enabling it is refused for the owner's missing path", async () => {
    const otto: UserView = {
      ...ALICE_USER,
      id: 7,
      username: "otto",
      owner: true,
      enabled: false,
    };
    const fake = people(ME, otto).answer(
      "adminUpdateUser",
      refuse(403, "auth_forbidden", "owner_needs_break_glass"),
    );
    const { region } = mount(fake);
    await press(await rowOf(region, "otto"), "Edit…");
    const d = await dialogOf("Edit otto");
    // An owner may do everything, so the form offers nothing to give or take.
    expect(d.querySelector(".cp-choices")).toBeNull();
    const box = d.querySelector<HTMLInputElement>("input[type='checkbox']")!;
    await userEvent.click(box);
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(errorOf(box)).toBe(
        "An owner needs a password, with an authenticator app or a recovery code when the app requires a second factor.",
      );
    });
    expect(box.checked).toBe(false);
    expect(d.open).toBe(true);
    expect(fake.named("adminUpdateUser")[0]?.args).toEqual([7, { enabled: true }]);
  });

  it("reopens a held delete's question on Continue after a step-up's return, and deletes nothing by itself", async () => {
    const fake = people(ME, ALICE_USER);
    fake.continued = { screen: "users", action: `user-delete-${String(ALICE_USER.id)}`, user: 1 };
    const { region } = mount(fake, { search: `?oidc=stepped_up&continue=${"n".repeat(22)}` });
    await rowOf(region, "alice");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Identity confirmed.");
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(document.querySelector("dialog[open]")).toBeNull();
    await userEvent.click(button(region, "Continue: Delete"));
    await dialogOf("Delete alice?");
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("adminDeleteUsers")).toHaveLength(0);
  });

  // access sends a step-up's failure back to the page it began on.
  it.each([
    ["auth_oidc_failed", "Single sign-on did not finish. Try again, or sign in another way."],
    [
      "auth_oidc_unavailable",
      "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
    ],
    [
      "person_required",
      "Someone signed in on this browser before single sign-on finished, so nothing changed. Try again.",
    ],
    [
      "auth_invalid_credentials",
      "Authelia signed in a different account from the one linked to yours. Sign out of Authelia, then try again.",
    ],
  ])("words a step-up return of %s and reopens nothing", async (code, said) => {
    const before = location.href;
    history.replaceState(null, "", `?auth_error=${code}`);
    try {
      const { region } = mount(people(ME, ALICE_USER), { search: location.search });
      await rowOf(region, "alice");
      await vi.waitFor(() => {
        expect(noticeOf(region)).toBe(said);
      });
      expect(location.search).toBe("");
      expect(document.querySelector("dialog[open]")).toBeNull();
    } finally {
      history.replaceState(null, "", before);
    }
  });

  it("says the identity is confirmed on a step-up's return that holds no action", async () => {
    const { region } = mount(people(ME, ALICE_USER), { search: "?oidc=stepped_up" });
    await rowOf(region, "alice");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Identity confirmed.");
    });
  });

  it("offers no held delete another account began", async () => {
    const fake = people(ME, ALICE_USER);
    fake.continued = { screen: "users", action: `user-delete-${String(ALICE_USER.id)}`, user: 2 };
    const { region } = mount(fake, { search: `?oidc=stepped_up&continue=${"n".repeat(22)}` });
    await rowOf(region, "alice");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Identity confirmed.");
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(region.textContent).not.toContain("Continue:");
  });

  it("leaves a continuation another screen held for that screen", async () => {
    const fake = people(ME, ALICE_USER);
    fake.continued = {
      screen: "security",
      action: `user-delete-${String(ALICE_USER.id)}`,
      user: 1,
    };
    const { region } = mount(fake, { search: `?oidc=stepped_up&continue=${"n".repeat(22)}` });
    await rowOf(region, "alice");
    await new Promise((done) => setTimeout(done, 50));
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(noticeOf(region)).toBe("");
  });

  it.each(["before", "after"])(
    "reopens a held delete when Access settings mounts %s Users on the page",
    async (order) => {
      const fake = people(ME, ALICE_USER);
      fake.continued = { screen: "users", action: `user-delete-${String(ALICE_USER.id)}`, user: 1 };
      const before = location.href;
      history.replaceState(null, "", `?oidc=stepped_up&continue=${"n".repeat(22)}`);
      const settings = (): void => {
        const box = document.createElement("div");
        document.body.append(box);
        mountAccessSettings(box, {
          client: fake.client,
          app: "Release tracker",
          navigate: () => undefined,
          signal: life.signal,
        });
      };
      try {
        if (order === "before") {
          settings();
        }
        const { region } = mount(fake);
        if (order === "after") {
          settings();
        }
        await rowOf(region, "alice");
        await vi.waitFor(() => {
          expect(region.textContent).toContain("Continue: Delete");
        });
        const said = document.querySelectorAll(
          "[data-part='notice'] .cp-notice [data-part='body']",
        );
        expect([...said].map((n) => n.textContent)).toEqual(["Identity confirmed."]);
        expect(location.search).toBe("");
        expect(fake.named("continuation.take")).toHaveLength(1);
      } finally {
        history.replaceState(null, "", before);
      }
    },
  );

  it("re-reads the list after a change, so the row facts are the server's", async () => {
    const fake = people(ME, ALICE_USER);
    const { region } = mount(fake);
    await press(await rowOf(region, "alice"), "Delete…");
    await answerQuestion("Delete alice?", "Delete user");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("alice is deleted.");
    });
    expect(fake.named("adminUsers")).toHaveLength(2);
  });

  it("draws only This app needs HTTPS when the list is refused with auth_https_required", async () => {
    const fake = new Fake().always("adminUsers", plainPage);
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(region.querySelector("table, button, [data-part='users-bar']")).toBeNull();
  });

  it("says only an admin can see the users when the list is refused", async () => {
    const fake = new Fake().always("adminUsers", refuse(403, "auth_right_required"));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "You do not have the permission to see the users. Ask an admin.",
      );
    });
  });

  it("takes every control away at a refused change though nothing answers after it", async () => {
    const fake = people(ME, ALICE_USER);
    const { region } = mount(fake);
    const row = await rowOf(region, "alice");
    fake.always("adminUpdateUser", refuse(403, "auth_right_required"));
    fake.always("adminUsers", noAnswer);
    await press(row, "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "Can sign in");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(region.querySelector("table, button, input")).toBeNull();
    });
    expect(noticeOf(region)).toBe("You do not have the permission to see the users. Ask an admin.");
  });

  it("draws no list that was asked for before the permission went", async () => {
    const fake = people(ME, ALICE_USER);
    const { region, screen } = mount(fake);
    const row = await rowOf(region, "alice");
    fake.always("adminUpdateUser", refuse(403, "auth_right_required"));
    await press(row, "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "Can sign in");
    const release = fake.hold("adminUsers");
    const asked = screen.refresh();
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(region.querySelector("table")).toBeNull();
    });
    release();
    await asked;
    expect(region.querySelector("table, button, input")).toBeNull();
    expect(noticeOf(region)).toBe("You do not have the permission to see the users. Ask an admin.");
  });

  it("takes every control away once a key's revoke says the permission is gone", async () => {
    const fake = people(ME, ALICE_USER)
      .always("adminKeys", ok([BACKUP]))
      .answer("adminRevokeKey", refuse(403, "auth_right_required"));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(region.querySelectorAll("table")).toHaveLength(2);
    });
    fake.always("adminUsers", noAnswer);
    const keys = [...region.querySelectorAll<HTMLTableRowElement>("tbody tr")].at(-1)!;
    await userEvent.click(keys.querySelector<HTMLElement>("[data-col='actions'] button")!);
    await userEvent.click(
      await vi.waitFor(() => {
        const yes = document.querySelector<HTMLElement>("dialog[open] button[data-tone='danger']");
        expect(yes).not.toBeNull();
        return yes!;
      }),
    );
    await vi.waitFor(() => {
      expect(region.querySelector("table, button, input")).toBeNull();
    });
    expect(noticeOf(region)).toBe("You do not have the permission to see the users. Ask an admin.");
  });

  it("takes every control away once the permission is gone, keeping why, and gives them back with it", async () => {
    const fake = people(ME, ALICE_USER).always("adminKeys", ok([BACKUP]));
    const { region, screen } = mount(fake);
    const row = await rowOf(region, "alice");
    await vi.waitFor(() => {
      expect(region.querySelectorAll("table")).toHaveLength(2);
    });
    fake.always("adminUsers", refuse(403, "auth_right_required"));
    fake.always("adminKeys", refuse(403, "auth_right_required"));
    fake.always("adminUpdateUser", refuse(403, "auth_right_required"));
    await press(row, "Edit…");
    const d = await dialogOf("Edit alice");
    await tick(d, "Can sign in");
    await userEvent.click(button(d, "Save"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "You do not have the permission to see the users. Ask an admin.",
      );
    });
    expect(region.querySelector("table, button, input")).toBeNull();
    expect([...region.querySelectorAll("h2, h3")].map((n) => n.textContent)).toEqual(["Users"]);
    expect(document.activeElement).toBe(region.querySelector("h2"));
    fake.always("adminUsers", ok([ME, ALICE_USER])).always("adminKeys", ok([BACKUP]));
    await screen.refresh();
    await rowOf(region, "alice");
    await vi.waitFor(() => {
      expect(region.querySelectorAll("table")).toHaveLength(2);
    });
    expect(button(region, "Add user…")).toBeDefined();
    expect(noticeOf(region)).toBe("");
  });

  it("names the server for a temporary password where no admin can give one", async () => {
    const line = async (more: object, parts?: Parameters<typeof mount>[1]): Promise<string> => {
      const fake = people(ME, ALICE_USER).always("state", ok({ ...STATE, ...more }));
      const { region } = mount(fake, parts);
      await rowOf(region, "alice");
      const foot = region.textContent;
      await userEvent.click(button(region, "Add user…"));
      const d = await dialogOf("Add a user");
      const sentence = d.textContent;
      await userEvent.click(button(d, "Cancel"));
      document.body.replaceChildren();
      return `${foot} ${sentence}`;
    };
    const SERVER = "until the owner issues it a temporary password on the server";
    const all = await line({});
    expect(all).toContain("until you give it a temporary password");
    expect(all).toContain("To help an owner who cannot sign in, reset a second factor");
    // There a password of the app is no way in, so no row offers one.
    expect(await line({ sso: "only" })).toContain(SERVER);
    const without = await line({}, { parts: ["password", "temporary-password"] });
    expect(without).toContain(SERVER);
    expect(without).toContain("To issue a temporary password, reset a second factor");
  });

  it("offers Retry when the list cannot be read", async () => {
    const fake = new Fake()
      .answer("adminUsers", refuse(503, "accounts_unavailable"))
      .always("me", ok(owner));
    fake.always("adminUsers", ok([ME]));
    const { region } = mount(fake);
    await userEvent.click(await vi.waitFor(() => button(region, "Retry")));
    await rowOf(region, "mika");
  });

  it.each([
    [
      ["password", "temporary-password", "admin-temporary-password", "invites"],
      "The account has no way to sign in until you give it a temporary password, in its row. To let the person choose their own password, invite them instead.",
    ],
    [
      ["password", "temporary-password"],
      "The account has no way to sign in until the owner issues it a temporary password on the server.",
    ],
  ] as const)(
    "adds a user by name and permissions alone, and issues nothing (parts %j)",
    async (parts, sentence) => {
      const fake = people(ME);
      const { region, ran } = mount(fake, { parts: [...parts] });
      await userEvent.click(await vi.waitFor(() => button(region, "Add user…")));
      const d = await dialogOf("Add a user");
      expect(d.textContent).toContain(sentence);
      expect(d.querySelector("select[name='ttl_hours']")).toBeNull();
      await userEvent.fill(d.querySelector<HTMLInputElement>("input[name='username']")!, "  noor ");
      await userEvent.click(button(d, "Add user"));
      expect(errorOf(d.querySelector<HTMLInputElement>(".cp-choices input")!)).toBe(
        "Choose at least one.",
      );
      await tick(d, "Delete releases");
      await userEvent.click(button(d, "Add user"));
      await vi.waitFor(() => {
        expect(noticeOf(region)).toBe("noor is added.");
      });
      expect(fake.named("adminCreateUser")[0]?.args).toEqual([
        { username: "noor", rights: ["delete"] },
      ]);
      expect(ran).toEqual(["auth.admin_user_create"]);
      expect(document.querySelector("dialog[open] code")).toBeNull();
    },
  );

  it("keeps the added user once the step-up dialog is closed while the create is in flight", async () => {
    const fake = people(ME).answer(
      "adminCreateUser",
      refuse(401, "auth_recent_auth_required"),
      ok({ ...ME, id: 9, username: "noor" }),
    );
    const { region } = mount(fake);
    await userEvent.click(await vi.waitFor(() => button(region, "Add user…")));
    const d = await dialogOf("Add a user");
    await userEvent.fill(d.querySelector<HTMLInputElement>("input[name='username']")!, "noor");
    await tick(d, "View");
    await userEvent.click(button(d, "Add user"));
    const up = await dialogOf("Confirm it is you");
    const release = fake.hold("adminCreateUser");
    await userEvent.fill(
      up.querySelector<HTMLInputElement>("input[name='password']")!,
      "old words",
    );
    await userEvent.click(button(up, "Confirm"));
    await vi.waitFor(() => {
      expect(fake.named("adminCreateUser")).toHaveLength(2);
    });
    up.close();
    await new Promise((r) => {
      up.addEventListener("close", r, { once: true });
    });
    release();
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("noor is added.");
    });
    expect(document.querySelector("dialog[open] code")).toBeNull();
  });

  it.each([
    ["auth_username_taken", undefined, "That address is taken. Choose another."],
    ["auth_username_invalid", "disallowed_character", undefined],
  ] as const)("keeps %s on the username field", async (code, reason, said) => {
    const fake = people(ME).answer("adminCreateUser", refuse(400, code, reason));
    const { region } = mount(fake);
    await userEvent.click(await vi.waitFor(() => button(region, "Add user…")));
    const d = await dialogOf("Add a user");
    const name = d.querySelector<HTMLInputElement>("input[name='username']")!;
    await userEvent.fill(name, "noor");
    await tick(d, "View");
    await userEvent.click(button(d, "Add user"));
    await vi.waitFor(() => {
      expect(errorOf(name)).not.toBe("");
    });
    if (said !== undefined) {
      expect(errorOf(name)).toBe(said);
    }
    expect(d.open).toBe(true);
  });

  it("refuses an empty username before sending", async () => {
    const fake = people(ME);
    const { region } = mount(fake);
    await userEvent.click(await vi.waitFor(() => button(region, "Add user…")));
    const d = await dialogOf("Add a user");
    await userEvent.click(button(d, "Add user"));
    expect(errorOf(d.querySelector<HTMLInputElement>("input[name='username']")!)).not.toBe("");
    expect(fake.named("adminCreateUser")).toHaveLength(0);
  });

  it("marks the username Required. with aria-required, so the empty field opens valid", async () => {
    const fake = people(ME);
    const { region } = mount(fake);
    await userEvent.click(await vi.waitFor(() => button(region, "Add user…")));
    const d = await dialogOf("Add a user");
    const name = d.querySelector<HTMLInputElement>("input[name='username']")!;
    expect(name.required).toBe(false);
    expect(name.matches(":invalid")).toBe(false);
    expect(name.getAttribute("aria-required")).toBe("true");
    expect(document.getElementById(name.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Required.",
    );
    await userEvent.click(button(d, "Add user"));
    expect(errorOf(name)).toBe("Enter an email address.");
  });

  it("makes an invite link for a named account and shows it once, its token in the fragment", async () => {
    const fake = people(ME);
    const { region, ran } = mount(fake, { invitePath: "/join" });
    await userEvent.click(await vi.waitFor(() => button(region, "Invite…")));
    const d = await dialogOf("Invite someone");
    expect(d.textContent).toContain(
      "The link lets one person make the account with this name and these permissions. Send it only to them.",
    );
    const name = d.querySelector<HTMLInputElement>("input[name='username']")!;
    expect(document.activeElement).toBe(name);
    expect(name.getAttribute("aria-required")).toBe("true");
    await userEvent.fill(name, "  noor ");
    await tick(d, "View");
    expect(d.querySelector<HTMLSelectElement>("select[name='hours']")?.value).toBe("168");
    await userEvent.selectOptions(d.querySelector("select[name='hours']")!, "24");
    await userEvent.click(button(d, "Make the link"));
    const shown = await dialogOf("Invite link");
    expect(shown.querySelector("code")?.textContent).toBe(
      `${location.origin}/join#token=inv-test-token`,
    );
    expect(fake.named("adminInvite")[0]?.args).toEqual([
      { username: "noor", rights: ["view"], hours: 24 },
    ]);
    expect(ran).toEqual(["auth.admin_invite"]);
    expect(fake.named("adminTokens").length).toBeGreaterThan(0);
    await userEvent.click(button(shown, "Done"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("The invite link for noor is made.");
    });
  });

  it("refuses an empty account name on the invite before sending", async () => {
    const fake = people(ME);
    const { region } = mount(fake);
    await userEvent.click(await vi.waitFor(() => button(region, "Invite…")));
    const d = await dialogOf("Invite someone");
    await userEvent.click(button(d, "Make the link"));
    expect(errorOf(d.querySelector<HTMLInputElement>("input[name='username']")!)).toBe(
      "Enter an email address.",
    );
    expect(fake.named("adminInvite")).toHaveLength(0);
    expect(d.open).toBe(true);
  });

  it.each([
    ["auth_username_taken", undefined, "That address is taken. Choose another."],
    [
      "auth_username_invalid",
      "disallowed_character",
      "This address contains a character that cannot be used.",
    ],
  ] as const)(
    "keeps %s on the invite's name field, with no link made",
    async (code, reason, said) => {
      const fake = people(ME).answer("adminInvite", refuse(400, code, reason));
      const { region } = mount(fake);
      await userEvent.click(await vi.waitFor(() => button(region, "Invite…")));
      const d = await dialogOf("Invite someone");
      const name = d.querySelector<HTMLInputElement>("input[name='username']")!;
      await userEvent.fill(name, "sam");
      await tick(d, "View");
      await userEvent.click(button(d, "Make the link"));
      await vi.waitFor(() => {
        expect(errorOf(name)).toBe(said);
      });
      expect(document.activeElement).toBe(name);
      expect(d.open).toBe(true);
      expect(document.querySelector("dialog[open] code")).toBeNull();
      await userEvent.fill(name, "noor");
      expect(name.hasAttribute("aria-invalid")).toBe(false);
      await userEvent.click(button(d, "Make the link"));
      await dialogOf("Invite link");
      expect(fake.named("adminInvite")[1]?.args[0]).toMatchObject({ username: "noor" });
    },
  );

  it("shows an invite link once when the screen ends while issuing it is in flight", async () => {
    const fake = people(ME, ALICE_USER);
    const { region } = mount(fake, { invitePath: "/join" });
    await userEvent.click(await vi.waitFor(() => button(region, "Invite…")));
    const d = await dialogOf("Invite someone");
    await userEvent.fill(d.querySelector<HTMLInputElement>("input[name='username']")!, "noor");
    await tick(d, "View");
    const release = fake.hold("adminInvite");
    await userEvent.click(button(d, "Make the link"));
    await vi.waitFor(() => {
      expect(fake.named("adminInvite")).toHaveLength(1);
    });
    life.abort();
    release();
    const shown = await dialogOf("Invite link");
    expect(shown.querySelector("code")?.textContent).toBe(
      `${location.origin}/join#token=inv-test-token`,
    );
    await userEvent.click(button(shown, "Done"));
  });

  it("refuses an invite path that reads as no URL before it reads or issues anything", () => {
    const fake = people(ME);
    expect(() => mount(fake, { invitePath: "https://[" })).toThrow(RangeError);
    expect(fake.named("me")).toHaveLength(0);
    expect(fake.named("adminInvite")).toHaveLength(0);
  });

  it.each([
    ["a mail address", "mailto:help@example.com"],
    ["a script", "javascript:void(0)"],
    ["a data URL", "data:text/html,invite"],
    ["another site", "https://elsewhere.example/invite"],
    ["a sign-in in the address", `${location.protocol}//admin:secret@${location.host}/invite`],
    ["an empty sign-in in the address", `${location.protocol}//@${location.host}/invite`],
    [
      "an empty name and password in the address",
      `${location.protocol}//:@${location.host}/invite`,
    ],
  ])("refuses an invite path to %s before it reads or issues anything", (_, path) => {
    const fake = people(ME);
    expect(() => mount(fake, { invitePath: path })).toThrow(RangeError);
    expect(fake.named("me")).toHaveLength(0);
    expect(fake.named("adminInvite")).toHaveLength(0);
  });

  it.each([
    ["a backslash", "/in\\vite"],
    ["a tab", "/in\tvite"],
    ["a bidi control", "/invite\u202e"],
    ["a dot segment", "/x/../invite"],
  ])("refuses an invite path with %s before it reads or issues anything", (_, path) => {
    const fake = people(ME);
    expect(() => mount(fake, { invitePath: path })).toThrow(RangeError);
    expect(fake.named("me")).toHaveLength(0);
    expect(fake.named("adminInvite")).toHaveLength(0);
  });

  it("offers no Add user, Invite or invites in an app with one account", async () => {
    const fake = people(ME).always("me", ok(meWith({}, { owner: true, single_user: true })));
    const { region } = mount(fake);
    await rowOf(region, "mika");
    expect(region.textContent).not.toContain("Add user…");
    expect(region.querySelector("[data-part='invites']")).toBeNull();
  });
});

const CI: KeyView = { ...BACKUP, id: 12, label: "ci", username: "mika", rights: counting("users") };
const NIGHTLY: KeyView = {
  ...BACKUP,
  id: 14,
  label: "nightly",
  username: "mika",
  parent_key_id: 12,
};
const BOT: UserView = {
  ...ALICE_USER,
  id: 5,
  username: "bot",
  made_by: [{ user: 1 }, { key: 12 }, { key: 14 }],
};
const KAI: UserView = {
  ...ALICE_USER,
  id: 6,
  username: "kai",
  made_by: [{ user: 8 }, { key: 9 }],
};
const FROM_ADMIN: TokenView = {
  id: "i1",
  purpose: "invite",
  username: "noor",
  rights: ["view"],
  created_at: "2026-11-14T09:00:00Z",
  expires_at: "2099-01-01T09:00:00Z",
};
const FROM_NIGHTLY: TokenView = {
  ...FROM_ADMIN,
  id: "i2",
  username: "build-bot",
  rights: ["view", "users"],
  issued_by_key: 14,
  issuer_lineage: [12, 14],
};

const reached = (): Fake =>
  people(ME, BOT, KAI)
    .always("adminKeys", ok([CI, NIGHTLY]))
    .always("adminTokens", ok([FROM_ADMIN, FROM_NIGHTLY]));

const section = (region: HTMLElement, part: string): Promise<HTMLElement> =>
  vi.waitFor(() => {
    const s = region.querySelector<HTMLElement>(`[data-part='${part}']`);
    expect(s, part).not.toBeNull();
    return s!;
  });

describe("mountUsers, who added whom", () => {
  it("shows the way each person came, its first step first, and who or what is gone by its number", async () => {
    const { region } = mount(reached());
    const bot = await rowOf(region, "bot");
    const crumbs = bot.querySelector("nav.cp-crumbs")!;
    expect(crumbs.getAttribute("aria-label")).toBe("Who added bot");
    expect([...crumbs.children].map((c) => c.textContent)).toEqual(["mika", "ci", "nightly"]);
    expect([...crumbs.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["ci", "nightly"]);
    expect(crumbs.querySelector("a")?.getAttribute("href")).toMatch(/[?&]key=12$/);
    const kai = await rowOf(region, "kai");
    expect([...kai.querySelector("nav.cp-crumbs")!.children].map((c) => c.textContent)).toEqual([
      "deleted person 8",
      "revoked API key 9",
    ]);
    const heads = [...region.querySelectorAll("[data-part='users'] thead th")];
    expect(heads.map((th) => th.textContent)).toContain("Added by");
  });

  it("names each key's owner from the username the every-account list carries", async () => {
    const fake = people(ME, BOT, KAI)
      .always("adminKeys", ok([CI, { ...NIGHTLY, username: "alice" }]))
      .always("adminTokens", ok([]));
    const { region } = mount(fake);
    const keys = await section(region, "admin-keys");
    const owners = await vi.waitFor(() => {
      const heads = [...keys.querySelectorAll("thead th")].map((th) => th.textContent);
      const at = heads.indexOf("Belongs to");
      expect(at, heads.join()).toBeGreaterThan(-1);
      const rows = [...keys.querySelectorAll<HTMLTableRowElement>("tbody tr")];
      expect(rows).toHaveLength(2);
      return rows.map((r) => r.cells[at]?.textContent);
    });
    expect(owners).toEqual(["mika", "alice"]);
  });

  it("names a key it could not read the list of, never calling it revoked", async () => {
    const fake = reached().always("adminKeys", refuse(503, "accounts_unavailable"));
    const { region } = mount(fake);
    const bot = await rowOf(region, "bot");
    expect([...bot.querySelectorAll("nav.cp-crumbs a")].map((a) => a.textContent)).toEqual([
      "API key 12",
      "API key 14",
    ]);
    expect((await rowOf(region, "kai")).querySelector("nav.cp-crumbs a")?.textContent).toBe(
      "API key 9",
    );
  });

  it("keeps the keys table's newer list over an older whole read's", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = reached();
    const { region, screen } = mount(fake);
    const keys = await section(region, "admin-keys");
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("nightly");
    });
    const before = fake.named("adminKeys").length;
    fake.answer("adminKeys", () => late.promise);
    const refreshing = screen.refresh();
    await vi.waitFor(() => {
      expect(fake.named("adminKeys")).toHaveLength(before + 1);
    });
    fake.always("adminKeys", ok([{ ...CI, label: "deploy" }, NIGHTLY]));
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("deploy");
    });
    late.resolve(ok([CI, NIGHTLY]));
    await refreshing;
    const bot = await rowOf(region, "bot");
    expect(bot.querySelector("nav.cp-crumbs a")?.textContent).toBe("deploy");
  });

  it("names a person and an API key that are gone by what they were called", async () => {
    const LEO: UserView = {
      ...ALICE_USER,
      id: 7,
      username: "leo",
      made_by: [
        { user: 8, name: "nina" },
        { key: 9, name: "deploy" },
        { user: 1, name: "an older name" },
      ],
    };
    const fake = reached().always("adminUsers", ok([ME, LEO]));
    const { region } = mount(fake);
    const leo = await rowOf(region, "leo");
    await vi.waitFor(() => {
      expect(
        [...leo.querySelectorAll("nav.cp-crumbs > *")].map((step) => step.textContent),
      ).toEqual(["nina (deleted)", "deploy (revoked)", ME.username]);
    });
  });

  it("names a new key once the keys table's read answers after the whole read", async () => {
    const late = Promise.withResolvers<unknown>();
    const NEW: KeyView = { ...BACKUP, id: 99, label: "agent", username: "mika" };
    const LEO: UserView = { ...ALICE_USER, id: 7, username: "leo", made_by: [{ key: 99 }] };
    const fake = reached();
    const { region, screen } = mount(fake);
    const keys = await section(region, "admin-keys");
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("nightly");
    });
    fake
      .always("adminUsers", ok([ME, BOT, KAI, LEO]))
      .always("adminKeys", ok([CI, NIGHTLY, NEW]))
      .answer("adminKeys", ok([CI, NIGHTLY, NEW]), () => late.promise);
    const refreshing = screen.refresh();
    window.dispatchEvent(new FocusEvent("focus"));
    await refreshing;
    late.resolve(ok([CI, NIGHTLY, NEW]));
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("agent");
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const leo = await rowOf(region, "leo");
    expect(leo.querySelector("nav.cp-crumbs a")?.textContent).toBe("agent");
  });

  it("never draws the keys table's older read once a newer whole read took the keys", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = reached();
    const { region, screen } = mount(fake);
    const keys = await section(region, "admin-keys");
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("nightly");
    });
    const before = fake.named("adminKeys").length;
    fake.answer("adminKeys", () => late.promise);
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(fake.named("adminKeys")).toHaveLength(before + 1);
    });
    fake
      .always("adminKeys", ok([{ ...CI, label: "deploy" }, NIGHTLY]))
      .answer("adminUsers", refuse(503, "accounts_unavailable"));
    await screen.refresh();
    late.resolve(ok([{ ...CI, label: "stale" }, NIGHTLY]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(keys.textContent).toContain("nightly");
    expect(keys.textContent).not.toContain("stale");
  });

  it("ends with the keys table naming the keys the people rows name", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = reached();
    const { region, screen } = mount(fake);
    const keys = await section(region, "admin-keys");
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("nightly");
    });
    const before = fake.named("adminKeys").length;
    fake.answer("adminKeys", () => late.promise);
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(fake.named("adminKeys")).toHaveLength(before + 1);
    });
    fake.always("adminKeys", ok([{ ...CI, label: "deploy" }, NIGHTLY]));
    await screen.refresh();
    late.resolve(ok([{ ...CI, label: "stale" }, NIGHTLY]));
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("deploy");
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(keys.textContent).not.toContain("stale");
    const bot = await rowOf(region, "bot");
    expect(bot.querySelector("nav.cp-crumbs a")?.textContent).toBe("deploy");
  });

  it("opens a person's menu at a press the keys are read again under, and renames the key once it closes", async () => {
    const again = Promise.withResolvers<unknown>();
    const fake = reached();
    const { region } = mount(fake);
    const keys = await section(region, "admin-keys");
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("nightly");
    });
    const more = (await rowOf(region, "bot")).querySelector<HTMLElement>("button[popovertarget]")!;
    const r = more.getBoundingClientRect();
    const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    fake.answer("adminKeys", () => again.promise);
    await server.commands.press(at, "down");
    window.dispatchEvent(new FocusEvent("focus"));
    again.resolve(ok([{ ...CI, label: "deploy" }, NIGHTLY]));
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("deploy");
    });
    await server.commands.press(at, "up");
    const menu = document.getElementById(more.getAttribute("popovertarget") ?? "");
    expect(menu?.matches(":popover-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(async () => {
      const bot = await rowOf(region, "bot");
      expect(bot.querySelector("nav.cp-crumbs a")?.textContent).toBe("deploy");
    });
  });

  it("stops calling a key revoked once the keys table's own read is refused", async () => {
    const fake = reached();
    const { region } = mount(fake);
    const keys = await section(region, "admin-keys");
    await vi.waitFor(() => {
      expect(keys.textContent).toContain("nightly");
    });
    const kai = await rowOf(region, "kai");
    expect(kai.querySelector("nav.cp-crumbs a")?.textContent).toBe("revoked API key 9");
    fake.answer("adminKeys", refuse(503, "accounts_unavailable"));
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(async () => {
      const row = await rowOf(region, "kai");
      expect(row.querySelector("nav.cp-crumbs a")?.textContent).toBe("API key 9");
    });
    expect(region.textContent).not.toContain("revoked key");
  });

  it("filters by a key in place, and Show all users drops it", async () => {
    const fake = reached();
    const queries: string[] = [];
    const { region } = mount(fake, { search: "", onQuery: (p) => queries.push(p.toString()) });
    const bot = await rowOf(region, "bot");
    await userEvent.click(bot.querySelector("nav.cp-crumbs a")!);
    await vi.waitFor(() => {
      expect(region.querySelector("h2")?.textContent).toBe("Users added through ci");
    });
    expect(queries).toEqual(["key=12"]);
    expect(document.activeElement).toBe(region.querySelector("h2"));
    const shown = await rowsOf(region.querySelector<HTMLElement>("[data-part='users']")!);
    expect(shown.map((row) => row.dataset["cpUser"])).toEqual(["5"]);
    const invites = await section(region, "invites");
    expect(invites.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(invites.querySelector("tbody tr")?.textContent).toContain("API key nightly");
    await userEvent.click(
      [...region.querySelectorAll("a")].find((a) => a.textContent === "Show all users")!,
    );
    await vi.waitFor(() => {
      expect(region.querySelector("h2")?.textContent).toBe("Users");
    });
    expect(queries).toEqual(["key=12", ""]);
    await rowOf(region, "kai");
  });

  it.each([
    ["refused", "They are let in no more by Authelia."],
    ["not_admitted", "The app's rule for single sign-on admits them no more."],
    ["unreachable", "There has been no answer from Authelia about them for a week."],
  ] as const)("says why somebody is away: %s", async (away, why) => {
    const kai = { ...KAI, methods: { ...WAYS, away } };
    const fake = reached().always("adminUsers", ok([ME, kai]));
    const { region } = mount(fake);
    const row = await rowOf(region, "kai");
    expect(row.textContent).toContain(
      `Away${why} Their API keys and invitations rest until they sign in with it again.`,
    );
  });

  it("heads the people of a revoked API key by the name it had", async () => {
    const kai = { ...KAI, made_by: [{ user: 8 }, { key: 9, name: "deploy" }] };
    const fake = reached().always("adminUsers", ok([ME, kai]));
    const { region } = mount(fake, { search: "?key=9", onQuery: () => undefined });
    await vi.waitFor(() => {
      expect(region.querySelector("h2")?.textContent).toBe("Users added through deploy (revoked)");
    });
  });

  it("reads the filter from the address, and says when no one was added through it", async () => {
    const fake = reached().always("adminUsers", ok([ME, KAI]));
    const { region } = mount(fake, { search: "?key=14", onQuery: () => undefined });
    await vi.waitFor(() => {
      expect(region.textContent).toContain("No one was added through this API key.");
    });
    expect(region.querySelector("h2")?.textContent).toBe("Users added through nightly");
    expect(region.querySelector("[data-cp-user]")).toBeNull();
  });

  it.each(["?key=0", "?key=-3", "?key=1.5", "?key=abc", "?key=99999999999999999"])(
    "ignores a key filter %s that names no key",
    async (search) => {
      const fake = reached();
      const { region } = mount(fake, { search, onQuery: () => undefined });
      await rowOf(region, "bot");
      expect(fake.named("adminUsers")[0]?.args).toEqual([]);
    },
  );

  it("lists the waiting invites with the account each makes and who made it, never a secret", async () => {
    const { region } = mount(reached());
    const invites = await section(region, "invites");
    const rows = await vi.waitFor(() => {
      const r = [...invites.querySelectorAll<HTMLTableRowElement>("tbody tr")];
      expect(r).toHaveLength(2);
      return r;
    });
    expect([...invites.querySelectorAll("thead th")].map((h) => h.textContent)).toEqual([
      "Kind",
      "Account",
      "Permissions",
      "Made",
      "Works until",
      "Made by",
    ]);
    expect(rows[0]?.cells[0]?.textContent).toBe("Invite");
    expect(rows[0]?.cells[1]?.textContent).toBe("noor");
    expect(rows[0]?.cells[2]?.textContent).toBe("View");
    expect(rows[0]?.cells[5]?.textContent).toBe("A signed-in admin");
    expect(rows[1]?.cells[1]?.textContent).toBe("build-bot");
    expect(rows[1]?.cells[2]?.textContent).toBe("View, Manage users");
    expect(rows[1]?.cells[5]?.textContent).toBe("API key nightly");
  });

  it("lists every account's keys with their owner, origin and the people they added", async () => {
    const { region } = mount(reached());
    const keys = await section(region, "admin-keys");
    const rows = await vi.waitFor(() => {
      const r = [...keys.querySelectorAll<HTMLTableRowElement>("tbody tr:not([data-part])")];
      expect(r).toHaveLength(2);
      return r;
    });
    const [ci, nightly] = rows;
    expect(ci?.textContent).toContain("Made in a signed-in session");
    expect(ci?.textContent).toContain("mika");
    expect(nightly?.querySelector("th a")?.textContent).toBe("Made with ci");
    const reachedLink = [...(ci?.querySelectorAll("a") ?? [])].find((a) =>
      a.textContent.startsWith("People it added"),
    );
    expect(reachedLink?.getAttribute("href")).toMatch(/[?&]key=12$/);
    expect(reachedLink?.textContent).toBe("People it added, ci");
    expect(reachedLink?.querySelector(".cp-visually-hidden")?.textContent).toBe(", ci");
    expect(actions(ci!)).toEqual(["Revoke ci…"]);
    await userEvent.click(nightly!.querySelector("th a")!);
    expect(document.activeElement).toBe(ci?.querySelector("th"));
  });

  it("opens a key's live invites under its row, its subtree's included", async () => {
    clockFrom("2026-11-20T12:00:00Z");
    const { region } = mount(reached());
    const keys = await section(region, "admin-keys");
    const open = await vi.waitFor(() => {
      const b = keys.querySelector<HTMLButtonElement>("[data-col='expand'] button");
      expect(b).not.toBeNull();
      return b!;
    });
    expect(open.getAttribute("aria-label")).toBe(
      "1 live invite from ci and the API keys made with it",
    );
    expect(document.getElementById(open.getAttribute("aria-controls")!)?.hidden).toBe(true);
    await userEvent.click(open);
    // A later read of the keys may draw the table again, the row kept open,
    // so the open row is found afresh.
    const detail = await vi.waitFor(() => {
      const b = keys.querySelector<HTMLButtonElement>("[data-col='expand'] button");
      expect(b?.getAttribute("aria-expanded")).toBe("true");
      const d = document.getElementById(b!.getAttribute("aria-controls")!);
      expect(d?.hidden).toBe(false);
      return d!;
    });
    // Another day this year, then one outside it.
    const day = { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" } as const;
    expect(detail.textContent).toBe(
      `Invite for build-bot, View, Manage users, made ${englishAt("2026-11-14T09:00:00Z", day)}, works until ${englishAt("2099-01-01T09:00:00Z", { ...day, year: "numeric" })}`,
    );
    // The invites draw no marker, so WebKit reads them as a list only by role.
    expect(detail.querySelector("ul")?.getAttribute("role")).toBe("list");
    expect(keys.querySelectorAll("[data-col='expand'] button")).toHaveLength(2);
  });

  it("asks before revoking any key, counting what goes with it and linking who it added", async () => {
    const fake = reached();
    const { region, ran } = mount(fake);
    const keys = await section(region, "admin-keys");
    const ci = await vi.waitFor(() => {
      const r = keys.querySelector<HTMLTableRowElement>("tbody tr:not([data-part])");
      expect(r).not.toBeNull();
      return r!;
    });
    await press(ci, "Revoke ci…");
    const d = await dialogOf("Revoke ci and the API key made with it?");
    expect(d.textContent).toContain("Their unused invite stops working too.");
    expect(d.textContent).toContain(
      "People they added or changed stay, with any password an API key set: disable them in the users list, or give them a temporary password there.",
    );
    const link = [...d.querySelectorAll("a")].find(
      (a) => a.textContent === "Show the people ci added",
    );
    expect(link?.getAttribute("href")).toMatch(/[?&]key=12$/);
    const before = fake.named("adminUsers").length;
    await userEvent.click(button(d, "Revoke API key"));
    await vi.waitFor(() => {
      expect(noticeOf(keys)).toBe("ci is revoked.");
    });
    expect(fake.named("adminRevokeKey")[0]?.args).toEqual([12]);
    expect(ran).toEqual(["auth.admin_key_revoke"]);
    expect(fake.named("adminUsers").length).toBeGreaterThan(before);
  });

  it("takes a revoked key's invites away with it, though the answer got lost", async () => {
    const fake = reached();
    fake.answer("adminRevokeKey", () => {
      fake.always("adminKeys", ok([])).always("adminTokens", ok([FROM_ADMIN]));
      return noAnswer;
    });
    const { region } = mount(fake);
    const keys = await section(region, "admin-keys");
    const ci = await vi.waitFor(() => {
      const row = keys.querySelector<HTMLTableRowElement>("tbody tr:not([data-part])");
      expect(row).not.toBeNull();
      return row!;
    });
    await press(ci, "Revoke ci…");
    await answerQuestion("Revoke ci and the API key made with it?", "Revoke API key");
    await vi.waitFor(async () => {
      expect((await section(region, "invites")).textContent).not.toContain("build-bot");
      expect(keys.querySelector("tbody tr")).toBeNull();
    });
    expect(noticeOf(keys)).toContain("The app is not answering.");
  });
});

/** Sam, who added alice, who added robin through a key of hers. */
const ADDED = [
  ME,
  SAM,
  { ...ALICE_USER, made_by: [{ user: 3 }] },
  { ...ROBIN, made_by: [{ user: 3 }, { user: 2 }, { key: 40 }] },
];

describe("mountUsers, deleting a person", () => {
  const box = (d: HTMLElement): HTMLInputElement =>
    d.querySelector<HTMLInputElement>("input[type='checkbox']")!;

  it("asks, and deletes the one person nobody was added through", async () => {
    const fake = people(...ADDED);
    const { region, ran } = mount(fake);
    await press(await rowOf(region, "robin"), "Delete…");
    const d = await dialogOf("Delete robin?");
    expect(d.textContent).toContain(
      "Their account goes for good, and nothing signed in as them works.",
    );
    expect(d.textContent).not.toContain("added through");
    await userEvent.click(button(d, "Delete user"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("robin is deleted.");
    });
    expect(fake.named("adminDeleteUsers").map((c) => c.args)).toEqual([[{ users: [4] }]]);
    expect(ran).toEqual(["auth.admin_user_delete"]);
  });

  it("says who was added through them, and leaves those unless the box is ticked", async () => {
    const fake = people(...ADDED);
    const { region } = mount(fake);
    await press(await rowOf(region, "sam"), "Delete…");
    const d = await dialogOf("Delete sam?");
    expect(document.activeElement).toBe(button(d, "Cancel"));
    expect(box(d).checked).toBe(false);
    expect(box(d).closest("label")?.textContent).toBe(
      "Also delete the 2 people added through samalice, robin",
    );
    await userEvent.click(button(d, "Delete user"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("sam is deleted.");
    });
    expect(fake.named("adminDeleteUsers").map((c) => c.args)).toEqual([[{ users: [3] }]]);
  });

  it("deletes everybody added through them, whole, on the ticked box", async () => {
    const fake = people(...ADDED);
    const { region } = mount(fake);
    await press(await rowOf(region, "sam"), "Delete…");
    const d = await dialogOf("Delete sam?");
    await userEvent.click(box(d));
    await userEvent.click(button(d, "Delete 3 users"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("sam and 2 more people are deleted.");
    });
    expect(fake.named("adminDeleteUsers").map((c) => c.args)).toEqual([
      [{ users: [3, 2, 4], whole: true }],
    ]);
  });

  it("deletes nobody on Cancel, with focus back on the row's menu", async () => {
    const fake = people(...ADDED);
    const { region } = mount(fake);
    const row = await rowOf(region, "sam");
    await press(row, "Delete…");
    const d = await dialogOf("Delete sam?");
    await userEvent.click(box(d));
    await userEvent.click(button(d, "Cancel"));
    await vi.waitFor(() => {
      expect(row.contains(document.activeElement)).toBe(true);
    });
    expect(fake.named("adminDeleteUsers")).toEqual([]);
  });

  it.each([
    ["an owner", { owner: true }, owner],
    ["somebody who manages people", { rights: counting("users") }, meWith({}, {})],
  ])("offers no box where %s was added through them, and says who stays", async (_, more, me) => {
    const added = ADDED.map((u) => (u.username === "robin" ? { ...u, ...more } : u));
    const list = added.map((u) => (u.id === 1 ? { ...u, owner: me.owner } : u));
    const fake = people(...list).always("me", ok(me));
    const { region } = mount(fake);
    await press(await rowOf(region, "sam"), "Delete…");
    const d = await dialogOf("Delete sam?");
    expect(box(d)).toBeNull();
    expect(d.textContent).toContain("The 2 people added through sam stay: alice, robin.");
    await userEvent.click(button(d, "Delete user"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("sam is deleted.");
    });
    expect(fake.named("adminDeleteUsers").map((c) => c.args)).toEqual([[{ users: [3] }]]);
  });

  it("says nobody was deleted when somebody joined meanwhile, and reads the people again", async () => {
    const fake = people(...ADDED).answer("adminDeleteUsers", refuse(409, "auth_tree_changed"));
    const { region } = mount(fake);
    await press(await rowOf(region, "sam"), "Delete…");
    const d = await dialogOf("Delete sam?");
    await userEvent.click(box(d));
    fake.always("adminUsers", ok([...ADDED, { ...KAI, made_by: [{ user: 3 }] }]));
    await userEvent.click(button(d, "Delete 3 users"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "Somebody was added through them meanwhile, so nobody was deleted. Choose Delete again to see who.",
      );
    });
    await rowOf(region, "kai");
    await press(await rowOf(region, "sam"), "Delete…");
    expect((await dialogOf("Delete sam?")).textContent).toContain("alice, robin, kai");
  });

  it("says nobody was deleted when one of them was made an owner meanwhile", async () => {
    const fake = people(...ADDED).answer(
      "adminDeleteUsers",
      refuse(403, "auth_forbidden", "owner_alone"),
    );
    const { region } = mount(fake);
    await press(await rowOf(region, "sam"), "Delete…");
    const d = await dialogOf("Delete sam?");
    await userEvent.click(box(d));
    await userEvent.click(button(d, "Delete 3 users"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "One of them is an owner, who can only be deleted alone. Nobody was deleted.",
      );
    });
  });
});
