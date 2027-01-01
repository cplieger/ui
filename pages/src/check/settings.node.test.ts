import { describe, expect, it } from "vitest";

import { checked, type Sample } from "./test-helpers/samples.ts";
import type { SectionPlan } from "../plan.ts";
import { withSection } from "./test-helpers/settings.ts";

const TEXT = { type: "string", "x-min-bytes": 1, maxLength: 64 };
/** What the checker says of the settings, and what it makes of them. */
const settingsOf = (
  change: (app: Sample) => void,
): { readonly says: readonly string[]; readonly sections: readonly SectionPlan[] | undefined } => {
  const { faults, plan } = checked("machines", change);
  return {
    says: faults.flatMap(({ at, why, note }) =>
      note !== true && /settings/u.test(at + why) ? [`${at}: ${why}`] : [],
    ),
    sections: plan?.sections,
  };
};
/** The one field of a section with `name` of the type `schema`. */
const drawn = (
  name: string,
  schema: object,
  {
    words = {},
    file,
    optional = false,
  }: { words?: object; file?: object; optional?: boolean } = {},
) => {
  const { says, sections } = settingsOf((app) => {
    withSection(app, "pool", { value: { [name]: schema }, optional: optional ? [name] : [] });
    app.words.pages["settings.pool"] = "Pool";
    app.words.fields = { ...app.words.fields, [`settings.pool.save.${name}`]: "It" };
    for (const [part, more] of Object.entries(words)) {
      app.words[part] = { ...app.words[part], ...more };
    }
    app.app.settings = { pool: file === undefined ? {} : { fields: [{ name, ...file }] } };
  });
  return { says, field: sections?.[0]?.fields[0] };
};
const ofPool = (part: string, name: string) => `${part}.settings.pool.save.${name}`;

