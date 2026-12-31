import { describe, expect, it } from "vitest";

import { checked, SAMPLES, type Sample, type SampleName } from "./test-helpers/samples.ts";

const YET = "this cannot be drawn yet";

/** The places of `name` that are not drawn yet, and those left out. */
const said = (
  name: SampleName,
  change?: (app: Sample) => void,
): { readonly waits: readonly string[]; readonly notes: readonly string[] } => {
  const { faults, plan } = checked(name, change);
  const waits = faults.filter((one) => one.note !== true);
  expect(waits.filter(({ why }) => !why.endsWith("cannot be drawn yet"))).toEqual([]);
  expect(plan === undefined).toBe(waits.length > 0);
  const line = ({ file, at, why }: (typeof faults)[number]): string =>
    `${file} ${at}${why === YET ? "" : `: ${why}`}`;
  return { waits: waits.map(line), notes: faults.filter((one) => one.note === true).map(line) };
};

describe("what is not drawn yet", () => {
  it.each(SAMPLES)("%s needs nothing of it", (name) => {
    expect(said(name).waits).toEqual([]);
  });

  it("has no home in an app where people sign in", () => {
    const { waits } = said("tasks", (app) => {
      app.app.home = "@cplieger/moon/page";
      app.api.paths["/api/auth/state"] = { get: { operationId: "auth.state" } };
    });
    expect(waits).toContain("app.json /home: a home in an app with accounts cannot be drawn yet");
  });

  it("tells what is left out without harm", () => {
    expect(said("films").notes).toEqual(
      expect.arrayContaining(["pages/entry.json /stands: it opens as a whole page for now"]),
    );
    const { notes } = said("films", ({ app }) => {
      app.errors.finding_changed.go = "library";
    });
    expect(notes).toContain(
      "app.json /errors/finding_changed/go: the way to that page is not shown yet",
    );
  });

  it("knows a name that an app has given from an option", () => {
    const { waits } = said("tasks", (app) => {
      const page = app.pages["task"];
      page.pieces.tools = page.pieces.needs;
      page.pieces.piece = page.pieces.dependants;
      delete page.pieces.needs;
      delete page.pieces.dependants;
      page.zones.of[1].main.of = ["body", "tools", "piece"];
    });
    expect(waits).toEqual([]);
  });

  it("names a reading that waits for a press", () => {
    const { waits } = said("films", (app) => {
      app.pages["library"].data.counts.on = "press";
    });
    expect(waits).toEqual(["pages/library.json /data/counts/on"]);
  });

  it("names a page that only opens from another", () => {
    const { waits } = said("films", (app) => {
      delete app.pages["entry"].at;
    });
    expect(waits).toEqual(["pages/entry.json /stands"]);
  });

  it("names a button over a list, and a list that can be drawn in two ways", () => {
    const { waits } = said("tasks", (app) => {
      const { needs } = app.pages["task"].pieces;
      needs.tools = [{ go: { page: "tasks" } }];
      needs.as = ["rows", "tree"];
      needs.parent = "/id";
      app.words.acts["go.tasks"] = "All tasks";
    });
    expect(waits).toEqual(
      expect.arrayContaining([
        "pages/task.json /pieces/needs/tools",
        "pages/task.json /pieces/needs/as",
      ]),
    );
  });

  it.each(["rows", ["table", "rows"]])("names a table that is to be %j", (as) => {
    const { waits } = said("films", (app) => {
      Object.assign(app.pages["library"].pieces.table, { as, row: { title: "/title" } });
    });
    expect(waits).toEqual(["pages/library.json /pieces/table/as"]);
  });

  it.each(["picture", "markdown"])("names a title that is a %s", (show) => {
    const { waits } = said("reviews", (app) => {
      app.pages["pull"].title.show = show;
    });
    expect(waits).toEqual(["pages/pull.json /title/show"]);
  });

  it("takes Markdown in a text of any name", () => {
    const { waits } = said("reviews", (app) => {
      const page = app.pages["pull"];
      page.pieces["film-note"] = page.pieces.text;
      delete page.pieces.text;
      page.zones.main = "film-note";
    });
    expect(waits).toEqual([]);
  });

  it("names a way to a page of ui, from the menu, a head and a page", () => {
    const { waits } = said("tasks", (app) => {
      app.pages["task"].pieces.needs.go = { page: "settings" };
      app.pages["task"].pieces.head.back = { page: "settings" };
      app.app.menu.push({ page: "settings", icon: "settings" });
    });
    expect(waits).toEqual([
      expect.stringMatching(/^app\.json \/menu\/\d: "settings" is a page of ui/),
      "pages/task.json /pieces/head/back",
      "pages/task.json /pieces/needs/go",
    ]);
  });
});
