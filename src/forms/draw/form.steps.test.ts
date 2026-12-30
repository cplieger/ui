import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import {
  form,
  type FieldRefusal,
  type Form,
  type FormOptions,
  type SaveAnswer,
  type Saving,
  type Step,
  type Tested,
} from "./form.js";
import type { Values } from "./model.js";

useSystemSheet();

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
});

/** A call that waits until the test answers it. */
interface Call {
  readonly asked: Saving;
  readonly signal: AbortSignal;
  readonly answer: (tested: Tested) => Promise<void>;
  readonly fail: () => Promise<void>;
}
const turn = (): Promise<void> => new Promise((done) => setTimeout(done));
const calls = (): { made: Call[]; test: (a: Saving, s: AbortSignal) => Promise<Tested> } => {
  const made: Call[] = [];
  return {
    made,
    test: (asked, signal) => {
      const { promise, resolve, reject } = Promise.withResolvers<Tested>();
      made.push({
        asked,
        signal,
        answer: async (tested) => {
          resolve(tested);
          await turn();
        },
        fail: async () => {
          reject(new Error("no line"));
          await turn();
        },
      });
      return promise;
    },
  };
};

let site: ReturnType<typeof calls>;
let proof: ReturnType<typeof calls>;
let saves: ReturnType<typeof calls>;
const member = (values: Values, step: string, name: string): string =>
  String((values[step] as Values | undefined)?.[name] ?? "");
const STEPS = (): readonly Step[] => [
  {
    step: "site",
    title: "Address",
    help: "Of the server.",
    fields: [
      { name: "url", label: "Address", kind: "text", format: "url", needed: true },
      { name: "port", label: "Port", kind: "number" },
      { name: "old", label: "An old server", kind: "yes" },
      { name: "note", label: "Note", kind: "text" },
    ],
    test: site.test,
  },
  {
    step: "proof",
    title: "Sign-in",
    fields: [
      {
        name: "login",
        label: "Login",
        kind: "text",
        // Nobody asks before there is an answer, so it can count on one.
        when: (now) => (now["site"] as Values)["kind"] === "gitea",
      },
      { name: "token", label: "Token", kind: "secret", needed: true },
      { name: "scopes", label: "Scopes", kind: "tokens" },
    ],
    test: proof.test,
    line: (answers) => `Signed in as ${member(answers, "proof", "login")}`,
  },
  {
    step: "found",
    title: "What was found",
    facts: (answers) => [
      { label: "Account", value: member(answers, "proof", "login") },
      { label: "Kind", value: { code: member(answers, "site", "kind") } },
    ],
  },
  {
    step: "naming",
    title: "Name",
    fields: [{ name: "name", label: "Name", kind: "text", needed: true }],
    start: (answers) => ({ name: member(answers, "site", "host") }),
  },
];
const make = (options: Partial<FormOptions> = {}): Form => {
  const made = form(host, {
    name: "Connect a server",
    fields: STEPS(),
    save: (asked, signal) => saves.test(asked, signal) as unknown as Promise<SaveAnswer>,
    submit: "Connect",
    signal: life.signal,
    ...options,
  });
  made.show({ data: {} });
  return made;
};
beforeEach(() => {
  site = calls();
  proof = calls();
  saves = calls();
});

const box = (name: string): HTMLElement | null => host.querySelector(`[data-field="${name}"]`);
const input = (name: string): HTMLInputElement =>
  box(name)?.querySelector("input, textarea") as HTMLInputElement;
