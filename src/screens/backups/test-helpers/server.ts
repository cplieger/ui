/**
 * server.ts — an app with backups that answers what a test has written down,
 * is away when the test says so, and starts again with other data.
 * @module
 */

import type { Answer, Call } from "../../../core/call/call.js";
import type { BackupsOptions } from "../state.js";
import type { Change, Folders, Past, Run } from "../wire.js";

export const run = (name: string, more: Partial<Run> = {}): Run => ({
  run: name,
  made: `2026-12-${name}T02:00:00Z`,
  unchanged_since: `2026-12-${name}T02:00:00Z`,
  why: "nightly",
  by: "",
  version: "1.4.0",
  counts: { notes: 214 },
  files: ["app"],
  without: ["sessions"],
  missing: [],
  asks: [],
  ...more,
});

type Loose<T> = { -readonly [K in keyof T]: T[K] };

export function bench(options: Partial<BackupsOptions> = {}) {
  const end = new AbortController();
  const asked: string[] = [];
  const bodies: unknown[] = [];
  const planned = new Map<string, (() => Answer | Promise<Answer>)[]>();
  let hear: (() => void) | undefined;
  let readies = 0;
  const app = {
    /** It answers nothing. */
    isAway: false,
    /** It refuses everything with this code. */
    refuses: undefined as string | undefined,
    runs: [run("28"), run("27")],
    state: { counts: { notes: 230 }, conditions: [] as string[] } as Record<string, unknown>,
    change: undefined as Loose<Change> | undefined,
    past: [] as Past[],
    folders: { chosen: "", gone: false, folders: [] } as Loose<Folders>,
    attempts: {} as Record<string, object>,
    /** Whether the folder of the backups answers. */
    isGone: false,
    /** Whether others on the server may read and change the backups. */
    isOpen: false,
    clock: 0,
  };
  const refuse = (code: string, more: object = {}): Answer => ({
    status: 409,
    body: { code, message: `${code}, said the server`, ...more },
  });
  const take = (body: unknown): Answer => {
    const { wish, run: name, state } = body as { wish: string; run?: string; state?: string };
    // The app knows only the last one.
    if (app.change?.wish === wish) {
      return { status: 202, body: { asked: app.change.asked } };
    }
    if (app.change !== undefined && app.change.ended === undefined) {
      return refuse("backup_running");
    }
    app.clock += 1;
    const time = `2026-12-30T10:00:0${String(app.clock)}.123456789Z`;
    app.change = {
      asked: time,
      by: "ada",
      wish,
      ...(name !== undefined && { run: name }),
      ...(state !== undefined && { state }),
    };
    return { status: 202, body: { asked: time } };
  };
  const standing = ({ method, path, body }: Call): Answer => {
    switch (`${method} ${path}`) {
      case "GET /state":
        return { status: 200, body: { ...app.state, change: app.change } };
      case "GET /runs":
        return app.isGone
          ? refuse("backup_folder_gone")
          : {
              status: 200,
              body: {
                runs: app.runs.map((one) => ({
                  ...one,
                  files: one.files.map((file) => ({ file, name: `${file}.db`, bytes: 1 })),
                })),
                same_disk: false,
                others_can_read: app.isOpen,
                others_can_change: app.isOpen,
              },
            };
      case "GET /replaced":
        return { status: 200, body: { states: app.past, unread: false } };
      case "GET /folders":
        return { status: 200, body: app.folders };
      case "POST /restore":
      case "POST /back":
        return take(body);
      case "POST /make":
        app.attempts["a1"] = { began: "2026-12-30T10:00:00Z", attempt: "a1" };
        return { status: 202, body: { attempt: "a1" } };
      default: {
        const name = path.replace("/attempts/", "");
        if (method === "GET") {
          const attempt = app.attempts[name];
          return attempt === undefined ? refuse("backup_unknown") : { status: 200, body: attempt };
        }
        return { status: 204, body: undefined };
      }
    }
  };
  return {
    app,
    asked,
    bodies,
    end,
    refuse,
    readies: () => readies,
    moved: () => hear?.(),
    /** What was sent since the last look, without the readings. */
    sent: (): string[] => asked.splice(0).filter((line) => !line.startsWith("GET")),
    /** Answers the next call of this line so, once for each time it is said. */
    next: (line: string, answer: () => Answer | Promise<Answer>): void => {
      planned.set(line, [...(planned.get(line) ?? []), answer]);
    },
    /** The app has carried out what waits, and is back. */
    carriedOut: (refused?: string, file?: string): void => {
      app.change = {
        ...app.change!,
        ended: "2026-12-30T10:01:00Z",
        ...(refused !== undefined && { refused }),
        ...(file !== undefined && { file }),
      };
    },
    options: {
      may: { make: true, restore: true },
      signal: end.signal,
      ready: () => {
        readies += 1;
      },
      on: (moved) => {
        hear = moved;
      },
      send: async (call) => {
        const line = `${call.method} ${call.path}`;
        asked.push(line);
        if (call.body !== undefined) {
          bodies.push(call.body);
        }
        const own = planned.get(line)?.shift();
        if (own !== undefined) {
          return own();
        }
        if (app.isAway) {
          throw new TypeError("no answer");
        }
        await Promise.resolve();
        if (app.refuses !== undefined) {
          return refuse(app.refuses);
        }
        return structuredClone(standing(call));
      },
      ...options,
    } satisfies BackupsOptions,
    /** The next call of this line never arrives. */
    loses: (line: string): void => {
      planned.set(line, [
        ...(planned.get(line) ?? []),
        () => Promise.reject(new TypeError("no answer")),
      ]);
    },
    take,
  };
}
