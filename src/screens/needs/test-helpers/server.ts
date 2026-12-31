/**
 * server.ts — an app with things that wait, which answers as storewire's
 * `needsapi` does.
 * @module
 */

import type { Answer, Call } from "../../../core/call/call.js";
import type { NeedRow } from "../calls.js";
import type { NeedsOptions } from "../state.js";

export const need = (code: string, id = "", more: object = {}): NeedRow => ({
  code,
  id,
  mark: "1",
  level: "broken",
  new: false,
  since: "2026-12-30T08:00:00Z",
  ...more,
});

export function bench(...first: readonly NeedRow[]) {
  const end = new AbortController();
  const asked: string[] = [];
  /** Those among them that nobody asked for. */
  const quiet: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  const app = {
    needs: [...first],
    /** The server's clock. */
    at: "2026-12-30T10:00:00Z",
    /** It answers nothing. */
    isAway: false,
    refuses: undefined as string | undefined,
    /** It refuses to be read as well. */
    isClosed: false,
    /** The entries that have another mark by now. */
    changed: [] as string[],
    /** The rows of one page. */
    page: 200,
    /** It counts nothing. */
    isBare: false,
    /** What a call waits for before it is answered. */
    before: (_call: Call): Promise<void> => Promise.resolve(),
  };
  let hear: (() => void) | undefined;
  const answer = ({ method, path, body }: Call): Answer => {
    if (method === "GET") {
      const query = new URLSearchParams(path);
      const isMuted = query.get("muted") === "true";
      const all = app.needs.filter(
        (one) =>
          (one.muted_at !== undefined) === isMuted && (one.new || query.get("new") !== "true"),
      );
      const from = Number(query.get("cursor") ?? 0);
      const to = from + Math.min(app.page, Number(query.get("limit")));
      return {
        status: 200,
        body: {
          at: app.at,
          items: all.slice(from, to),
          total: all.length,
          offset: from,
          ...(to < all.length && { next_cursor: String(to) }),
          ...(query.get("counts") === "true" &&
            !app.isBare && {
              counts: { level: {}, new: { true: all.filter((one) => one.new).length } },
            }),
        },
      };
    }
    const { needs = [], until } = body as {
      needs?: readonly { code: string; id: string }[];
      until?: string;
    };
    if (path === "/seen") {
      app.needs = app.needs.map((one) => ({ ...one, new: false }));
      return { status: 204, body: undefined };
    }
    const names = new Set(needs.map(({ code, id }) => `${code} ${id}`));
    app.needs = app.needs.map((one) => {
      const name = `${one.code} ${one.id}`;
      if (!names.has(name) || app.changed.includes(name)) {
        return one;
      }
      const { muted_at: _, muted_by: __, muted_until: ___, ...bare } = one;
      return path === "/unmute"
        ? bare
        : {
            ...one,
            muted_at: app.at,
            muted_by: "ada",
            ...(until !== undefined && { muted_until: until }),
          };
    });
    return path === "/unmute"
      ? { status: 204, body: undefined }
      : {
          status: 200,
          body: { refused: needs.filter(({ code, id }) => app.changed.includes(`${code} ${id}`)) },
        };
  };
  return {
    app,
    asked,
    quiet,
    bodies,
    end,
    moved: () => hear?.(),
    options: {
      signal: end.signal,
      on: (moved) => {
        hear = moved;
      },
      send: async (call) => {
        asked.push(`${call.method} ${call.path}`);
        if (call.passive === true) {
          quiet.push(`${call.method} ${call.path}`);
        }
        if (call.body !== undefined) {
          bodies.push(call.body as Record<string, unknown>);
        }
        await app.before(call);
        if (app.isAway) {
          throw new TypeError("no answer");
        }
        return app.refuses !== undefined && (call.method !== "GET" || app.isClosed)
          ? { status: 403, body: { code: "auth_forbidden", message: app.refuses } }
          : structuredClone(answer(call));
      },
    } satisfies NeedsOptions,
  };
}
