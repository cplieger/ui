import { describe, expect, it } from "vitest";

import { checked, type Sample } from "./test-helpers/samples.ts";
import { withSection } from "./test-helpers/settings.ts";

const planned = (change: (app: Sample) => void) => {
  const { faults, plan } = checked("machines", (app) => {
    withSection(app, "log", { value: { on: { type: "boolean" } } });
    app.words.fields = { ...app.words.fields, "settings.log.save.on": "On" };
    change(app);
  });
  return { says: faults.flatMap(({ at, why, note }) => (note ? [] : [`${at}: ${why}`])), plan };
};

describe("the first start of an app", () => {
  it("is the sections it names, with the words for the last page and why each is needed", () => {
    const { says, plan } = planned((app) => {
      app.app.first_start = { steps: ["log"] };
      app.words.first_start = { end: "The first run begins now.", why: { log: "It is needed." } };
    });
    expect(says).toEqual([]);
    expect(plan?.first).toEqual({
      steps: ["log"],
      why: { log: "first_start.why.log" },
      end: "first_start.end",
    });
    expect(plan?.words["first_start.end"]).toBe("The first run begins now.");
  });

  it("brings a backup back where the API can, and says the command and how to mount a folder", () => {
    const command = "docker exec app app admin setup-token";
    const { says, plan } = planned((app) => {
      app.app.first_start = { steps: ["log"], command, mount: "-v /mnt/nas:/backups/nas" };
      app.words.first_start = { end: "Now." };
      app.api.paths["/api/auth/state"] = { get: { operationId: "auth.state" } };
      app.api.paths["/api/backups/setup/state"] = { get: { operationId: "backups.setup.state" } };
      app.api.paths["/api/backups/settings"] = { post: { operationId: "backups.settings" } };
    });
    expect(says).toEqual([]);
    expect(plan?.first).toMatchObject({
      command,
      backups: { path: "/api/backups/setup", alone: true, mount: "-v /mnt/nas:/backups/nas" },
    });
  });

  it("is a fault with a section the app does not have or that is there twice, without its last word, or with what nobody needs", () => {
    const { says } = planned((app) => {
      app.app.first_start = { steps: ["log", "sonarr", "log"], command: "app token", mount: "-v" };
    });
    expect(says).toEqual([
      '/first_start: no word "first_start.end"',
      '/first_start: the app has no section "sonarr" in its settings, only log',
      '/first_start: the section "log" stands there twice',
      "/first_start/command: the app has no accounts, so nobody is asked for a code",
      "/first_start/mount: the API brings no backup back at the first start, so none is mounted",
    ]);
  });

  it("is not there where app.json says nothing of it, a fault where a backup could come back", () => {
    expect(planned(() => undefined).plan).not.toHaveProperty("first");
    const { says } = planned((app) => {
      app.api.paths["/api/backups/setup/state"] = { get: { operationId: "backups.setup.state" } };
    });
    expect(says).toEqual([
      "/first_start: a new app can begin with a backup, so say here which sections it asks for",
    ]);
  });
});
