/**
 * settings.ts — the settings, one section for each address: how the app looks
 * in this browser, what the app itself has to set, who may come in, and what the
 * app is.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import {
  settings as settingsOf,
  type FormSection,
  type OwnSection,
  type Part,
} from "@cplieger/ui/settings";
import { viewTransition } from "@cplieger/ui/view-transition";

import { FIRST_SECTION, segmentOf } from "../address.ts";
import { lostIn, type OwnMaker, type OwnScreen, type OwnSite } from "../own.ts";
import type { Section } from "./account.ts";
import { fieldIn, formIn, labelsIn, readable, sectionsOf, seesData, signInOf } from "./sections.ts";

const WORDS = {
  theme: "Theme",
  system: (isDark: boolean) => `System (now ${isDark ? "dark" : "light"})`,
  light: "Light",
  dark: "Dark",
  version: (name: string, version: string) => `${name}, version ${version}`,
  licences: "The licences of what it is built with",
  missing: "There is no such page in the settings, or you may not see it.",
};
const LICENCES = "/licenses/THIRD_PARTY_NOTICES.txt";

/** What the app does by its settings alone. */
const BY_ITSELF = "by_itself";

const sectionOf = (segment: string): string => segment.replaceAll("-", "_");

export async function settingsFor(site: OwnSite): Promise<OwnMaker> {
  const names = await readable(site.sections, site.signal);
  return (host, now) => settingsIn(host, now, names);
}

function settingsIn(
  host: HTMLElement,
  site: OwnSite,
  names: ReadonlySet<string> | undefined,
): OwnScreen {
  const { door, own, signal } = site;
  const me = door?.person();
  const rest = own.account;
  const manages =
    me?.single_user === false &&
    (me.owner || me.user.rights.some(({ name, counts }) => name === "users" && counts));
  /** The lists of access that somebody has opened. */
  const opened = new Map<string, Section>();
  const ofAccess = (name: "people" | "security"): OwnSection["open"] | undefined =>
    manages && rest !== undefined && door !== undefined
      ? (box, at) =>
          later(rest, (all) => {
            const section = all[name](box, site, door, at.signal);
            opened.set(name, section);
            return { changed: section.again };
          })(box, at)
      : undefined;
  const ofApp = sectionsOf(site.sections, door, names);
  const { data, confirms } = site.sections.plan;
  /** A section whose file is loaded when somebody opens it. */
  const later =
    <Rest>(
      load: (() => Promise<Rest>) | undefined,
      open: (rest: Rest, ...where: Parameters<OwnSection["open"]>) => Part,
    ): OwnSection["open"] =>
    async (box, at) => {
      const rest = await load?.().catch((error: unknown) => {
        reportError(error);
        return undefined;
      });
      if (at.signal.aborted) {
        return undefined;
      }
      if (rest === undefined) {
        lostIn(box);
        return undefined;
      }
      return open(rest, box, at);
    };
  const people = ofAccess("people");
  /** How people sign in, and below it who did. */
  const security = (): readonly OwnSection[] => {
    const forms = signInOf(site.sections, door);
    const lists = ofAccess("security");
    const settings =
      forms.length > 0
        ? later(own.signin, ({ signInIn }, box, at) =>
            signInIn({ site: site.sections, door }, box, at),
          )
        : undefined;
    const opens = [settings, lists].filter((one) => one !== undefined);
    return opens.length === 0
      ? []
      : [
          {
            name: "security",
            label: "Security",
            terms: [
              ...forms.map(({ label }) => label),
              ...(lists === undefined ? [] : ["Single sign-on", "Security log"]),
            ],
            fields: forms.flatMap(({ fields }) => fields),
            open: async (box, at) => {
              box.className = "cp-stack";
              const parts = await Promise.all(
                opens.map(async (open) => {
                  const part = el("div");
                  box.append(part);
                  return await open(part, at);
                }),
              );
              return {
                point: (item) => {
                  for (const part of parts) {
                    part?.point?.(item);
                  }
                },
                changed: () => {
                  for (const part of parts) {
                    part?.changed?.();
                  }
                },
              };
            },
          },
        ];
  };
  const settled = (): void => {
    again();
    site.signAgain();
  };
  const dataOf = (): readonly OwnSection[] =>
    data !== undefined &&
    own.data !== undefined &&
    Object.values(seesData(data, site.sections, door)).includes(true)
      ? [
          {
            name: "data",
            label: "Data",
            terms: ["Backups", "Bring in settings", "Changes to the settings"],
            open: later(own.data, ({ dataIn }, box, at) =>
              dataIn({ site: site.sections, plan: data, door, settled }, box, at),
            ),
          },
        ]
      : [];
  const byItself: readonly OwnSection[] =
    confirms === true
      ? [
          {
            name: BY_ITSELF,
            label: "What it does by itself",
            terms: ["Deletes", "Trusts", "Shares", "Starts"],
            open: later(own.confirm, ({ confirmIn }, box, at) =>
              confirmIn({ site: site.sections, door, settled }, box, at),
            ),
          },
        ]
      : [];
  /** Stands under the look, since every app has a section of this name. */
  const general = ofApp.find(({ name }) => name === FIRST_SECTION);
  const sections: readonly (OwnSection | FormSection)[] = [
    {
      name: FIRST_SECTION,
      label: "General",
      terms: [
        WORDS.theme,
        "System",
        WORDS.light,
        WORDS.dark,
        ...(general === undefined ? [] : labelsIn(general)),
      ],
      open: (box, at) => {
        const look = themeOf(site);
        box.className = "cp-stack";
        box.append(look);
        /** The field to go to once it is there. */
        let due: string | undefined;
        const form =
          general &&
          formIn(general, box, at, () => {
            // Whoever is at the theme meanwhile stays there.
            const isElsewhere = look.contains(document.activeElement);
            if (due !== undefined && (isElsewhere || form?.point(due) === true)) {
              due = undefined;
            }
          });
        return {
          point: (item) => {
            due = general && fieldIn(general, item);
            if (due === undefined) {
              look.querySelector<HTMLElement>("input:checked")?.focus();
            } else if (form?.point(due) === true) {
              due = undefined;
            }
          },
          ...(form && {
            changed: () => {
              form.reload().catch(reportError);
            },
          }),
        };
      },
    },
    ...ofApp.filter((one) => one !== general),
    ...(people === undefined
      ? []
      : [
          {
            name: "people",
            label: "People",
            terms: ["Users", "Permissions", "Invites", "API keys"],
            open: people,
          },
        ]),
    ...security(),
    ...dataOf(),
    ...byItself,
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
    words: { missing: WORDS.missing },
    signal,
  });
  /** The section that was open last. */
  let last: string | undefined;
  function again(): void {
    for (const { name } of sections) {
      page.changed(name);
    }
  }
  return {
    go: ({ section }, terms) => {
      const { item } = terms;
      const name = section === undefined ? undefined : sectionOf(section);
      if ((name === "data" || name === BY_ITSELF) && last !== name) {
        // What was changed in another section stands in there.
        page.changed(name);
      }
      last = name;
      page.show({
        ...(name !== undefined && { section: name }),
        ...(typeof item === "string" && { item }),
      });
      // The section's own link has none of the filters that were set in it.
      const set = Object.entries(terms).filter(([, value]) => typeof value === "string");
      opened.get(name ?? "")?.show(String(new URLSearchParams(set as [string, string][])));
      return sections.find((one) => one.name === name)?.label;
    },
    again,
    isTyped: () => page.waiting() > 0,
  };
}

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
