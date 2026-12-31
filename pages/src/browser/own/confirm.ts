/**
 * confirm.ts — "What it does by itself" in the settings: by which settings the app
 * deletes, trusts, shares or starts something, and the word of a person that they
 * are right. Until then the app leaves it alone.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { valueText } from "@cplieger/ui/form";
import type { FormSection, OwnSection, Part } from "@cplieger/ui/settings";

import { segmentOf } from "../address.ts";
import { mayWith, type Door } from "../door.ts";
import { waitIn } from "../gate.ts";
import { at } from "../values.ts";
import { allIn, formOf, type SectionsSite } from "./sections.ts";

const WORDS = {
  about: "The app does this without asking, and nobody can take it back.",
  /** What waits, such as "deletes nothing by age or number". */
  waiting: (what: string) => `Nobody has looked at this yet. Until then the app ${what}.`,
  right: "These are right",
  owner: "Ask the owner of the app to look at it.",
  thanks: "From now on the app goes by these settings.",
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

interface ConfirmSite {
  readonly site: SectionsSite;
  readonly door: Door | undefined;
  /** Told once somebody has said that they are right. */
  readonly settled: () => void;
}
interface Listed {
  readonly name: string;
  readonly effects?: readonly { readonly effect: string; readonly fields: readonly string[] }[];
}
/** One setting by which the app does something. */
interface Line {
  readonly effect: string;
  readonly section: string;
  readonly label: string;
  readonly value: string;
  readonly href: string;
}

export function confirmIn(
  { site, door, settled }: ConfirmSite,
  box: HTMLElement,
  { signal }: Parameters<OwnSection["open"]>[1],
): Part {
  const said = el("p", { role: "status", tabIndex: -1 });
  const host = el("div", { className: "cp-stack" });
  box.className = "cp-stack";
  box.append(el("p", {}, WORDS.about), said, host);
  const { plan } = site;
  const may = mayWith(door, plan.calls["settings.confirm"]?.access?.right);
  let turn = 0;

  const button = (label: string, run: () => Promise<void>, look = "primary"): HTMLElement => {
    const one = el(
      "button",
      { type: "button", className: "cp-button", "data-variant": look },
      label,
    );
    one.addEventListener("click", () => {
      one.setAttribute("aria-busy", "true");
      run()
        .catch(reportError)
        .finally(() => {
          one.removeAttribute("aria-busy");
        });
    });
    return one;
  };
  const confirm = async (tag: string): Promise<void> => {
    const account = site.account();
    const answer = await site.send(
      "settings.confirm",
      { ifMatch: tag },
      { signal, ...(account !== undefined && { account }) },
    );
    if (answer === undefined || signal.aborted) {
      return;
    }
    if (answer.ok) {
      said.textContent = WORDS.thanks;
      settled();
    } else {
      const { code } = answer as { readonly code?: string };
      said.textContent =
        code === "stale_version"
          ? WORDS.faster
          : (site.words[`errors.${code ?? ""}`] ?? WORDS.failed);
    }
    await read();
    said.focus();
  };
  const draw = (state: unknown, lines: readonly Line[]): void => {
    const waits = at(state, "/confirmed") === false ? textsOf(at(state, "/waits")) : [];
    const tag = at(state, "/tag");
    const isMine = may && typeof tag === "string";
    host.replaceChildren(
      ...(waits.length === 0
        ? []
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
      ...(waits.length > 0 && isMine
        ? [
            el(
              "div",
              {},
              button(WORDS.right, () => confirm(tag)),
            ),
          ]
        : []),
    );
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

const textsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];
/** "a, b and c". */
const listOf = (parts: readonly string[]): string =>
  new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(parts);

/** The settings by which the app does something, with what they are now.
 *  `undefined` where one of them cannot be read. */
async function linesOf(
  site: SectionsSite,
  door: Door | undefined,
  state: unknown,
  signal: AbortSignal,
): Promise<readonly Line[] | undefined> {
  const { sections = [], data } = site.plan;
  const kept = data?.backups?.kept;
  const listed = (at(state, "/sections") ?? []) as readonly Listed[];
  const all = await Promise.all(
    listed.map(async ({ name, effects = [] }) => {
      const plan = [...sections, ...(kept === undefined ? [] : [kept])].find(
        (one) => one.name === name,
      );
      if (effects.length === 0 || plan === undefined) {
        return [];
      }
      const answer = await site.send(`settings.${name}.get`, {}, { signal });
      if (answer?.ok !== true) {
        return undefined;
      }
      const form = formOf(plan, site, door);
      const page = `/settings/${plan === kept ? "data" : segmentOf(name)}`;
      return effects.flatMap(({ effect, fields }) =>
        fieldsIn(form, fields).map((field) => {
          const value = at(answer.data, `/value/${field.name.replaceAll(".", "/")}`);
          return {
            effect,
            section: form.label,
            label: field.label,
            value: value === undefined ? WORDS.unset : valueText(field, value as never),
            href: `${page}?item=${encodeURIComponent(field.name)}`,
          };
        }),
      );
    }),
  );
  return all.includes(undefined) ? undefined : all.flatMap((lines) => lines ?? []);
}

/** The fields that `paths` name: each itself, all below it, or the list it is in. */
const fieldsIn = (form: FormSection, paths: readonly string[]) =>
  allIn(form).filter(({ name }) =>
    paths.some(
      (path) => path === name || name.startsWith(`${path}.`) || path.startsWith(`${name}.`),
    ),
  );

const panelOf = (lines: readonly Line[]): HTMLElement =>
  el(
    "div",
    { className: "cp-panel" },
    ...lines.map(({ section, label, value, href }) =>
      el(
        "div",
        { className: "cp-setting" },
        el(
          "div",
          {},
          el("span", { className: "cp-label" }, label),
          el("p", { className: "cp-help" }, section),
        ),
        el(
          "div",
          { className: "cp-cluster" },
          el("strong", {}, value),
          el("a", { href, "aria-label": `${WORDS.change}: ${label}` }, WORDS.change),
        ),
      ),
    ),
  );
