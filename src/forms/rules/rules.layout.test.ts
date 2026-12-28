import { expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const LANGUAGES = ["English", "Portuguese (Brazil), for the deaf and hard of hearing"];
const picker = (name: string): string =>
  `<span class="cp-select"><select class="cp-input" aria-label="${name}">${LANGUAGES.map((l) => `<option>${l}</option>`).join("")}</select></span>`;
const button = (name: string): string =>
  `<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="${name}"><span class="cp-icon" aria-hidden="true"></span></button>`;
const target = `<span class="cp-rule-target">${picker("Language")}${button("Remove this language")}</span>`;
const ROW = `<li><span data-part="when">When the audio is ${picker("Audio")},</span><span data-part="verb">fetch</span><span data-part="targets">${target}${target}</span><span data-part="actions">${button("Add a language")}${button("Remove this rule")}</span></li>`;

// From 36rem on a rule stands in columns, and the targets are the one that
// gives way: at that width and a little above it is narrowest.
it.each([36, 38, 45])(
  "keeps the target pickers readable and clear of the row's buttons at %irem",
  (rem) => {
    const host = build(
      `<div class="cp-rules" style="inline-size: ${rem}rem"><ol role="list">${ROW}</ol></div>`,
      "light",
    );
    expect(getComputedStyle(q(host, "li")).display).toBe("grid");
    const targets = q(host, '[data-part="targets"]').getBoundingClientRect();
    const actions = q(host, '[data-part="actions"]').getBoundingClientRect();
    expect(targets.width).toBeGreaterThanOrEqual(14 * 16);
    expect(actions.right).toBeLessThanOrEqual(q(host, "ol").getBoundingClientRect().right);
    for (const part of host.querySelectorAll('[data-part="targets"] :is(select, button)')) {
      expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(actions.left);
    }
    for (const select of host.querySelectorAll('[data-part="targets"] select')) {
      expect(select.getBoundingClientRect().width).toBeGreaterThanOrEqual(160);
    }
  },
);
