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
    entered: 0,
    /** What the server refuses at an address. */
    refuses: undefined as string | undefined,
  };
  const has = (name: string): boolean =>
    name === "sites" ? app.sites.length > 0 : saved.includes(name);
  const calls = (name: string): SectionCalls<object> => {
    let stored: SectionView<object> = { value: { url: "" }, tag: "1", secrets: {} };
    return {
      get: () => Promise.resolve(good(stored)),
      save: ({ body }) => {
        if (app.refuses !== undefined) {
          return Promise.resolve({
            ok: false,
            failure: "refused",
            status: 422,
            mayHaveRun: false,
            envelope: {
              code: "invalid_body",
              message: "no",
              fields: [{ path: "value.url", code: "unknown", message: app.refuses }],
            },
          } as unknown as ClientResult<SectionView<object>, string>);
        }
        saved.push(name);
        stored = { value: body.value, tag: String(saved.length + 1), secrets: {} };
        return Promise.resolve(good(stored));
      },
    };
  };
  const form = (name: string, label: string): FormSection => ({
    name,
    label,
    calls: calls(name),
    fields: [{ name: "url", label: "Address", kind: "text" }],
  });
  const sites: OwnSection = {
    name: "sites",
    label: "Sites",
    open: (box) => {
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
      read: () =>
        Promise.resolve(
          app.isAway
            ? ({ ok: false, failure: "network", mayHaveRun: true } as unknown as ClientResult<
                Standing,
                string
              >)
            : good(standing()),
        ),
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
