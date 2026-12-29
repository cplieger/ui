/**
 * settings-page.ts — the gallery's settings drawn from their sections: three
 * forms over a made-up server, a list of tools and an account part.
 */

import type { SectionCalls, SectionView } from "@cplieger/ui/form";
import { list } from "@cplieger/ui/list";
import { settings, type Place } from "@cplieger/ui/settings";

/** One section's calls over what this page remembers. */
function calls(value: object, secrets: SectionView<object>["secrets"] = {}): SectionCalls<object> {
  let stored: SectionView<object> = { value, tag: "1", secrets };
  const answer = async () => {
    await new Promise((done) => {
      setTimeout(done, 500);
    });
    return { ok: true as const, status: 200, data: stored, headers: new Headers() };
  };
  return {
    get: answer,
    save: ({ body }) => {
      stored = {
        value: body.value,
        tag: String(Number(stored.tag) + 1),
        secrets: Object.fromEntries(
          Object.entries(stored.secrets).map(([name, was]) => [
            name,
            body.secrets?.[name] === undefined ? was : "usable",
          ]),
        ),
      };
      return answer();
    },
  };
}

const tools = [
  { name: "gopls", version: "0.21.0", latest: "0.22.1", on: true },
  { name: "biome", version: "2.3.4", latest: undefined, on: true },
  { name: "terraform-ls", version: "0.38.2", latest: undefined, on: false },
];

const host = document.getElementById("settings-page");
if (host !== null) {
  const page = settings(host, {
    href: ({ section, item }) =>
      `settings-page.html#${section}${item === undefined ? "" : `/${encodeURIComponent(item)}`}`,
    sections: [
      {
        name: "mail",
        label: "Mail",
        group: "The app",
        calls: calls({ host: "mail.example.org", port: 587, user: "ada" }, { password: "usable" }),
        fields: [
          { name: "host", label: "Server", kind: "text", needed: true },
          { name: "port", label: "Port", kind: "number", min: 1, max: 65_535 },
          { name: "user", label: "Name", kind: "text" },
          { name: "password", label: "Password", kind: "secret" },
        ],
      },
      {
        name: "updates",
        label: "New versions",
        group: "The app",
        calls: calls({ when: "night", wait: 3, tell: true }),
        fields: [
          {
            name: "when",
            label: "Look for new versions",
            kind: "choice",
            choices: [
              { value: "night", text: "Every night" },
              { value: "week", text: "Once a week" },
              { value: "never", text: "Only when I press the button" },
            ],
          },
          {
            name: "wait",
            label: "A new version waits",
            kind: "number",
            unit: "days",
            min: 0,
            max: 30,
            help: "Then it is installed by itself.",
          },
          { name: "tell", label: "Tell me when one could not be installed", kind: "yes" },
        ],
      },
      {
        name: "tools",
        label: "Tools",
        group: "The app",
        terms: tools.map(({ name }) => name),
        open: (box) => {
          list<(typeof tools)[number]>(box, {
            name: "Tools",
            key: ({ name }) => name,
            columns: [
              { head: "Tool", kind: "title", value: ({ name }) => name },
              {
                head: "Version",
                value: ({ version, latest }) => [version, latest !== undefined && ` → ${latest}`],
              },
            ],
            empty: "No tools yet.",
          }).show({ items: tools });
          return undefined;
        },
      },
      {
        name: "language",
        label: "Language and time",
        group: "You",
        calls: calls({ language: "en", start: "08:00" }),
        fields: [
          {
            name: "language",
            label: "Language",
            kind: "choice",
            choices: [
              { value: "en", text: "English" },
              { value: "fr", text: "Français" },
              { value: "ja", text: "日本語" },
            ],
          },
          { name: "start", label: "The day begins at", kind: "time" },
        ],
      },
    ],
  });
  const read = (): void => {
    const [section, item] = location.hash.slice(1).split("/");
    const to: Partial<Place> = {
      ...(section !== undefined && section !== "" && { section }),
      ...(item !== undefined && { item: decodeURIComponent(item) }),
    };
    page.show(to);
  };
  addEventListener("hashchange", read);
  read();
}
