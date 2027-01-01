/**
 * bring-in.ts — "Bring in settings" under "Data": a file of settings that the
 * app has written, here or at another place, what it would change, and the word of
 * a person before it does.
 * @module
 */

import { el } from "@cplieger/reactive/dom";

import type { Door } from "../door.ts";
import { at } from "../values.ts";
import {
  allIn,
  everySection,
  formOf,
  isOf,
  labelsOf,
  lacking,
  namesIn,
  valuesOf,
  withNumbers,
  type SectionsSite,
} from "./sections.ts";

const WORDS = {
  title: "Bring in settings",
  about:
    "A file of settings that this app has written, here or at another place. What it would change is shown first.",
  choose: "Choose a file",
  another: "Choose another file",
  none: "This file changes nothing here.",
  asks: (n: number) =>
    n === 1 ? "This file changes one thing:" : `This file changes ${String(n)} things:`,
  press: (n: number) => (n === 1 ? "Change it" : `Change all ${String(n)}`),
  leave: "Leave it as it is",
  now: "Now:",
  then: "Then:",
  rows: (go: number, come: number) => `${String(go)} go, ${String(come)} come`,
  hidden: "Its value is not shown here.",
  secrets: (names: string) => `A file has no passwords. Type these in again afterwards: ${names}.`,
  kept: (names: string) => `These belong to this installation and stay as they are: ${names}.`,
  absent: (names: string) => `The file says nothing about these, so they stay: ${names}.`,
  unknown: (n: number) =>
    n === 1
      ? "This version does not know one value in it, and leaves it out."
      : `This version does not know ${String(n)} values in it, and leaves them out.`,
  refused: "This file cannot be brought in. Change this where it comes from, and take a new one:",
  isNone: "This is no file of settings.",
  failed: "The file cannot be looked at right now. Try again.",
  faster: "Somebody has saved settings meanwhile. This is what the file changes now.",
  done: "The settings of the file are here now.",
  again: "Type in again:",
};

/** One thing that the file changes. */
interface Line {
  readonly label: string;
  readonly section?: string;
  readonly now?: readonly string[];
  readonly then: readonly string[];
}

const textsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];
const entriesOf = (value: unknown): readonly (readonly [string, unknown])[] =>
  typeof value === "object" && value !== null ? Object.entries(value) : [];

/** Draws it into `box`. `settled` is told once the settings are others. */
export function bringIn(
  {
    site,
    door,
    settled,
  }: {
    readonly site: SectionsSite;
    readonly door: Door | undefined;
    readonly settled: () => void;
  },
  box: HTMLElement,
  signal: AbortSignal,
): void {
  const { words } = site;
  const said = el("p", { role: "status", tabIndex: -1 });
  const host = el("div", { className: "cp-stack" });
  const field = el("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
    tabIndex: -1,
  }) as HTMLInputElement;
  const button = (label: string, look: string, run: () => Promise<void> | void): HTMLElement => {
    const one = el(
      "button",
      { type: "button", className: "cp-button", "data-variant": look },
      label,
    );
    one.addEventListener("click", () => {
      if (one.getAttribute("aria-busy") !== "true") {
        during(one, run);
      }
    });
    return one;
  };
  const during = (one: HTMLElement, run: () => Promise<void> | void): void => {
    one.setAttribute("aria-busy", "true");
    Promise.try(run)
      .catch(reportError)
      .finally(() => {
        one.removeAttribute("aria-busy");
      });
  };
  const choose = button(WORDS.choose, "neutral", () => {
    field.click();
  });
  field.addEventListener("change", () => {
    const file = field.files?.[0];
    // The same file again is a choice too.
    field.value = "";
    if (file !== undefined) {
      during(choose, () => look(file));
    }
  });
  const say = (text: string, ...more: readonly HTMLElement[]): void => {
    said.textContent = text;
    host.replaceChildren(...more);
    choose.textContent = more.length === 0 ? WORDS.choose : WORDS.another;
    said.focus();
  };
  const whyOf = (answer: object): string => {
    const { code = "" } = answer as { readonly code?: string };
    return code === "invalid_body" || code === "invalid_json"
      ? WORDS.isNone
      : (words[`errors.${code}`] ?? WORDS.failed);
  };

  const isOver = (): boolean => signal.aborted;
  /** Counts the files, so that an answer about the last one is not drawn. */
  let turn = 0;
  const look = async (file: Blob, before = ""): Promise<void> => {
    turn += 1;
    const mine = turn;
    const answer = await site.send("settings.import.check", { body: file }, { signal });
    const lines = answer?.ok === true ? await linesOf(site, door, answer.data, signal) : undefined;
    if (answer === undefined || mine !== turn || signal.aborted) {
      return;
    }
    if (!answer.ok || lines === undefined) {
      say(answer.ok ? WORDS.failed : whyOf(answer));
      return;
    }
    const { data } = withNumbers(answer, words) as { readonly data: unknown };
    const wrong = entriesOf(at(data, "/fields")).flatMap(([path, found]) => {
      const code = at(found, "/code");
      return typeof code === "string"
        ? [`${nameOf(site, path)}: ${words[`errors.${code}`] ?? code}`]
        : [];
    });
    if (wrong.length > 0) {
      say(WORDS.refused, el("ul", {}, ...wrong.map((one) => el("li", {}, one))));
      return;
    }
    const n = lines.length;
    if (n === 0) {
      say(WORDS.none);
      return;
    }
    say(
      before === "" ? WORDS.asks(n) : `${before} ${WORDS.asks(n)}`,
      panelOf(lines),
      ...notesOf(site, data).map((note) => el("p", {}, note)),
      el(
        "div",
        { className: "cp-cluster" },
        button(WORDS.press(n), "primary", () => take(file, at(data, "/tag"))),
        button(WORDS.leave, "neutral", () => {
          turn += 1;
          say("");
          choose.focus();
        }),
      ),
    );
  };
  const take = async (file: Blob, tag: unknown): Promise<void> => {
    turn += 1;
    const account = site.account();
    const answer = await site.send(
      "settings.import",
      { tag, body: file },
      { signal, ...(account !== undefined && { account }) },
    );
    if (answer === undefined || signal.aborted) {
      return;
    }
    if (!answer.ok) {
      const { code } = answer as { readonly code?: string };
      if (code === "stale_version") {
        await look(file, WORDS.faster);
      } else {
        said.textContent = whyOf(answer);
        said.focus();
      }
      return;
    }
    settled();
    const again = await lacking(site, signal).catch(() => []);
    if (isOver()) {
      return;
    }
    say(WORDS.done);
    if (again.length > 0) {
      host.append(
        el("p", {}, WORDS.again),
        el("ul", {}, ...again.map(({ label, href }) => el("li", {}, el("a", { href }, label)))),
      );
    }
  };
  box.append(
    el("h3", {}, WORDS.title),
    el("p", { className: "cp-help" }, WORDS.about),
    said,
    host,
    el("div", {}, choose, field),
  );
}

