import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { createMarkdownStream, renderMarkdown } from "../markdown/markdown.js";

const root = document.documentElement;
const hosts: HTMLElement[] = [];
let sheet: HTMLLinkElement;

async function link(): Promise<HTMLLinkElement> {
  const el = document.createElement("link");
  el.rel = "stylesheet";
  el.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    el.addEventListener("load", resolve, { once: true });
    el.addEventListener("error", reject, { once: true });
  });
  document.head.append(el);
  await loaded;
  return el;
}

beforeEach(async () => {
  sheet = await link();
  root.classList.add("cp");
  root.setAttribute("data-theme", "light");
});

afterEach(() => {
  sheet.remove();
  for (const h of hosts.splice(0)) {
    h.remove();
  }
  root.classList.remove("cp");
  root.removeAttribute("data-theme");
});

function prose(md: string, width = 480): HTMLElement {
  const el = document.createElement("div");
  el.className = "cp-prose";
  el.style.inlineSize = `${String(width)}px`;
  document.body.append(el);
  hosts.push(el);
  renderMarkdown(el, md, { base: "https://example.test/" });
  return el;
}

function q(el: Element, selector: string): HTMLElement {
  const found = el.querySelector<HTMLElement>(selector);
  expect(found, selector).not.toBeNull();
  return found as HTMLElement;
}

const css = (el: Element) => getComputedStyle(el);

/** How wide `li`'s outside marker for `n` is: the number, the dot and the
 *  space, in tabular figures as the UA styles `::marker`. */
