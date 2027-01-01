/**
 * sections.ts — the app's own sections of the settings, over the calls of
 * storewire's `settingsapi`: which of them a person may see, and a form for each.
 * @module
 */

import { ask as askPerson } from "@cplieger/ui/ask";
import { section, type Field, type SectionCalls } from "@cplieger/ui/form";
import type { FormSection, OwnSection } from "@cplieger/ui/settings";

import { PERMISSIONS, type DataPlan, type Plan, type SectionPlan } from "../../plan.ts";
import { segmentOf } from "../address.ts";
import type { Answer } from "../calls.ts";
import type { ReadChoices } from "../choices.ts";
import type { PlainSend } from "../plain.ts";
import { mayWith, type Door } from "../door.ts";
import { fieldsOf, sentOf } from "../fields.ts";
import type { Send } from "../send.ts";
import { sentenceOf } from "../facts.ts";
import { at } from "../values.ts";

const CLOSED = "You may look at this, and you may not change it.";

export interface SectionsSite {
  readonly plan: Pick<
    Plan,
    "sections" | "confirms" | "signin" | "calls" | "data" | "accounts" | "wire"
  >;
  readonly words: Plan["words"];
  /** Sends it once more after a fresh sign-in, where the server wants one. No
   *  answer where the person gave none. */
  readonly send: (...asked: Parameters<Send>) => Promise<Answer | undefined>;
  readonly choices: ReadChoices;
  /** Whom the calls are for, where somebody is signed in. */
  readonly account: () => string | undefined;
  /** Sends below the path of the calls of a ready page. */
  readonly plain: (base: string) => PlainSend;
}

/** What `settings.sections` says of each. */
const statesIn = (answer: Answer | undefined): readonly unknown[] | undefined => {
  const all = answer?.ok === true ? at(answer.data, "/sections") : undefined;
  return Array.isArray(all) ? all : undefined;
};

/** What the person may see under "Data". */
export const seesData = (
  { backups, changes }: DataPlan,
  { plan: { calls } }: SectionsSite,
  door: Door | undefined,
): Readonly<Record<"backups" | "kept" | "changes", boolean>> => {
  const may = (call: string): boolean => mayWith(door, calls[call]?.access?.right);
  const sees = backups?.can.see !== undefined && mayWith(door, backups.can.see.right);
  return {
    backups: sees,
    kept: sees && may("settings.backups.get"),
    changes: changes === true && may("settings.changes"),
  };
};

/** Whether the app keeps a secret in one of its settings. */
export const hasSecrets = ({ plan: { sections = [] } }: SectionsSite): boolean =>
  sections.some(({ fields }) =>
    fields
      .flatMap((part) => ("group" in part ? part.fields : [part]))
      .some(({ kind }) => kind === "secret"),
  );

/** Where a secret has to be typed in again, with the way there. */
export async function lacking(
  { plan: { sections = [] }, words, send }: SectionsSite,
  signal: AbortSignal,
): Promise<readonly { readonly label: string; readonly href: string }[]> {
  if (sections.length === 0) {
    return [];
  }
  const states = statesIn(await send("settings.sections", {}, { signal }));
  if (states === undefined) {
    throw new Error("pages: the server does not say which passwords are missing");
  }
  const all = new Set(
    states.flatMap((one) => (at(one, "/secret_missing") === true ? [at(one, "/name")] : [])),
  );
  return sections
    .filter(({ name }) => all.has(name))
    .map(({ name, label }) => ({
      label: words[label] ?? name,
      href: `/settings/${segmentOf(name)}`,
    }));
}

/** The settings the app keeps, wherever the form of each stands: its own sections,
 *  the way into an app without accounts, and when it makes a backup. */
export const everySection = ({
  plan: { sections = [], signin = [], data },
}: SectionsSite): readonly SectionPlan[] => [
  ...sections,
  ...signin.filter(({ of }) => of === undefined),
  ...(data?.backups?.kept === undefined ? [] : [data.backups.kept]),
];

/** The sections the person may read, or `undefined` where the server does not
 *  say it: then each says itself what comes of reading it. */