const type = (name: string, text: string): void => {
  const el = input(name);
  el.focus();
  el.value = text;
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
const button = (label: string): HTMLButtonElement =>
  [...host.querySelectorAll("button")].find(
    (b) => b.textContent.trim() === label || b.getAttribute("aria-label") === label,
  ) as HTMLButtonElement;
const press = async (label: string): Promise<void> => {
  button(label).focus();
  button(label).click();
  await turn();
};
const titles = (state: string): (string | undefined)[] =>
  [...host.querySelectorAll(`.cp-steps > [data-state=${state}]`)].map((li) => {
    const title = li.querySelector("strong, legend") ?? li;
    return [...title.childNodes].find((node) => node instanceof Text)?.textContent ?? undefined;
  });
const lineOf = (i: number): string | undefined =>
  host.querySelectorAll(".cp-steps > li")[i]?.querySelector("[data-part=line]")?.textContent;
const summary = (): string | undefined => host.querySelector("[data-part=summary] ul")?.textContent;
const errorOf = (name: string): string | undefined =>
  box(name)?.querySelector(".cp-field-error")?.textContent;
const focus = (): string | undefined => document.activeElement?.lastChild?.textContent ?? undefined;
const said = (): string =>
  [...document.querySelectorAll("[data-cp-live-regions] > *")].map((r) => r.textContent).join("|");
const SITE = { host: "git.example.org", kind: "github" };
const toProof = async (kind = "github", url = "https://git.example.org"): Promise<void> => {
  type("url", url);
  await press("Next");
  await site.made.at(-1)?.answer({ answer: { ...SITE, kind } });
};
const toFound = async (url?: string): Promise<void> => {
  await toProof("github", url);
  type("token", "abc");
  await press("Next");
  await proof.made.at(-1)?.answer({ answer: { login: "octo", ticket: "t1" } });
};

describe("a form in steps", () => {
  it("opens the first one, and names those to come", () => {
    make();
    expect(titles("current")).toEqual(["Address"]);
    expect(titles("todo")).toEqual(["Sign-in", "What was found", "Name"]);
    const [info] = host.querySelectorAll<HTMLElement>("[aria-current=step] .cp-info");
    expect([info?.textContent, info?.dataset["cpTip"]]).toEqual([
      "About Address",
      "Of the server.",
    ]);
    expect(host.querySelector("[aria-current=step] fieldset")?.getAttribute("aria-label")).toBe(
      "Step 1 of 4: Address",
    );
    expect(box("url")).not.toBeNull();
    expect(box("token")).toBeNull();
    expect(button("Next").type).toBe("submit");
    expect(button("Connect")).toBeUndefined();
  });

  it("asks a step's test about its values, and opens the next one with its answer", async () => {
    make();
    await toProof();
    expect(site.made).toHaveLength(1);
    expect(site.made[0]?.asked.values).toEqual({ url: "https://git.example.org" });
    expect(site.made[0]?.asked.answers).toEqual({});
    expect(titles("done")).toEqual(["Address"]);
    expect(titles("current")).toEqual(["Sign-in"]);
    expect(focus()).toBe("Sign-in");
    expect(document.activeElement?.textContent).toBe("Step 2 of 4: Sign-in");
    type("token", "abc");
    await press("Next");
    expect(proof.made[0]?.asked.values).toEqual({ url: "https://git.example.org", token: "abc" });
    expect(proof.made[0]?.asked.answers).toEqual({ site: SITE });
  });

  it("has a button of its own in each step, and Save in the last where the page names none", async () => {
    form(host, {
      name: "Two",
      fields: [
        { step: "a", title: "A", test: site.test },
        { step: "b", title: "B" },
        { step: "c", title: "C" },
      ],
      save: () => Promise.resolve(undefined),
      signal: life.signal,
    }).show({ data: {} });
    const first = button("Next");
    await press("Next");
    await site.made[0]?.answer({ answer: "" });
    expect(button("Next")).not.toBe(first);
    await press("Next");
    expect(button("Save").type).toBe("submit");
  });

  it("goes on with Enter", async () => {
    make();
    type("url", "https://git.example.org");
    await userEvent.keyboard("{Enter}");
    await turn();
    expect(site.made).toHaveLength(1);
  });

  it("asks nothing while something is missing, and says so at the field", async () => {
    make();
    await press("Next");
    expect(site.made).toHaveLength(0);
    expect(errorOf("url")).toBe("Fill this in.");
    expect(document.activeElement).toBe(input("url"));
  });

  it("says nothing yet of what is missing in a step that has just opened", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      make({ check: () => Promise.resolve({ fields: { scopes: { text: "Choose some." } } }) });
      type("url", "https://git.example.org");
      button("Next").click();
      await vi.advanceTimersByTimeAsync(1);
      void site.made[0]?.answer({ answer: SITE });
      await vi.advanceTimersByTimeAsync(1000);
      expect(titles("current")).toEqual(["Sign-in"]);
      expect(errorOf("token")).toBeUndefined();
      expect(errorOf("scopes")).toBeUndefined();
      expect(summary()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows in one line what a step has come to, and never a secret", async () => {
    make({ fields: STEPS().map(({ line: _, ...step }) => step) });
    type("port", "8443");
    await toFound();
    expect(lineOf(0)).toBe("https://git.example.org, 8443");
    expect(lineOf(1)).toBe("");
    expect(host.textContent).not.toContain("abc");
    await press("Change Address");
    input("old").click();
    await press("Next");
    await site.made[1]?.answer({ answer: SITE });
    expect(lineOf(0)).toBe("https://git.example.org, 8443, An old server");
  });

  it("shows a line of the page's own", async () => {
    make();
    await toFound();
    expect(lineOf(1)).toBe("Signed in as octo");
  });

  it("shows what was found, and a step without a test goes on by itself", async () => {
    make();
    await toFound();
    expect([...host.querySelectorAll(".cp-facts > *")].map((el) => el.textContent)).toEqual([
      "Account",
      "octo",
      "Kind",
      "github",
    ]);
    await press("Next");
    expect(titles("current")).toEqual(["Name"]);
    expect(button("Next")).toBeUndefined();
    expect(button("Connect").type).toBe("submit");
  });

  it("saves what stands in all steps, with their answers", async () => {
    make();
    await toFound();
    await press("Next");
    await press("Connect");
    expect(saves.made).toHaveLength(1);
    expect(saves.made[0]?.asked.values).toEqual({
      url: "https://git.example.org",
      token: "abc",
      name: "git.example.org",
    });
    expect(saves.made[0]?.asked.answers).toEqual({
      site: SITE,
      proof: { login: "octo", ticket: "t1" },
      found: undefined,
    });
  });

  it("stays at the last step once it is saved, and nothing waits", async () => {
    const waiting: number[] = [];
    make({ onChange: (n) => waiting.push(n) });
    await toFound();
    await press("Next");
    await press("Connect");
    await saves.made[0]?.answer(undefined as unknown as Tested);
    expect(titles("current")).toEqual(["Name"]);
    expect(waiting.at(-1)).toBe(0);
    await press("Connect");
    expect(saves.made).toHaveLength(2);
    expect(proof.made).toHaveLength(1);
  });

  describe("a test that says no", () => {
    const refused = async (refusals: readonly FieldRefusal[]): Promise<void> => {
      make();
      await toProof();
      type("token", "abc");
      await press("Next");
      await proof.made[0]?.answer({ refused: refusals });
    };

    it("says it at the field, and the step stays open", async () => {
      await refused([{ field: "token", text: "Nobody knows it." }]);
      expect(titles("current")).toEqual(["Sign-in"]);
      expect(errorOf("token")).toBe("Nobody knows it.");
      expect(input("token").value).toBe("abc");
    });

    it("goes back to the step whose field is wrong", async () => {
      await refused([
        { field: "token", text: "Not here." },
        { field: "url", text: "Another server." },
      ]);
      expect(titles("current")).toEqual(["Address"]);
      expect(errorOf("url")).toBe("Another server.");
      expect(document.activeElement).toBe(input("url"));
      await toProof();
      expect(errorOf("token")).toBe("Not here.");
    });

    it("says above the form what belongs to no field here", async () => {
      await refused([{ field: "name", text: "Taken." }, { text: "The server is full." }]);
      expect(summary()).toBe("Name: Taken.The server is full.");
    });

    it("says something where it gives no reason", async () => {
      await refused([]);
      expect(summary()).toBe("This could not be tested. Try again.");
    });

    it("says no more of it once one goes back", async () => {
      await refused([{ text: "The server is full." }]);
      await press("Change Address");
      expect(summary()).toBeUndefined();
    });
  });

  it("says that a test did not work, and can be tried again", async () => {
    const reported = vi.fn((event: ErrorEvent) => {
      event.preventDefault();
    });
    addEventListener("error", reported);
    try {
      make();
      type("url", "https://git.example.org");
      await press("Next");
      await site.made[0]?.fail();
      expect(summary()).toBe("This could not be tested. Try again.");
      expect(titles("current")).toEqual(["Address"]);
      expect(reported).toHaveBeenCalledOnce();
      await press("Next");
      await site.made[1]?.answer({ answer: SITE });
      expect(titles("current")).toEqual(["Sign-in"]);
      expect(summary()).toBeUndefined();
    } finally {
      removeEventListener("error", reported);
    }
  });

  it("asks once however often one presses", async () => {
    make();
    type("url", "https://git.example.org");
    await press("Next");
    host.querySelector("form")?.requestSubmit();
    await turn();
    expect(site.made).toHaveLength(1);
  });

  it("drops a test's answer once the value it was asked about is another", async () => {
    make();
    type("url", "https://git.example.org");
    await press("Next");
    type("url", "https://other.example.org");
    expect(site.made[0]?.signal.aborted).toBe(true);
    await site.made[0]?.answer({ answer: SITE });
    expect(titles("current")).toEqual(["Address"]);
    expect(summary()).toBeUndefined();
    await press("Next");
    expect(site.made[1]?.asked.values).toEqual({ url: "https://other.example.org" });
  });

  it("goes on where a test never ends, once the value is another", async () => {
    make({
      fields: STEPS().map((step) => ({ ...step, ...(step.step === "site" && { test: deaf }) })),
    });
    let asked = 0;
    const answers = [new Promise<Tested>(() => undefined), Promise.resolve({ answer: SITE })];
    function deaf(): Promise<Tested> {
      asked += 1;
      return answers[asked - 1] ?? Promise.reject(new Error("asked too often"));
    }
    type("url", "https://git.example.org");
    await press("Next");
    type("url", "https://other.example.org");
    await turn();
    await press("Next");
    expect(asked).toBe(2);
    expect(titles("current")).toEqual(["Sign-in"]);
  });

  it("goes on with a test while news comes that changes nothing", async () => {
    const connect = make();
    type("url", "https://git.example.org");
    await press("Next");
    connect.show({ data: {}, version: "2" });
    expect(site.made[0]?.signal.aborted).toBe(false);
    await site.made[0]?.answer({ answer: SITE });
    expect(titles("current")).toEqual(["Sign-in"]);
  });

  it("counts what was typed behind the open step", async () => {
    const waiting: number[] = [];
    make({ onChange: (n) => waiting.push(n) });
    await toProof();
    type("token", "abc");
    await press("Change Address");
    type("url", "");
    expect(waiting.at(-1)).toBe(1);
  });

  describe("going back", () => {
    it("asks a test only about what stands up to its step", async () => {
      make();
      await toFound();
      await press("Change Address");
      type("url", "https://other.example.org");
      await press("Next");
      expect(site.made[1]?.asked.values).not.toHaveProperty("token");
    });

    it("opens a step again with what was typed, and tests nothing twice", async () => {
      make();
      await toFound();
      await press("Change Address");
      expect(titles("current")).toEqual(["Address"]);
      expect(titles("done")).toEqual([]);
      expect(input("url").value).toBe("https://git.example.org");
      expect(document.activeElement?.matches("[aria-current=step] legend")).toBe(true);
      await press("Next");
      expect(site.made).toHaveLength(1);
      expect(titles("current")).toEqual(["What was found"]);
    });

    it("tests nothing again for what is typed into a field that is hidden by then", async () => {
      const [first, ...rest] = STEPS();
      const note = { name: "note", label: "Note", kind: "text", when: (now: Values) => now["old"] };
      const old = { name: "old", label: "An old server", kind: "yes" };
      const fields = [first?.fields?.[0], old, note];
      make({ fields: [{ ...first, fields }, ...rest] as Step[] }).show({
        of: "1",
        data: { old: false },
      });
      await toFound();
      await press("Change Address");
      input("old").click();
      type("note", "Kept");
      input("old").click();
      await press("Next");
      expect(site.made).toHaveLength(1);
    });

    it("asks every test behind a changed value anew, and keeps what was typed there", async () => {
      make();
      await toFound();
      await press("Change Address");
      type("url", "https://other.example.org");
      await press("Next");
      await site.made[1]?.answer({ answer: SITE });
      expect(titles("current")).toEqual(["Sign-in"]);
      expect(input("token").value).toBe("abc");
      await press("Next");
      expect(proof.made).toHaveLength(2);
    });

    it("has the answer back once the old value is typed again", async () => {
      make();
      await toFound();
      await press("Change Address");
      type("url", "https://other.example.org");
      type("url", "https://git.example.org");
      await press("Next");
      expect(site.made).toHaveLength(1);
      expect(titles("current")).toEqual(["What was found"]);
    });

    it("forgets what was found behind a step that was tested anew", async () => {
      make();
      await toFound();
      await press("Change Address");
      type("url", "https://other.example.org");
      await press("Next");
      await site.made[1]?.answer({ answer: SITE });
      await press("Change Address");
      type("url", "https://git.example.org");
      await press("Next");
      expect(site.made).toHaveLength(3);
      await site.made[2]?.answer({ answer: SITE });
      expect(titles("current")).toEqual(["Sign-in"]);
    });

    it("ends a test that is on its way", async () => {
      make();
      await toProof();
      type("token", "abc");
      await press("Next");
      await press("Change Address");
      expect(proof.made[0]?.signal.aborted).toBe(true);
      await proof.made[0]?.answer({ answer: { login: "octo" } });
      expect(titles("current")).toEqual(["Address"]);
      await press("Next");
      expect(titles("current")).toEqual(["Sign-in"]);
    });

    it("keeps a word that was typed among several and has no Enter yet", async () => {
      make();
      await toProof();
      const words = input("scopes");
      words.focus();
      words.value = "repo";
      words.dispatchEvent(new Event("input", { bubbles: true }));
      await press("Change Address");
      await press("Next");
      expect(box("scopes")?.querySelector(".cp-token")?.textContent).toBe("repo");
    });

    it("is closed while it saves", async () => {
      make();
      await toFound();
      await press("Next");
      await press("Connect");
      expect(button("Change Address").disabled).toBe(true);
    });
  });

  it("gives a field what the steps before it have answered", async () => {
    make();
    await toProof("gitea");
    expect(box("login")).not.toBeNull();
    await press("Change Address");
    type("url", "https://other.example.org");
    await press("Next");
    await site.made[1]?.answer({ answer: SITE });
    expect(box("login")).toBeNull();
  });

  it("reads choices by what a step has answered", async () => {
    const read = vi.fn((now: Values) =>
      Promise.resolve([{ value: "a", text: `Of ${member(now, "site", "host")}` }]),
    );
    make({
      fields: [
        ...STEPS().slice(0, 1),
        {
          step: "pick",
          title: "Owners",
          fields: [
            { name: "owners", label: "Owners", kind: "choices", choices: { read, by: ["site"] } },
          ],
        },
      ],
    });
    expect(read).not.toHaveBeenCalled();
    await toProof();
    await turn();
    expect(read).toHaveBeenCalledOnce();
    expect(box("owners")?.textContent).toContain("Of git.example.org");
  });

  describe("what a step begins with", () => {
    it("comes from the answers, and again from another one", async () => {
      make();
      await toFound();
      await press("Next");
      expect(input("name").value).toBe("git.example.org");
      await press("Change Address");
      type("url", "https://other.example.org");
      await press("Next");
      await site.made[1]?.answer({ answer: { ...SITE, host: "other.example.org" } });
      await press("Next");
      await proof.made[1]?.answer({ answer: { login: "octo" } });
      await press("Next");
      expect(input("name").value).toBe("other.example.org");
    });

    it("leaves what a person has typed", async () => {
      make();
      await toFound();
      await press("Next");
      type("name", "Work");
      await press("Change Address");
      type("url", "https://other.example.org");
      await press("Next");
      await site.made[1]?.answer({ answer: { ...SITE, host: "other.example.org" } });
      await press("Next");
      await proof.made[1]?.answer({ answer: { login: "octo" } });
      await press("Next");
      expect(input("name").value).toBe("Work");
    });

    it("leaves what is stored", async () => {
      make().show({ of: "1", data: { url: "https://git.example.org", name: "Stored" } });
      await toFound();
      await press("Next");
      expect(input("name").value).toBe("Stored");
    });

    it("is filled in anew for another thing", async () => {
      const connect = make();
      await toFound();
      await press("Next");
      connect.show({ of: "other", data: { url: "https://git.example.org" } });
      expect(titles("current")).toEqual(["Address"]);
      await toFound();
      expect(site.made).toHaveLength(2);
      await press("Next");
      expect(input("name").value).toBe("git.example.org");
    });
  });

  it("lets no later field take back what a test was asked about", async () => {
    const [first] = STEPS();
    const fields: readonly Step[] = [
      {
        ...(first as Step),
        fields: [
          {
            name: "url",
            label: "Address",
            kind: "text",
            when: (now) => now["local"] !== true,
          },
        ],
      },
      { step: "last", title: "Last", fields: [{ name: "local", label: "Local", kind: "yes" }] },
    ];
    make({ fields });
    await toProof();
    input("local").click();
    await press("Connect");
    expect(saves.made[0]?.asked.values).toEqual({ url: "https://git.example.org", local: true });
    expect(saves.made[0]?.asked.answers).toEqual({ site: SITE });
  });

  describe("somebody else saves meanwhile", () => {
    const stored = { url: "https://git.example.org", name: "Stored" };
    const other = "https://other.example.org";
    const toSave = async (first = stored.url): Promise<Form> => {
      installAnnouncer({ signal: life.signal });
      const connect = make();
      connect.show({ of: "1", data: stored, version: "1" });
      type("url", first);
      await toFound(first);
      await press("Next");
      type("name", "Mine");
      return connect;
    };
    const newer = async (url: string): Promise<void> => {
      await press("Connect");
      const answer = { newer: { of: "1", data: { ...stored, url }, version: "2" } };
      await saves.made[0]?.answer(answer as unknown as Tested);
    };
    const WHY = "Somebody else has changed something here, so it has to be tested again.";

    it("sends nothing that was not tested, and says why a step is open again", async () => {
      await toSave();
      await newer(other);
      expect(saves.made).toHaveLength(1);
      expect(titles("current")).toEqual(["Address"]);
      expect(input("url").value).toBe(other);
      expect(summary()).toBe(WHY);
      expect(document.activeElement?.contains(host.querySelector("[data-part=summary] ul"))).toBe(
        true,
      );
      await press("Next");
      expect(site.made).toHaveLength(2);
      expect(summary()).toBeUndefined();
    });

    it("opens the step in which both have changed the same field", async () => {
      await toSave("https://mine.example.org");
      await newer(other);
      expect(saves.made).toHaveLength(1);
      expect(titles("current")).toEqual(["Address"]);
      expect(box("url")?.textContent).toContain(`Saved elsewhere as ${other}`);
      expect(document.activeElement).toBe(input("url"));
      await press("Next");
      expect(site.made).toHaveLength(1);
      expect(host.querySelector("[data-state=done]")?.textContent).toContain(
        `Address: Saved elsewhere as ${other}`,
      );
      await press("Save over it");
      expect(saves.made[1]?.asked.values).toMatchObject({ url: "https://mine.example.org" });
      expect(saves.made[1]?.asked.answers).toHaveProperty("proof");
    });

    it("says why an earlier step opens while somebody types further on", async () => {
      const connect = await toSave();
      connect.show({ of: "1", data: { ...stored, url: other }, version: "2" });
      expect(titles("current")).toEqual(["Address"]);
      expect(summary()).toBe(WHY);
      await vi.waitFor(() => {
        expect(said()).toContain(WHY);
      });
    });

    it("asks whether a typed secret goes over theirs, which nobody can see", async () => {
      await toSave();
      await newer(stored.url);
      expect(saves.made).toHaveLength(1);
      expect(titles("current")).toEqual(["Sign-in"]);
      expect(box("token")?.textContent).toContain("Somebody else has saved meanwhile.");
      await press("Next");
      expect(proof.made).toHaveLength(1);
      await press("Save over it");
      expect(saves.made[1]?.asked.values).toMatchObject({ token: "abc", name: "Mine" });
    });

    it("sends a field too that is shown only since they have saved", async () => {
      const [first] = STEPS();
      const fields = [
        { name: "name", label: "Name", kind: "text" },
        { name: "tls", label: "Encrypted", kind: "yes" },
        { name: "ca", label: "Authority", kind: "text", when: (now: Values) => now["tls"] },
      ];
      make({ fields: [first, { step: "last", title: "Last", fields }] as Step[] }).show({
        of: "1",
        data: stored,
        version: "1",
      });
      await toProof();
      type("name", "Mine");
      await press("Connect");
      const data = { ...stored, tls: true, ca: "home" };
      const again = saves.made[0]?.answer({
        newer: { of: "1", data, version: "2" },
      } as unknown as Tested);
      await again;
      expect(saves.made[1]?.asked.values).toMatchObject({ name: "Mine", tls: true, ca: "home" });
    });

    it("goes on by itself where nothing that was tested is another", async () => {
      const [first] = STEPS();
      const last = {
        step: "last",
        title: "Last",
        fields: [{ name: "name", label: "Name", kind: "text" }],
      };
      make({ fields: [first, last] as Step[] }).show({ of: "1", data: stored, version: "1" });
      await toProof();
      type("name", "Mine");
      await press("Connect");
      const data = { ...stored, owner: "somebody" };
      await saves.made[0]?.answer({ newer: { of: "1", data, version: "2" } } as unknown as Tested);
      expect(saves.made[1]?.asked).toMatchObject({ version: "2", answers: { site: SITE } });
    });
  });

  describe("a save that says no", () => {
    const refused = async (refusals: readonly FieldRefusal[]): Promise<void> => {
      make();
      await toFound();
      await press("Next");
      await press("Connect");
      await saves.made[0]?.answer({ refused: refusals });
    };

    it("opens the step whose test has to be done again", async () => {
      await refused([{ step: "proof", text: "The sign-in is too long ago." }]);
      expect(titles("current")).toEqual(["Sign-in"]);
      expect(summary()).toBe("The sign-in is too long ago.");
      await press("Next");
      expect(proof.made).toHaveLength(2);
    });

    it("says there too what is wrong in a step behind it", async () => {
      await refused([{ step: "proof", field: "name", text: "Taken." }]);
      expect(titles("current")).toEqual(["Sign-in"]);
      expect(summary()).toBe("Name: Taken.");
    });

    it("opens the first step with a wrong field", async () => {
      await refused([{ field: "port", text: "Closed." }]);
      expect(titles("current")).toEqual(["Address"]);
      expect(errorOf("port")).toBe("Closed.");
    });
  });

  it("asks the check only about what has been reached", async () => {
    vi.useFakeTimers();
    try {
      const check = vi.fn((_: Saving) => Promise.resolve({}));
      make({ check });
      await vi.advanceTimersByTimeAsync(500);
      expect(check.mock.lastCall?.[0].values).not.toHaveProperty("name");
    } finally {
      vi.useRealTimers();
    }
  });

  it("begins anew with another thing, and after everything was discarded", async () => {
    const connect = make();
    await toFound();
    connect.show({ of: "other", data: {} });
    expect(titles("current")).toEqual(["Address"]);
    expect(input("url").value).toBe("");
  });

  it("goes to a field in a step before, and to none that is still to come", async () => {
    const connect = make();
    await toProof();
    expect(connect.point("name")).toBe(false);
    expect(connect.point("url")).toBe(true);
    expect(titles("current")).toEqual(["Address"]);
    expect(document.activeElement).toBe(input("url"));
  });

  it("refuses names that cannot be told apart", () => {
    const steps = (a: string, b: string): readonly Step[] => [
      { step: a, title: "A", fields: [{ name: "url", label: "Address", kind: "text" }] },
      { step: b, title: "B" },
    ];
    expect(() => make({ fields: steps("a", "a") })).toThrow(/"a"/u);
    expect(() => make({ fields: steps("a", "url") })).toThrow(/"url"/u);
  });

  it("refuses to save a step by itself, and a test nobody would ask", () => {
    expect(() => make({ each: true })).toThrow(TypeError);
    expect(() => make({ test: () => Promise.resolve({ answer: "" }) })).toThrow(TypeError);
    expect(() => make({ fields: STEPS().slice(0, 2) })).toThrow(TypeError);
  });
});

describe("the test of a form without steps", () => {
  let asks: ReturnType<typeof calls>;
  const made = (): void => {
    asks = calls();
    form(host, {
      name: "Sonarr",
      fields: [
        { name: "url", label: "Address", kind: "text", needed: true },
        { name: "key", label: "Key", kind: "secret" },
      ],
      test: asks.test as unknown as NonNullable<FormOptions["test"]>,
      save: (asked, signal) => saves.test(asked, signal) as unknown as Promise<SaveAnswer>,
      signal: life.signal,
    }).show({ data: { url: "http://sonarr" }, secrets: { key: "usable" } });
  };

  it("is asked about what stands there, and its answer stands beside the button", async () => {
    installAnnouncer({ signal: life.signal });
    made();
    await press("Test");
    expect(asks.made[0]?.asked.values).toEqual({ url: "http://sonarr" });
    await asks.made[0]?.answer({ answer: ["Sonarr ", { code: "4.0.9" }] });
    expect(host.querySelector("[data-part=test]")?.textContent).toBe("TestSonarr  4.0.9");
    await vi.waitFor(() => {
      expect(said()).toContain("4.0.9");
    });
    expect(saves.made).toHaveLength(0);
  });

  it("keeps the answer when the same is saved", async () => {
    made();
    type("url", "http://other");
    await press("Replace");
    type("key", "abc");
    await press("Test");
    await asks.made[0]?.answer({ answer: "It works" });
    await press("Save");
    await saves.made[0]?.answer(undefined as unknown as Tested);
    expect(host.querySelector("[data-part=test]")?.textContent).toBe("TestIt works");
  });

  it("forgets the answer with the first change", async () => {
    made();
    await press("Test");
    await asks.made[0]?.answer({ answer: "It works" });
    type("url", "http://other");
    expect(host.querySelector("[data-part=test]")?.textContent).toBe("Test");
  });

  it("puts what is wrong at its field, and stops no save", async () => {
    made();
    type("url", "http://other");
    await press("Test");
    await asks.made[0]?.answer({ refused: [{ field: "url", text: "Nobody answers there." }] });
    expect(errorOf("url")).toBe("Nobody answers there.");
    await press("Save");
    expect(saves.made).toHaveLength(1);
  });

  it("asks nothing while something is missing", async () => {
    made();
    type("url", "");
    await press("Test");
    expect(asks.made).toHaveLength(0);
    expect(errorOf("url")).toBe("Fill this in.");
  });

  it("does not stand in the way of a save meanwhile", async () => {
    made();
    type("url", "http://other");
    await press("Test");
    await press("Save");
    expect(saves.made).toHaveLength(1);
  });
});
