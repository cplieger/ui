/**
 * confirm.ts — "What it does by itself" in the settings: by which settings the app
 * deletes, trusts, shares or starts something, and the word of a person that they
 * are right. Until then the app leaves it alone.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { valueText, type Field, type Value, type Values } from "@cplieger/ui/form";
import type { OwnSection, Part } from "@cplieger/ui/settings";

import type { SectionPlan } from "../../plan.ts";
import { segmentOf } from "../address.ts";
import { mayWith, type Door } from "../door.ts";
import { sentenceOf } from "../facts.ts";
import { waitIn } from "../gate.ts";
import { at } from "../values.ts";
import { allIn, formOf, type SectionsSite } from "./sections.ts";

const WORDS = {
  about: "The app does this without asking, and nobody can take it back.",
  /** What waits, such as "deletes nothing by age or number". */
  waiting: (what: string) => `Somebody has to look at this first. Until then the app ${what}.`,
  deletes: "A day after your yes this deletes {count}.",
  deletesSince: "A day after your yes this deletes {count}, the oldest from {oldest_at}.",
  deletesNone: "Nothing is old enough yet.",
  invalid: "This version does not take the stored value. Save another one, or it goes on waiting.",
  /** Of a section without a form here, whose fields have only their names. */
  hidden: "Its value is not shown here.",
  whole: "All of it",
  none: "Empty",
  right: "These are right",
  owner: "Ask the owner of the app to look at it.",
  thanks: "From now on the app goes by these settings.",
  spared: (time: string) => `Nothing is deleted before tomorrow, ${time}.`,
  faster: "Somebody has changed one of these meanwhile. Look at them again.",
  failed: "This cannot be read right now.",
  again: "Try again",
  change: "Change",
  unset: "Not known",
};
/** The effects of storewire's `settingsapi`, with what the app leaves alone. */
const EFFECTS: Readonly<Record<string, { readonly title: string; readonly waits: string }>> = {
  deletes: { title: "It deletes by", waits: "deletes nothing by age or number" },
  trusts: { title: "It trusts", waits: "trusts nothing new" },
  shares: { title: "It shares", waits: "shares nothing" },
  starts: { title: "It starts", waits: "starts nothing that changes something elsewhere" },
};

/** How long the app deletes nothing after a yes, in ms: storewire's `SpareTime`. */
const SPARE_MS = 86_400_000;

interface ConfirmSite {
  readonly site: SectionsSite;
  readonly door: Door | undefined;
  /** Told once somebody has said that they are right. */
  readonly settled: () => void;
}
interface Listed {
  readonly name: string;
  readonly title?: string;
  /** A value that is stored is no longer valid, and the start value stands for it. */
  readonly invalid?: boolean;
  readonly effects?: readonly { readonly effect: string; readonly fields: readonly string[] }[];
  /** How much a yes deletes, by the field that says so. */
  readonly deletes?: readonly {
    readonly field: string;
    readonly count: number;
    readonly oldest_at?: string;
  }[];
}
/** One setting by which the app does something. */
interface Line {
  readonly effect: string;
  readonly section: string;
  readonly label: string;
  /** What it is, an entry each for a list. */
  readonly values: readonly string[];
  /** What is stored, since two values can read the same. */
  readonly stored?: unknown;
  readonly notes: readonly string[];
  readonly href: string | undefined;
}

