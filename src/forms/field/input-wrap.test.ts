import { expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

// A text field is about 20 characters wide by itself, more than a phone
// leaves beside a page's and a panel's padding.
it("keeps a password field and its Show button inside a narrow field", () => {
  const host = build(
    `<div class="cp-field" style="inline-size: 8rem"><label class="cp-label" for="pw">Password</label><div class="cp-input-wrap"><input class="cp-input" id="pw" type="password"><button class="cp-button" data-variant="quiet" type="button" aria-label="Show password"></button></div></div>`,
    "light",
  );
  const field = q(host, ".cp-field").getBoundingClientRect();
  const input = q(host, "input").getBoundingClientRect();
  expect([input.left, input.width]).toEqual([field.left, field.width]);
  expect(q(host, "button").getBoundingClientRect().right).toBeLessThanOrEqual(input.right);
});