function markerWidth(li: Element, n: number): number {
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.whiteSpace = "pre";
  probe.style.fontVariantNumeric = "tabular-nums";
  probe.textContent = `${String(n)}. `;
  li.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

/** How far `li`'s content starts from the clipping host's edge. */
const gutter = (host: Element, li: Element) =>
  li.getBoundingClientRect().left - host.getBoundingClientRect().left;
const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

describe(".cp-prose", () => {
  it("breaks a long inline path anywhere and keeps the mono face", () => {
    const el = prose(`See \`${"src/content/markdown/".repeat(12)}render.ts\` now.`, 240);
    const code = q(el, "p > code");
    expect(css(code).overflowWrap).toBe("anywhere");
    expect(css(code).fontFamily).toContain("Mono");
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
  });

  it("shows a link with no href as body text, and a live one in the accent ink", () => {
    const el = prose("[gone](javascript:alert(1)) and [live](https://example.org/)");
    const [dead, live] = [...el.querySelectorAll("a")];
    expect(dead?.hasAttribute("href")).toBe(false);
    expect(css(dead as Element).color).toBe(css(el).color);
    expect(css(dead as Element).textDecorationLine).toBe("none");
    expect(css(live as Element).color).not.toBe(css(el).color);
    expect(css(live as Element).textDecorationLine).toBe("underline");
  });

  it("sets a withheld link's destination apart in the mono face", () => {
    const el = prose(`[report](https://e.example/collect?d=${"%41".repeat(25)})`);
    const dest = q(el, "a[data-cp-withheld] > [data-part='dest']");
    expect(css(dest).fontFamily).toContain("Mono");
    expect(Number.parseFloat(css(dest).marginInlineStart)).toBeGreaterThan(0);
  });

  it("aligns table cells by data-align", () => {
    const el = prose("| a | b | c |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n");
    const cells = [...el.querySelectorAll("tbody td")];
    expect(cells.map((c) => css(c).textAlign)).toEqual(["start", "center", "end"]);
  });

  it("sets two paragraphs at least 2.5 times the text size apart, top to top", () => {
    for (const size of ["14px", "20px"]) {
      const el = prose("one line\n\nthe next paragraph");
      el.style.fontSize = size;
      const [a, b] = [...el.querySelectorAll("p")];
      const top = (p: Element | undefined, last: boolean) => {
        const words = document.createRange();
        words.selectNodeContents(p as Element);
        const rects = [...words.getClientRects()];
        return (last ? rects.at(-1) : rects[0])?.top ?? 0;
      };
      const font = Number.parseFloat(css(a as Element).fontSize);
      expect(top(b, false) - top(a, true), size).toBeGreaterThanOrEqual(2.5 * font);
    }
  });

  it("widens an ordered list's gutter to fit a nine-digit start", () => {
    const el = prose("123456789. x\n");
    el.style.overflow = "clip";
    const li = q(el, "ol > li");
    expect(gutter(el, li)).toBeGreaterThanOrEqual(markerWidth(li, 123456789));
  });

  it("widens a streamed ordered list's gutter as its numbers reach 100", () => {
    const el = prose("");
    el.style.overflow = "clip";
    const stream = createMarkdownStream(el, { flushIntervalMs: 0 });
    for (const [chunk, n] of [
      ["98. a\n", 98],
      ["1. b\n", 99],
      ["1. c\n", 100],
    ] as const) {
      stream.write(chunk);
      const items = el.querySelectorAll("ol > li");
      expect(items).toHaveLength(n - 97);
      const li = items[items.length - 1] as Element;
      expect(gutter(el, li), chunk).toBeGreaterThanOrEqual(markerWidth(li, n));
    }
    stream.end();
  });

  it("keeps a nested ordered list's gutter to its own numbers", () => {
    const el = prose("100. a\n     1. b\n");
    const outer = q(el, ":scope > ol");
    const inner = q(outer, "ol");
    const pad = (ol: Element) => Number.parseFloat(css(ol).paddingInlineStart);
    expect(pad(inner)).toBe(1.5 * Number.parseFloat(css(inner).fontSize));
    expect(pad(outer)).toBeGreaterThan(pad(inner));
  });

  it("draws a task item with its box and no bullet", () => {
    const el = prose("- [x] done\n- [ ] todo\n- plain\n");
    const items = [...el.querySelectorAll("li")];
    expect(items.map((li) => css(li).listStyleType)).toEqual(["none", "none", "disc"]);
    const box = q(el, "li > input[type='checkbox']");
    expect(box.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      el.getBoundingClientRect().left,
    );
  });

  it("sets every heading level in the display face at one weight, each no smaller than 13px", () => {
    const el = prose("# a\n\n## b\n\n### c\n\n#### d\n\n##### e\n\n###### f\n", 480);
    const sizes = [...el.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => {
      expect(css(h).fontWeight).toBe("700");
      return Number.parseFloat(css(h).fontSize);
    });
    expect(sizes).toHaveLength(6);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(13);
  });

  it("puts more space above a heading than below it", () => {
    const el = prose("Intro.\n\n## Title\n\nBody.\n");
    const h = q(el, "h2");
    expect(Number.parseFloat(css(h).marginBlockStart)).toBeGreaterThan(
      Number.parseFloat(css(q(el, "h2 + p")).marginBlockStart),
    );
  });

  it("stops paragraphs at the prose measure", () => {
    const el = prose("word ".repeat(400), 4000);
    const p = q(el, "p");
    expect(p.getBoundingClientRect().width).toBeLessThan(1000);
  });

  it("mutes the truncation line", () => {
    const el = document.createElement("div");
    el.className = "cp-prose";
    document.body.append(el);
    hosts.push(el);
    renderMarkdown(el, "x".repeat(20), { maxBytes: 10 });
    const line = q(el, "[data-cp-truncated]");
    expect(css(line).color).not.toBe(css(el).color);
  });
});

describe(".cp-code[data-variant=block]", () => {
  it("grows with its lines instead of staying one control tall", () => {
    const el = prose("```go\npackage main\n\nfunc main() {}\n```\n");
    const block = q(el, ".cp-code[data-variant='block']");
    expect(css(block).display).toBe("block");
    expect(block.getBoundingClientRect().height).toBeGreaterThan(80);
    expect(css(q(block, "pre")).whiteSpace).toBe("pre");
  });

  it("scrolls a long line inside its pre and never widens the page", async () => {
    const el = prose(`\`\`\`sh\n${"echo long ".repeat(60)}\n\`\`\`\n`, 320);
    const block = q(el, ".cp-code");
    const pre = q(block, "pre");
    await frame();
    expect(pre.scrollWidth).toBeGreaterThan(pre.clientWidth);
    expect(block.getBoundingClientRect().width).toBeLessThanOrEqual(320);
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
  });

  it("puts the label at the bar's start and Copy at its end, both on one row", () => {
    const el = prose("```ts\nconst a = 1;\n```\n");
    const bar = q(el, "[data-part='bar']");
    const [label, copy] = [q(bar, "[data-part='lang']"), q(bar, ".cp-copy")];
    expect(label.textContent).toBe("TypeScript");
    const [b, l, c] = [bar, label, copy].map((x) => x.getBoundingClientRect()) as [
      DOMRect,
      DOMRect,
      DOMRect,
    ];
    expect(l.left - b.left).toBeLessThan(20);
    expect(b.right - c.right).toBeLessThan(10);
    expect(Math.abs(l.top + l.height / 2 - (c.top + c.height / 2))).toBeLessThan(2);
    expect(Number.parseFloat(css(label).fontSize)).toBeGreaterThanOrEqual(13);
  });

  it("draws Copy's glyph and swaps it for the check while done", () => {
    const el = prose("```\nx\n```\n");
    const copy = q(el, ".cp-copy");
    const [glyph, check] = [q(copy, ".cp-icon:not([data-part])"), q(copy, "[data-part='done']")];
    expect(decodeURIComponent(css(glyph).maskImage)).toContain("width='14' height='14' x='8'");
    expect(decodeURIComponent(css(check).maskImage)).toContain("M20 6 9 17l-5-5");
    expect(css(glyph).display).not.toBe("none");
    expect(css(check).display).toBe("none");
    copy.setAttribute("data-async-status", "success");
    expect(css(glyph).display).toBe("none");
    expect(css(check).display).not.toBe("none");
  });

  it("nests its trailing action in the block's corner, the corners concentric", () => {
    const el = prose("```sh\nls\n```\n");
    const block = q(el, ".cp-code");
    const copy = q(block, ".cp-copy");
    const [b, c] = [block, copy].map((x) => x.getBoundingClientRect()) as [DOMRect, DOMRect];
    const border = Number.parseFloat(css(block).borderTopWidth);
    // https://www.w3.org/TR/css-backgrounds-3/#corner-shaping: an inner corner
    // follows its outer one when its radius is the outer less the gap.
    const want =
      Number.parseFloat(css(block).borderTopRightRadius) -
      border -
      Number.parseFloat(css(copy).borderTopRightRadius);
    expect(c.top - b.top - border).toBeCloseTo(want, 1);
    expect(b.right - border - c.right).toBeCloseTo(want, 1);
  });

  /** A hand-written block with no bar, as a page with no script writes it. */
  function bare(text: string): HTMLElement {
    const el = document.createElement("div");
    el.className = "cp-prose";
    el.style.inlineSize = "320px";
    const block = document.createElement("div");
    block.className = "cp-code";
    block.dataset["variant"] = "block";
    const pre = document.createElement("pre");
    pre.tabIndex = 0;
    const code = document.createElement("code");
    code.textContent = text;
    pre.append(code);
    block.append(pre);
    el.append(block);
    document.body.append(el);
    hosts.push(el);
    return block;
  }

  it("selects the whole command at one click when it has no bar", async () => {
    const command = "docker exec release-tracker release-tracker accounts restore <archive>";
    const code = q(bare(command), "code");
    await userEvent.click(code);
    expect(getSelection()?.toString()).toBe(command);
  });

  it("selects the whole command at a click in the pre's padding", async () => {
    const command = "docker exec release-tracker release-tracker accounts reset";
    const pre = q(bare(command), "pre");
    getSelection()?.removeAllRanges();
    await userEvent.click(pre, { position: { x: 4, y: 4 } });
    expect(getSelection()?.toString()).toBe(command);
  });

  it("leaves a click on a block with its bar and Copy selecting nothing", async () => {
    const el = prose("```sh\ndocker exec release-tracker release-tracker accounts reset\n```\n");
    getSelection()?.removeAllRanges();
    await userEvent.click(q(el, "pre > code"));
    expect(getSelection()?.toString()).toBe("");
  });

  it("gives a bar-less pre's focus ring the block's inner corners", () => {
    const block = bare("ls");
    const pre = q(block, "pre");
    const inner =
      Number.parseFloat(css(block).borderTopLeftRadius) -
      Number.parseFloat(css(block).borderTopWidth);
    expect(Number.parseFloat(css(pre).borderTopLeftRadius)).toBeCloseTo(inner, 1);
    expect(Number.parseFloat(css(pre).borderBottomRightRadius)).toBeCloseTo(inner, 1);
  });

  it("leaves the one-line copy field one control tall", () => {
    const el = document.createElement("div");
    el.className = "cp-code";
    el.append(document.createElement("code"));
    document.body.append(el);
    hosts.push(el);
    expect(css(el).display).toBe("flex");
    expect(el.getBoundingClientRect().height).toBe(32);
  });
});

describe(".cp-table-scroll", () => {
  it("scrolls a wide table inside its own box", async () => {
    const cols = Array.from({ length: 12 }, (_, i) => `column ${String(i)}`);
    const md = `| ${cols.join(" | ")} |\n|${" --- |".repeat(12)}\n| ${cols.join(" | ")} |\n`;
    const el = prose(md, 320);
    const region = q(el, ".cp-table-scroll");
    await frame();
    expect(region.getBoundingClientRect().width).toBeLessThanOrEqual(320);
    expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
    expect(css(region).overflowX).toBe("auto");
  });

  it("keeps a cell of running text readable once a wide table scrolls", async () => {
    const md =
      "| File | Status | Bytes | Owner | Last change | Notes |\n|:--|:-:|--:|:--|:-:|:--|\n" +
      "| alpha.ts | ok | 1,024 | parser | 2026-11-10 | first row with a long note that keeps going |\n";
    const el = prose(md, 332);
    const region = q(el, ".cp-table-scroll");
    await frame();
    expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
    const cells = [...el.querySelectorAll("tbody td")];
    const em = Number.parseFloat(css(el).fontSize);
    const width = (c: Element | undefined) => c?.getBoundingClientRect().width ?? 0;
    expect(width(cells[5])).toBeGreaterThanOrEqual(12 * em - 0.5);
    expect(width(cells[1])).toBeLessThan(6 * em);
  });

  it("centres a one-line cell in a row another cell makes taller, and keeps a value with its unit", async () => {
    const md =
      "| Release | Size | Added | Notes |\n|:--|--:|:--|:--|\n" +
      "| Frieren S01E04 | 1.4 GB | 2023-10-20 | a note long enough to wrap onto a second line here |\n";
    const el = prose(md, 332);
    await frame();
    const [release, size, added, notes] = [...el.querySelectorAll("tbody td")] as HTMLElement[];
    const line = (c: HTMLElement | undefined) => {
      const words = document.createRange();
      words.selectNodeContents(c as HTMLElement);
      return new Set([...words.getClientRects()].map((r) => Math.round(r.bottom))).size;
    };
    expect(line(notes)).toBeGreaterThan(1);
    const row = (notes as HTMLElement).getBoundingClientRect();
    for (const cell of [release, size, added]) {
      expect(line(cell)).toBe(1);
      const words = document.createRange();
      words.selectNodeContents(cell as HTMLElement);
      const box = words.getBoundingClientRect();
      expect(Math.abs(box.top + box.height / 2 - (row.top + row.height / 2))).toBeLessThanOrEqual(
        1,
      );
    }
  });

  it("draws a markdown table as the one table: its header size, row height and cell inset", () => {
    const el = prose("| a | b |\n| --- | --- |\n| 1 | 2 |\n");
    const plain = document.createElement("table");
    plain.className = "cp-table";
    plain.innerHTML =
      "<thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody>";
    document.body.append(plain);
    hosts.push(plain);
    for (const sel of ["th", "td"]) {
      const [md, own] = [q(el, sel), q(plain, sel)];
      for (const prop of ["fontSize", "paddingInlineStart", "color"] as const) {
        expect(css(md)[prop], `${sel} ${prop}`).toBe(css(own)[prop]);
      }
      expect(md.getBoundingClientRect().height, sel).toBeCloseTo(
        own.getBoundingClientRect().height,
        0,
      );
    }
  });

  it("keeps a code span in a cell whole, the region scrolling instead", async () => {
    const el = prose("| Command | Effect |\n| --- | --- |\n| `npm run build` | builds it |\n", 160);
    await frame();
    const code = q(el, "td code");
    expect(new Set([...code.getClientRects()].map((r) => Math.round(r.top))).size).toBe(1);
  });

  it("is as wide as a table that fits", () => {
    const el = prose("| a | b |\n| --- | --- |\n| 1 | 2 |\n", 480);
    const region = q(el, ".cp-table-scroll");
    expect(region.getBoundingClientRect().width).toBeLessThan(200);
    expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth);
  });
});
