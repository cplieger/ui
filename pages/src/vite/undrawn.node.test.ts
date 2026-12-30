import { describe, expect, it } from "vitest";

import { checked, SAMPLES, type Sample, type SampleName } from "../check/test-helpers/samples.ts";
import { leftOut, undrawn } from "./undrawn.ts";

const lines = (name: SampleName, change?: (app: Sample) => void): readonly string[] => {
  const { faults, plan } = checked(name, change);
  if (plan === undefined) {
    throw new Error(faults.map((one) => `${one.file} ${one.at}: ${one.why}`).join("\n"));
  }
  return undrawn(plan);
};

describe("what is not drawn yet", () => {
  it.each(SAMPLES)("%s needs nothing of it", (name) => {
    expect(lines(name)).toEqual([]);
  });

  it("tells what is left out without harm", () => {
    const { plan } = checked("films");
    expect(leftOut(plan!)).toEqual(
      expect.arrayContaining(["pages/entry.json /stands: it opens as a whole page for now"]),
    );
  });

  it("knows a name that an app has given from an option", () => {
    const found = lines("tasks", (app) => {
      const page = app.pages["task"];
      page.pieces.tools = page.pieces.needs;
      page.pieces.piece = page.pieces.dependants;
      delete page.pieces.needs;
      delete page.pieces.dependants;
      page.zones.of[1].main.of = ["body", "tools", "piece"];
    });
    expect(found).toEqual([]);
  });

  it("names a reading that waits for a press", () => {
    const found = lines("films", (app) => {
      app.pages["library"].data.counts.on = "press";
    });
    expect(found).toEqual(["pages/library.json /data/counts/on: this cannot be drawn yet"]);
  });

  it("names a page that only opens from another", () => {
    const found = lines("films", (app) => {
      delete app.pages["entry"].at;
    });
    expect(found).toEqual(["pages/entry.json /stands: this cannot be drawn yet"]);
  });

  it("names a button over a list, and a list that can be drawn in two ways", () => {
    const found = lines("tasks", (app) => {
      const { needs } = app.pages["task"].pieces;
      needs.tools = [{ go: { page: "tasks" } }];
      needs.as = ["rows", "tree"];
      needs.parent = "/id";
      app.words.acts["go.tasks"] = "All tasks";
    });
    expect(found).toEqual(
      expect.arrayContaining([
        "pages/task.json /pieces/needs/tools: this cannot be drawn yet",
        "pages/task.json /pieces/needs/as: this cannot be drawn yet",
      ]),
    );
  });
});
