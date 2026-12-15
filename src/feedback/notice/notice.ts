/**
 * notice.ts — the `.cp-notice` the library's modules write.
 * @module
 * @internal
 */

import { h, setAttr, type Child } from "../../core/tree/tree.js";
import { glyph, toneGlyph, type Tone } from "../../foundations/icons/glyph.js";

export interface NoticeParts {
  /** The line under the words, such as what the person can do about it. */
  readonly foot?: readonly Child[];
  /** The one action, at the notice's end; a notice with reasons has none. */
  readonly action?: HTMLElement;
  /** The banner form, for a condition that stops work on every screen. */
  readonly banner?: boolean;
  /** With any, `words` is the head over these, one list item each. */
  readonly reasons?: readonly string[];
}

const footOf = (foot: readonly Child[] | undefined): Child =>
  foot?.some((c) => c !== false && c !== undefined && c !== "") === true
    ? h("small", {}, ...foot)
    : false;

const bodyOf = (words: readonly Child[], foot: readonly Child[] | undefined): HTMLDivElement =>
  h("div", { "data-part": "body" }, ...words, footOf(foot));

/** A `div.cp-notice` in `tone`: its glyph, `words` and `foot` in
 *  `[data-part="body"]`, then `action`; with reasons, a `<strong>` head of
 *  its glyph and `words`, the list, then the foot. */
export function notice(
  tone: Tone,
  words: Child | readonly Child[],
  parts: NoticeParts = {},
): HTMLDivElement {
  const said = Array.isArray(words) ? (words as readonly Child[]) : [words as Child];
  const attrs = {
    class: "cp-notice",
    "data-tone": tone,
    "data-variant": parts.banner === true ? "banner" : undefined,
  };
  const reasons = parts.reasons ?? [];
  if (reasons.length > 0) {
    return h(
      "div",
      attrs,
      h("strong", {}, glyph(toneGlyph(tone)), ...said),
      h("ul", {}, ...reasons.map((r) => h("li", {}, r))),
      footOf(parts.foot),
    );
  }
  return h("div", attrs, glyph(toneGlyph(tone)), bodyOf(said, parts.foot), parts.action);
}

/** Rewrites `box`, a notice `notice()` made without reasons, to `tone`
 *  and its glyph, `words` and `foot`, leaving its action in place. */
export function fillNotice(
  box: HTMLElement,
  tone: Tone,
  words: readonly Child[],
  foot?: readonly Child[],
): void {
  setAttr(box, "data-tone", tone);
  box.querySelector(":scope > .cp-icon")?.replaceWith(glyph(toneGlyph(tone)));
  box.querySelector(':scope > [data-part="body"]')?.replaceWith(bodyOf(words, foot));
}
