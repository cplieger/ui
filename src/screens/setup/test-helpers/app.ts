/**
 * app.ts — an app at its first start: sections that are saved, and what it
 * still lacks.
 * @module
 */

import type { ClientResult } from "@cplieger/reactive/fetch";

import type { SectionCalls, SectionView } from "../../../forms/draw/section.js";
import type { FormSection, OwnSection } from "../../../layout/settings/page.js";
import type { Standing } from "../plan.js";
import type { FirstStartOptions } from "../steps.js";

const good = <T>(data: T): ClientResult<T, string> => ({
  ok: true,
  status: 200,
  data,
  headers: new Headers(),
});

const away = { ok: false, failure: "network", mayHaveRun: true } as unknown as ClientResult<
  never,
  string
>;
const refused = (message: string, more: object = {}): ClientResult<never, string> =>
  ({
    ok: false,
    failure: "refused",
    status: 422,
    mayHaveRun: false,
    envelope: { code: "invalid_body", message, remediation: "", ...more },
  }) as unknown as ClientResult<never, string>;

export function bench(options: Partial<FirstStartOptions> = {}) {
  const end = new AbortController();
  /** What was saved, in its order. */
  const saved: string[] = [];
  const app = {
    needs: [["sonarr", "radarr"]] as readonly (readonly string[])[],
    /** The sites of the list, which has calls of its own. */
    sites: [] as string[],
    /** The next readings of what is stored that nobody answers. */
    isAway: false,
    /** Those that are answered only once a test says so. */
    held: undefined as (() => void)[] | undefined,
    /** A held answer is that of the moment it was asked for. */
    isStale: false,
    /** How often it was read. */
    reads: 0,
    /** The saves that are done and not answered yet. */
    heldSaves: undefined as (() => void)[] | undefined,
    /** The list cannot be loaded. */
    isListAway: false,
    /** Why the server gives none. */
    readRefused: undefined as string | undefined,
    /** Sections that cannot be read. */
    unread: [] as string[],
    /** The next save is done, and its answer gets lost. */
    losesSave: false,
    /** The changes in the list that are not saved. */
    waits: undefined as ((changes: number) => void) | undefined,
    entered: 0,
    /** What the server refuses at an address. */
    refuses: undefined as string | undefined,
  };
  const has = (name: string): boolean =>
    name === "sites" ? app.sites.length > 0 : saved.includes(name);
  const calls = (name: string): SectionCalls<object> => {
    let stored: SectionView<object> = { value: { url: "" }, tag: "1", secrets: {} };
    return {
      get: () => Promise.resolve(app.unread.includes(name) ? away : good(stored)),
      save: async ({ body }) => {
        if (app.refuses !== undefined) {
          return refused("no", {
            fields: [{ path: "value.url", code: "unknown", message: app.refuses }],
          });
        }
        saved.push(name);
        stored = { value: body.value, tag: String(saved.length + 1), secrets: {} };
        if (app.losesSave) {
          app.losesSave = false;
          return away;
        }
        const { heldSaves } = app;
        if (heldSaves !== undefined) {
          await new Promise<void>((resolve) => {
            heldSaves.push(resolve);
          });
        }
        return good(stored);
      },
    };
  };
  const form = (name: string, label: string): FormSection => ({
    name,
    label,
    calls: calls(name),
    fields: [
      { name: "url", label: "Address", kind: "text" },
      { name: "on", label: "Switched on", kind: "yes" },
    ],
  });
  const sites: OwnSection = {
    name: "sites",
    label: "Sites",
    open: (box, { waits }) => {
      app.waits = waits;
      if (app.isListAway) {
        waits(1);
        throw new Error("no chunk");
      }
      const add = document.createElement("button");
      add.textContent = "Add GitHub";
      add.addEventListener("click", () => {
        app.sites.push("github");
        add.after("GitHub is there");
      });
      box.append(add);
      return undefined;
    },
  };
  const standing = (): Standing => ({
    sections: ["address", "sonarr", "radarr"].map((name) => ({
      name,
      ...(has(name) && { saved: { at: "now" } }),
      secret_missing: false,
    })),
    missing: app.needs.filter((group) => !group.some(has)),
  });
  return {
    app,
    saved,
    end,
    options: {
      app: "seadex-scout",
      sections: [
        form("address", "Address of the app"),
        form("sonarr", "Sonarr"),
        form("radarr", "Radarr"),
        sites,
      ],
      steps: ["address", "sonarr", "radarr"],
      why: { sonarr: "Without Sonarr or Radarr there is nothing to look through." },
      read: async () => {
        app.reads += 1;
        const then = standing();
        if (app.held !== undefined) {
          const { held } = app;
          await new Promise<void>((resolve) => {
            held.push(resolve);
          });
        }
        if (app.readRefused !== undefined) {
          return refused(app.readRefused);
        }
        return app.isAway ? away : good(app.isStale ? then : standing());
      },
      end: {
        text: "The first check runs. It takes about ten minutes.",
        run: () => {
          app.entered += 1;
        },
      },
      signal: end.signal,
      ...options,
    } satisfies FirstStartOptions,
  };
}