export function confirmIn(
  { site, door, settled }: ConfirmSite,
  box: HTMLElement,
  { signal }: Parameters<OwnSection["open"]>[1],
): Part {
  const said = el("p", { role: "status", tabIndex: -1 });
  const host = el("div", { className: "cp-stack" });
  box.className = "cp-stack";
  box.append(said, host);
  const { plan } = site;
  /** A yes counts as a save of every section, so it asks for the right of each. */
  const saved = [...(plan.sections ?? []), ...underSecurity(site)];
  let may = ["confirm", ...saved.map(({ name }) => `${name}.save`)].every((call) =>
    mayWith(door, plan.calls[`settings.${call}`]?.access?.right),
  );
  let turn = 0;
  /** What stands there: what a yes is about, and the whole. */
  let asked: string | undefined;
  let drawn: string | undefined;
  /** The tag it was read under. */
  let tag: string | undefined;
  /** What the app leaves alone until somebody says yes. */
  let waits: readonly string[] = [];

  const button = (label: string, run: () => Promise<void>, look = "primary"): HTMLElement => {
    const one = el(
      "button",
      { type: "button", className: "cp-button", "data-variant": look },
      label,
    );
    one.addEventListener("click", () => {
      if (one.getAttribute("aria-busy") === "true") {
        return;
      }
      one.setAttribute("aria-busy", "true");
      run()
        .catch(reportError)
        .finally(() => {
          one.removeAttribute("aria-busy");
        });
    });
    return one;
  };
  const confirm = async (): Promise<void> => {
    const account = site.account();
    // Of the press: the server counts from a moment after it.
    const until = new Date(Date.now() + SPARE_MS);
    const answer = await site.send(
      "settings.confirm",
      { ifMatch: tag },
      { signal, ...(account !== undefined && { account }) },
    );
    if (answer === undefined || signal.aborted) {
      return;
    }
    const { code } = answer as { readonly code?: string };
    may &&= code !== "right_missing";
    const spared = waits.includes("deletes")
      ? ` ${WORDS.spared(until.toLocaleTimeString(undefined, { timeStyle: "short" }))}`
      : "";
    await read();
    said.textContent = answer.ok
      ? WORDS.thanks + spared
      : code === "stale_version"
        ? WORDS.faster
        : (site.words[`errors.${code ?? ""}`] ?? WORDS.failed);
    said.focus();
    if (answer.ok) {
      settled();
    }
  };
  /** One for as long as the section stands, so a press outlives what is drawn anew. */
  const yes = button(WORDS.right, confirm);
  const draw = (state: unknown, lines: readonly Line[]): void => {
    waits = at(state, "/confirmed") === false ? textsOf(at(state, "/waits")) : [];
    const now = at(state, "/tag");
    tag = typeof now === "string" ? now : undefined;
    const isMine = may && tag !== undefined;
    const next = JSON.stringify([waits, isMine, lines]);
    if (next === drawn) {
      return;
    }
    drawn = next;
    const nowAsked = JSON.stringify(lines.map(({ notes: _, ...line }) => line));
    const isOther = asked !== undefined && asked !== nowAsked;
    asked = nowAsked;
    // Whoever has read the old values does not say yes to the new ones.
    said.textContent = isOther ? WORDS.faster : "";
    const hadFocus = host.contains(document.activeElement);
    host.replaceChildren(
      ...(waits.length === 0
        ? [el("p", {}, WORDS.about)]
        : [
            el(
              "div",
              { className: "cp-notice", "data-tone": "warning" },
              el("span", {
                className: "cp-icon",
                "data-cp-icon": "triangle-alert",
                "aria-hidden": "true",
              }),
              el(
                "div",
                { "data-part": "body" },
                el("p", {}, WORDS.waiting(listOf(waits.map((one) => EFFECTS[one]?.waits ?? one)))),
                ...(isMine ? [] : [el("p", {}, WORDS.owner)]),
              ),
            ),
          ]),
      ...Object.entries(EFFECTS).flatMap(([effect, { title }]) => {
        const mine = lines.filter((line) => line.effect === effect);
        return mine.length === 0
          ? []
          : [el("section", { className: "cp-stack" }, el("h3", {}, title), panelOf(mine))];
      }),
      ...(waits.length > 0 && isMine ? [el("div", {}, yes)] : []),
    );
    if (hadFocus && !host.contains(document.activeElement)) {
      (isOther || !yes.isConnected ? said : yes).focus();
    }
  };
  const read = async (): Promise<void> => {
    turn += 1;
    const mine = turn;
    const over = host.childElementCount === 0 ? waitIn(host) : undefined;
    // The tag comes first, so that a value that changes after it is found out.
    const answer = await site.send("settings.sections", {}, { signal });
    const lines = answer?.ok === true ? await linesOf(site, door, answer.data, signal) : undefined;
    over?.();
    if (mine !== turn || signal.aborted) {
      return;
    }
    if (answer?.ok === true && lines !== undefined) {
      draw(answer.data, lines);
    } else {
      drawn = undefined;
      host.replaceChildren(
        el("p", { role: "alert" }, WORDS.failed),
        el("div", {}, button(WORDS.again, read, "neutral")),
      );
    }
  };
  read().catch(reportError);
  return {
    changed: () => {
      read().catch(reportError);
    },
  };
}

/** The app's own sections that stand under "Security". */
const underSecurity = ({ plan: { signin = [] } }: SectionsSite): readonly SectionPlan[] =>
  signin.filter(({ of }) => of === undefined);

const textsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];
/** "a, b and c". */
const listOf = (parts: readonly string[]): string =>
  new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(parts);

/** The settings by which the app does something, with what they are now: a line
 *  at least for each effect, since one yes is for all of them. `undefined` where
 *  one of them cannot be read. */
