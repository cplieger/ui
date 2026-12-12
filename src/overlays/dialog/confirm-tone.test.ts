import { describe, expect, it } from "vitest";

import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet({ still: true });

const confirmation = (tone: string): string =>
  `<dialog class="cp-dialog" data-variant="confirm"${tone} open><form method="dialog"><div class="cp-dialog-body"><span class="cp-icon" data-cp-icon="triangle-alert" aria-hidden="true"></span><div><h2>Apply it?</h2></div></div></form></dialog>`;

describe("a confirmation's icon", () => {
  for (const theme of ["light", "dark"] as const) {
    it(`takes the dialog's danger tone in ${theme}`, () => {
      const host = build(confirmation(' data-tone="danger"'), theme);
      expect(getComputedStyle(q(host, ".cp-icon")).color).toBe(resolved("var(--cp-danger-9)"));
    });

    it(`is muted ink with no tone in ${theme}`, () => {
      const host = build(confirmation(""), theme);
      expect(getComputedStyle(q(host, ".cp-icon")).color).toBe(resolved("var(--cp-ink-muted)"));
    });
  }
});
