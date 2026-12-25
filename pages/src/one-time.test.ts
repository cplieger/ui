import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { looksLikeOneTimeCode } from "./one-time.js";

// onetime/testdata/examples.json of cplieger/access, the same ones: the app
// reads the same codes the same way. The scenes compare the two files.
const EXAMPLES = JSON.parse(
  readFileSync(new URL("testdata/one-time.json", import.meta.url), "utf8"),
) as readonly (readonly [typed: string, code: boolean])[];

it("reads every example as access does", () => {
  expect(EXAMPLES.length).toBeGreaterThan(40);
  expect(EXAMPLES.map(([typed]) => [typed, looksLikeOneTimeCode(typed)])).toEqual(EXAMPLES);
});

it.each(["seven green lamps on the quay", "", "0123-4567-89AB-CDEF-RDXN".repeat(4)])(
  "takes %s for a password",
  (typed) => {
    expect(looksLikeOneTimeCode(typed)).toBe(false);
  },
);
