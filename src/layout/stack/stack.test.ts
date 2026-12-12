import { describe, expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const LINES =
  '<li><code class="cp-mono">/srv/web</code></li><li><code class="cp-mono">/srv/api</code></li><li><code class="cp-mono">/srv/docs</code></li>';

const box = (el: Element) => el.getBoundingClientRect();

/** Expects each of `el`'s children within half a pixel of the same child
 *  of `rest`: Firefox lays boxes out in 1/60px units, so a 19.15px line
 *  measures 19.1 or 19.2 by its offset, while a stack that shared its
 *  extra height would grow each line by tens of pixels. */
const sameHeights = (el: Element, rest: Element) => {
  expect(el.children.length).toBe(rest.children.length);
  [...el.children].forEach((c, i) => {
    expect(box(c).height).toBeCloseTo(box(rest.children[i] as Element).height, 0);
  });
};

/** The space between each line's end and the next line's start, in px. */
const spacing = (list: Element) => {
  const lines = [...list.children];
  return lines.slice(1).map((li, i) => Math.round(box(li).top - box(lines[i] as Element).bottom));
};

describe("stack", () => {
  it("draws a tight list as lines at their own leading, with no marker, indent or margin", () => {
    const host = build(`<ul class="cp-stack" data-gap="tight">${LINES}</ul>`);
    const list = q(host, "ul");
    const cs = getComputedStyle(list);
    expect([cs.display, cs.rowGap, cs.listStyleType]).toEqual(["grid", "0px", "none"]);
    expect([cs.marginBlockStart, cs.marginBlockEnd, cs.paddingInlineStart]).toEqual([
      "0px",
      "0px",
      "0px",
    ]);
    expect(spacing(list)).toEqual([0, 0]);
    for (const li of list.children) {
      expect(box(li).left).toBe(box(list).left);
    }
  });

  it("keeps a list's lines the stack's own gap apart without data-gap", () => {
    const list = q(build(`<ol class="cp-stack">${LINES}</ol>`), "ol");
    expect([
      getComputedStyle(list).listStyleType,
      getComputedStyle(list).paddingInlineStart,
    ]).toEqual(["none", "0px"]);
    expect(spacing(list)).toEqual([16, 16]);
  });

  it("brings a stack's blocks 4px apart with data-gap tight", () => {
    const stack = q(
      build('<div class="cp-stack" data-gap="tight"><p>One</p><p>Two</p></div>'),
      ".cp-stack",
    );
    expect(spacing(stack)).toEqual([4]);
  });

  it("sits in prose's flow like any block, its lines spaced by the gap alone", () => {
    const host = build(
      `<div class="cp-prose"><p>Before</p><ul class="cp-stack" data-gap="tight">${LINES}</ul></div>`,
    );
    const list = q(host, "ul");
    const cs = getComputedStyle(list);
    expect([cs.marginBlockStart, cs.paddingInlineStart, cs.listStyleType]).toEqual([
      "14px",
      "0px",
      "none",
    ]);
    expect(spacing(list)).toEqual([0, 0]);
  });

  it("lays out the values of one fact from the value's start", () => {
    const host = build(
      `<dl class="cp-facts"><dt>Paths</dt><dd><ul class="cp-stack" data-gap="tight">${LINES}</ul></dd></dl>`,
    );
    const list = q(host, "dd > ul");
    expect([box(list).left, box(list).top]).toEqual([
      box(q(host, "dd")).left,
      box(q(host, "dd")).top,
    ]);
    expect(spacing(list)).toEqual([0, 0]);
  });

  it("lets an app's own class on the list, in a later sheet, win", () => {
    const host = build(
      `<style>.app-lines { padding-inline-start: 8px; list-style-type: square; }</style><ul class="cp-stack app-lines">${LINES}</ul>`,
    );
    const cs = getComputedStyle(q(host, "ul"));
    expect([cs.paddingInlineStart, cs.listStyleType]).toEqual(["8px", "square"]);
  });

  it("keeps its children at their own heights, a gap apart, when stretched taller than them", () => {
    const host = build(
      '<div class="cp-stack"><p>One</p><p>Two</p></div><div style="display: grid; grid-template-rows: 300px"><div class="cp-stack"><p>One</p><p>Two</p></div></div>',
    );
    const [rest, stretched] = [...host.querySelectorAll(".cp-stack")] as [Element, Element];
    expect(box(stretched).height).toBe(300);
    sameHeights(stretched, rest);
    expect(box(stretched.children[0] as Element).top).toBe(box(stretched).top);
    expect(spacing(stretched)).toEqual([16]);
  });

  it("keeps a tight stack's lines at their own heights when stretched", () => {
    const host = build(
      `<ul class="cp-stack" data-gap="tight">${LINES}</ul><div style="display: flex; block-size: 300px"><ul class="cp-stack" data-gap="tight">${LINES}</ul></div>`,
    );
    const [rest, stretched] = [...host.querySelectorAll<Element>("ul")] as [Element, Element];
    expect(box(stretched).height).toBe(300);
    sameHeights(stretched, rest);
    expect(spacing(stretched)).toEqual([0, 0]);
  });

  it("leaves a toolbar or heading row that is also a stack its own layout", () => {
    const host = build(
      '<div class="cp-stack cp-toolbar"><button>A</button><button>B</button></div><div class="cp-heading-row cp-stack"><h2>Title</h2><div class="cp-toolbar"></div></div>',
    );
    const toolbar = getComputedStyle(q(host, ".cp-stack.cp-toolbar"));
    expect([toolbar.display, toolbar.columnGap, toolbar.rowGap]).toEqual(["flex", "8px", "8px"]);
    const heading = getComputedStyle(q(host, ".cp-heading-row.cp-stack"));
    expect([heading.display, heading.columnGap, heading.rowGap]).toEqual(["flex", "24px", "12px"]);
  });
});