describe("the app's own settings", () => {
  it("become sections in the order of app.json, and those it does not name come after them", () => {
    const { says, sections } = settingsOf((app) => {
      for (const name of ["archive", "pool", "sonarr"]) {
        withSection(app, name, { value: { name: TEXT }, hasCheck: name !== "archive" });
      }
      app.app.settings = { sonarr: { group: "connections" }, pool: {} };
      app.words.pages.settings = {
        archive: "Archive",
        pool: "Pool",
        sonarr: "Sonarr",
        connections: "Connections",
      };
      app.words.fields = {
        ...app.words.fields,
        ...Object.fromEntries(
          ["archive", "pool", "sonarr"].map((one) => [`settings.${one}.save.name`, "Name"]),
        ),
      };
    });
    expect(says).toEqual([]);
    expect(sections?.map(({ name, group, check }) => ({ name, group, check }))).toEqual([
      { name: "sonarr", group: "pages.settings.connections", check: true },
      { name: "pool", group: undefined, check: true },
      { name: "archive", group: undefined, check: undefined },
    ]);
  });

  it("bring their calls into the plan, with the right that a save asks for", () => {
    const { plan } = checked("machines", (app) => {
      withSection(app, "log", {
        value: { level: { $ref: "#/components/schemas/LogLevel" } },
        right: "owner",
      });
      app.api.components.schemas.LogLevel = {
        type: "string",
        enum: ["debug", "info", "warn", "error"],
      };
    });
    expect(plan?.calls["settings.log.save"]?.access).toEqual({ class: "scoped", right: "owner" });
    expect(Object.keys(plan?.calls ?? {})).toEqual(
      expect.arrayContaining(["settings.sections", "settings.log.get", "settings.log.save.check"]),
    );
    // ui has the words of what every app calls the same.
    expect(plan?.words["pages.settings.log"]).toBe("Log");
    expect(plan?.sections?.[0]?.fields[0]).toMatchObject({
      name: "level",
      kind: "choice",
      help: "help.settings.log.save.level",
      choices: ["debug", "info", "warn", "error"].map((value) => ({
        value,
        words: `values.LogLevel.${value}`,
      })),
    });
  });

  it("have a sentence for each code their check warns with", () => {
    const warning = (words: object): readonly string[] =>
      settingsOf((app) => {
        withSection(app, "log", { value: { on: { type: "boolean" } }, warns: ["log_is_long"] });
        app.words.fields = { ...app.words.fields, "settings.log.save.on": "On" };
        app.words.errors = { ...app.words.errors, ...words };
      }).says;
    expect(warning({})).toEqual(['/settings/log: no word "errors.log_is_long"']);
    expect(warning({ log_is_long: "It gets long." })).toEqual([]);
  });

  it("can be tried out where the API has a call for it", () => {
    const { plan } = checked("machines", (app) => {
      withSection(app, "log", { value: { on: { type: "boolean" } } });
      app.words.fields = { ...app.words.fields, "settings.log.save.on": "On" };
      app.api.paths["/api/settings/log/test"] = { post: { operationId: "settings.log.test" } };
      app.client += '\nconst settingsLogTestCodes = ["internal_error"] as const;\n';
    });
    expect(plan?.sections?.[0]).toMatchObject({ name: "log", test: true });
    expect(plan?.calls["settings.log.test"]).toMatchObject({ run: "settingsLogTest" });
  });

  it("leave out the backups, which stand elsewhere", () => {
    const { says, sections } = settingsOf((app) => {
      withSection(app, "backups", { value: { hour: { type: "integer" } } });
    });
    expect({ says, sections }).toEqual({ says: [], sections: undefined });
  });

  it("are missed where the API has no such section, and where a name is one of ui's", () => {
    const { says } = settingsOf((app) => {
      withSection(app, "people", { value: { name: TEXT } });
      app.app.settings = { mail: {} };
    });
    expect(says).toEqual([
      expect.stringContaining('/settings/mail: the API has no section "mail"'),
      '/settings/people: "people" is a section that ui draws in every app',
    ]);
  });

  it("of the sign-in are access's own: their words are ui's, and an app names none of them", () => {
    const { faults, plan } = checked("machines", (app) => {
      withSection(app, "stay", {
        of: "signin",
        value: { trusted_days: { type: "integer", minimum: 1, maximum: 365 } },
      });
      withSection(app, "address", {
        of: "signin",
        right: "owner",
        value: {
          address: { type: "string", maxLength: 264 },
          aliases: { type: "array", items: { type: "string", maxLength: 264 }, maxItems: 32 },
        },
        warns: ["address_passkeys_stop"],
      });
      withSection(app, "factors", {
        of: "signin",
        value: { owner_passwords_only: { type: "boolean" }, second_factor: { type: "boolean" } },
      });
    });
    expect(faults.filter(({ note }) => note !== true)).toEqual([]);
    expect(plan?.sections).toBeUndefined();
    expect(plan?.signin?.map(({ name, of, label }) => [name, of, plan.words[label]])).toEqual([
      ["address", "signin", "Address"],
      ["factors", "signin", "What people need to sign in"],
      ["stay", "signin", "How long somebody stays signed in"],
    ]);
    const fieldsOf = (nth: number) =>
      plan?.signin?.[nth]?.fields.map((one) => "kind" in one && [one.name, one.kind]);
    expect(fieldsOf(0)).toEqual([
      ["address", "text"],
      ["aliases", "tokens"],
    ]);
    // Not as the document has them: what counts for everybody stands first.
    expect(fieldsOf(1)).toEqual([
      ["second_factor", "yes"],
      ["owner_passwords_only", "yes"],
    ]);
    expect(plan?.words["errors.address_passkeys_stop_count"]).toContain("passkeys stop");
    expect(plan?.calls["signin.address.save"]?.access).toEqual({ class: "scoped", right: "owner" });
  });

  const SWITCH = { type: "boolean" };
  const NAMES = { type: "array", items: TEXT, maxItems: 64 };
  const LOGIN = {
    certificate: { type: "string", maxLength: 16384 },
    check_hourly: SWITCH,
    client_id: TEXT,
    enabled: SWITCH,
    issuer: TEXT,
    name: TEXT,
  };
  const SHARED = {
    admit: NAMES,
    group_rights: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["group", "rights"],
        properties: { group: { ...TEXT, "x-min-bytes": 1 }, rights: NAMES },
      },
    },
    groups_claim: TEXT,
    new_accounts: SWITCH,
    rights: NAMES,
    sync_rights: SWITCH,
  };
  /** The names of the form's fields, those below a heading behind its name. */
  const drawn = (section: SectionPlan | undefined): readonly unknown[] =>
    (section?.fields ?? []).map((part) =>
      "group" in part
        ? [part.group.split(".").at(-1), part.fields.map(({ name }) => name)]
        : part.name,
    );

  it("of the login service and the mail server ask for the rest once they are switched on", () => {
    const { faults, plan } = checked("machines", (app) => {
      withSection(app, "provider", {
        of: "signin",
        value: { ...LOGIN, ...SHARED },
        secrets: ["client_secret"],
        warns: ["provider_people_locked_out", "provider_admits_everybody"],
        tests: {},
      });
      app.api.components.schemas.Encryption = {
        type: "string",
        enum: ["tls", "starttls", "none"],
      };
      withSection(app, "mail", {
        of: "signin",
        value: {
          certificate: LOGIN.certificate,
          enabled: SWITCH,
          encryption: { $ref: "#/components/schemas/Encryption" },
          from: TEXT,
          host: TEXT,
          port: { type: "integer", minimum: 1, maximum: 65535 },
          username: TEXT,
        },
        secrets: ["password"],
        tests: { to: TEXT },
      });
    });
    expect(faults.filter(({ note }) => note !== true)).toEqual([]);
    const [login, mail] = plan?.signin ?? [];
    expect([login?.name, login?.test, mail?.name, mail?.test]).toEqual([
      "provider",
      true,
      "mail",
      "to",
    ]);
    expect(drawn(login)).toEqual([
      "enabled",
      "issuer",
      "client_id",
      "client_secret",
      "name",
      "certificate",
      "check_hourly",
      ["people", ["admit", "groups_claim", "new_accounts"]],
      ["permissions", ["rights", "group_rights", "sync_rights"]],
    ]);
    expect(drawn(mail)).toEqual([
      "enabled",
      "host",
      "encryption",
      "port",
      "from",
      "username",
      "password",
      "certificate",
    ]);
    const on = [{ value: { from: "field", at: "/enabled" }, is: true }];
    for (const part of [...(login?.fields ?? []), ...(mail?.fields ?? [])]) {
      expect(part.when).toEqual("name" in part && part.name === "enabled" ? undefined : on);
    }
    // The document does not know an app's permissions, so access's client reads them.
    const group = login?.fields.at(-1);
    const [own, groups] = group !== undefined && "group" in group ? group.fields : [];
    const read = { call: "auth.rights", args: [], value: "/name", text: "/label" };
    expect(own).toMatchObject({ kind: "choices", read });
    expect(groups).toMatchObject({
      kind: "rows",
      fields: [{ kind: "text" }, { kind: "choices", read }],
    });
    expect(plan?.calls["auth.rights"]).toBeUndefined();
    // A certificate has many lines, and a field of one line would lose them.
    expect(mail?.fields.at(-1)).toMatchObject({ name: "certificate", lines: 6, format: "code" });
  });

  it("have the fields that the app has, and below them what a newer server has beside", () => {
    const { faults, plan } = checked("machines", (app) => {
      const row = SHARED.group_rights.items;
      const properties = { ...row.properties, until: TEXT };
      const group_rights = {
        type: "array",
        items: { ...row, properties, required: Object.keys(properties) },
      };
      withSection(app, "provider", {
        of: "signin",
        value: { ...LOGIN, group_rights, brand_new: TEXT },
      });
      app.words.fields = {
        ...app.words.fields,
        "signin.provider.save.brand_new": "New",
        "signin.provider.save.group_rights.until": "Until",
      };
    });
    expect(faults.filter(({ note }) => note !== true)).toEqual([]);
    expect(drawn(plan?.signin?.[0])).toEqual([
      "enabled",
      "issuer",
      "client_id",
      "name",
      "certificate",
      "check_hourly",
      ["permissions", ["group_rights"]],
      "brand_new",
    ]);
    expect(plan?.signin?.[0]?.fields.at(-1)?.when).toBeDefined();
  });

  it.each(["signin", "settings"] as const)(
    "of the way into the app stand under Security as %s.reach, and their warnings lead there",
    (of) => {
      const { faults, plan } = checked("machines", (app) => {
        const paths = { type: "string", maxLength: 4095 };
        const names = { type: "array", items: { type: "string" }, maxItems: 64 };
        withSection(app, "reach", {
          of,
          right: "owner",
          value: {
            trusted_proxies: names,
            monitoring_names: names,
            certificate_path: paths,
            key_path: paths,
          },
          warns: ["reach_gateway_trusted", "reach_network_trusted"],
        });
        app.words.conditions = {};
      });
      expect(faults.filter(({ note }) => note !== true)).toEqual([]);
      expect(plan?.sections).toBeUndefined();
      expect(plan?.signin).toMatchObject([
        {
          name: "reach",
          fields: [
            { name: "trusted_proxies" },
            { name: "certificate_path" },
            { name: "key_path" },
            { name: "monitoring_names" },
          ],
        },
      ]);
      expect(plan?.signin?.[0]?.of).toBe(of === "signin" ? of : undefined);
      expect(plan?.words[plan.signin?.[0]?.label ?? ""]).toBe(
        "Proxies, certificate and monitoring",
      );
      expect(plan?.conditions["trusted_proxies_refused"]?.go).toEqual({
        page: "settings",
        with: {
          section: { from: "is", value: "security" },
          item: { from: "is", value: "trusted_proxies" },
        },
      });
      expect(plan?.conditions["second_factor_off"]).toBeUndefined();
    },
  );

  it("have a way from each condition to the field that puts it right, where that field is", () => {
    const itemsOf = (change: (app: Sample) => void): Readonly<Record<string, unknown>> => {
      const { plan } = checked("machines", (app) => {
        for (const [name, value] of Object.entries({
          reach: { trusted_proxies: TEXT, certificate_path: TEXT, key_path: TEXT },
          address: { address: TEXT, aliases: TEXT },
          factors: { second_factor: { type: "boolean" } },
          provider: LOGIN,
          mail: { enabled: SWITCH, host: TEXT },
        })) {
          withSection(app, name, { of: "signin", value });
        }
        app.words.conditions = {};
        change(app);
      });
      return Object.fromEntries(
        Object.entries(plan?.conditions ?? {}).flatMap(([code, { go }]) => {
          const { section, item } = (go?.with ?? {}) as Record<string, { value?: unknown }>;
          return section?.value === "security" ? [[code, item?.value]] : [];
        }),
      );
    };
    const reach = {
      trusted_proxies_refused: "trusted_proxies",
      trusted_proxies_unverifiable: "trusted_proxies",
      proxy_not_named: "trusted_proxies",
      tls_files_expiring: "certificate_path",
      tls_files_failing: "certificate_path",
    };
    const factors = {
      second_factor_off: "second_factor",
      second_factor_off_outside: "second_factor",
    };
    const address = {
      host_list_empty: "address",
      host_list_refused: "aliases",
      host_setting_refused: "aliases",
    };
    const outside = {
      login_service_unreachable: "issuer",
      login_service_silent: "issuer",
      login_service_not_asked: "check_hourly",
      mail_failing: "host",
    };
    expect(itemsOf(() => undefined)).toEqual({ ...reach, ...address, ...factors, ...outside });
    // Nobody can read this one, so it has no form.
    expect(
      itemsOf((app) => {
        delete app.api.paths["/api/signin/address"].get;
      }),
    ).toEqual({ ...reach, ...factors, ...outside });
  });

  it("that ui draws elsewhere are named by no app", () => {
    const { says } = settingsOf((app) => {
      withSection(app, "reach", { value: { trusted_proxies: { type: "array", items: TEXT } } });
      app.app.settings = { reach: {} };
    });
    expect(says).toEqual([
      '/settings/reach: ui draws "reach" by itself, under "Security": take it out here',
    ]);
  });

  it("can be led to", () => {
    const lead = (section: string) => (app: Sample) => {
      withSection(app, "log", { value: { on: { type: "boolean" } } });
      app.words.fields = { ...app.words.fields, "settings.log.save.on": "On" };
      app.app.errors = {};
      const [page] = Object.values(app.pages);
      page.acts = [{ go: { page: "settings", with: { section: { is: section } } } }];
    };
    const wrong = (section: string): readonly string[] =>
      settingsOf(lead(section)).says.filter((one) => one.includes("no section"));
    expect(wrong("log")).toEqual([]);
    expect(wrong("logs")).toEqual([
      expect.stringContaining('the settings have no section "logs", only general, about, log'),
    ]);
  });
});

