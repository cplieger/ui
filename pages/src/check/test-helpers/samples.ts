// The sample apps in `testdata/`, read anew for each test, so a test can
// change what it got.
import { join } from "node:path";

import { check, type Fault, type Plan } from "../check.ts";
import { readApp } from "../read-app.ts";

const TESTDATA = join(import.meta.dirname, "..", "testdata");

export const SAMPLES = ["films", "reviews", "tasks", "machines"] as const;
export type SampleName = (typeof SAMPLES)[number];

/** An app whose files can be changed. */
export interface Sample {
  app: any;
  pages: Record<string, any>;
  words: any;
  api: any;
  client: string;
}

export const placeOf = (
  name: SampleName,
): readonly [folder: string, openapi: string, client: string] => {
  const folder = join(TESTDATA, name);
  return [folder, join(folder, "openapi.json"), join(folder, "client.gen.ts")];
};

const sample = (name: SampleName): Sample => readApp(...placeOf(name));

/** What the checker says of a sample after `change`. */
export function checked(
  name: SampleName,
  change: (app: Sample) => void = () => undefined,
): { faults: readonly Fault[]; plan?: Plan } {
  const app = sample(name);
  change(app);
  return check(app);
}
