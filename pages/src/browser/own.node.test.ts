import type { AuthRequestOptions, AuthTransport } from "@cplieger/access";
import { describe, expect, it } from "vitest";

import { ownOf } from "./own.ts";

/** A server that answers with these accounts, one after another. */
function serverOf(...accounts: (string | undefined)[]) {
  const sent: [method: string, expect: unknown][] = [];
  const base: AuthTransport = {
    requestRaw: <T>(method: string, _: string, options?: AuthRequestOptions<T>) => {
      sent.push([method, (options as { expect?: string } | undefined)?.expect]);
      const hint = accounts.shift();
      const headers = new Headers(hint === undefined ? {} : { "Account-Hint": `"${hint}"` });
      return Promise.resolve({ ok: true, status: 200, data: undefined as T, headers } as const);
    },
  };
  return { base, sent };
}

describe("a page's own account", () => {
  it("is that of the last answer that names one, and goes out with each write", async () => {
    const { base, sent } = serverOf("mika", undefined, "");
    const own = ownOf(base);
    expect(own.opts({ keepalive: true })).toEqual({ keepalive: true });
    await own.transport.requestRaw("GET", "/me");
    await own.transport.requestRaw("GET", "/me");
    expect(own.account()).toBe("mika");
    expect(own.opts({ keepalive: true })).toEqual({ keepalive: true, expect: "mika" });
    expect(own.opts()).toEqual({ expect: "mika" });
    await own.transport.requestRaw("POST", "/logout", { ignoreBody: true });
    expect(sent).toEqual([
      ["GET", undefined],
      ["GET", undefined],
      ["POST", "mika"],
    ]);
    expect(own.account()).toBe("");
  });
});
