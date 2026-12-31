import type { EnvelopeRange, ErrorEnvelope } from "@cplieger/httpwire";
import type { ClientResult } from "@cplieger/reactive/fetch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { answered, inside, tested, type AnsweredOptions } from "./answered.js";
import { form, type SaveAnswer, type Saving } from "./form.js";

useSystemSheet();

interface Mail {
  readonly port: number;
  readonly tag: string;
}
type Result = ClientResult<Mail | undefined, string>;

const ok = (data?: Mail): Result => ({ ok: true, status: 200, data, headers: new Headers() });
const envelope = (code: string, more: Partial<ErrorEnvelope> = {}): ErrorEnvelope => ({
  code,
  message: "It was not saved.",
  remediation: "Read it again.",
  request_id: "r1",
  ...more,
});
const refusal = (code: string, more: Partial<ErrorEnvelope> = {}, mayHaveRun = false): Result => ({
  ok: false,
  failure: "http",
  status: 400,
  code,
  noEffect: true,
  preLookup: false,
  envelope: envelope(code, more),
  headers: new Headers(),
  mayHaveRun,
});
const lost = (failure: "network" | "timeout" | "cancelled", mayHaveRun: boolean): Result => ({
  ok: false,
  failure,
  status: 0,
  sent: mayHaveRun,
  mayHaveRun,
});
const shownOf = ({ port, tag }: Mail): { data: { port: number }; version: string } => ({
  data: { port },
  version: tag,
});
const NOW: Mail = { port: 25, tag: "2" };

const answer = (result: Result, more: Partial<AnsweredOptions<Mail>> = {}): Promise<SaveAnswer> =>
  answered<Mail>(Promise.resolve(result), {
    stored: shownOf,
    read: () => Promise.resolve(ok(NOW) as ClientResult<Mail, string>),
    ...more,
  });

describe("what came of a call", () => {
  it("is what is stored, from the answer or, where that holds nothing, from another reading", async () => {
    expect(await answer(ok({ port: 587, tag: "1" }))).toEqual({
      saved: { data: { port: 587 }, version: "1" },
    });
    expect(await answer(ok())).toEqual({ saved: { data: { port: 25 }, version: "2" } });
  });

  it.each([
    ["somebody else was faster", refusal("stale_version"), {}],
    ["the precondition failed", refusal("precondition_failed"), {}],
    ["no answer came", lost("network", true), { unsure: true }],
    ["it took too long", lost("timeout", true), { unsure: true }],
    ["the page ended it on its way", lost("cancelled", true), { unsure: true }],
    ["the server does not know", refusal("outcome_unknown", {}, true), { unsure: true }],
    ["it can be half done", refusal("internal_error", {}, true), { unsure: true, half: true }],
  ])("is what stands there now, where %s", async (_, result, more) => {
    expect(await answer(result)).toEqual({
      newer: { data: { port: 25 }, version: "2" },
      ...more,
    });
  });

  it("is a refusal that says what is known, where that cannot be read either", async () => {
    const read = (): Promise<ClientResult<Mail, string>> =>
      Promise.resolve(lost("network", false) as ClientResult<Mail, string>);
    expect(await answer(lost("network", true), { read })).toEqual({
      refused: [
        {
          text: "It is not known whether this was saved. Reload the page to see what is stored.",
        },
      ],
    });
    expect(await answer(refusal("stale_version"), { read })).toEqual({
      refused: [{ text: "Somebody else has saved meanwhile. This may have changed too." }],
    });
  });

  it("is that nothing was saved, where that is certain", async () => {
    const nothing = { refused: [{ text: "The server did not answer. Nothing was saved." }] };
    expect(await answer(lost("network", false))).toEqual(nothing);
    expect(
      await answer({
        ok: false,
        failure: "unexpected",
        status: 502,
        headers: new Headers(),
        mayHaveRun: false,
      }),
    ).toEqual(nothing);
    expect(await answer(lost("cancelled", false))).toEqual({ refused: [] });
  });

  it("is the server's sentence, or the app's own for its code", async () => {
    expect(await answer(refusal("mail_no_route"))).toEqual({
      refused: [{ text: "It was not saved. Read it again." }],
    });
    expect(
      await answer(refusal("mail_no_route"), { texts: { mail_no_route: "No server is there." } }),
    ).toEqual({ refused: [{ text: "No server is there." }] });
    expect(
      await answer(refusal("same", { message: "Try again.", remediation: "Try again." })),
    ).toEqual({ refused: [{ text: "Try again." }] });
  });

  it("stands at its fields, by the form's names and in the form's words", async () => {
    const message = "The server's sentence.";
    const range = (path: string, more: EnvelopeRange) => ({
      path,
      code: "range",
      message,
      range: more,
    });
    const fields: ErrorEnvelope["fields"] & object = [
      { path: "value.host", code: "required", message },
      range("value.port", { min: 1, max: 65_535, of: "value" }),
      range("value.wait", { min: 5, of: "value" }),
      range("value.most", { max: 9, of: "value" }),
      range("value.name", { max: 200, of: "characters" }),
      range("value.to", { max: 5, of: "items" }),
      range("value.key", { max: 5, of: "bytes" }),
      { path: "secrets.password", code: "weak", message },
      { path: "value.sites[2].address", code: "taken", message },
      { path: "clear[0]", code: "unknown", message },
    ];
    const got = await answer(refusal("invalid_body", { fields }), {
      at: ["value", "secrets"],
      texts: { weak: "Take a longer one." },
    });
    expect(got).toEqual({
      refused: [
        { field: "host", text: "Fill this in." },
        { field: "port", text: "Enter 1 to 65,535." },
        { field: "wait", text: "Enter 5 or more." },
        { field: "most", text: "Enter 9 or less." },
        { field: "name", text: "Use at most 200 characters." },
        { field: "to", text: "Remove some: at most 5." },
        { field: "key", text: message },
        { field: "password", text: "Take a longer one." },
        { field: "sites[2].address", text: message },
        { text: message },
      ],
    });
    expect(
      await answer(refusal("invalid_body", { fields: [{ path: "a.b", code: "x", message }] })),
    ).toEqual({ refused: [{ field: "a.b", text: message }] });
  });
});

