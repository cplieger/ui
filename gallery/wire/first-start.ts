/**
 * first-start.ts — the gallery's first start of an app, over sections that a
 * made-up server keeps in its own memory.
 */

import type { SectionCalls, SectionView } from "@cplieger/ui/form";
import { firstStart, type FirstStartOptions } from "@cplieger/ui/setup";

const box = document.getElementById("first-start");
if (box !== null) {
  const saved = new Set<string>();
  const wait = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, 400);
    });
  const calls = (name: string, value: object): SectionCalls<object> => {
    let stored: SectionView<object> = { value, tag: "1", secrets: { key: "not_set" } };
    const answer = () => ({
      ok: true as const,
      status: 200,
      data: stored,
      headers: new Headers(),
    });
    return {
      get: () => Promise.resolve(answer()),
      save: async ({ body }) => {
        await wait();
        saved.add(name);
        stored = {
          value: body.value,
          tag: String(Number(stored.tag) + 1),
          secrets: { key: body.secrets?.["key"] === undefined ? "not_set" : "usable" },
        };
        return answer();
      },
    };
  };
  const server = (name: string, label: string, port: number) => ({
    name,
    label,
    calls: calls(name, { url: "" }),
    fields: [
      {
        name: "url",
        label: "Address",
        kind: "text" as const,
        needed: true,
        help: `Such as http://${name}:${String(port)}`,
      },
      { name: "key", label: "API key", kind: "secret" as const },
    ],
    test: async () => {
      await wait();
      return { answer: `${label} answers, version 4.0.12.` };
    },
  });
  const NEEDED = "Without Sonarr or Radarr there is nothing to track.";
  const options: FirstStartOptions = {
    app: "Release tracker",
    sections: [
      server("sonarr", "Sonarr", 8989),
      server("radarr", "Radarr", 7878),
      {
        name: "address",
        label: "Address of the app",
        calls: calls("address", { url: location.origin }),
        fields: [{ name: "url", label: "Address", kind: "text" }],
      },
    ],
    steps: ["sonarr", "radarr", "address"],
    why: { sonarr: NEEDED, radarr: NEEDED },
    read: async () => {
      await (saved.size === 0 ? undefined : wait());
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        data: {
          sections: ["sonarr", "radarr", "address"].map((name) => ({
            name,
            ...(saved.has(name) && { saved: true }),
          })),
          missing: [
            ...(saved.has("sonarr") || saved.has("radarr") ? [] : [["sonarr", "radarr"]]),
            ...(saved.has("address") ? [] : [["address", "sonarr", "radarr"]]),
          ],
        },
      };
    },
    end: {
      text: "The first check runs now. It takes about ten minutes.",
      run: () => {
        location.assign("index.html");
      },
    },
  };
  firstStart(box, options);
}
