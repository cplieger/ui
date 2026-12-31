import { describe, expect, it } from "vitest";

import { checked, type Sample } from "./test-helpers/samples.ts";
import { withSection } from "./test-helpers/settings.ts";

/** Gives the app calls that need no more than their names here. */
const withCalls = (
  app: Sample,
  calls: Readonly<Record<string, readonly [string, string]>>,
): void => {
  for (const [name, [path, scope]] of Object.entries(calls)) {
    const method = /state|changes/u.test(name) ? "get" : "post";
    app.api.paths[path] = {
      [method]: { operationId: name, "x-access": { class: "scoped", scope }, responses: {} },
    };
  }
  app.client += '\nconst settingsChangesCodes = ["internal_error"] as const;\n';
};
const HOURS = { type: "integer", minimum: 0, maximum: 23 };
const COUNT = { type: "integer", minimum: 0, maximum: 1000 };
const backups = (app: Sample): void => {
  withCalls(app, {
    "backups.state": ["/api/backups/state", "view"],
    "backups.make": ["/api/backups/make", "backup"],
    "backups.restore": ["/api/backups/restore", "restore"],
    "backups.settings": ["/api/backups/settings", "restore"],
  });
  withSection(app, "backups", {
    value: { hour: HOURS, nightly: COUNT, by_hand: COUNT, by_key: COUNT },
  });
};
const planned = (change: (app: Sample) => void) => {
  const { faults, plan } = checked("machines", change);
  return { says: faults.filter(({ note }) => note !== true), plan };
};

describe("the data of an app, in its settings", () => {
  it("is the backups below their path, with the right of each call, and ui's words for their form", () => {
    const { says, plan } = planned((app) => {
      backups(app);
      app.words.backups = { notes: "notes", "mail.password": "the password of the mail server" };
    });
    expect(says).toEqual([]);
    expect(plan?.data).toMatchObject({
      backups: {
        path: "/api/backups",
        rights: { state: "view", make: "backup", restore: "restore", settings: "restore" },
        kept: { name: "backups", check: true },
      },
    });
    expect(plan?.data?.backups?.kept?.fields.map((one) => "name" in one && one.name)).toEqual([
      "hour",
      "nightly",
      "by_hand",
      "by_key",
    ]);
    expect(plan?.sections).toBeUndefined();
    expect(plan?.data).not.toHaveProperty("changes");
    expect(plan?.words["backups.mail.password"]).toBe("the password of the mail server");
    expect(plan?.words["fields.settings.backups.save.hour"]).toBe("Hour of the nightly backup");
  });

  it("is who has changed which settings, where the API says it", () => {
    const { says, plan } = planned((app) => {
      withCalls(app, { "settings.changes": ["/api/settings/changes", "view"] });
    });
    expect(says).toEqual([]);
    expect(plan?.data).toEqual({ changes: true });
    expect(plan?.calls["settings.changes"]).toMatchObject({
      reads: true,
      access: { right: "view" },
    });
  });

  it("is not there where the API has neither, and no way leads to it then", () => {
    const lead = (app: Sample): void => {
      const [page] = Object.values(app.pages);
      page.acts = [{ go: { page: "settings", with: { section: { is: "data" } } } }];
    };
    const wrong = (change: (app: Sample) => void): readonly string[] =>
      planned((app) => {
        change(app);
        lead(app);
      }).says.flatMap(({ why }) => (why.includes("no section") ? [why] : []));
    expect(planned(() => undefined).plan).not.toHaveProperty("data");
    expect(wrong(() => undefined)).toHaveLength(1);
    expect(wrong(backups)).toEqual([]);
  });

  it("is where the sign leads when a backup is late, unless the app says another way", () => {
    const row = {
      type: "object",
      properties: { code: { type: "string", "x-extensible-enum": ["backup_late", "disk_low"] } },
    };
    const answer = { type: "object", properties: { conditions: { type: "array", items: row } } };
    const { plan } = planned((app) => {
      backups(app);
      app.api.paths["/api/status"] = {
        get: {
          operationId: "status.get",
          responses: { 200: { content: { "application/json": { schema: answer } } } },
        },
      };
      app.client += '\nconst statusGetCodes = ["internal_error"] as const;\n';
      app.words.conditions = { disk_low: "The disk is nearly full." };
    });
    expect(plan?.conditions).toEqual({
      backup_late: {
        go: { page: "settings", with: { section: { from: "is", value: "data" } } },
      },
    });
    expect(plan?.words["conditions.backup_late"]).toBe("The nightly backup is late.");
  });
});
