import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import type { Answer, Call } from "../../core/call/call.js";
import { sendConfirmed } from "./send.js";
import { Fake, meWith, ok } from "./test-helpers/fake.js";

const life = new AbortController();
const call: Call = { method: "POST", path: "/restore", body: { run: "27" }, signal: life.signal };
const recent: Answer = {
  status: 403,
  body: { code: "auth_recent_auth_required", message: "sign in once more" },
};
const taken: Answer = { status: 202, body: { asked: "now" } };

afterEach(() => {
  document.body.replaceChildren();
});

/** Sends over a server that answers `answers` in turn. */
function start(answers: readonly Answer[], fake = new Fake()) {
  const calls: Call[] = [];
  const send = sendConfirmed(
    (one) => {
      calls.push(one);
      const answer = answers[calls.length - 1];
      return answer === undefined
        ? Promise.reject(new TypeError("no answer"))
        : Promise.resolve(answer);
    },
    { client: fake.client, reason: "It needs a fresh sign-in.", signal: life.signal },
  );
  return { calls, answer: send(call) };
}
const press = async (name: string): Promise<void> => {
  const button = await vi.waitFor(() => {
    const found = [...document.querySelectorAll("dialog[open] button")].find((one) =>
      one.textContent.includes(name),
    );
    expect(found).toBeDefined();
    return found!;
  });
  await userEvent.click(button);
};

describe("a call that needs a recent sign-in", () => {
  it("goes once more, the same, when the person has confirmed", async () => {
    const { calls, answer } = start([recent, taken]);
    await vi.waitFor(() => {
      expect(document.querySelector("dialog[open] input[name=password]")).not.toBeNull();
    });
    await userEvent.fill(
      document.querySelector("dialog[open] input[name=password]")!,
      "made-up sentinel",
    );
    await press("Confirm");
    expect(await answer).toEqual(taken);
    expect(calls).toEqual([call, call]);
  });

  it("is the server's refusal when the person cancels", async () => {
    const { calls, answer } = start([recent, taken]);
    await press("Cancel");
    expect(await answer).toEqual(recent);
    expect(calls).toHaveLength(1);
  });

  it("says why when nothing on the account can confirm the person", async () => {
    const fake = new Fake().answer(
      "me",
      ok(meWith({ password: false, passkey_count: 0, oidc_linked: false })),
    );
    const { answer } = start([recent], fake);
    const { status, body } = await answer;
    expect(status).toBe(403);
    expect((body as { message: string }).message).toContain("Sign out, then sign in again.");
  });
});

describe("every other call", () => {
  it("gives the answer as it came, a refusal too", async () => {
    const gone: Answer = { status: 404, body: { code: "backup_unknown", message: "gone" } };
    const { calls, answer } = start([gone]);
    expect(await answer).toEqual(gone);
    expect(calls).toHaveLength(1);
  });

  it("rejects when no answer came, and is not sent again", async () => {
    const { calls, answer } = start([]);
    await expect(answer).rejects.toThrow("no answer");
    expect(calls).toHaveLength(1);
  });
});
