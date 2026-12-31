/**
 * page.ts — the settings of an app: its sections beside the open one, and a
 * search over all of them. A section is a form from its calls and fields, or
 * whatever part of a page the app opens in it.
 * @module
 */

import { isImeKey } from "../../core/ime/ime.js";
import { draw, h, release, type Described, type Kid } from "../../core/draw/draw.js";
import { textOf } from "../../core/shown/shown.js";
import { uid } from "../../core/tree/tree.js";
import { announce } from "../../feedback/announce/announce.js";
import { matches, rankBy } from "../../forms/combobox/match.js";
import { fieldsOf, type Entry } from "../../forms/draw/fields.js";
import { section, type Section, type SectionOptions } from "../../forms/draw/section.js";
import { enhanceSearch } from "../../forms/search/search.js";

/** A place in the settings: a section, and what to go to in it. */
export interface Place {
  readonly section: string;
  /** A field's name, or one of the section's `terms`. */
  readonly item?: string;
}

interface Named {
  /** Its name in an address, such as `mail`. */
  readonly name: string;
  readonly label: string;
  /** The heading it stands under, with those beside it that have the same. */
  readonly group?: string;
  /** What the search finds it by, besides its label and its fields. */
  readonly terms?: readonly string[];
}

/** A form from the section's calls and fields, as `section` draws it. */
export interface FormSection
  extends
    Named,
    Omit<
      SectionOptions<object>,
      "name" | "signal" | "within" | "onChange" | "onRead" | "submit" | "onSaved"
    > {}

/** What an open section answers to, where it does. */
export interface Part {
  /** Goes to what the search or an address names. */
  readonly point?: (item: string) => unknown;
  /** It was saved elsewhere. */
  readonly changed?: () => void;
}

/** A section that is no form, such as a page of another library. */
export interface OwnSection extends Named {
  /** The fields in it, for the search: `item` of a place is the name of one. */
  readonly fields?: readonly Entry[];
  /** Called when somebody opens it for the first time, so an `import()` in it
   *  loads the page only then. It stays while the settings do. */
  readonly open: (
    box: HTMLElement,
    at: At,
  ) => Part | undefined | Promise<Part | undefined> | Promise<void>;
}
interface At {
  /** Ends with the settings, and when `open` fails. */
  readonly signal: AbortSignal;
  /** To be told how many changes wait in it, for its mark. A form's
   *  `onChange`. */
  readonly waits: (changes: number) => void;
  /** Whether an address keeps it on the page. A form's `within`. */
  readonly within: (to: URL) => boolean;
}

export interface SettingsOptions {
  /** In the order they stand. One that a person may not see is left out. */
  readonly sections: readonly (FormSection | OwnSection)[];
  /** The address of a place. With it every section is a link. */
  readonly href?: (to: Place) => string;
  /** Told where a person wants to go, in place of following the link. The app
   *  then calls `show`. With neither, the settings go there by themselves. */
  readonly go?: (to: Place) => void;
  readonly words?: Partial<SettingsPageWords>;
  readonly signal?: AbortSignal;
}

export interface SettingsPageWords {
  /** The name of the list of sections. */
  readonly nav: string;
  readonly search: string;
  readonly clear: string;
  readonly found: (count: number) => string;
  readonly none: (query: string) => string;
  /** After a section's name, for a screen reader. */
  readonly unsaved: string;
  readonly loading: string;
  readonly missing: string;
  readonly failed: (label: string) => string;
  readonly again: string;
}

export interface SettingsPage {
  /** Opens a section, or the first one, and goes to `item` in it. */
  show(to?: Partial<Place>): void;
  /** A section was saved elsewhere, or by an import. What is typed stays. */
  changed(name: string): void;
  /** How many changes wait in all sections. */
  waiting(): number;
}

const WORDS: SettingsPageWords = {
  nav: "Settings",
  search: "Search the settings",
  clear: "Clear search",
  found: (n) => (n === 1 ? "1 setting found" : `${String(n)} settings found`),
  none: (query) => `Nothing found for “${query}”.`,
  unsaved: ", unsaved changes",
  loading: "Loading…",
  missing: "This page of the settings is not there any more.",
  failed: (label) => `${label} could not be opened.`,
  again: "Try again",
};

