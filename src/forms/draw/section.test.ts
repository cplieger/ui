import type { ErrorEnvelope } from "@cplieger/httpwire";
import type { ClientResult } from "@cplieger/reactive/fetch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import type { Entry, Field } from "./fields.js";
import type { Saving } from "./form.js";
import {
  section,
  type Section,
  type SectionBody,
  type SectionCalls,
  type SectionFindings,
  type SectionOptions,
  type SectionView,
} from "./section.js";

useSystemSheet();

interface Mail {
  readonly host: string;
  readonly port: number | null;
  readonly user: string;
  readonly kept: string;
}
const MAIL: Mail = { host: "mail.example.org", port: 25, user: "", kept: "as it was" };
const view = (more: Partial<SectionView<Mail>> = {}): SectionView<Mail> => ({
  value: MAIL,
  tag: "1",
  secrets: { password: "not_set" },
  ...more,
});
const ok = <T>(data: T): ClientResult<T, string> => ({
  ok: true,
  status: 200,
  data,
  headers: new Headers(),
});
const lost = (mayHaveRun = false): ClientResult<never, string> => ({
  ok: false,
  failure: "network",
  status: 0,
  sent: mayHaveRun,
  mayHaveRun,
});
const refusal = (code: string, fields?: ErrorEnvelope["fields"]): ClientResult<never, string> => ({
  ok: false,
  failure: "http",
  status: 400,
  code,
  noEffect: true,
  preLookup: false,
  envelope: { code, message: "No.", remediation: "", request_id: "1", ...(fields && { fields }) },
  headers: new Headers(),
  mayHaveRun: false,
});

const FIELDS: readonly Entry[] = [
  { name: "host", label: "Server", kind: "text" },
  { name: "port", label: "Port", kind: "number" },
  { name: "user", label: "User", kind: "text", when: ({ port }) => port !== 1 },
  { name: "password", label: "Password", kind: "secret" },
];

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  host.className = "cp";
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
});

const box = (name: string): HTMLElement =>
  host.querySelector(`[data-field="${name}"]`) as HTMLElement;
const input = (name: string): HTMLInputElement =>
  box(name).querySelector("input") as HTMLInputElement;
const type = (name: string, text: string): void => {
  input(name).value = text;
  input(name).dispatchEvent(new InputEvent("input", { bubbles: true }));
};
const button = (label: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll("button")].find((one) => one.textContent.trim() === label);
const drawn = (): Promise<void> =>
  vi.waitFor(() => {
    expect(input("host").value).not.toBe("");
  });
interface Sent {
  readonly ifMatch: string;
  readonly body: SectionBody<Mail>;
}

const make = (
  calls: Partial<SectionCalls<Mail>>,
  more: Partial<SectionOptions<Mail>> = {},
): Section =>
  section<Mail>(host, {
    name: "Mail",
    calls: {
      get: () => Promise.resolve(ok(view())),
      save: () => Promise.resolve(ok(view())),
      ...calls,
    },
    fields: FIELDS,
    signal: life.signal,
    ...more,
  });

