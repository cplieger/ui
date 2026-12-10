import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

const CSS = join(resolve(import.meta.dirname, "../.."), "css", "system.css");
const GATE = "@container style(--cp-pointer: fine)";

interface Block {
  readonly prelude: string;
  /** The index of the block round it, or -1 at the top. */
  readonly parent: number;
}

/** Every rule and at-rule in `css` by its prelude, in source order. */
function blocks(css: string): Block[] {
  const found: Block[] = [];
  const open: number[] = [];
  let text = "";
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (ch === "{") {
      found.push({ prelude: text.trim().replace(/\s+/g, " "), parent: open.at(-1) ?? -1 });
      open.push(found.length - 1);
      text = "";
    } else if (ch === "}" || ch === ";") {
      if (ch === "}") {
        open.pop();
      }
      text = "";
    } else {
      text += ch;
    }
  }
  return found;
}

/** One hover fill from each gate in the stylesheet, so deleting a gate with
 *  its rules fails as surely as moving them out of it. */
const FILLS = [
  ":scope.cp :where(a[href]):hover, .cp :where(a[href]):hover",
  ".cp-nav-item:not([aria-current]):hover",
  '.cp-button:hover:not(:disabled, [aria-disabled="true"])',
  ".cp-token > button:hover",
  "th:not([aria-sort]) > .cp-sort:hover::after",
  '.cp-meta[data-part="about"] a:hover',
  ".cp-cell-stack > a:first-child:hover",
  '.cp-list-row:where([data-cp-row-action]):has(:where([data-cp-stretch]):hover), .cp-list-row:where(a[href], button, label:not(:has(> :disabled)), [role="option"], [role^="menuitem"]):hover',
  ':where(.cp-list[data-layout="grid"] > li) > :is(a[href], button).cp-list-row:hover > .cp-cover',
  '.cp-list-foot > .cp-button:hover:not(:disabled, [aria-disabled="true"]), .cp-feed-head > .cp-button:hover:not(:disabled, [aria-disabled="true"])',
  ".cp-feed-entry > header > a:not(.cp-filter-chip):hover",
  '.cp-notice .cp-button:not([data-variant="primary"], :disabled, [aria-disabled="true"]):hover',
  ".cp-context-panel > summary:hover",
  '.cp-tab:not([aria-selected="true"]):hover, .cp-tabs > a:not([aria-current="page"]):hover, .cp-segmented > label:hover',
  ".cp-segmented > label:has(:disabled):hover",
  ".cp-share-legend a.cp-chip:hover",
  ":is(button, a).cp-figure:hover",
  ".cp-steps > li > a:hover",
  ':where(.cp-menu, .cp-listbox, .cp-select-panel, .cp-palette) :is([role^="menuitem"], [role="option"]):hover',
  '.cp-split > .cp-button:hover:not(:disabled, [aria-disabled="true"], [data-cp-state])',
  ":where(.cp-toggle):hover:enabled > .cp-icon",
  ":where(a).cp-filter-chip:hover",
  ".cp-button.cp-account:hover:enabled",
];

// A compact nav's item clears the background a wide one paints, and the
// toaster pauses its countdown: neither is a fill.
const NOT_FILLS = [
  ".cp-header > .cp-nav > .cp-nav-item:hover",
  ".cp-toaster:is(:hover, :focus-within) .cp-toast-time",
];

let all: Block[] = [];
beforeAll(async () => {
  all = blocks(await readFile(CSS, "utf8"));
});

const isHoverMedia = (b: Block): boolean => b.prelude.startsWith("@media (any-hover: hover)");

/** Whether `b` sits under the fine-tier gate inside an any-hover media query. */
function gated(b: Block): boolean {
  for (let at = b.parent; at !== -1; at = all[at]?.parent ?? -1) {
    const up = all[at];
    if (up?.prelude === GATE && up.parent !== -1 && isHoverMedia(all[up.parent] as Block)) {
      return true;
    }
  }
  return false;
}

describe("css/system.css hover gates", () => {
  it("reads the primary pointer only where it sets the tier's default", () => {
    expect(
      all
        .map((b) => b.prelude)
        .filter((p) => /^@media\b.*\((any-pointer|pointer|hover)\s*:/.test(p)),
    ).toEqual(["@media not (pointer: coarse)"]);
  });

  it("puts every any-hover media query's rules under the fine tier", () => {
    const media = all.flatMap((b, i) => (isHoverMedia(b) ? [i] : []));
    expect(media.length).toBeGreaterThanOrEqual(FILLS.length);
    for (const i of media) {
      const inside = all.filter((b) => b.parent === i).map((b) => b.prelude);
      expect(inside.length, all[i]?.prelude).toBeGreaterThan(0);
      expect(new Set(inside), all[i]?.prelude).toEqual(new Set([GATE]));
    }
  });

  it("fills on hover only under the gate", () => {
    const hovers = all.filter((b) => !b.prelude.startsWith("@") && b.prelude.includes(":hover"));
    expect(hovers.filter((b) => !gated(b)).map((b) => b.prelude)).toEqual(NOT_FILLS);
    const fills = new Set(hovers.filter(gated).map((b) => b.prelude));
    expect(FILLS.filter((f) => !fills.has(f))).toEqual([]);
  });
});