type One = FormSection | OwnSection;
interface Opened {
  waiting: number;
  hasFailed: boolean;
  part?: Part;
  /** It was saved elsewhere before it could be told. */
  isStale?: boolean;
  /** A form's section was read, so a field that is not there is not shown. */
  isRead?: boolean;
}
interface Found {
  readonly to: Place;
  readonly label: string;
  /** The section it is in, for one that is a setting. */
  readonly under?: string;
  readonly more: readonly string[];
}

/** What the search knows of a field besides its label. */
const wordsIn = (entries: readonly Entry[]): readonly string[] =>
  fieldsOf(entries).flatMap((field) => [
    ...[field.help ?? "", textOf(field.note)].filter((one) => one !== ""),
    ...("choices" in field && !("read" in field.choices)
      ? field.choices.map(({ text }) => text)
      : []),
    ...(field.kind === "rows"
      ? fieldsOf(field.fields).flatMap((one) => [one.label, ...wordsIn([one])])
      : []),
  ]);

const everything = (sections: readonly One[]): readonly Found[] =>
  sections.flatMap((one) => [
    {
      to: { section: one.name },
      label: one.label,
      more: one.group === undefined ? [] : [one.group],
    },
    ...(one.terms ?? []).map((term) => ({
      to: { section: one.name, item: term },
      label: term,
      under: one.label,
      more: [],
    })),
    ...fieldsOf(one.fields ?? []).map((field) => ({
      to: { section: one.name, item: field.name },
      label: field.label,
      under: one.label,
      more: wordsIn([field]),
    })),
  ]);

/** What was found, the best first. */
function searched(all: readonly Found[], query: string): readonly Found[] {
  const rank = rankBy(query);
  return all
    .map((one) => ({
      one,
      // A word of its help or its choices counts after every label.
      at: Math.min(rank(one.label), ...one.more.map((words) => rank(words) + 3)),
    }))
    .filter(({ at }) => matches(at))
    .toSorted((a, b) => a.at - b.at)
    .map(({ one }) => one);
}

const isPlain = (event: Event): boolean => {
  const { button, metaKey, ctrlKey, shiftKey, altKey } = event as MouseEvent;
  return button === 0 && !metaKey && !ctrlKey && !shiftKey && !altKey;
};