describe("a section of the settings", () => {
  it.each([
    // What follows from it may not be done, and is by the same save once more.
    ["internal_error", ["1", "2"]],
    ["outcome_unknown", ["1"]],
  ])("sends what is stored after %s only where it can be half done", async (code, tags) => {
    const sent: string[] = [];
    let now = view();
    const { envelope } = refusal(code) as { readonly envelope: ErrorEnvelope };
    const failed: ClientResult<never, string> = {
      ...{ ok: false, failure: "http", status: 500, code, envelope, headers: new Headers() },
      ...{ noEffect: false, preLookup: false, mayHaveRun: true },
    };
    make({
      get: () => Promise.resolve(ok(now)),
      save: ({ ifMatch, body }) => {
        sent.push(ifMatch);
        now = view({ value: body.value, tag: String(sent.length + 1) });
        return Promise.resolve(sent.length === 1 ? failed : ok(now));
      },
    });
    await drawn();
    type("host", "new.example.org");
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(button("Save")).toBeUndefined();
    });
    expect(sent).toEqual(tags);
    expect(input("host").value).toBe("new.example.org");
  });

  it("is read and shown, and says so meanwhile", async () => {
    const answer = Promise.withResolvers<ClientResult<SectionView<Mail>, string>>();
    make({ get: () => answer.promise });
    expect(host.textContent).toBe("Loading…");
    answer.resolve(ok(view({ secrets: { password: "usable" } })));
    await drawn();
    expect(input("port").value).toBe("25");
    expect(box("password").textContent).toContain("Saved");
    expect(host.textContent).not.toContain("Loading");
  });

  it("keeps what a save has stored when a reading from before it comes late", async () => {
    const late = Promise.withResolvers<ClientResult<SectionView<Mail>, string>>();
    const answers = [
      Promise.resolve(ok(view())),
      late.promise,
      Promise.resolve(ok(view({ value: { ...view().value, host: "new" }, tag: "2" }))),
    ];
    const saved = view({ value: { ...view().value, host: "new" }, tag: "2" });
    const made = make({ get: () => answers.shift()!, save: () => Promise.resolve(ok(saved)) });
    await drawn();
    const reading = made.reload();
    type("host", "new");
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(button("Save")).toBeUndefined();
    });
    late.resolve(ok(view()));
    await reading;
    expect(input("host").value).toBe("new");
  });

  it("reads once more when a save was on its way meanwhile, whichever began first", async () => {
    const save = Promise.withResolvers<ClientResult<SectionView<Mail>, string>>();
    const late = Promise.withResolvers<ClientResult<SectionView<Mail>, string>>();
    const saved = view({ value: { ...view().value, host: "new" }, tag: "2" });
    const answers = [Promise.resolve(ok(view())), late.promise, Promise.resolve(ok(saved))];
    const made = make({ get: () => answers.shift()!, save: () => save.promise });
    await drawn();
    type("host", "new");
    button("Save")?.click();
    const reading = made.reload();
    save.resolve(ok(saved));
    await vi.waitFor(() => {
      expect(button("Save")).toBeUndefined();
    });
    late.resolve(ok(view()));
    await reading;
    expect(answers).toEqual([]);
    expect(input("host").value).toBe("new");
  });

  it("tries out what stands in the form, and says at a field what is wrong", async () => {
    const asked: SectionBody<Mail>[] = [];
    let answer: ClientResult<unknown, string> = refusal("invalid_body", [
      { path: "value.host", code: "no_answer", message: "No." },
    ]);
    make(
      {
        test: ({ body }) => {
          asked.push(body);
          return Promise.resolve(answer);
        },
      },
      { texts: { no_answer: "Nothing answers there." } },
    );
    await drawn();
    type("host", "typed.example");
    button("Test")?.click();
    await vi.waitFor(() => {
      expect(box("host").textContent).toContain("Nothing answers there.");
    });
    expect(asked[0]?.value).toMatchObject({ host: "typed.example" });
    answer = ok({});
    button("Test")?.click();
    await vi.waitFor(() => {
      expect(host.textContent).toContain("It works.");
    });
    // It was true for what stood there then.
    type("host", "other.example");
    await vi.waitFor(() => {
      expect(host.textContent).not.toContain("It works.");
    });
  });

  it("offers nothing to somebody who may only look", async () => {
    const offered = { host: "old", port: 1 } as Mail;
    make({ get: () => Promise.resolve(ok(view({ offered }))) }, { closed: "You may only look." });
    await drawn();
    expect(host.textContent).toContain("You may only look.");
    expect(host.querySelector(".cp-notice")).toBeNull();
    expect(input("host").disabled).toBe(true);
  });

  it("says when it cannot be read, shows no defaults, and is read again by a press", async () => {
    let answers: ClientResult<SectionView<Mail>, string>[] = [lost(), ok(view())];
    const made = make({ get: () => Promise.resolve(answers.shift() ?? lost()) });
    await vi.waitFor(() => {
      expect(host.textContent).toContain("Mail could not be read.");
    });
    expect(host.querySelector("input")).toBeNull();
    button("Try again")?.click();
    await drawn();
    expect(host.textContent).not.toContain("could not be read");
    // What stands there stays when a later reading fails, with what is typed.
    type("host", "other");
    answers = [];
    await made.reload();
    expect(host.textContent).toContain("Mail could not be read.");
    expect(input("host").value).toBe("other");
  });

  it("can be tested as it stands there", async () => {
    const test = vi.fn((_: Saving) => Promise.resolve({ answer: "It works" }));
    make({}, { test });
    await drawn();
    type("host", "new.example.org");
    button("Test")?.click();
    await vi.waitFor(() => {
      expect(host.textContent).toContain("It works");
    });
    expect(test.mock.lastCall?.[0].values).toMatchObject({ host: "new.example.org", port: 25 });
  });

  it("has a sentence for a code at one field before the one for all", async () => {
    const answers = refusal("invalid_body", [
      { path: "value.host", code: "pattern", message: "No." },
      { path: "value.user", code: "pattern", message: "No." },
      { path: "to", code: "pattern", message: "No." },
    ]);
    const texts = { pattern: "Not so.", "host.pattern": "A name.", "to.pattern": "An address." };
    make({ test: () => Promise.resolve(answers) }, { texts });
    await drawn();
    button("Test")?.click();
    await vi.waitFor(() => {
      expect(box("host").textContent).toContain("A name.");
    });
    expect(box("user").textContent).toContain("Not so.");
    expect(host.querySelector('[role="alert"], .cp-notice')?.textContent).toContain("An address.");
  });

  it.each([
    [{ outcome: "failed", help: "Look at the port." }, "Look at the port."],
    [{ help: "Look at the port.", said: "550 no" }, "Look at the port. “550 no”"],
    [{ outcome: "sent", help: "", said: "" }, "It works."],
    [{ help: 7 }, "It works."],
    [undefined, "It works."],
  ])("says what helps where a test was answered with it: %j", async (answer, says) => {
    make({ test: () => Promise.resolve(ok<unknown>(answer)) });
    await drawn();
    button("Test")?.click();
    const beside = (): Element => host.querySelector("[data-part=test]")!;
    await vi.waitFor(() => {
      expect(beside().textContent).toMatch(/^Test ?\S/u);
    });
    expect(beside().textContent.slice(4).trim()).toBe(says);
    await vi.waitFor(() => {
      // The tick of a press that has done what it should.
      const has = beside().querySelector('[data-async-status="success"]') !== null;
      expect(has).toBe(says === "It works.");
    });
    const sign = beside().querySelector('[data-cp-icon="triangle-alert"]');
    expect(sign !== null).toBe(says !== "It works.");
  });

  it("says nothing of a test that was called off, and something of one that may have run", async () => {
    let answer: ClientResult<never, string> = { ...lost(), failure: "cancelled" } as never;
    const test = vi.fn(() => Promise.resolve(answer));
    make({ test });
    await drawn();
    const before = host.textContent;
    button("Test")?.click();
    await vi.waitFor(() => {
      expect(test).toHaveBeenCalledOnce();
    });
    await new Promise((resolve) => setTimeout(resolve));
    expect(host.textContent).toBe(before);
    answer = { ...lost(true), failure: "cancelled" } as never;
    await vi.waitFor(() => {
      button("Test")?.click();
      expect(test).toHaveBeenCalledTimes(2);
    });
    await vi.waitFor(() => {
      expect(host.textContent).toContain("This could not be tested.");
    });
  });

  it("has a test only while there is anything to test", async () => {
    make({ test: () => Promise.resolve(ok({})) }, { testable: ({ host: name }) => name !== "" });
    await drawn();
    expect(button("Test")).toBeDefined();
    type("host", "");
    await vi.waitFor(() => {
      expect(button("Test")).toBeUndefined();
    });
  });

  it("is saved whole under its tag, a secret by itself, and what is not shown as it was", async () => {
    const sent: Sent[] = [];
    make({
      save: (args) => {
        sent.push(args);
        return Promise.resolve(ok(view({ value: { ...args.body.value }, tag: "2" })));
      },
    });
    await drawn();
    type("host", "new.example.org");
    type("port", "1");
    button("Set")?.click();
    input("password").value = "test-key";
    input("password").dispatchEvent(new InputEvent("input", { bubbles: true }));
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(button("Save")).toBeUndefined();
    });
    expect(sent).toEqual([
      {
        ifMatch: "1",
        body: {
          value: { host: "new.example.org", port: 1, user: "", kept: "as it was" },
          secrets: { password: "test-key" },
        },
      },
    ]);
    // What is emptied goes as null, or the server would think it was forgotten.
    type("port", "");
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual({
      ifMatch: "2",
      body: { value: { host: "new.example.org", port: null, user: "", kept: "as it was" } },
    });
  });

  it("keeps in each row what no field shows, and says what was emptied there", async () => {
    interface Feeds {
      readonly host: string;
      readonly feeds: readonly {
        readonly id: string;
        readonly url: string;
        readonly every: number | null;
        readonly note: string;
      }[];
    }
    const feeds: Feeds = {
      host: "a",
      feeds: [
        { id: "1", url: "https://one", every: 5, note: "first" },
        { id: "2", url: "https://two", every: 5, note: "second" },
      ],
    };
    const sent: SectionBody<Feeds>[] = [];
    const answer = (value: Feeds, tag: string): ClientResult<SectionView<Feeds>, string> =>
      ok({ value, tag, secrets: {} });
    section<Feeds>(host, {
      name: "Feeds",
      calls: {
        get: () => Promise.resolve(answer(feeds, "1")),
        save: ({ body }) => {
          sent.push(body);
          return Promise.resolve(answer(body.value, "2"));
        },
      },
      fields: [
        { name: "host", label: "Host", kind: "text" },
        {
          name: "feeds",
          label: "Feeds",
          kind: "rows",
          key: "id",
          one: "Feed",
          add: "Add a feed",
          fields: [
            { name: "url", label: "Address", kind: "text" },
            { name: "every", label: "Every", kind: "number" },
          ],
        },
      ],
      signal: life.signal,
    });
    await drawn();
    const second = [...host.querySelectorAll<HTMLInputElement>("[data-field] input")].slice(-2);
    for (const [i, text] of ["https://new", ""].entries()) {
      (second[i] as HTMLInputElement).value = text;
      second[i]?.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(JSON.parse(JSON.stringify(sent[0]?.value))).toEqual({
      ...feeds,
      feeds: [feeds.feeds[0], { id: "2", url: "https://new", every: null, note: "second" }],
    });
  });

  const token: Field = { name: "token", label: "Token", kind: "secret" };
  const list = (field: Field): Field => ({
    name: "sites",
    label: "Sites",
    kind: "rows",
    key: "id",
    one: "Site",
    add: "Add",
    fields: [field],
  });
  it.each([
    ["in its rows", list(token)],
    ["in the rows of a row", list(list(token))],
  ])("refuses a list that has a secret %s", (_, field) => {
    expect(() => make({}, { fields: [field] })).toThrow('section: "Mail" has a secret in a row.');
  });

  it("sends with the next save what was read with its tag, though a save was answered later", async () => {
    const sent: Sent[] = [];
    let now = view();
    const late = Promise.withResolvers<ClientResult<SectionView<Mail>, string>>();
    const made = make({
      get: () => Promise.resolve(ok(now)),
      save: (args) => {
        sent.push(args);
        return sent.length === 1 ? late.promise : Promise.resolve(ok(view({ tag: "4" })));
      },
    });
    await drawn();
    type("host", "mine");
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    now = view({ value: { ...MAIL, host: "mine", kept: "theirs" }, tag: "3" });
    await made.reload();
    late.resolve(ok(view({ value: { ...MAIL, host: "mine" }, tag: "2", offered: MAIL })));
    await vi.waitFor(() => {
      expect(button("Save")).toBeUndefined();
    });
    expect(host.querySelector(".cp-notice")).toBeNull();
    type("host", "again");
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual({
      ifMatch: "3",
      body: { value: { ...MAIL, host: "again", kept: "theirs" } },
    });
  });

  it("removes a secret by its name", async () => {
    const sent: Sent[] = [];
    make({
      get: () => Promise.resolve(ok(view({ secrets: { password: "usable" } }))),
      save: (args) => {
        sent.push(args);
        return Promise.resolve(ok(view()));
      },
    });
    await drawn();
    button("Remove")?.click();
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(sent[0]?.body).toEqual({ value: MAIL, clear: ["password"] });
    });
  });

  it("lays the changes over what somebody else has saved, with all of theirs", async () => {
    const sent: Sent[] = [];
    let now = view();
    make({
      get: () => Promise.resolve(ok(now)),
      save: (args) => {
        sent.push(args);
        if (args.ifMatch !== now.tag) {
          return Promise.resolve(refusal("stale_version"));
        }
        now = view({ value: args.body.value, tag: "3" });
        return Promise.resolve(ok(now));
      },
    });
    await drawn();
    now = view({ value: { ...MAIL, port: 587, kept: "theirs" }, tag: "2" });
    type("host", "mine.example.org");
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(button("Save")).toBeUndefined();
    });
    expect(sent.at(-1)).toEqual({
      ifMatch: "2",
      body: { value: { ...MAIL, host: "mine.example.org", port: 587, kept: "theirs" } },
    });
    expect(input("port").value).toBe("587");
  });

  it("says what is refused at its field, by the app's sentence for a code", async () => {
    make(
      {
        save: () =>
          Promise.resolve(
            refusal("invalid_body", [
              { path: "secrets.password", code: "mail_no_password", message: "No." },
              { path: "value.host", code: "required", message: "No." },
            ]),
          ),
      },
      { texts: { mail_no_password: "A name needs a password." } },
    );
    await drawn();
    type("user", "ada");
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(box("password").textContent).toContain("A name needs a password.");
    });
    expect(box("host").textContent).toContain("Fill this in.");
  });

  it("asks what a save would refuse, and says it in the same words", async () => {
    const asked: SectionBody<Mail>[] = [];
    const found: SectionFindings = {
      fields: {
        "value.port": { code: "range", range: { min: 1, max: 9, of: "value" } },
        "secrets.password": { code: "mail_no_password" },
        "value.host": { code: "odd" },
      },
      warnings: [{ code: "mail_unencrypted" }, { code: "odd", field: "value.user" }],
    };
    make(
      {
        check: ({ body }) => {
          asked.push(body);
          return Promise.resolve(ok(found));
        },
      },
      { texts: { mail_no_password: "A name needs a password.", mail_unencrypted: "Not safe." } },
    );
    await drawn();
    type("port", "10");
    type("user", "ada");
    type("host", "other");
    button("Set")?.click();
    await vi.waitFor(() => {
      expect(host.textContent).toContain("Not safe.");
    });
    expect(asked.at(-1)?.value).toEqual({ ...MAIL, port: 10, user: "ada", host: "other" });
    expect(box("port").textContent).toContain("Enter 1 to 9.");
    expect(box("host").textContent).toContain("This is not allowed.");
    expect(host.textContent).toContain("User: This is not allowed.");
  });

  it("can still be saved when it cannot be checked", async () => {
    const quiet = (event: ErrorEvent | PromiseRejectionEvent): void => {
      event.preventDefault();
    };
    window.addEventListener("error", quiet, { signal: life.signal });
    make({ check: () => Promise.resolve(lost()) });
    await vi.waitFor(() => {
      expect(host.textContent).toContain("This could not be checked. You can still save it.");
    });
  });

  it("closes a choice with the reason", async () => {
    make(
      {
        check: () =>
          Promise.resolve(
            ok({
              fields: { "value.user": { closed: [{ value: "b", code: "full" }] } },
            } satisfies SectionFindings),
          ),
      },
      {
        texts: { full: "No place is left." },
        fields: [
          ...FIELDS.filter((one) => !("name" in one) || one.name !== "user"),
          {
            name: "user",
            label: "User",
            kind: "choice",
            choices: ["a", "b"].map((value) => ({ value, text: value })),
          },
        ],
      },
    );
    await vi.waitFor(() => {
      expect(box("user").querySelector<HTMLInputElement>("[value=b]")?.disabled).toBe(true);
    });
    expect(box("user").textContent).toContain("No place is left.");
  });

  it.each(["value.port", "value[port]"])(
    "says at %s what is stored and not allowed any more",
    async (path) => {
      const made = make({
        get: () =>
          Promise.resolve(
            ok(
              view({
                invalid: [{ path, code: "range", range: { max: 9, of: "value" } }],
              }),
            ),
          ),
      });
      await drawn();
      expect(box("port").textContent).toContain("Enter 9 or less.");
      type("port", "8");
      expect(box("port").textContent).not.toContain("Enter 9 or less.");
      // It is said of what is stored, and not of what a person has put there.
      await made.reload();
      expect(input("port").value).toBe("8");
      expect(box("port").textContent).not.toContain("Enter 9 or less.");
    },
  );

  it("says above the form what is not allowed any more at a field that is hidden", async () => {
    let isRight = false;
    const made = make(
      {
        get: () =>
          Promise.resolve(
            ok(
              view({
                value: { ...MAIL, port: 1 },
                ...(!isRight && { invalid: [{ path: "value.user", code: "user_gone" }] }),
              }),
            ),
          ),
      },
      { texts: { user_gone: "Nobody has this name any more." } },
    );
    await drawn();
    expect(box("user")).toBeNull();
    expect(host.textContent).toContain("Nobody has this name any more.");
    isRight = true;
    await made.reload();
    expect(host.textContent).not.toContain("Nobody has this name any more.");
  });

  it("offers what a backup had, fills it in by a press and saves nothing", async () => {
    const save = vi.fn((_: Sent) => Promise.resolve(ok(view({ tag: "2" }))));
    make({
      get: () => Promise.resolve(ok(view({ offered: { ...MAIL, host: "old.example.org" } }))),
      save,
    });
    await drawn();
    type("user", "ada");
    expect(host.textContent).toContain("A backup or a file had other values for this.");
    button("Fill them in")?.click();
    expect(input("host").value).toBe("old.example.org");
    expect(save).not.toHaveBeenCalled();
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(host.textContent).not.toContain("A backup or a file");
    });
    expect(save.mock.calls[0]?.[0].body.value.host).toBe("old.example.org");
  });

  it("takes the last of two readings, and nothing once it has ended", async () => {
    const answers: PromiseWithResolvers<ClientResult<SectionView<Mail>, string>>[] = [];
    const made = make({
      get: () => {
        const one = Promise.withResolvers<ClientResult<SectionView<Mail>, string>>();
        answers.push(one);
        return one.promise;
      },
    });
    const again = made.reload();
    answers[1]?.resolve(ok(view({ value: { ...MAIL, host: "second" }, tag: "2" })));
    await again;
    answers[0]?.resolve(ok(view()));
    await drawn();
    expect(input("host").value).toBe("second");
    const last = made.reload();
    life.abort();
    answers[2]?.resolve(ok(view({ value: { ...MAIL, host: "third" }, tag: "3" })));
    await last;
    expect(input("host").value).toBe("second");
    const never = made.reload();
    answers[3]?.resolve(lost());
    await never;
    expect(host.textContent).not.toContain("could not be read");
  });
});