describe("a field of a section", () => {
  it.each<[string, string, object, object]>([
    ["a text", "title", TEXT, { kind: "text", needed: true, most: 64 }],
    ["a text that may be empty", "title", { type: "string" }, { kind: "text", empty: "" }],
    [
      "an address",
      "base_url",
      { type: "string", format: "uri" },
      { kind: "text", format: "url", empty: "" },
    ],
    [
      "a mail address",
      "to",
      { type: "string", format: "email" },
      { kind: "text", format: "email", empty: "" },
    ],
    ["yes or no", "enabled", { type: "boolean" }, { kind: "yes", empty: false }],
    [
      "a number, with the unit its name says",
      "runs_days",
      { type: "integer", minimum: 0, maximum: 3650 },
      { kind: "number", needed: true, min: 0, max: 3650, unit: "days" },
    ],
    [
      "a number without a limit",
      "count",
      { type: "integer", minimum: -9007199254740991, maximum: 9007199254740991 },
      { kind: "number", needed: true },
    ],
    [
      "a length of time",
      "wait_ms",
      { type: "integer", minimum: 0 },
      { kind: "amount", of: "ms", unit: "min", min: 0 },
    ],
    ["a size", "room_bytes", { type: "integer" }, { kind: "amount", of: "bytes", unit: "GB" }],
    ["processors", "milli_cpus", { type: "integer" }, { kind: "amount", of: "milli", unit: "" }],
    ["a time zone", "time_zone", TEXT, { kind: "choice", zones: true, needed: true }],
    [
      "several texts whose order counts",
      "hosts",
      { type: ["array", "null"], items: { type: "string" }, maxItems: 9 },
      { kind: "tokens", ordered: true, most: 9, empty: [] },
    ],
    [
      "a set of texts",
      "hosts",
      { type: "array", items: { type: "string" }, uniqueItems: true, minItems: 1 },
      { kind: "tokens", needed: true },
    ],
  ])("is drawn as %s", (_, name, schema, wanted) => {
    const { says, field } = drawn(name, schema);
    expect(says).toEqual([]);
    expect(field).toMatchObject(wanted);
    for (const key of ["ordered", "needed", "empty", "min", "max"]) {
      expect(Object.hasOwn(field ?? {}, key), key).toBe(
        Object.hasOwn(wanted, key) || (key === "needed" && "of" in wanted),
      );
    }
  });

  it("is left out of what is sent where the API can do without it", () => {
    const { field } = drawn("title", { type: "string" }, { optional: true });
    expect(field).toEqual({ kind: "text", name: "title", label: ofPool("fields", "title") });
  });

  it("is a choice of a fixed list, or several of a set", () => {
    const schema = { type: "string", enum: ["low", "high"] };
    const words = { values: { Room: { low: "Little", high: "Much" } } };
    const one = drawn("room", schema);
    expect(one.says).toEqual([
      expect.stringContaining('the list of "fields.settings.pool.save.room" has no name'),
    ]);
    const { says, sections } = settingsOf((app) => {
      app.api.components.schemas.Room = schema;
      const ref = { $ref: "#/components/schemas/Room" };
      withSection(app, "pool", {
        value: { room: ref, rooms: { type: "array", items: ref, uniqueItems: true } },
      });
      Object.assign(app.words.pages, { "settings.pool": "Pool" });
      app.words.values = { ...app.words.values, ...words.values };
      app.words.fields = {
        ...app.words.fields,
        "settings.pool.save.room": "Room",
        "settings.pool.save.rooms": "Rooms",
      };
    });
    expect(says).toEqual([]);
    const choices = ["low", "high"].map((value) => ({ value, words: `values.Room.${value}` }));
    expect(sections?.[0]?.fields).toMatchObject([
      { kind: "choice", needed: true, choices },
      { kind: "choices", empty: [], choices },
    ]);
  });

  it("is a secret, named beside the values, long where app.json gives it lines", () => {
    const { says, sections } = settingsOf((app) => {
      withSection(app, "mail", { value: { host: TEXT }, secrets: ["password", "certificate"] });
      app.app.settings = {
        mail: { fields: ["host", "password", { name: "certificate", lines: 8 }] },
      };
      app.words.pages["settings.mail"] = "Mail";
      app.words.fields = {
        ...app.words.fields,
        ...Object.fromEntries(
          ["host", "password", "certificate"].map((one) => [`settings.mail.save.${one}`, one]),
        ),
      };
    });
    expect(says).toEqual([]);
    expect(sections?.[0]?.fields.slice(1)).toEqual([
      { kind: "secret", name: "password", label: "fields.settings.mail.save.password" },
      {
        kind: "secret",
        long: true,
        name: "certificate",
        label: "fields.settings.mail.save.certificate",
      },
    ]);
  });

  it("can be a secret alone, in a section with no other value", () => {
    const { says, sections } = settingsOf((app) => {
      withSection(app, "tmdb", { value: {}, secrets: ["api_key"] });
      app.words.pages["settings.tmdb"] = "TMDB";
      app.words.fields = { ...app.words.fields, "settings.tmdb.save.api_key": "API key" };
    });
    expect(says).toEqual([]);
    expect(sections?.[0]?.fields).toMatchObject([{ kind: "secret", name: "api_key" }]);
  });

  it("is named by its path where it stands in an object", () => {
    const limits = {
      type: "object",
      required: ["memory_bytes"],
      properties: { memory_bytes: { type: "integer" }, note: { type: "string" } },
    };
    const { says, sections } = settingsOf((app) => {
      withSection(app, "pool", { value: { limits } });
      app.words.pages["settings.pool"] = "Pool";
      app.words.fields = {
        ...app.words.fields,
        "settings.pool.save.limits": { memory_bytes: "Memory", note: "Note" },
      };
    });
    expect(says).toEqual([]);
    expect(sections?.[0]?.fields).toMatchObject([
      { name: "limits.memory_bytes", kind: "amount", needed: true },
      { name: "limits.note", kind: "text" },
    ]);
  });

  it("is a list of things with fields of their own, told apart by their id", () => {
    const site = {
      type: "object",
      required: ["id", "address"],
      properties: { id: { type: "string" }, address: TEXT, weight: { type: "integer" } },
    };
    const fields = {
      "": "Sites",
      address: "Address",
      weight: "Weight",
    };
    const { says, field } = drawn(
      "sites",
      { type: "array", items: site, maxItems: 5 },
      {
        words: {
          fields: { "settings.pool.save.sites": fields },
          one: { "settings.pool.save.sites": "Site" },
          add: { "settings.pool.save.sites": "Add a site" },
        },
        file: { fields: ["weight", "address"] },
      },
    );
    expect(says).toEqual([]);
    expect(field).toMatchObject({
      kind: "rows",
      key: "id",
      keyed: true,
      ordered: true,
      most: 5,
      one: ofPool("one", "sites"),
      add: ofPool("add", "sites"),
      fields: [
        { name: "weight", kind: "number" },
        { name: "address", kind: "text", label: "fields.settings.pool.save.sites.address" },
      ],
    });
  });

  it("takes from app.json what its type cannot say", () => {
    const say = (name: string, schema: object, file: object) => drawn(name, schema, { file });
    expect(say("note", TEXT, { lines: 4, as: "code" }).field).toMatchObject({
      lines: 4,
      format: "code",
    });
    expect(say("wait_ms", { type: "integer" }, { unit: "s" }).field).toMatchObject({ unit: "s" });
    expect(say("wait_ms", { type: "integer" }, { unit: "GB" }).says).toEqual([
      '/settings/pool/fields/0/unit: "wait_ms" has no unit "GB", only d, h, min, s, ms',
    ]);
    expect(say("enabled", { type: "boolean" }, { lines: 4 }).says).toEqual([
      '/settings/pool/fields/0/lines: "enabled" is drawn as "yes", which has no "lines"',
    ]);
  });

  it("stands under a heading, and only when another one says so", () => {
    const { says, sections } = settingsOf((app) => {
      withSection(app, "mail", { value: { on: { type: "boolean" }, host: { type: "string" } } });
      app.app.settings = {
        mail: {
          fields: [
            "on",
            {
              group: "server",
              folded: true,
              when: { field: "/on", is: true },
              fields: [{ name: "host", when: { field: "/on", is: true } }],
            },
          ],
        },
      };
      app.words.pages["settings.mail"] = "Mail";
      app.words.fields = {
        ...app.words.fields,
        "settings.mail.save.on": "On",
        "settings.mail.save.host": "Host",
      };
      app.words.groups = { "settings.mail.save.server": { "": "Server", help: "Of the mails." } };
    });
    const when = [{ value: { from: "field", at: "/on" }, is: true }];
    expect(says).toEqual([]);
    expect(sections?.[0]?.fields[1]).toMatchObject({
      group: "groups.settings.mail.save.server",
      help: "groups.settings.mail.save.server.help",
      folded: true,
      when,
      fields: [{ name: "host", when }],
    });
  });

  it("is a fault where nothing draws it, never a line of text", () => {
    const why = (schema: object): readonly string[] => drawn("it", schema).says;
    expect(why({ type: "object", additionalProperties: { type: "string" } })).toEqual([
      '/settings/pool/fields: "it" is an object whose names are not known, and a form has no field for that',
    ]);
    expect(why({ type: "string", format: "date-time" })).toEqual([
      '/settings/pool/fields: "it" is a time, and a form has no field for that',
    ]);
    expect(why({ type: "array", items: { type: "integer" } })).toEqual([
      '/settings/pool/fields: "it" is a list of the kind integer, and a form has no field for that',
    ]);
    expect(why({ type: "array", items: { type: "string", enum: ["a", "b"] } })).toEqual([
      expect.stringContaining("is a list of choices whose order counts"),
    ]);
    expect(why({})).toEqual([
      '/settings/pool/fields: "it" is of no kind, and a form has no field for that',
    ]);
  });

  it("may be null where the API says so, and is then no fault and no other value", () => {
    const maybe = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
    const field = (name: string, schema: object) => drawn(name, maybe(schema)).field;
    expect(field("title", TEXT)).toEqual({
      ...{ kind: "text", most: 64, empty: null },
      ...{ name: "title", label: ofPool("fields", "title") },
    });
    expect(field("runs", { type: "integer" })).toMatchObject({ kind: "number", empty: null });
    expect(field("runs", { type: "integer" })).not.toHaveProperty("needed");
    expect(field("on", { type: "boolean" })).toMatchObject({ kind: "yes", empty: null });
    const { says, sections } = settingsOf((app) => {
      app.api.components.schemas.Room = { type: "string", enum: ["low", "high"] };
      withSection(app, "pool", { value: { room: maybe({ $ref: "#/components/schemas/Room" }) } });
      app.words.pages["settings.pool"] = "Pool";
      app.words.values = { ...app.words.values, Room: { low: "Little", high: "Much" } };
      app.words.fields = { ...app.words.fields, "settings.pool.save.room": "Room" };
    });
    expect(says).toEqual([]);
    expect(sections?.[0]?.fields[0]).toMatchObject({ kind: "choice", empty: null });
    expect(sections?.[0]?.fields[0]).not.toHaveProperty("needed");
  });

  it("is a fault as an object, or in a list of them, that has no fixed members", () => {
    const why = (schema: object, more: Parameters<typeof drawn>[2] = {}): readonly string[] =>
      drawn("it", schema, more).says.map((one) => /is (.*), and a form/u.exec(one)?.[1] ?? one);
    const map = { type: "object", additionalProperties: { type: "string" } };
    const plain = { type: "object", properties: { a: TEXT }, required: ["a"] };
    const union = { oneOf: [plain, { ...plain, properties: { b: TEXT } }] };
    expect(why(union)).toEqual(["one of several shapes"]);
    expect(why(plain, { optional: true })).toEqual(["an object that can be left out"]);
    expect(why({ type: "object", properties: {} })).toEqual(["an object with nothing in it"]);
    expect(why({ anyOf: [plain, { type: "null" }] })).toEqual(["an object that can be left out"]);
    expect(why({ type: "array", items: map })).toEqual([
      "a list, and each thing in it is an object whose names are not known",
    ]);
    expect(why({ type: "array", items: union })).toEqual([
      "a list, and each thing in it is one of several shapes",
    ]);
    const { says } = settingsOf((app) => {
      withSection(app, "log", { value: {} });
      const { put } = app.api.paths["/api/settings/log"];
      put.requestBody.content["application/json"].schema.properties.value = map;
    });
    expect(says).toEqual([
      expect.stringContaining('the value of "settings.log.save" is an object whose names'),
    ]);
  });

  it("is a fault in a list where a new row could never be saved", () => {
    const rows = (properties: object, fields?: readonly object[]): readonly string[] =>
      drawn(
        "sites",
        { type: "array", items: { type: "object", required: Object.keys(properties), properties } },
        {
          words: {
            fields: { "settings.pool.save.sites": { "": "Sites", on: "On", address: "Address" } },
            one: { "settings.pool.save.sites": "Site" },
            add: { "settings.pool.save.sites": "Add a site" },
          },
          ...(fields && { file: { fields } }),
        },
      ).says;
    const id = { type: "integer" };
    const on = { type: "boolean" };
    expect(rows({ id, address: TEXT, on })[0]).toContain(
      "a list of things whose id cannot be empty",
    );
    expect(rows({ id: { type: "string", enum: ["a", "b"] }, address: TEXT, on })[0]).toContain(
      "a list of things whose id cannot be empty",
    );
    const when = { field: "/on", is: true };
    expect(rows({ on, address: TEXT }, [{ name: "on" }, { name: "address", when }])).toEqual([
      expect.stringContaining('"address" is needed in each row, so it cannot be hidden'),
    ]);
    expect(
      rows({ on, address: TEXT }, [{ name: "on" }, { group: "more", fields: ["address"] }]).at(-1),
    ).toMatch(/a field needs "name"|has no "group"/u);
  });

  it("is missed where app.json leaves it out, names it twice or names another", () => {
    const { says } = settingsOf((app) => {
      withSection(app, "pool", { value: { name: TEXT, size: { type: "integer" } } });
      app.app.settings = { pool: { fields: ["name", "name", "colour"] } };
      app.words.pages["settings.pool"] = "Pool";
      app.words.fields = { ...app.words.fields, "settings.pool.save.name": "Name" };
    });
    expect(says).toEqual([
      '/settings/pool/fields: "settings.pool.save" takes "size", and no field shows it',
      '/settings/pool/fields/1: "name" stands here twice',
      '/settings/pool/fields/2: "settings.pool.save" takes no "colour"; it takes name, size',
    ]);
  });
});