/** What is changed, with the values of now. `undefined` where one of them cannot
 *  be read. */
async function linesOf(
  site: SectionsSite,
  door: Door | undefined,
  data: unknown,
  signal: AbortSignal,
): Promise<readonly Line[] | undefined> {
  const own = everySection(site);
  const all = await Promise.all(
    entriesOf(at(data, "/changed")).map(async ([name, fields]) => {
      const plan = own.find((one) => one.name === name);
      const paths = textsOf(fields).map((path) => path.replace(/\[.*$/u, ""));
      const section = plan === undefined ? name : (site.words[plan.label] ?? name);
      if (plan === undefined) {
        return paths.length === 0 ? [] : [{ label: section, then: [WORDS.hidden] }];
      }
      const answer = await site.send(`settings.${name}.get`, {}, { signal });
      if (answer?.ok !== true) {
        return undefined;
      }
      const every = allIn(formOf(plan, site, door));
      const valueIn = (values: unknown, field: string): unknown =>
        at(values, `/${field.replaceAll(".", "/")}`);
      const hidden = paths.filter((path) => !every.some((field) => isOf(field.name, path)));
      return [
        ...every
          .filter((field) => paths.some((path) => isOf(field.name, path)))
          .map((field) => ({
            label: field.label,
            section,
            now: valuesOf(field, valueIn(at(answer.data, "/value"), field.name)),
            then: valuesOf(field, valueIn(at(data, `/after/${name}`), field.name)),
          })),
        ...[...new Set(hidden)].map((path) => ({ label: path, section, then: [WORDS.hidden] })),
      ];
    }),
  );
  if (all.includes(undefined)) {
    return undefined;
  }
  const names = namesIn(site);
  const tables = (at(data, "/tables") ?? []) as readonly {
    readonly name: string;
    readonly removed: number;
    readonly added: number;
  }[];
  return [
    ...all.flatMap((lines): readonly Line[] => lines ?? []),
    ...tables.map(({ name, removed, added }) => ({
      label: names[name] ?? name,
      then: [WORDS.rows(removed, added)],
    })),
  ];
}

/** `mail.password` as the forms say it: "Mail, Password". */
function nameOf(site: SectionsSite, path: string): string {
  const [name = path, ...more] = path.split(".");
  const section = labelsOf(site).get(name);
  const field = more.join(".");
  const label = section?.fields.get(field.replace(/\[.*$/u, "")) ?? field;
  return [section?.label ?? name, label].filter((text) => text !== "").join(", ");
}

/** What a person should know before they say yes. */
function notesOf(site: SectionsSite, data: unknown): readonly string[] {
  const { words } = site;
  const listed = (key: string, say: (names: string) => string): readonly string[] => {
    const names = textsOf(at(data, `/${key}`)).map((path) => nameOf(site, path));
    return names.length === 0 ? [] : [say(names.join("; "))];
  };
  const unknown = entriesOf(at(data, "/unknown")).reduce((sum, [, n]) => sum + Number(n), 0);
  const warnings = (at(data, "/warnings") ?? []) as readonly {
    readonly code: string;
    readonly field?: string;
    readonly text?: string;
  }[];
  return [
    ...warnings.map(({ code, field, text }) => {
      const sentence = text ?? words[`errors.${code}`] ?? code;
      return field === undefined ? sentence : `${nameOf(site, field)}: ${sentence}`;
    }),
    ...listed("secrets_missing", WORDS.secrets),
    ...listed("kept", WORDS.kept),
    ...listed("absent", WORDS.absent),
    ...(unknown > 0 ? [WORDS.unknown(unknown)] : []),
  ];
}

const panelOf = (lines: readonly Line[]): HTMLElement =>
  el(
    "div",
    { className: "cp-panel" },
    ...lines.map(({ label, section, now, then }) =>
      el(
        "div",
        { className: "cp-setting" },
        el(
          "div",
          {},
          el("span", { className: "cp-label" }, label),
          ...(section === undefined ? [] : [el("p", { className: "cp-help" }, section)]),
        ),
        el(
          "div",
          {},
          ...(now === undefined
            ? []
            : [el("p", { className: "cp-help" }, `${WORDS.now} ${now.join("; ")}`)]),
          el(
            "p",
            {},
            ...(now === undefined ? [] : [`${WORDS.then} `]),
            el("strong", {}, then.join("; ")),
          ),
        ),
      ),
    ),
  );