async function linesOf(
  site: SectionsSite,
  door: Door | undefined,
  state: unknown,
  signal: AbortSignal,
): Promise<readonly Line[] | undefined> {
  const { sections = [], data } = site.plan;
  const kept = data?.backups?.kept;
  const secured = underSecurity(site);
  const every = [...sections, ...secured, ...(kept === undefined ? [] : [kept])];
  const listed = (at(state, "/sections") ?? []) as readonly Listed[];
  const all = await Promise.all(
    listed.map(async ({ name, title = name, invalid = false, effects = [], deletes }) => {
      const plan = every.find((one) => one.name === name);
      if (effects.length === 0) {
        return [];
      }
      let stored: unknown;
      if (plan !== undefined) {
        const answer = await site.send(`settings.${name}.get`, {}, { signal });
        if (answer?.ok !== true) {
          return undefined;
        }
        stored = at(answer.data, "/value");
      }
      const form = plan && formOf(plan, site, door);
      const isSecured = plan !== undefined && secured.includes(plan);
      const page = `/settings/${plan === kept ? "data" : isSecured ? "security" : segmentOf(name)}`;
      const notesOf = (effect: string, field?: string): readonly string[] => [
        ...(invalid ? [WORDS.invalid] : []),
        ...(effect === "deletes" ? (deletes ?? []) : [])
          .filter((one) => field === undefined || isOf(field, one.field))
          .map((one) =>
            one.count === 0
              ? WORDS.deletesNone
              : sentenceOf(one.oldest_at === undefined ? WORDS.deletes : WORDS.deletesSince, one),
          ),
      ];
      return effects.flatMap(({ effect, fields }): readonly Line[] => {
        const every = form === undefined ? [] : allIn(form);
        const mine = every.filter(
          (field) => fields.length === 0 || fields.some((path) => isOf(field.name, path)),
        );
        // What has no field here is named all the same.
        const hidden = fields.filter((path) => !every.some((field) => isOf(field.name, path)));
        return [
          ...mine.map((field) => {
            const value = at(stored, `/${field.name.replaceAll(".", "/")}`);
            return {
              effect,
              section: form?.label ?? title,
              label: field.label,
              values: valuesOf(field, value),
              stored: value,
              notes: notesOf(effect, field.name),
              href: `${page}?item=${encodeURIComponent(field.name)}`,
            };
          }),
          ...(hidden.length > 0 || mine.length === 0
            ? [
                {
                  effect,
                  section: form?.label ?? title,
                  label: hidden.join(", ") || WORDS.whole,
                  values: [WORDS.hidden],
                  notes:
                    hidden.length === 0
                      ? notesOf(effect)
                      : hidden.flatMap((path) => notesOf(effect, path)),
                  href: form && page,
                },
              ]
            : []),
        ];
      });
    }),
  );
  return all.includes(undefined) ? undefined : all.flatMap((lines) => lines ?? []);
}

/** Whether `path` names the field, all it lies in, or something in it. */
const isOf = (field: string, path: string): boolean =>
  path === field || field.startsWith(`${path}.`) || path.startsWith(`${field}.`);

/** What a field holds, in the words of its form; of a list each entry, since
 *  "3 of them" does not say which. */
const valuesOf = (field: Field, value: unknown): readonly string[] => {
  if (value === undefined) {
    return [WORDS.unset];
  }
  if (field.kind !== "rows") {
    return [valueText(field, value as Value)];
  }
  const entries = (value as readonly Values[]).map((entry) =>
    field.fields
      .map((one) => (entry[one.name] === undefined ? "" : valueText(one, entry[one.name])))
      .filter((text) => text !== "")
      .join(", "),
  );
  return entries.length === 0 ? [WORDS.none] : entries;
};

const panelOf = (lines: readonly Line[]): HTMLElement =>
  el(
    "div",
    { className: "cp-panel" },
    ...lines.map(({ section, label, values, notes, href }) =>
      el(
        "div",
        { className: "cp-setting" },
        el(
          "div",
          {},
          el("span", { className: "cp-label" }, label),
          el("p", { className: "cp-help" }, section),
          ...notes.map((note) => el("p", {}, note)),
        ),
        el(
          "div",
          { className: "cp-cluster" },
          el("div", {}, ...values.map((value) => el("div", {}, el("strong", {}, value)))),
          ...(href === undefined
            ? []
            : [el("a", { href, "aria-label": `${WORDS.change}: ${label}` }, WORDS.change)]),
        ),
      ),
    ),
  );