export async function readable(
  { plan: { sections = [] }, send }: SectionsSite,
  signal: AbortSignal,
): Promise<ReadonlySet<string> | undefined> {
  if (sections.length === 0) {
    return undefined;
  }
  const all = statesIn(await send("settings.sections", {}, { signal }));
  return all && new Set(all.map((one) => String(at(one, "/name"))));
}

export const sectionsOf = (
  site: SectionsSite,
  door: Door | undefined,
  names: ReadonlySet<string> | undefined,
): readonly FormSection[] =>
  (site.plan.sections ?? [])
    .filter(
      ({ name }) =>
        names?.has(name) !== false &&
        mayWith(door, site.plan.calls[`settings.${name}.get`]?.access?.right),
    )
    .map((one) => formOf(one, site, door));

/** What stands first under "Security", a form for each that the person may read. */
export const signInOf = (site: SectionsSite, door: Door | undefined): readonly FormSection[] =>
  (site.plan.signin ?? [])
    .filter(({ name, of = "settings" as const }) =>
      mayWith(door, site.plan.calls[`${of}.${name}.get`]?.access?.right),
    )
    .map((one) => formOf(one, { ...site, choices: withPermissions(site.choices, door) }, door));

/** The choices of a form of the sign-in: the app's permissions come from access. */
const withPermissions =
  (others: ReadChoices, door: Door | undefined): ReadChoices =>
  async (read, here, signal) => {
    if (read.call !== PERMISSIONS) {
      return await others(read, here, signal);
    }
    const all = await door?.client.rights();
    if (all?.ok !== true) {
      throw new Error("pages: the server does not say what people may do");
    }
    return all.data.map(({ name, label, allows, warning }) => ({
      value: name,
      text: label,
      help: warning === true ? `${allows} ${WHOLE_APP}` : allows,
    }));
  };

const WHOLE_APP = "Whoever has this can in effect do everything this app can.";
const REMOVED = "Save first. Until then, what you have removed is still used.";

/** A person did not say again who they are, so nothing was sent. */
const NOT_SENT: Answer = {
  ok: false,
  failure: "cancelled",
  status: 0,
  sent: false,
  mayHaveRun: false,
};

/** The app's names for what a backup counts and lacks. */
export const namesIn = ({ words }: SectionsSite): Readonly<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(words).flatMap(([key, text]) =>
      key.startsWith("backups.") ? [[key.slice("backups.".length), text]] : [],
    ),
  );

/** The form of a section. */
export function formOf(
  { name, of, label, group, check, test, fields }: SectionPlan,
  { plan, words, send, choices, account: accountOf }: SectionsSite,
  door: Door | undefined,
): FormSection {
  const call = `${of ?? "settings"}.${name}`;
  let stored: unknown;
  const ask = async (
    part: string,
    args: Readonly<Record<string, unknown>>,
    signal: AbortSignal | undefined,
  ): Promise<Answer> => {
    const account = accountOf();
    const answer = await send(`${call}.${part}`, args, {
      ...(signal !== undefined && { signal }),
      ...(part !== "get" && account !== undefined && { account }),
    });
    return answer ?? NOT_SENT;
  };
  const kept = (answer: Answer): Answer => {
    if (answer.ok) {
      stored = at(answer.data, "/value");
    }
    return answer;
  };
  type Calls = SectionCalls<object>;
  /** What the form holds, as the call takes it. */
  const body = (one: Parameters<Calls["save"]>[0]["body"]) => ({
    ...one,
    value: sentOf(fields, one.value),
  });
  // The generated client has read each answer by the API's document before.
  const calls: Calls = {
    get: async ({ signal } = {}) =>
      kept(await ask("get", {}, signal)) as Awaited<ReturnType<Calls["get"]>>,
    save: async ({ ifMatch, body: one }, { signal } = {}) =>
      kept(await ask("save", { ifMatch, body: body(one) }, signal)) as Awaited<
        ReturnType<Calls["save"]>
      >,
    ...(check === true && {
      check: async ({ body: one }, { signal } = {}) => {
        const answer = await ask("save.check", { body: body(one) }, signal);
        return withNumbers(answer, words) as Awaited<ReturnType<NonNullable<Calls["check"]>>>;
      },
    }),
    ...(test !== undefined && {
      test: async ({ body: one }, { signal } = {}) => {
        if (of === "signin" && one.clear !== undefined) {
          // Its tests would take the secret that is still stored.
          const data = { help: REMOVED };
          return { ok: true, status: 200, data, headers: new Headers() };
        }
        if (test === true) {
          return await ask("test", { body: body(one) }, signal);
        }
        const name = door?.person()?.user.username ?? "";
        const to = await askPerson("Where should the test mail go?", {
          confirmLabel: "Send",
          input: { initialValue: name.includes("@") ? name : "", placeholder: "you@example.org" },
          ...(signal !== undefined && { signal }),
        });
        return to === null
          ? NOT_SENT
          : await ask("test", { body: { ...body(one), to: to.trim() } }, signal);
      },
    }),
  };
  const mayNot = !mayWith(door, plan.calls[`${call}.save`]?.access?.right);
  return {
    name,
    label: words[label] ?? name,
    ...(group !== undefined && { group: words[group] ?? "" }),
    calls,
    fields: fieldsOf(fields, { words, choices, stored: () => stored }),
    texts: textsIn(words),
    // While one of these is off, nothing but its switch is shown.
    ...(of === "signin" && { testable: (now) => now["enabled"] !== false }),
    ...(mayNot && { closed: CLOSED }),
  };
}

