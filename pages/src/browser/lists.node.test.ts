import type { LiveListsOptions } from "@cplieger/httpwire/lists";
import { expect, test, vi } from "vitest";

import { listsOf } from "./lists.ts";

/** Stands for the library, and writes down what is shown by which of them. */
function library() {
  const log: string[] = [];
  const made: LiveListsOptions[] = [];
  const make = (options: LiveListsOptions) => {
    made.push(options);
    const nth = String(made.length);
    return {
      show: () => {
        log.push(`${nth} shows`);
        return {
          state: () => ({ is: "current", since: 0 }) as const,
          now: () => {
            log.push(`${nth} reads`);
            return Promise.resolve({ ok: true } as const);
          },
          stop: () => log.push(`${nth} stops one`),
        };
      },
      close: () => log.push(`${nth} ends`),
    };
  };
  return { log, made, make };
}
const where = { live: "/api/lists/live", now: "/api/lists/now", worker: "/assets/lists-1.js" };
const options = {
  call: "films.list",
  read: () => Promise.reject(new Error("the library reads")),
  draw: () => undefined,
  clear: () => undefined,
  onState: () => undefined,
};

test("they begin anew for whoever comes back after a sign-in had ended", async () => {
  const { log, made, make } = library();
  const changed = vi.fn();
  const life = new AbortController();
  const live = listsOf(where, make)(changed, life.signal);
  const one = live.show(options);
  live.show(options);
  await one.now();
  expect(made).toEqual([expect.objectContaining(where)]);
  made[0]?.onAccount?.();
  expect(changed).toHaveBeenCalledOnce();
  log.length = 0;
  await one.now();
  await one.now();
  one.stop();
  expect(log).toEqual(["2 shows", "2 reads", "2 reads", "2 stops one"]);
  life.abort();
  expect(log.at(-1)).toBe("2 ends");
});
