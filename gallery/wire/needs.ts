/**
 * needs.ts — the gallery's list of what waits for a person, on a made-up
 * server that keeps the mutes in its own memory.
 */

import { mountNeeds, whatWaits, type Need } from "@cplieger/ui/needs";

const box = document.getElementById("needs-page");
if (box !== null) {
  const ago = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();
  const need = (code: string, kind: string, hours: number, more: object = {}): Need => ({
    code,
    id: "",
    mark: "1",
    kind,
    new: false,
    since: ago(hours),
    ...more,
  });
  let all: Need[] = [
    need("key_refused", "problem", 2, { id: "sonarr", new: true }),
    need("review", "decision", 5, { id: "acme/app#17" }),
    need("disk_low", "warning", 70, { since_at_least: true }),
  ];
  let hear = (): void => undefined;
  const signal = new AbortController().signal;
  const needs = whatWaits({
    signal,
    on: (moved) => {
      hear = moved;
    },
    send: async ({ method, path, body }) => {
      await new Promise((resolve) => setTimeout(resolve, method === "GET" ? 0 : 300));
      if (method === "GET") {
        const query = new URLSearchParams(path);
        const isMuted = query.get("muted") === "true";
        const some = all.filter((one) => (one.muted_at !== undefined) === isMuted);
        return {
          status: 200,
          body: {
            at: new Date().toISOString(),
            items: some,
            total: some.length,
            counts: { new: { true: some.filter((one) => one.new).length } },
          },
        };
      }
      const { needs: which = [], until } = (body ?? {}) as {
        needs?: readonly Need[];
        until?: string;
      };
      const isIn = (one: Need): boolean =>
        one.code !== "review" && which.some(({ code, id }) => code === one.code && id === one.id);
      const refused = which.filter(({ code }) => code === "review");
      all = all.map((one) => {
        const { muted_at: _at, muted_by: _by, muted_until: _until, ...bare } = one;
        return path === "/seen"
          ? { ...one, new: false }
          : !isIn(one)
            ? one
            : path === "/unmute"
              ? bare
              : {
                  ...bare,
                  muted_at: ago(0),
                  muted_by: "Ada",
                  ...(until && { muted_until: until }),
                };
      });
      setTimeout(hear, 0);
      return path === "/mute"
        ? { status: 200, body: { refused } }
        : { status: 204, body: undefined };
    },
  });
  needs.count(({ waiting }) => {
    document.getElementById("needs-count")?.replaceChildren(String(waiting));
  }, signal);
  mountNeeds(box, {
    needs,
    may: { mute: true },
    entries: {
      key_refused: () => ({ text: "Sonarr refuses the API key.", href: "settings-page.html" }),
      review: ({ id }) => ({ text: `A review is asked for: ${id}`, line: "Ada asks for it" }),
      disk_low: () => ({ text: "The disk is nearly full.", line: "4 GB are left" }),
    },
    signal,
  });
}
