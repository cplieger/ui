import { expect, it } from "vitest";
import { looksLikeOneTimeCode } from "./one-time.js";

// From the examples cplieger/access checks its own reading against.
it.each([
  "0000-0000-0000-0000-0TV4",
  "oooooooooooooooooTV4",
  "zzzzzzzzzzzzzzzzvsjm",
  "0123-4567-89AB-CDEF-RDXN",
  "ol23456789ABCDEFRDXN",
  "7SZHlMAooD5EKKDE2T5M",
])("knows %s", (code) => {
  expect(looksLikeOneTimeCode(code)).toBe(true);
});
it.each([
  "0000-0000-0000-0000-0TV5",
  "0123-4567-89AB-CDEF-RDXP",
  "seven green lamps on the quay",
  "",
  "0123-4567-89AB-CDEF-RDXN".repeat(4),
])("takes %s for a password", (typed) => {
  expect(looksLikeOneTimeCode(typed)).toBe(false);
});
