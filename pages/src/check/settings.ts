/**
 * settings.ts — the app's own sections of the settings: each is a form over its
 * calls `settings.<name>.get`, `.save` and `.save.check`, which storewire gives
 * every app.
 * @module
 */

import type { SectionPlan } from "../plan.ts";
import type { AppFile, FormFieldFile, FormGroupFile, FormPartFile, SectionFile } from "./format.ts";
import { formOf, type OwnFieldFile } from "./form.ts";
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

/** Of a section that one switches on: the rest is asked for only then. */
const ON = { field: "/enabled", is: true } as const;
const whileOn = (...names: readonly string[]): readonly FormFieldFile[] =>
  names.map((name) => ({ name, when: ON }));
const CERTIFICATE: FormFieldFile = { name: "certificate", when: ON, lines: 6, as: "code" };

const RIGHTS: OwnFieldFile = { name: "rights", permissions: true };
const GROUP_RIGHTS: OwnFieldFile = { name: "group_rights", permissions: "rights" };

/** The forms under "Security" in their order, each with its fields: access's of the
 *  sign-in, and storewire's of the way into the app. */
const SECURITY: Readonly<Record<string, readonly FormPartFile[]>> = {
  address: ["address", "aliases"],
  reach: ["trusted_proxies", "certificate_path", "key_path", "monitoring_names"],
  factors: ["second_factor", "owner_passwords_only", "refuse_breached"],
  provider: [
    "enabled",
    ...whileOn("issuer", "client_id", "client_secret", "name"),
    CERTIFICATE,
    ...whileOn("check_hourly"),
    { group: "people", when: ON, fields: ["admit", "groups_claim", "new_accounts"] },
    {
      group: "permissions",
      when: ON,
      fields: [RIGHTS, GROUP_RIGHTS, "sync_rights"],
    },
  ],
  mail: [
    "enabled",
    ...whileOn("host", "encryption", "port", "from", "username", "password"),
    CERTIFICATE,
  ],
  stay: ["trusted_days", "other_minutes"],
};

const isGroup = (part: FormPartFile): part is FormGroupFile =>
  typeof part !== "string" && "group" in part;

/** The form `name` with those of its fields that this app has, and below them what
 *  a newer server has beside. */
function laidOut(name: string, has: readonly string[]): readonly FormPartFile[] {
  const nameOf = (one: string | FormFieldFile): string =>
    typeof one === "string" ? one : one.name;
  const there = <One extends string | FormFieldFile>(fields: readonly One[]): readonly One[] =>
    fields.filter((one) => has.includes(nameOf(one)));
  const parts = (SECURITY[name] ?? []).flatMap((part): readonly FormPartFile[] => {
    if (!isGroup(part)) {
      return there([part]);
    }
    const fields = there(part.fields);
    return fields.length === 0 ? [] : [{ ...part, fields }];
  });
  const named = parts.flatMap((part) => (isGroup(part) ? part.fields : [part])).map(nameOf);
  const more = has.filter((one) => !named.includes(one));
  return [...parts, ...(named.includes("enabled") ? whileOn(...more) : more)];
}

/** What stands first under "Security". */
export function signInOf(app: App, say: Say): readonly SectionPlan[] {
  const order = Object.keys(SECURITY);
  const place = (name: string): number => (order.includes(name) ? order.indexOf(name) : 99);
  return [
    ...sectionsIn(app, "signin").map((name) => ({ name, of: "signin" as const })),
    ...(isSection("reach", app) ? [{ name: "reach", of: "settings" as const }] : []),
  ]
    .sort((a, b) => place(a.name) - place(b.name))
    .map(({ name, of }) => {
      const takes = app.api.calls.get(`${of}.${name}.save`)?.takes;
      const has = ["value", "secrets"].flatMap((part) => [
        ...app.api.fieldsOf(takes?.get(part)?.schema).keys(),
      ]);
      return sectionOf(name, { fields: laidOut(name, has) }, app, say, of);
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
  const tries = app.api.calls.has(test) ? useCall(app, test, at, say) : undefined;
  const heading = (one: string): string => app.words.need(`pages.${of}.${one}`, at, say);
  return trim<SectionPlan>({
    name,
    of: of === "signin" ? of : undefined,
    label: heading(name),
    group: group && heading(group),
    check: hasCheck ? true : undefined,
    test: tries && (tries.takes.has("to") ? "to" : true),
    fields: formOf(
      { call, value, secrets: takes?.get("secrets")?.schema, files: fields },
      `${at}/fields`,
      nowhere(app, say),
    ),
  });
}
