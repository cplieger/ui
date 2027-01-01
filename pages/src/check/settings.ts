/**
 * settings.ts — the app's own sections of the settings: each is a form over its
 * calls `settings.<name>.get`, `.save` and `.save.check`, which storewire gives
 * every app.
 * @module
 */

import type { SectionPlan } from "../plan.ts";
import type { AppFile, SectionFile } from "./format.ts";
import { formOf } from "./form.ts";
import { ELSEWHERE, isSection, OF_ACCOUNTS, sectionsIn } from "./go.ts";
import { type App, nowhere, trim, useCall, useRead } from "./scope.ts";
import type { Say } from "./shape.ts";

export function sectionsOf(
  files: NonNullable<AppFile["settings"]>,
  app: App,
  say: Say,
): readonly SectionPlan[] {
  const names = sectionsIn(app);
  for (const name of Object.keys(files).filter((one) => !names.includes(one))) {
    say(
      `/settings/${name}`,
      ELSEWHERE.has(name) && isSection(name, app)
        ? `ui draws "${name}" by itself, under "${name === "reach" ? "Security" : "Data"}": take it out here`
        : `the API has no section "${name}": its calls are "settings.${name}.get" and "settings.${name}.save", which takes a "value" and "If-Match"`,
    );
  }
  if (names.length === 0) {
    return [];
  }
  // It says which of them the person may read.
  useRead(app, "settings.sections", "/settings", say);
  const named = Object.keys(files).filter((name) => names.includes(name));
  return [...named, ...names.filter((name) => !named.includes(name))].flatMap((name) => {
    if (["about", "data", BY_ITSELF, ...OF_ACCOUNTS].includes(name)) {
      say(`/settings/${name}`, `"${name}" is a section that ui draws in every app`);
      return [];
    }
    return [sectionOf(name, files[name] ?? {}, app, say)];
  });
}

/** The section of ui for what the app does by its settings alone. */
const BY_ITSELF = "by_itself";

/** Whether the app waits until somebody has looked at what it does by itself. */
export function confirmsIn(app: App, say: Say): true | undefined {
  if (!app.api.calls.has("settings.confirm")) {
    return undefined;
  }
  useRead(app, "settings.sections", "/settings", say);
  useCall(app, "settings.confirm", "/settings", say);
  return true;
}

/** The forms under "Security" and their fields, in the order they stand: the API
 *  document has them by another. */
const SECURITY = [
  "address",
  "aliases",
  "reach",
  "trusted_proxies",
  "certificate_path",
  "key_path",
  "monitoring_names",
  "factors",
  "second_factor",
  "owner_passwords_only",
  "stay",
  "trusted_days",
  "other_minutes",
];

/** The forms under "Security": access's of the sign-in, storewire's of the way
 *  into the app, and below them what the app has put there. */
export function signInOf(app: App, say: Say): readonly SectionPlan[] {
  const place = (name: string): number => (SECURITY.includes(name) ? SECURITY.indexOf(name) : 99);
  const nameOf = (part: SectionPlan["fields"][number]): string =>
    "group" in part ? "" : part.name;
  return [
    ...sectionsIn(app, "signin").map((name) => ({ name, of: "signin" as const })),
    ...(isSection("reach", app) ? [{ name: "reach", of: "settings" as const }] : []),
  ]
    .sort((a, b) => place(a.name) - place(b.name))
    .map(({ name, of }) => {
      const section = sectionOf(name, {}, app, say, of);
      const fields = [...section.fields].sort((a, b) => place(nameOf(a)) - place(nameOf(b)));
      return { ...section, fields };
    });
}

/** The section `name` with its form. */
export function sectionOf(
  name: string,
  { group, fields }: SectionFile,
  app: App,
  say: Say,
  of: "settings" | "signin" = "settings",
): SectionPlan {
  const at = `/${of}/${name}`;
  const call = `${of}.${name}.save`;
  const check = `${call}.check`;
  useRead(app, `${of}.${name}.get`, at, say);
  const { takes, warns = [] } = useCall(app, call, at, say) ?? {};
  const value = takes?.get("value")?.schema ?? {};
  const hasCheck = app.api.calls.has(check);
  if (hasCheck) {
    useCall(app, check, at, say);
    for (const code of warns) {
      app.words.need(`errors.${code}`, at, say);
      // It is said with its numbers where the check has them.
      const counted = `errors.${code}_count`;
      if (app.words.has(counted)) {
        app.words.need(counted, at, say, app.words.namesOf(counted));
      }
    }
  }
  const test = `${of}.${name}.test`;
  const hasTest = app.api.calls.has(test);
  if (hasTest) {
    useCall(app, test, at, say);
  }
  const heading = (one: string): string => app.words.need(`pages.${of}.${one}`, at, say);
  return trim<SectionPlan>({
    name,
    of: of === "signin" ? of : undefined,
    label: heading(name),
    group: group && heading(group),
    check: hasCheck ? true : undefined,
    test: hasTest ? true : undefined,
    fields: formOf(
      { call, value, secrets: takes?.get("secrets")?.schema, files: fields },
      `${at}/fields`,
      nowhere(app, say),
    ),
  });
}