describe("a step whose test has to be done again", () => {
  it("is named by the codes that mean it, with the reason", async () => {
    const steps = { ticket_over: "proof" };
    expect(await answer(refusal("ticket_over"), { steps })).toEqual({
      refused: [{ step: "proof", text: "It was not saved. Read it again." }],
    });
    expect(await answer(refusal("full"), { steps })).toEqual({
      refused: [{ text: "It was not saved. Read it again." }],
    });
  });
});

describe("what came of a test", () => {
  const test = (result: Result, more = {}): Promise<unknown> =>
    tested(Promise.resolve(result), more);

  it("is all of the answer, or what the page picks of it", async () => {
    expect(await test(ok(NOW))).toEqual({ answer: NOW });
    expect(await test(ok(NOW), { answer: ({ port }: Mail) => port })).toEqual({ answer: 25 });
  });

  it("is what the server refuses, at the fields it names", async () => {
    const fields = [{ path: "body.port", code: "closed", message: "It is closed." }];
    expect(await test(refusal("invalid", { fields }), { at: "body" })).toEqual({
      refused: [{ field: "port", text: "It is closed." }],
    });
    expect(await test(refusal("no_forge"), { texts: { no_forge: "No server." } })).toEqual({
      refused: [{ text: "No server." }],
    });
  });

  it("is that it could not be tested where nobody has answered", async () => {
    const words = "This could not be tested. Try again.";
    expect(await test(lost("timeout", true))).toEqual({ refused: [{ text: words }] });
  });
});

