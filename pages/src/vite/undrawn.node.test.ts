import { describe, expect, it } from "vitest";

import { checked, SAMPLES, type Sample, type SampleName } from "../check/test-helpers/samples.ts";
import { undrawn } from "./undrawn.ts";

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
