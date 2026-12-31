import { describe, expect, it } from "vitest";

import { checked } from "../check/test-helpers/samples.ts";
import { withSection } from "../check/test-helpers/settings.ts";
import { homeEntryOf } from "./entry.ts";

const scriptOf = (isNew: boolean): string => {
  const { plan } = checked("machines", (app) => {
    withSection(app, "log", { value: { on: { type: "boolean" } } });
    app.words.fields = { ...app.words.fields, "settings.log.save.on": "On" };
    if (isNew) {
      app.app.first_start = { steps: ["log"] };
      app.words.first_start = { end: "Now." };
    }
  });
  const home = { module: "moon/page.js", calls: [], with: {} };
  const app = { plan, home } as unknown as Parameters<typeof homeEntryOf>[0];
  return homeEntryOf(app, { client: "/client.ts" } as Parameters<typeof homeEntryOf>[1], "/w.js");
};

describe("the script of a home that is a program", () => {
  it("asks what the app lacks where app.json has a first start", () => {
    const script = scriptOf(true);
    expect(script).toContain('import { settingsSectionsEndpoint } from "/client.ts";');
    expect(script).toContain('first: { steps: ["log"], sections: settingsSectionsEndpoint },');
  });

  it("asks nothing where it has none", () => {
    expect(scriptOf(false)).not.toContain("settingsSections");
  });
});
