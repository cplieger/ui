import { describe, expect, test, vi } from "vitest";

import type { Door } from "./door.ts";
import { plainOf } from "./plain.ts";

const answer = (body: unknown, status = 200, more: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Wire-Version": "1.0", ...more },
  });
const doorFor = (account: string) => ({
  lost: ["auth_required"],
  ask: vi.fn(),
  other: vi.fn(),
  account: () => account,
});
const heard = vi.fn<(isReached: boolean) => void>();
const sending = (fetchFn: typeof fetch, door?: ReturnType<typeof doorFor>) =>
  plainOf({ wire: "1.0", fetchFn, heard, door: door as unknown as Door })("/api/needs");
const signal = new AbortController().signal;

describe("a call of a page of ui", () => {
  test("goes below its path, and a change names the account", async () => {
    const sent: Request[] = [];
    const send = sending((input, init) => {
      sent.push(new Request(input, init));
      return Promise.resolve(answer({ refused: [] }));
    }, doorFor("ada"));
    expect(await send({ method: "GET", path: "?limit=1", signal })).toEqual({
      status: 200,
      body: { refused: [] },
    });
    await send({ method: "POST", path: "/mute", body: { needs: [] }, signal });
    expect(sent.map(({ method, url }) => [method, new URL(url).pathname])).toEqual([
      ["GET", "/api/needs"],
      ["POST", "/api/needs/mute"],
    ]);
    expect(sent.map(({ headers }) => headers.get("Account-Expect"))).toEqual([null, '"ada"']);
    expect(await sent[1]?.json()).toEqual({ needs: [] });
  });

  test("answers a refusal with what the server said, and rejects where none came", async () => {
    const no = { code: "not_found", message: "gone", remediation: "", request_id: "1" };
    const refused = sending(() => Promise.resolve(answer(no, 404)));
    expect(await refused({ method: "GET", path: "", signal })).toEqual({ status: 404, body: no });
    const away = sending(() => Promise.reject(new TypeError("no network")));
    expect(heard).toHaveBeenLastCalledWith(true);
    await expect(away({ method: "GET", path: "", signal })).rejects.toThrow();
    expect(heard).toHaveBeenLastCalledWith(false);
    const ended = AbortSignal.abort();
    heard.mockClear();
    await expect(away({ method: "GET", path: "", signal: ended })).rejects.toThrow();
    expect(heard).not.toHaveBeenCalled();
  });

  test("says of a reading that nobody asked for that it is one", async () => {
    const sent: Request[] = [];
    const send = sending((input, init) => {
      sent.push(new Request(input, init));
      return Promise.resolve(answer({}));
    });
    await send({ method: "GET", path: "", signal, passive: true });
    await send({ method: "GET", path: "", signal });
    expect(sent.map(({ headers }) => headers.get("Wire-Passive"))).toEqual(["?1", null]);
  });

  test("does not take a proxy for the app", async () => {
    const send = sending(() =>
      Promise.resolve(new Response("<h1>Bad gateway</h1>", { status: 502 })),
    );
    expect((await send({ method: "GET", path: "", signal })).status).toBe(502);
    expect(heard).toHaveBeenLastCalledWith(false);
  });

  test("shows nothing that is for somebody else, and asks who is there", async () => {
    const door = doorFor("ada");
    const send = sending(() => Promise.resolve(answer({}, 200, { "Account-Hint": '"bob"' })), door);
    await expect(send({ method: "GET", path: "", signal })).rejects.toThrow("somebody else");
    expect(door.other).toHaveBeenCalledOnce();
    // Nor why somebody else may not have it.
    const no = { code: "not_found", message: "gone", remediation: "", request_id: "1" };
    const refused = sending(
      () => Promise.resolve(answer(no, 404, { "Account-Hint": '"bob"' })),
      door,
    );
    await expect(refused({ method: "GET", path: "", signal })).rejects.toThrow("somebody else");
  });

  test("tells the door when nobody is signed in any more", async () => {
    const door = doorFor("ada");
    const code = { code: "auth_required", message: "", remediation: "", request_id: "1" };
    const send = sending(() => Promise.resolve(answer(code, 401)), door);
    await send({ method: "GET", path: "", signal });
    expect(door.ask).toHaveBeenCalledOnce();
  });
});