describe("in a form", () => {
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
  const input = (): HTMLInputElement => host.querySelector("input") as HTMLInputElement;
  const type = (text: string): void => {
    input().value = text;
    input().dispatchEvent(new InputEvent("input", { bubbles: true }));
  };
  const button = (label: string): HTMLButtonElement | undefined =>
    [...host.querySelectorAll("button")].find((one) => one.textContent.trim() === label);
  const count = (): string | null | undefined =>
    host.querySelector("[data-part=count]")?.textContent;

  it.each([1, 3])(
    "a save whose answer was lost is done once it stands there, after %i",
    async (n) => {
      const sent: Saving[] = [];
      let stands = NOW;
      form(host, {
        name: "Mail",
        fields: [{ name: "port", label: "Port", kind: "number" }],
        save: (saving) => {
          sent.push(saving);
          if (sent.length > n) {
            return Promise.resolve(undefined);
          }
          if (sent.length === n) {
            stands = { port: 587, tag: "3" };
          }
          return answered<Mail>(Promise.resolve(lost("network", true)), {
            stored: shownOf,
            read: () => Promise.resolve(ok(stands) as ClientResult<Mail, string>),
          });
        },
        signal: life.signal,
      }).show(shownOf(NOW));
      type("587");
      button("Save")?.click();
      await vi.waitFor(() => {
        expect(button("Save")).toBeUndefined();
      });
      expect(sent).toHaveLength(n);
      expect(input().value).toBe("587");
      // It goes on from what is stored now.
      type("25");
      button("Save")?.click();
      await vi.waitFor(() => {
        expect(sent).toHaveLength(n + 1);
      });
      expect(sent[n]?.version).toBe("3");
    },
  );

  it("goes over what somebody else has saved meanwhile", async () => {
    const sent: Saving[] = [];
    const mail = { host: "old", port: 25 };
    form(host, {
      name: "Mail",
      fields: [
        { name: "port", label: "Port", kind: "number" },
        { name: "host", label: "Host", kind: "text" },
      ],
      save: (saving) => {
        sent.push(saving);
        return sent.length === 1
          ? answered<Mail>(Promise.resolve(refusal("stale_version")), {
              stored: () => ({ data: { ...mail, host: "new" }, version: "2" }),
              read: () => Promise.resolve(ok(NOW) as ClientResult<Mail, string>),
            })
          : Promise.resolve(undefined);
      },
      signal: life.signal,
    }).show({ data: mail, version: "1" });
    type("587");
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual({
      values: { port: 587, host: "new" },
      clear: [],
      whole: { port: 587, host: "new" },
      version: "2",
      answers: {},
    });
  });

  it("is sent again where it does not stand there, though its field is hidden by now", async () => {
    const sent: Saving[] = [];
    const first = Promise.withResolvers<SaveAnswer>();
    form(host, {
      name: "Mail",
      fields: [
        { name: "port", label: "Port", kind: "number" },
        { name: "host", label: "Host", kind: "text", when: ({ port }) => port !== 1 },
      ],
      save: (saving) => {
        sent.push(saving);
        return sent.length === 1 ? first.promise : Promise.resolve(undefined);
      },
      signal: life.signal,
    }).show({ data: { port: 25, host: "old" }, version: "1" });
    const field = host.querySelector('[data-field="host"] input') as HTMLInputElement;
    field.value = "new";
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    button("Save")?.click();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    type("1");
    first.resolve({ newer: { data: { port: 25, host: "old" }, version: "2" } });
    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.values).toEqual({ port: 25, host: "new" });
  });

  it.each([
    ["the bar", undefined],
    ["the button", "Create"],
  ])("says at %s that it is sent again, until it is done", async (_, submit) => {
    let again: () => void = () => undefined;
    const done = Promise.withResolvers<undefined>();
    form(host, {
      name: "Mail",
      fields: [{ name: "port", label: "Port", kind: "number" }],
      save: (_saving, _signal, tell) => {
        again = tell;
        return done.promise;
      },
      ...(submit !== undefined && { submit }),
      signal: life.signal,
    }).show(shownOf(NOW));
    type("587");
    button(submit ?? "Save")?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("[aria-busy=true]")).not.toBeNull();
    });
    again();
    const words = "No connection. Trying again…";
    expect(host.textContent).toContain(words);
    if (submit === undefined) {
      expect(count()).toBe(words);
    }
    done.resolve(undefined);
    await vi.waitFor(() => {
      expect(host.textContent).not.toContain(words);
    });
    again();
    expect(host.textContent).not.toContain(words);
  });
});

describe("what stands in a member of the request", () => {
  it.each([
    ["value.port", "port"],
    ["value.retry.times", "retry.times"],
    ["value.sites[2].key", "sites[2].key"],
    ["value[port]", "port"],
    ["value[retry].times", "retry.times"],
    ["value[sites][2].key", "sites[2].key"],
    ["secrets.password", "password"],
    ["value", undefined],
    ["values.port", undefined],
    ["clear[0]", undefined],
  ])("%s is %s", (path, name) => {
    expect(inside(path, ["value", "secrets"])).toBe(name);
  });
});
