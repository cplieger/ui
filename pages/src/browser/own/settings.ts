/**
 * settings.ts — the settings, one section for each address: how the app looks
 * in this browser, who may come in, and what the app is.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { settings as settingsOf, type OwnSection } from "@cplieger/ui/settings";
import { viewTransition } from "@cplieger/ui/view-transition";

import { TITLES, type OwnMaker, type OwnSite } from "../own.ts";

const WORDS = {
  theme: "Theme",
  system: (isDark: boolean) => `System (now ${isDark ? "dark" : "light"})`,
  light: "Light",
  dark: "Dark",
  version: (name: string, version: string) => `${name}, version ${version}`,
  licences: "The licences of what it is built with",
};
const LICENCES = "/licenses/THIRD_PARTY_NOTICES.txt";

/** A section's place in the address: `media_servers` stands at `media-servers`. */
const segmentOf = (section: string): string => section.replaceAll("_", "-");
const sectionOf = (segment: string): string => segment.replaceAll("-", "_");

export const settings: OwnMaker = (host, site) => {
  const { door, own, signal, titled } = site;
  const me = door?.person();
  const rest = own.account;
  const manages =
    me?.single_user === false &&
    (me.owner || me.user.rights.some(({ name, counts }) => name === "users" && counts));
  /** What reads an open section once more. */
  const reads = new Map<string, () => void>();
  const ofAccess = (
    name: "people" | "security",
    label: string,
    terms: readonly string[],
  ): readonly OwnSection[] =>
    manages && rest !== undefined
      ? [
          {
            name,
            label,
            terms,
            open: async (box, at) => {
              const { [name]: section } = await rest();
              if (at.signal.aborted) {
                return undefined;
              }
              const changed = section(box, site, at.signal);
              reads.set(name, changed);
              return { changed };
            },
          },
        ]
      : [];
  const sections: readonly OwnSection[] = [
    {
      name: "general",
      label: "General",
      terms: [WORDS.theme, "System", WORDS.light, WORDS.dark],
      open: (box) => {
        box.append(themeOf(site));
        return undefined;
      },
    },
    ...ofAccess("people", "People", ["Users", "Permissions", "Invites", "API keys"]),
    ...ofAccess("security", "Security", ["Single sign-on", "Security log"]),
    {
      name: "about",
      label: "About",
      terms: ["Version", "Licences"],
      open: (box) => {
        box.append(aboutOf(site));
        return undefined;
      },
    },
  ];
  const page = settingsOf(host, {
    sections,
    href: ({ section, item }) =>
      `/settings/${segmentOf(section)}${item === undefined ? "" : `?item=${encodeURIComponent(item)}`}`,
    signal,
  });
  return {
    go: ({ section }, { item }) => {
      const name = section === undefined ? undefined : sectionOf(section);
      page.show({
        ...(name !== undefined && { section: name }),
        ...(typeof item === "string" && { item }),
      });
      const label = sections.find((one) => one.name === name)?.label;
      titled(label === undefined ? TITLES.settings : `${label} · ${TITLES.settings}`);
    },
    again: () => {
      for (const read of reads.values()) {
        read();
      }
    },
  };
};

function themeOf({ look: { theme, follow }, signal }: OwnSite): HTMLElement {
  const id = "app-theme";
  const choices = (["system", "light", "dark"] as const).map((choice) => {
    const radio = el("input", { type: "radio", name: id, value: choice }) as HTMLInputElement;
    const words = el("span", {}, choice === "system" ? "" : WORDS[choice]);
    const icon = { system: "monitor", light: "sun", dark: "moon" }[choice];
    const label = el(
      "label",
      {},
      radio,
      el("span", { className: "cp-icon", "data-cp-icon": icon, "aria-hidden": "true" }),
      words,
    );
    radio.addEventListener("change", () => {
      viewTransition(
        () => {
          theme.set(choice);
        },
        { from: label },
      ).catch(reportError);
    });
    return { choice, radio, words, label };
  });
  follow(() => {
    for (const { choice, radio, words } of choices) {
      radio.checked = theme.get() === choice;
      if (choice === "system") {
        words.textContent = WORDS.system(theme.getSystem() === "dark");
      }
    }
  }, signal);
  return el(
    "div",
    { className: "cp-panel" },
    el(
      "div",
      { className: "cp-setting" },
      el("div", {}, el("span", { className: "cp-label", id }, WORDS.theme)),
      el(
        "div",
        { className: "cp-segmented", role: "radiogroup", "aria-labelledby": id },
        ...choices.map(({ label }) => label),
      ),
    ),
  );
}

function aboutOf({ name, version: path, signal }: OwnSite): HTMLElement {
  const says = el("p", {}, name);
  const read = async (from: string): Promise<void> => {
    const answer = await fetch(from, { signal });
    const said = (await answer.json()) as { readonly app?: unknown };
    if (answer.ok && typeof said.app === "string" && said.app !== "") {
      says.textContent = WORDS.version(name, said.app);
    }
  };
  if (path !== undefined) {
    // Without it the name stands there alone, which is no fault to tell anybody.
    read(path).catch(() => undefined);
  }
  return el(
    "div",
    { className: "cp-stack" },
    says,
    el("p", {}, el("a", { href: LICENCES, target: "_blank", rel: "noopener" }, WORDS.licences)),
  );
}