export function settings(host: HTMLElement, options: SettingsOptions): SettingsPage {
  const { sections, href, go } = options;
  const words = { ...WORDS, ...options.words };
  const signal = options.signal ?? new AbortController().signal;
  const all = everything(sections);
  const id = uid("cp-settings");
  const opened = new Map<string, Opened>();
  let open: string | undefined;
  let isMissing = false;
  let query = "";
  let found: readonly Found[] = [];
  /** The list of sections is unfolded, where there is no room beside it. */
  let isUnfolded = false;
  /** What to go to in the open section, once it is there. */
  let due: string | undefined;

  /** An address inside the settings keeps what is typed on the page, whatever else
   *  is set in it. */
  const within = (to: URL): boolean =>
    href !== undefined &&
    all.some(({ to: place }) => {
      const its = new URL(href(place), location.href);
      return (
        its.origin === to.origin &&
        its.pathname === to.pathname &&
        [...its.searchParams].every(([key, value]) => to.searchParams.getAll(key).includes(value))
      );
    });
  const reach = (): void => {
    const now = opened.get(open ?? "");
    if (
      due !== undefined &&
      now?.part !== undefined &&
      (now.part.point?.(due) !== false || now.isRead === true)
    ) {
      due = undefined;
    }
  };
  const start = async (one: One, box: HTMLElement): Promise<void> => {
    const now = opened.get(one.name);
    if (now === undefined) {
      return;
    }
    const waits = (waiting: number): void => {
      now.waiting = waiting;
      render();
    };
    if (!("open" in one)) {
      const made: Section = section(box, {
        ...one,
        name: one.label,
        within,
        onChange: waits,
        onRead: () => {
          now.isRead = true;
          if (one.name === open) {
            reach();
          }
        },
        signal,
      });
      now.part = {
        point: (item) => made.point(item),
        changed: () => {
          made.reload().catch(reportError);
        },
      };
      return;
    }
    const life = new AbortController();
    try {
      now.part =
        (await one.open(box, { signal: AbortSignal.any([signal, life.signal]), waits, within })) ??
        {};
      if (signal.aborted) {
        return;
      }
      render();
      if (now.isStale === true) {
        now.part.changed?.();
      }
      if (one.name === open) {
        reach();
      }
    } catch (error) {
      life.abort();
      if (!signal.aborted) {
        now.hasFailed = true;
        now.waiting = 0;
        render();
        reportError(error);
      }
    }
  };

  const press =
    (to: Place) =>
    (event: Event): void => {
      if (href !== undefined && (go === undefined || !isPlain(event))) {
        return;
      }
      event.preventDefault();
      (go ?? show)(to);
    };
  const link = (key: string, to: Place, isOpen: boolean, ...kids: Kid[]): Described =>
    h(
      "li",
      { key },
      h(
        href === undefined ? "button" : "a",
        {
          class: "cp-list-row",
          ...(href === undefined ? { type: "button" } : { href: href(to) }),
          "aria-current": isOpen ? "page" : undefined,
          on: { click: press(to) },
        },
        kids,
      ),
    );
  const listed = (key: string, name: string, rows: readonly Kid[]): Described =>
    h(
      "ul",
      {
        key,
        class: "cp-list",
        role: "list",
        "aria-label": name,
        "data-surface": "plain",
        "data-divider": "none",
        "data-density": "control",
      },
      rows,
    );
  const oneSection = (one: One): Described =>
    link(
      one.name,
      { section: one.name },
      one.name === open,
      h("span", { class: "cp-cell-stack" }, h("span", null, one.label)),
      (opened.get(one.name)?.waiting ?? 0) > 0 &&
        h(
          "span",
          { "data-part": "end" },
          h("span", { class: "cp-dot", "data-tone": "accent" }),
          h("span", { class: "cp-visually-hidden" }, words.unsaved),
        ),
    );
  /** The sections, each run of them that has a heading under it. */
  const groups = (): readonly Kid[] => {
    const runs: { readonly group: string | undefined; readonly its: One[] }[] = [];
    for (const one of sections) {
      const last = runs.at(-1);
      if (last !== undefined && last.group === one.group) {
        last.its.push(one);
      } else {
        runs.push({ group: one.group, its: [one] });
      }
    }
    return runs.map(({ group, its }) => [
      group !== undefined &&
        h("p", { key: `of ${its[0]?.name ?? ""}`, class: "cp-list-heading" }, group),
      listed(`in ${its[0]?.name ?? ""}`, group ?? words.nav, its.map(oneSection)),
    ]);
  };
  const results = (): Kid =>
    found.length === 0
      ? h("p", { key: "none", class: "cp-help" }, words.none(query))
      : listed(
          "found",
          words.found(found.length),
          found.map(({ to, label, under }) =>
            link(
              `${to.section} ${to.item ?? ""}`,
              to,
              false,
              h(
                "span",
                { class: "cp-cell-stack" },
                h("span", null, label),
                under !== undefined && h("small", null, under),
              ),
            ),
          ),
        );
  const search = (): Described =>
    h(
      "div",
      {
        key: "search",
        class: "cp-search",
        use: (el, ends) => {
          enhanceSearch(el as HTMLElement, { signal: ends });
        },
      },
      h("input", {
        class: "cp-input",
        type: "search",
        "aria-label": words.search,
        placeholder: words.search,
        value: query,
        on: {
          input: (event) => {
            query = (event.target as HTMLInputElement).value.trim();
            found = searched(all, query);
            render();
            if (query !== "") {
              announce(found.length === 0 ? words.none(query) : words.found(found.length));
            }
          },
          keydown: (event) => {
            const { key } = event as KeyboardEvent;
            if (isImeKey(event as KeyboardEvent)) {
              return;
            }
            if (key === "Enter" && query !== "") {
              event.preventDefault();
              host.querySelector<HTMLElement>(".cp-settings-nav .cp-list-row")?.click();
            } else if (key === "Escape" && query !== "") {
              event.preventDefault();
              query = "";
              render();
            }
          },
        },
      }),
      h("button", {
        class: "cp-button",
        type: "button",
        "data-variant": "quiet",
        "aria-label": words.clear,
      }),
    );
  const body = (one: One): Kid => {
    const now = opened.get(one.name);
    return now?.hasFailed === true
      ? h(
          "div",
          { key: "failed", class: "cp-notice", "data-tone": "danger", role: "alert" },
          h("span", { class: "cp-icon", "data-cp-icon": "triangle-alert", "aria-hidden": "true" }),
          h("div", { "data-part": "body" }, h("p", null, words.failed(one.label))),
          h(
            "button",
            {
              class: "cp-button",
              type: "button",
              "data-size": "sm",
              on: {
                click: () => {
                  now.hasFailed = false;
                  render();
                },
              },
            },
            words.again,
          ),
        )
      : [
          "open" in one &&
            now?.part === undefined &&
            h("p", { key: "loading", class: "cp-help" }, words.loading),
          h("div", {
            key: "body",
            use: (box) => {
              void start(one, box as HTMLElement);
            },
          }),
        ];
  };
  const render = (): void => {
    if (signal.aborted) {
      return;
    }
    const now = sections.find(({ name }) => name === open);
    // One section leaves nothing to choose or to search.
    const isAlone = sections.length === 1;
    draw(
      host,
      h(
        "div",
        { class: "cp-settings-page" },
        h(
          "div",
          { class: isAlone ? undefined : "cp-settings" },
          !isAlone &&
            h(
              "nav",
              {
                class: "cp-settings-nav",
                "aria-label": words.nav,
                "data-unfolded": isUnfolded || query !== "",
              },
              search(),
              now !== undefined &&
                query === "" &&
                h(
                  "button",
                  {
                    key: "unfold",
                    class: "cp-button",
                    type: "button",
                    "aria-expanded": isUnfolded ? "true" : "false",
                    on: {
                      click: () => {
                        isUnfolded = !isUnfolded;
                        render();
                      },
                    },
                  },
                  now.label,
                  h("span", {
                    class: "cp-icon",
                    "data-cp-icon": "chevron-down",
                    "aria-hidden": "true",
                  }),
                ),
              query === "" ? groups() : results(),
            ),
          h(
            "div",
            null,
            isMissing &&
              h(
                "div",
                { key: "missing", class: "cp-notice", "data-tone": "warning", role: "status" },
                h("span", {
                  class: "cp-icon",
                  "data-cp-icon": "triangle-alert",
                  "aria-hidden": "true",
                }),
                h("div", { "data-part": "body" }, h("p", null, words.missing)),
              ),
            sections
              .filter(({ name }) => opened.has(name))
              .map((one) =>
                h(
                  "section",
                  {
                    key: one.name,
                    class: "cp-stack",
                    "aria-labelledby": `${id}-${one.name}`,
                    hidden: one.name !== open,
                  },
                  h("h2", { id: `${id}-${one.name}`, tabindex: "-1" }, one.label),
                  body(one),
                ),
              ),
          ),
        ),
      ),
    );
  };

  const show = ({ section: name, item }: Partial<Place> = {}): void => {
    const next = sections.find((one) => one.name === name) ?? sections[0];
    if (next === undefined || signal.aborted) {
      return;
    }
    // The page that comes up with a section open leaves the focus where it is.
    const isByPerson = open !== undefined && (open !== next.name || query !== "" || isUnfolded);
    isMissing = name !== undefined && next.name !== name;
    open = next.name;
    isUnfolded = false;
    query = "";
    const now: Opened = opened.get(open) ?? { waiting: 0, hasFailed: false };
    opened.set(open, now);
    render();
    if (isByPerson) {
      host.querySelector<HTMLElement>(`#${CSS.escape(`${id}-${open}`)}`)?.focus();
    }
    due = isMissing ? undefined : item;
    reach();
  };
  signal.addEventListener(
    "abort",
    () => {
      release(host);
    },
    { once: true },
  );
  return {
    show,
    changed: (name) => {
      const now = opened.get(name);
      if (now?.part !== undefined) {
        now.part.changed?.();
      } else if (now !== undefined) {
        now.isStale = true;
      }
    },
    waiting: () => [...opened.values()].reduce((sum, { waiting }) => sum + waiting, 0),
  };
}
