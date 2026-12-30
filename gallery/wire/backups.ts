/**
 * backups.ts — the gallery's one page of backups, on a made-up server that
 * keeps them in its own memory and is away while one comes back.
 */

import { mountBackups, type Answer } from "@cplieger/ui/backups";

const box = document.getElementById("backups-page");
if (box !== null) {
  const run = (day: number, notes: number, more: object = {}) => ({
    run: `r${String(day)}`,
    made: `2026-12-${String(day)}T02:00:00Z`,
    unchanged_since: `2026-12-${String(day)}T02:00:00Z`,
    why: "nightly",
    by: "",
    version: "1.4.0",
    counts: { tasks: notes * 5, notes },
    files: [{ file: "app" }, { file: "accounts" }],
    without: ["sessions", "connections.token"],
    missing: [],
    asks: [],
    ...more,
  });
  let runs = [
    run(29, 230, { why: "by_hand", by: "Ada" }),
    run(28, 221),
    run(27, 214),
    run(25, 180, { asks: ["other_store"], version: "1.3.2" }),
    run(20, 150, { refused: "backup_older", version: "1.1.0" }),
  ];
  let counts = { tasks: 1150, notes: 230 };
  let folder = "";
  let change: Record<string, unknown> | undefined;
  let attempt: { attempt: string; began: string; ended?: string; run?: string } | undefined;
  let past: object[] = [];
  let away = 0;
  const now = (): string => new Date().toISOString();
  const ok = (body?: unknown, status = 200): Answer => ({ status, body });
  const no = (code: string): Answer => ({ status: 409, body: { code, message: code } });

  const bring = (body: Record<string, unknown>): Answer => {
    const asked = now();
    change = { asked, by: "Ada", ...body };
    away = Date.now() + 5000;
    setTimeout(() => {
      past = [
        {
          state: "s1",
          at: now(),
          until: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          by: "restore",
          files: ["app"],
        },
      ];
      counts = runs.find((one) => one.run === body["run"])?.counts ?? counts;
      change = { ...change, ended: now() };
    }, 4900);
    return ok({ asked }, 202);
  };
  const answer = (method: string, path: string, body: Record<string, unknown>): Answer => {
    switch (`${method} ${path}`) {
      case "GET /state":
        return ok({
          last_good: runs[0]?.made,
          conditions: [],
          counts,
          restart_note: "It ends the check that runs.",
          ...(attempt !== undefined && attempt.ended === undefined && { running: attempt.began }),
          ...(change && { change }),
        });
      case "GET /runs":
        return ok({ runs, same_disk: folder === "" });
      case "GET /replaced":
        return ok({ states: past, unread: false });
      case "GET /folders":
        return ok({
          chosen: folder,
          gone: false,
          folders: [
            { folder: "nas", same_disk: false },
            { folder: "usb-disk", same_disk: false },
          ],
        });
      case "GET /attempts/a1":
        return attempt === undefined ? no("backup_unknown") : ok(attempt);
      case "POST /make": {
        attempt = { attempt: "a1", began: now() };
        setTimeout(() => {
          const made = now();
          runs = [
            run(30, counts.notes, { made, unchanged_since: made, why: "by_hand", by: "Ada" }),
            ...runs,
          ];
          attempt = { attempt: "a1", began: made, ended: made, run: "r30" };
        }, 3000);
        return ok({ attempt: "a1" }, 202);
      }
      case "POST /restore":
      case "POST /back":
        return bring(body);
      case "POST /withdraw":
        change = { ...change, ended: now(), refused: "withdrawn" };
        return ok(undefined, 204);
      case "POST /move":
        folder = String(body["folder"]);
        return ok(undefined, 204);
      default:
        runs = runs.filter((one) => path !== `/runs/${one.run}`);
        return ok(undefined, 204);
    }
  };
  mountBackups(box, {
    may: { make: true, restore: true },
    words: { sessions: "sign-ins", "connections.token": "passwords of connections" },
    settings: "settings-page.html",
    accounts: "accounts",
    again: () => Promise.resolve([{ label: "Sonarr", href: "settings-page.html" }]),
    ready: () => undefined,
    send: async ({ method, path, body }) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      if (Date.now() < away) {
        throw new TypeError("the app is away");
      }
      return answer(method, path, (body ?? {}) as Record<string, unknown>);
    },
  });
}