/** `answer` of a check, with a sentence for each warning that says how much it is
 *  about: "212 runs, the oldest from 3 March". */
function withNumbers(answer: Answer, words: Plan["words"]): Answer {
  const warnings = answer.ok ? at(answer.data, "/warnings") : undefined;
  if (!answer.ok || !Array.isArray(warnings)) {
    return answer;
  }
  const told = warnings.map((one: Readonly<Record<string, unknown>>) => {
    const sentence = words[`errors.${String(one["code"])}_count`];
    // Without one of its facts the sentence would have a hole.
    const isWhole = [...(sentence ?? "").matchAll(/\{(\w+)/gu)].every(
      ([, fact = ""]) => one[fact] !== undefined,
    );
    return sentence === undefined || !isWhole ? one : { ...one, text: sentenceOf(sentence, one) };
  });
  return { ...answer, data: { ...(answer.data as object), warnings: told } };
}

/** The sentence of each code. */
const textsIn = (words: Plan["words"]): Readonly<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(words).flatMap(([key, text]) =>
      key.startsWith("errors.") ? [[key.slice("errors.".length), text]] : [],
    ),
  );

/** The fields of a section, without their headings. */
export const allIn = ({ fields }: FormSection): readonly Field[] =>
  fields.flatMap((entry) => ("group" in entry ? entry.fields : [entry]));

/** What the search finds the fields of a section by. */
export const labelsIn = (one: FormSection): readonly string[] =>
  allIn(one).map(({ label }) => label);

/** The fields of a form that stands beside others in one section, for the search:
 *  each with the name of its form in front, such as `mail.enabled`. */
export const foundIn = ({ name: form, fields }: FormSection): FormSection["fields"] => {
  const named = (field: Field): Field => ({ ...field, name: `${form}.${field.name}` });
  return fields.map((entry) =>
    "group" in entry ? { ...entry, fields: entry.fields.map(named) } : named(entry),
  );
};

/** The name of the field that an address names, or the search by its label. */
export const fieldIn = (one: FormSection, item: string): string | undefined =>
  allIn(one).find(({ name, label }) => name === item || label === item)?.name;

/** Draws a section below what else stands in its place. */
export function formIn(
  { name: _, label, group: _group, terms: _terms, ...form }: FormSection,
  box: HTMLElement,
  { signal, waits, within }: Parameters<OwnSection["open"]>[1],
  onRead: () => void,
): ReturnType<typeof section> {
  const host = document.createElement("div");
  box.append(host);
  return section(host, { ...form, name: label, signal, onChange: waits, onRead, within });
}
