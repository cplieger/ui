import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, server, userEvent } from "vitest/browser";

import { TIER } from "../../core/test-helpers/tier.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import {
  drawMarks,
  inRowAction,
  LINE_MARKS,
  reachIntoOtherLine,
} from "../../system/test-helpers/marks.js";
import { markKept, skeletonListRow } from "./list-row.js";

let sheet: HTMLLinkElement;

// A kept row's look lives in the stylesheet, so the tests link it, as an
// app's page does, once for the file.
beforeAll(async () => {
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
});

afterAll(() => {
  sheet.remove();
  document.documentElement.classList.remove("cp");
});

afterEach(() => {
  document.body.replaceChildren();
});

/** A list of one row: a title link over a line of facts. */
describe("skeletonListRow", () => {
  /** A conversation: an avatar, a title over a preview, and the time over
   *  the participants and an unread badge on some rows. */
  const conversation = (title: string, mono: boolean, unread: boolean): string =>
    '<li><a class="cp-list-row" href="#c"><span class="cp-avatar" data-harmony="2">UI</span>' +
    `<span class="cp-cell-stack"><span class="cp-truncate${mono ? " cp-mono" : ""}">${title}</span>` +
    '<small class="cp-truncate">@codex: The queue moves to you once the scroll fix merges.</small></span>' +
    '<span data-part="end"><time>3h</time><span class="cp-cluster"><span class="cp-meta">5</span>' +
    `${unread ? '<span class="cp-badge">2</span>' : ""}</span></span></a></li>`;
  const ROWS =
    conversation("/workspace/grelot/internal", true, false) +
    conversation("Announcements", false, true) +
    conversation("/workspace/ui/src/data", true, true) +
    conversation("@claude and @gpt", false, false);
  const listOf = (attrs: string, body: string): HTMLUListElement => {
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    // Static test markup, never caller text.
    ul.setHTMLUnsafe(body);
    for (const [name, value] of attrs === "" ? [] : [attrs.split("=") as [string, string]]) {
      ul.setAttribute(name, value);
    }
    document.body.append(ul);
    return ul;
  };
  const heights = (ul: HTMLUListElement) =>
    [...ul.children].map((li) => li.getBoundingClientRect().height);
  /** `ul`'s first item out of the document, so a skeleton takes its shape
   *  alone, never its drawn height. */
  const detached = (ul: HTMLUListElement) =>
    ul.querySelector(":scope > li")?.cloneNode(true) as HTMLLIElement;

  afterEach(async () => {
    await page.viewport(1280, 720);
  });

  const SIZES = [1440, 390].map((width) => [width, TIER] as const);

  it.each(
    ["", "data-density=compact"].flatMap((density) =>
      SIZES.map(([width, tier]) => [width, tier, density] as const),
    ),
  )(
    "keeps every row and the list one height while loading at %ipx under a %s pointer (%s)",
    async (width, _tier, density) => {
      await page.viewport(width, 900);
      const ul = listOf(density, ROWS);
      const before = { rows: heights(ul), block: ul.getBoundingClientRect().height };
      // A title in a mono face, a badge or none: every loaded row is one height.
      const lined = before.rows.slice(1);
      expect(Math.max(...lined) - Math.min(...lined)).toBeLessThan(0.01);
      const bones = skeletonListRow(ul, detached(ul));
      ul.replaceChildren(...[...ul.children].map(() => bones.cloneNode(true)));
      expect(heights(ul)).toEqual(before.rows);
      expect(ul.getBoundingClientRect().height).toBe(before.block);
    },
  );

  // The gallery's Media cards: a cover with a chip over a strong title and
  // a small of its facts, each on one line.
  const tile = (harmony: number, title: string, facts: string): string =>
    `<li><a class="cp-list-row" href="#cards"><span class="cp-cover" data-harmony="${harmony}">` +
    '<span class="cp-icon" data-cp-icon="tv" aria-hidden="true"></span>' +
    '<span class="cp-chip" data-tone="success">Best</span></span>' +
    `<span class="cp-cell-stack"><strong>${title}</strong><small>${facts}</small></span></a></li>`;
  const TILES =
    tile(2, "Frieren", "2023, 28 episodes") +
    tile(3, "Dungeon Meshi", "2024, 24 episodes") +
    tile(1, "Mushishi", "2005, 26 episodes") +
    tile(4, "Ping Pong", "2014, 11 episodes");

  it.each([
    [1440, "fine"],
    [1440, "coarse"],
    [390, "fine"],
    [390, "coarse"],
  ] as const)(
    "keeps a grid's tiles and the grid one height while loading at %ipx under a %s pointer",
    async (width, _tier) => {
      await page.viewport(width, 900);
      const ul = listOf("data-layout=grid", TILES);
      const before = { rows: heights(ul), block: ul.getBoundingClientRect().height };
      const bones = skeletonListRow(ul, detached(ul));
      ul.replaceChildren(...[...ul.children].map(() => bones.cloneNode(true)));
      expect(heights(ul)).toEqual(before.rows);
      expect(ul.getBoundingClientRect().height).toBe(before.block);
    },
  );

  // Each form a row takes: a div whose title is a link, or the link or the
  // button that is the whole row, its title then plain text.
  const END = '<span data-part="end"><time>3h</time></span>';
  const FORMS = [
    [
      "div",
      (title: string, lines: string) =>
        `<li><div class="cp-list-row"><span class="cp-cell-stack"><a href="#t">${title}</a>${lines}</span>${END}</div></li>`,
    ],
    [
      "link",
      (title: string, lines: string) =>
        inRowAction(
          `<li><a class="cp-list-row" href="#t"><span class="cp-cell-stack"><strong>${title}</strong>${lines}</span>${END}</a></li>`,
        ),
    ],
    [
      "button",
      (title: string, lines: string) =>
        inRowAction(
          `<li><button class="cp-list-row" type="button"><span class="cp-cell-stack"><strong>${title}</strong>${lines}</span>${END}</button></li>`,
        ),
    ],
  ] as const;
  // A stack's line holding any inline element keeps a line's height, two
  // trimmed lines or three untrimmed.
  const STACKS = [
    [
      "two lines",
      (a: string, b: string) => [`Mushishi ${a}`, `<small>Sonarr ${b}</small>`] as const,
    ],
    [
      "three lines",
      (a: string, b: string) =>
        [
          `Mushishi ${a}`,
          `<span class="cp-meta">Sonarr ${b}</span><small>Checked 4 minutes ago</small>`,
        ] as const,
    ],
  ] as const;
  it.each(
    FORMS.flatMap(([form, row]) =>
      STACKS.flatMap(([name, lines]) =>
        SIZES.map(
          ([width, tier]) =>
            [
              form,
              name,
              width,
              tier,
              (a: string, b: string) => {
                const [title, rest] = lines(a, b);
                return row(title, rest);
              },
            ] as const,
        ),
      ),
    ),
  )(
    "keeps a %s row of %s one height loading whatever mark a line holds, at %ipx under a %s pointer",
    async (_form, _name, width, _tier, item) => {
      await page.viewport(width, 900);
      const off: string[] = [];
      for (const [mark, html] of LINE_MARKS) {
        for (const [line, markup] of [
          ["first", item(html, "")],
          ["second", item("", html)],
        ] as const) {
          const ul = listOf("", markup.repeat(2));
          drawMarks(ul);
          const before = heights(ul);
          const bones = skeletonListRow(ul, detached(ul));
          ul.replaceChildren(...[...ul.children].map(() => bones.cloneNode(true)));
          const after = heights(ul);
          if (after.some((h, i) => h !== before[i])) {
            off.push(
              `${mark} in the ${line} line: ${String(before)} loaded, ${String(after)} loading`,
            );
          }
          ul.remove();
        }
      }
      expect(off).toEqual([]);
    },
  );

  it.each(
    FORMS.flatMap(([form, row]) => SIZES.map(([width, tier]) => [form, width, tier, row] as const)),
  )(
    "draws no mark of a two-line %s row over its other line, at %ipx under a %s pointer",
    async (_form, width, _tier, row) => {
      await page.viewport(width, 900);
      const off: string[] = [];
      for (const [mark, html] of LINE_MARKS) {
        for (const [line, markup] of [
          ["first", row(`Mushishi ${html}`, "<small>Sonarr</small>")],
          ["second", row("Mushishi", `<small>Sonarr ${html}</small>`)],
          ["each", row(`Mushishi ${html}`, `<small>Sonarr ${html}</small>`)],
        ] as const) {
          const ul = listOf("", markup);
          drawMarks(ul);
          const reach = reachIntoOtherLine(ul.querySelector(".cp-cell-stack") as Element);
          // Firefox lays out in 60ths of a pixel, so two lines can meet by one.
          if (reach.some((px) => px > 0.02)) {
            off.push(`${mark} in the ${line} line reaches ${String(reach)}px`);
          }
          ul.remove();
        }
      }
      expect(off).toEqual([]);
    },
  );

  it.each(SIZES)(
    "draws a kept two-line row's clock inside its line's band, at %ipx under a %s pointer",
    async (width, _tier) => {
      await page.viewport(width, 900);
      const ul = listOf(
        "",
        '<li><div class="cp-list-row"><span class="cp-cell-stack"><a href="#t">Mushishi</a><small>Sonarr</small></span></div></li>',
      );
      markKept(ul.querySelector(".cp-list-row") as Element, {
        from: Date.now(),
        reason: "Sonarr walk partial",
      });
      const line = ul.querySelector(".cp-kept") as HTMLElement;
      const style = getComputedStyle(line);
      const band =
        line.getBoundingClientRect().height -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom) +
        parseFloat(getComputedStyle(line.parentElement as Element).rowGap);
      // Layout rounds each edge of the line's box to a 64th of a pixel; the
      // clock's size is exact.
      expect(parseFloat(getComputedStyle(line, "::before").height)).toBeLessThanOrEqual(
        band + 2 / 64,
      );
    },
  );

  it("takes the loaded lead's class and one bar per line", () => {
    const li = skeletonListRow(listOf("", ROWS));
    const row = li.firstElementChild as HTMLElement;
    expect(li.getAttribute("aria-hidden")).toBe("true");
    expect(row.matches(".cp-list-row[data-skeleton]")).toBe(true);
    expect(row.firstElementChild?.className).toBe("cp-avatar");
    expect(row.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton")).toHaveLength(2);
    expect(row.querySelectorAll(':scope > [data-part="end"] > .cp-skeleton')).toHaveLength(2);
  });

  it("drops the loaded row's height, in every copy, once its list narrows", async () => {
    await page.viewport(960, 900);
    const ul = listOf("", ROWS);
    const bones = skeletonListRow(ul);
    ul.replaceChildren(...[...ul.children].map(() => bones.cloneNode(true)));
    const rows = [...ul.querySelectorAll<HTMLElement>(":scope > li > .cp-list-row")];
    expect(rows.every((r) => r.style.blockSize !== "")).toBe(true);
    await page.viewport(390, 900);
    await vi.waitFor(() => {
      expect(rows.map((r) => r.style.blockSize)).toEqual(rows.map(() => ""));
    });
  });

  it("keeps a nested list's loading heights once the list around it narrows", async () => {
    await page.viewport(1280, 900);
    const outer = listOf("", ROWS);
    outer.style.inlineSize = "800px";
    const inner = listOf("", ROWS);
    inner.style.inlineSize = "320px";
    (outer.firstElementChild as HTMLLIElement).append(inner);
    const innerRows = [...inner.children].map((li) => {
      const bones = skeletonListRow(inner, li as HTMLLIElement);
      li.replaceWith(bones);
      return bones.firstElementChild as HTMLElement;
    });
    const last = outer.lastElementChild as HTMLLIElement;
    const outerBones = skeletonListRow(outer, last);
    last.replaceWith(outerBones);
    const outerRow = outerBones.firstElementChild as HTMLElement;
    expect(innerRows.every((r) => r.style.blockSize !== "")).toBe(true);
    expect(outerRow.style.blockSize).not.toBe("");
    outer.style.inlineSize = "700px";
    await vi.waitFor(() => {
      expect(outerRow.style.blockSize).toBe("");
    });
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    expect(innerRows.map((r) => r.style.blockSize === "")).toEqual(innerRows.map(() => false));
  });

  it.each(["the narrowed list", "another list"])(
    "drops a stored copy's height as it goes into %s",
    async (into) => {
      await page.viewport(960, 900);
      const ul = listOf("", ROWS);
      const bones = skeletonListRow(ul);
      const late = bones.cloneNode(true) as HTMLLIElement;
      const shown = bones.firstElementChild as HTMLElement;
      ul.firstElementChild?.replaceWith(bones);
      expect(shown.style.blockSize).not.toBe("");
      const other = listOf("", ROWS);
      if (into === "the narrowed list") {
        await page.viewport(390, 900);
        await vi.waitFor(() => {
          expect(shown.style.blockSize).toBe("");
        });
      }
      (into === "the narrowed list" ? ul : other).append(late);
      await Promise.resolve();
      expect((late.firstElementChild as HTMLElement).style.blockSize).toBe("");
    },
  );

  it("gives a line of bare text one bar, and a given item out of the list its shape", () => {
    const item = listOf(
      "",
      '<li><div class="cp-list-row"><span class="cp-cell-stack"><a href="#t">Mushishi</a></span><span data-part="end">3 of 26 episodes</span></div></li>',
    ).firstElementChild as HTMLLIElement;
    item.remove();
    const row = skeletonListRow(listOf("", ""), item).firstElementChild as HTMLElement;
    expect(row.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton")).toHaveLength(1);
    expect(row.querySelectorAll(':scope > [data-part="end"] > .cp-skeleton')).toHaveLength(1);
  });

  it.each(
    ["", "data-density=compact"].flatMap((density) =>
      SIZES.map(([width, tier]) => [width, tier, density] as const),
    ),
  )(
    "keeps a row of bare text over a muted line one height loading, a bar per line, at %ipx under a %s pointer, %s",
    async (width, _tier, density) => {
      await page.viewport(width, 900);
      const ul = listOf(
        density,
        '<li><div class="cp-list-row"><span class="cp-cell-stack">Mushishi<small>TV, 2005, 26 episodes</small></span></div></li>',
      );
      const loaded = heights(ul)[0] as number;
      const li = skeletonListRow(ul, detached(ul));
      expect(li.querySelectorAll(".cp-cell-stack > .cp-skeleton")).toHaveLength(2);
      ul.replaceChildren(li);
      expect(heights(ul)[0]).toBeCloseTo(loaded, 1);
    },
  );

  it("gives an end whose children are all hidden no bar, and its bare text beside them one", () => {
    const end = (inner: string): number => {
      const ul = listOf(
        "",
        `<li><div class="cp-list-row"><span class="cp-cell-stack"><a href="#t">Mushishi</a></span><span data-part="end">${inner}</span></div></li>`,
      );
      const row = skeletonListRow(ul).firstElementChild as HTMLElement;
      return row.querySelectorAll(':scope > [data-part="end"] > .cp-skeleton').length;
    };
    expect(end("<span hidden>2 new</span>")).toBe(0);
    expect(end("<span hidden>2 new</span> 3 of 26 episodes")).toBe(1);
  });

  it.each([
    [
      '<span>Mushishi</span><small style="display:none">a</small><small style="display:none">b</small>',
      1,
      true,
    ],
    ["<span>Mushishi</span><small>TV, 2005</small>", 2, false],
    ['<span>Mushishi</span><span style="position:absolute">x</span>', 1, true],
    ['<span style="display:contents"><span>Mushishi</span><small>2 of 3</small></span>', 2, true],
    ['Mushishi<small style="display:none">x</small> again', 1, true],
    ['Mushishi<span style="position:absolute">x</span>again', 2, true],
    [
      '<span>Mushishi</span><small>TV, 2005</small><small style="display:none">26 episodes</small>',
      2,
      true,
    ],
  ] as const)(
    "draws a bar per line the stack and the end draw, at the loaded height: %s",
    (inner, lines, untrimmed) => {
      const ul = listOf(
        "",
        `<li><div class="cp-list-row"><span class="cp-cell-stack">${inner}</span><span data-part="end">${inner}</span></div></li>`,
      );
      const loaded = heights(ul)[0] as number;
      const li = skeletonListRow(ul);
      const row = li.firstElementChild as HTMLElement;
      const stack = row.querySelector(":scope > .cp-cell-stack") as HTMLElement;
      expect([
        stack.childElementCount,
        row.querySelectorAll(':scope > [data-part="end"] > .cp-skeleton').length,
        stack.hasAttribute("data-cp-untrimmed"),
      ]).toEqual([lines, lines, untrimmed]);
      ul.replaceChildren(li);
      expect(heights(ul)[0]).toBeCloseTo(loaded, 1);
    },
  );

  it("draws no bar for a stack or an end its style hides, at the loaded height", () => {
    const lines = "<span>Mushishi</span><small>TV, 2005</small>";
    const ul = listOf(
      "",
      `<li><div class="cp-list-row"><span class="cp-cell-stack" style="display:none">${lines}</span><span data-part="end" style="display:none">${lines}</span></div></li>`,
    );
    const loaded = heights(ul)[0] as number;
    const li = skeletonListRow(ul);
    const row = li.firstElementChild as HTMLElement;
    expect([
      row.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton").length,
      row.querySelectorAll(':scope > [data-part="end"] > .cp-skeleton').length,
    ]).toEqual([0, 0]);
    ul.replaceChildren(li);
    expect(heights(ul)[0]).toBeCloseTo(loaded, 1);
  });

  // A running job, a row whose long title wraps, and a status row with its
  // remedies: parts under the lines and wrapped words a shape alone misses.
  const JOB =
    '<li><div class="cp-list-row"><span class="cp-cell-stack"><strong>Finding subtitles</strong><a href="#j">Frieren, Season 1</a></span>' +
    '<button class="cp-button" data-size="sm" type="button">Stop</button><progress max="40" value="12" aria-label="Finding subtitles"></progress>' +
    "<small>12 of 40 · Searching providers</small></div></li>";
  const WRAPPED =
    '<li><div class="cp-list-row"><span class="cp-cell-stack"><span>Frieren: Beyond Journey\'s End, the long road after the hero\'s party, and every season after it</span>' +
    "<small>TV, 2023, 28 episodes, and a second season of 2026 announced at the end of the first</small></span></div></li>";
  const STATUS =
    '<li><div class="cp-list-row"><span class="cp-icon" data-cp-icon="server" aria-hidden="true"></span><div class="cp-cell-stack"><h3>Sonarr</h3><small>Not answering since 03:00</small></div>' +
    '<span data-part="end"><span class="cp-state" data-tone="danger">Down</span></span><div class="cp-cluster" data-part="actions">' +
    '<button class="cp-button" data-size="sm" type="button">Retry</button><a class="cp-button" data-size="sm" href="#s">Open Sonarr</a></div></div></li>';

  it.each(
    ["", "data-density=compact", "data-density=tall"].flatMap((density) =>
      SIZES.map(([width, tier]) => [width, tier, density] as const),
    ),
  )(
    "keeps a job, a wrapped row and a status row one height through replacement at %ipx under a %s pointer (%s)",
    async (width, _tier, density) => {
      await page.viewport(width, 900);
      const ul = listOf(density, JOB + WRAPPED + STATUS);
      const before = { rows: heights(ul), block: ul.getBoundingClientRect().height };
      const bones = [...ul.children].map((li) => skeletonListRow(ul, li as HTMLLIElement));
      const [job, , status] = bones;
      expect(job?.querySelectorAll('[data-part="control"], [data-part="under"]')).toHaveLength(2);
      expect(
        status?.querySelectorAll('[data-part="actions"] > [data-part="control"]'),
      ).toHaveLength(2);
      ul.replaceChildren(...bones);
      expect(heights(ul)).toEqual(before.rows);
      expect(ul.getBoundingClientRect().height).toBe(before.block);
    },
  );

  it.each([TIER])(
    "makes a control row of a data-row length one line that tall under a %s pointer",
    () => {
      const loaded = listOf(
        "data-density=control",
        '<li><div class="cp-list-row"><span class="cp-cell-stack"><span>Mushishi</span></span></div></li>',
      );
      const want = heights(loaded)[0] ?? 0;
      const ul = listOf("data-density=control", "");
      ul.dataset["row"] = "var(--cp-control-h-sm)";
      ul.append(skeletonListRow(ul));
      expect(heights(ul)[0]).toBeCloseTo(want, 1);
    },
  );

  it("reads the row's shape from data-row when the list has no rows yet", () => {
    const tall = listOf("data-density=tall", "");
    tall.dataset["row"] = "media";
    const media = skeletonListRow(tall).firstElementChild as HTMLElement;
    expect(media.firstElementChild?.className).toBe("cp-cover");
    const sized = listOf("data-row=5rem", "");
    sized.append(skeletonListRow(sized));
    expect(heights(sized)[0]).toBeCloseTo(80, 1);
    const plain = skeletonListRow(listOf("", "")).firstElementChild as HTMLElement;
    expect(plain.querySelectorAll(".cp-skeleton")).toHaveLength(2);
    expect(plain.firstElementChild?.className).toBe("cp-cell-stack");
  });

  it.each(SIZES)(
    "keeps every slot of the docs' reorder row in place while loading at %ipx under a %s pointer",
    async (width, _tier) => {
      await page.viewport(width, 900);
      const doc = await server.commands.readFile("docs/data/reorder.md");
      const html = doc.split("```html\n")[1]?.split("```")[0] ?? "";
      const host = document.createElement("div");
      // Static docs markup, never caller text.
      host.setHTMLUnsafe(html);
      document.body.append(host);
      const list = host.querySelector("ol") as HTMLOListElement;
      const loaded = list.querySelector(".cp-list-row") as HTMLElement;
      const edges = (row: Element) =>
        [...row.children, ...row.querySelectorAll('[data-part="move"] > *')].map((el) => {
          const r = el.getBoundingClientRect();
          return [Math.round(r.left * 100) / 100, Math.round(r.right * 100) / 100];
        });
      const tops = (row: Element) =>
        [...row.querySelectorAll('[data-part="move"] > *')].map(
          (el) => el.getBoundingClientRect().top,
        );
      const want = edges(loaded);
      const wantTops = tops(loaded);
      const item = list.firstElementChild as HTMLLIElement;
      const laid = skeletonListRow(list, item);
      const shape = skeletonListRow(list, item.cloneNode(true) as HTMLLIElement);
      list.append(laid, shape);
      const row = laid.firstElementChild as HTMLElement;
      expect([...row.children].map((c) => c.getAttribute("data-part") ?? c.className)).toEqual([
        "handle",
        "rank",
        "cp-cell-stack",
        "move",
      ]);
      expect(edges(row)).toEqual(want);
      expect(new Set(tops(row)).size).toBe(1);
      expect(tops(row)[0]! - row.getBoundingClientRect().top).toBeCloseTo(
        wantTops[0]! - loaded.getBoundingClientRect().top,
        1,
      );
      // Out of the document the model gives its slots and the Move group
      // its line, though no width.
      const alone = shape.firstElementChild as HTMLElement;
      expect([...alone.children].map((c) => c.getAttribute("data-part") ?? c.className)).toEqual([
        "handle",
        "rank",
        "cp-cell-stack",
        "move",
      ]);
      expect(alone.querySelectorAll('[data-part="move"] > [data-part="control"]')).toHaveLength(2);
      expect(new Set(tops(alone)).size).toBe(1);
      host.remove();
    },
  );

  it("keeps the docs' list foot when the docs' loading snippet runs on that list", async () => {
    const doc = await server.commands.readFile("docs/data/list-row.md");
    const block = (lang: string): string =>
      doc.split("```" + lang + "\n")[1]?.split("```")[0] ?? "";
    // The loading snippet is the block's last paragraph; its generic type
    // arguments are the only TypeScript in it.
    const snippet = (block("ts").trim().split("\n\n").at(-1) ?? "").replaceAll(/<HTML\w+>/g, "");
    const host = document.createElement("div");
    // Static docs markup, never caller text.
    host.setHTMLUnsafe(block("html"));
    document.body.append(host);
    const list = host.querySelector("ul") as HTMLUListElement;
    const foot = list.querySelector(".cp-list-foot");
    new Function("list", "skeletonListRow", snippet)(list, skeletonListRow);
    expect(list.children).toHaveLength(2);
    expect(list.firstElementChild?.matches('[aria-hidden="true"]:has(> [data-skeleton])')).toBe(
      true,
    );
    expect(list.lastElementChild).toBe(foot);
    expect(foot?.querySelector("button")?.textContent).toBe("Show older");
    expect(list.getAttribute("aria-busy")).toBe("true");
    host.remove();
  });
});

const FIREFOX_GLYPH_FLOOR: Readonly<Record<string, number>> = {
  "fine compact": 23.65,
  "coarse compact": 23.65,
  "coarse regular": 26.55,
};

// Under a finger a press box stops at the gap's middle and the row's edge,
// half the row's height. A compact list's two-line row is tall enough for
// 24px, WCAG 2.5.8's minimum.
describe.each(
  (
    [
      ["fine", "regular", 24],
      ["coarse", "regular", 27],
      ["fine", "compact", 24],
      ["coarse", "compact", 24],
    ] as const
  ).filter(([tier]) => tier === TIER),
)("rows side by side under a %s pointer in a %s list", (tier, density, min) => {
  const glyph =
    '<button type="button" class="cp-info" data-cp-tip="Kept" data-cp-tip-toggle><span class="cp-visually-hidden">About</span></button>';
  const title = `<span>Frieren${glyph}</span>`;
  const muted = '<small>By <a href="#m">Sonarr</a></small>';
  const item = (lines: string) =>
    `<li><div class="cp-list-row"><span class="cp-cell-stack">${lines}</span></div></li>`;
  const LONG = "Frieren: Beyond Journey's End, the long road north after the hero's death";
  // Each order of a muted link and a glyph, beside one-line rows, one with
  // a glyph, and each other; a glyph against a link in one line, in each
  // order; two links that are each a line, short or wrapped over several
  // lines; three lines with a glyph and a link on the first and the last,
  // or one under the other.
  const ROWS =
    item("<span>Dandadan</span>") +
    item(title + muted) +
    item(muted + title) +
    item(title + muted) +
    item(`<span>Frieren</span><small>By <a href="#m">Sonarr</a>${glyph}</small>`) +
    item(`<small>Kept${glyph}<a href="#m">Sonarr</a></small><span>Frieren</span>`) +
    item('<a href="#o">Open</a><a href="#h">History</a>') +
    item(`<a href="#o">${LONG}</a><a href="#h">History</a>`) +
    item(`<a href="#o">Open</a><a href="#h">${LONG}</a>`) +
    item(`${title}<small>Kept</small>${muted}`) +
    item(`${muted}<small>Kept</small>${title}`) +
    item(`${title}${muted}<small>Kept</small>`) +
    item(`<span>Mushishi${glyph}</span>`);
  const band = (line: Element): [number, number] => {
    const style = getComputedStyle(line);
    const b = line.getBoundingClientRect();
    return [b.top + parseFloat(style.paddingTop), b.bottom - parseFloat(style.paddingBottom)];
  };

  it.each([
    [1440, "ltr"],
    [390, "ltr"],
    [390, "rtl"],
  ] as const)(
    "keeps each press in its own row and each control's at %ipx, %s",
    async (width, dir) => {
      await page.viewport(width, 1200);
      onTestFinished(async () => {
        await page.viewport(1280, 720);
      });
      const ul = document.createElement("ul");
      ul.className = "cp-list";
      ul.dir = dir;
      ul.dataset["density"] = density;
      ul.style.inlineSize = "20rem";
      // Static test markup, never caller text.
      ul.setHTMLUnsafe(ROWS);
      const host = document.createElement("div");
      host.style.padding = "4rem 2rem";
      host.append(ul);
      document.body.append(host);
      const at = (x: number, y: number) => document.elementFromPoint(x, y);
      // Each row's first wrong point of each kind, and how many there are.
      const wrong = new Map<string, { first: string; count: number }>();
      const miss = (el: Element, kind: string, x: number, y: number) => {
        const row = [...ul.children].indexOf(el.closest("li") as Element);
        const key = `row ${String(row)}: ${kind}`;
        const seen = wrong.get(key);
        const point = `${x.toFixed(1)},${y.toFixed(1)} is ${at(x, y)?.outerHTML.slice(0, 40) ?? "nothing"}`;
        wrong.set(key, { first: seen?.first ?? point, count: (seen?.count ?? 0) + 1 });
      };
      // No press box is narrower than 2px or lower than 6px, so these steps
      // find any that reaches into another row, and the edges one that does by
      // under a pixel.
      for (const row of ul.querySelectorAll(".cp-list-row")) {
        const r = row.getBoundingClientRect();
        const ys = [r.top + 0.25, r.top + 0.75, r.bottom - 0.75, r.bottom - 0.25];
        for (let y = r.top + 6; y < r.bottom - 1; y += 6) {
          ys.push(y);
        }
        for (const y of ys) {
          for (let x = r.left + 0.5; x < r.right; x += 2) {
            const control = at(x, y)?.closest("a, .cp-info");
            if (control != null && !row.contains(control)) {
              miss(row, "another row's press", x, y);
            }
          }
        }
      }
      const sizes: string[] = [];
      for (const control of ul.querySelectorAll<HTMLElement>("a, .cp-info")) {
        const c = control.getBoundingClientRect();
        if (control.matches("a")) {
          const [top, bottom] = band(control.closest(".cp-cell-stack > *") as Element);
          const words = document.createRange();
          words.selectNodeContents(control);
          // Each sample is a half-pixel strip's middle, so none falls on
          // the row's edge, which hit-tests as the next row's.
          for (const g of words.getClientRects()) {
            for (let x = g.left + 1; x < g.right - 1; x += 1) {
              for (let y = Math.max(g.top, top) + 0.25; y < Math.min(g.bottom, bottom); y += 0.5) {
                if (at(x, y)?.closest("a") !== control) {
                  miss(control, "the link's words", x, y);
                }
              }
            }
          }
        } else {
          // The glyph's box takes half the gap each side of its line.
          const [top, bottom] = band(control.closest(".cp-cell-stack > *") as Element);
          for (let x = c.left + 0.5; x < c.right; x += 1) {
            for (let y = Math.max(c.top, top) + 0.5; y < Math.min(c.bottom, bottom); y += 0.5) {
              if (!control.contains(at(x, y))) {
                miss(control, "the glyph's box", x, y);
              }
            }
          }
        }
        const x = c.left + c.width / 2;
        const y = c.top + c.height / 2;
        const reach = (dx: number, dy: number): number => {
          let d = 0;
          while (d < 80 && control.contains(at(x + dx * (d + 0.25), y + dy * (d + 0.25)))) {
            d += 0.25;
          }
          return d;
        };
        const high = reach(0, -1) + reach(0, 1) + 0.25;
        const wide = reach(-1, 0) + reach(1, 0) + 0.25;
        // Firefox's floor for a glyph after a second line's words, as
        // docs/accessibility.md records it, on the quarter-pixel grid.
        const shortfall =
          server.browser === "firefox" &&
          control.matches(".cp-cell-stack > small:nth-child(2) > .cp-info")
            ? FIREFOX_GLYPH_FLOOR[`${tier} ${density}`]
            : undefined;
        const tall = shortfall === undefined ? min : Math.floor(shortfall * 4) / 4;
        if (high < tall || wide < min) {
          const row = [...ul.children].indexOf(control.closest("li") as Element);
          sizes.push(
            `row ${String(row)}: ${control.outerHTML.slice(0, 20)} ${String(wide)} by ${String(high)}`,
          );
        }
      }
      expect({
        wrong: [...wrong].map(([kind, { first, count }]) => `${kind} ${String(count)}x, ${first}`),
        sizes,
      }).toEqual({ wrong: [], sizes: [] });
    },
    // Each wrapped link's words take a few thousand samples.
    30_000,
  );
});

// A row's other parts, its lead, end, actions, details, track and what
// follows them, keep their own presses under the stack's press boxes.
describe.each([TIER])("a two-line row's other parts under a %s pointer", () => {
  const glyph =
    '<button type="button" class="cp-info" data-cp-tip="Kept" data-cp-tip-toggle><span class="cp-visually-hidden">About</span></button>';
  const link = '<small>By <a href="#m">S</a></small>';
  const kept = `<small>Kept${glyph}</small>`;
  const actions =
    '<div class="cp-cluster" data-part="actions"><button class="cp-button" data-size="sm" type="button">Fix</button>' +
    '<button class="cp-button" data-size="sm" type="button">Logs</button></div>';
  const track =
    '<ol class="cp-track" aria-label="Grab progress"><li data-state="done">Found</li>' +
    '<li data-state="current" aria-current="step"><progress max="100" value="42" aria-label="Downloading"></progress>Downloading</li>' +
    '<li data-state="todo">Imported</li></ol>';
  const retry = '<button class="cp-button" data-size="sm" type="button">Retry</button>';
  const item = (lead: string, lines: string, after: string) =>
    `<li><div class="cp-list-row">${lead}<span class="cp-cell-stack">${lines}</span>${after}</div></li>`;
  const ROWS =
    item('<input type="checkbox" aria-label="Choose">', `<span>Frieren</span>${link}`, actions) +
    item("", `<span>Frieren</span>${kept}`, actions) +
    item(
      "",
      `<span>Frieren${glyph}</span>${link}`,
      "<details><summary>Why</summary><p>Kept</p></details>",
    ) +
    item("", `${link}<span>Frieren${glyph}</span>`, `${track}<small>2 of 3</small>`) +
    item("", `<span>Frieren</span>${kept}`, `<progress value="3" max="9"></progress>${retry}`) +
    item(
      "",
      `<span>Frieren${glyph}</span>${link}`,
      `<span data-part="end"><time>3h</time></span>${retry}`,
    );

  it.each([1440, 390])("keeps every press on them theirs at %ipx", async (width) => {
    await page.viewport(width, 900);
    onTestFinished(async () => {
      await page.viewport(1280, 720);
    });
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    ul.style.inlineSize = "22rem";
    // Static test markup, never caller text.
    ul.setHTMLUnsafe(ROWS);
    const host = document.createElement("div");
    host.style.padding = "4rem 2rem";
    host.append(ul);
    document.body.append(host);
    const wrong: string[] = [];
    for (const stack of ul.querySelectorAll(".cp-list-row > .cp-cell-stack")) {
      const row = stack.parentElement as Element;
      for (const part of row.querySelectorAll(":scope > :not(.cp-cell-stack), :scope > * > *")) {
        if (stack.contains(part)) {
          continue;
        }
        const r = part.getBoundingClientRect();
        for (let y = r.top + 0.25; y < r.bottom; y += 0.5) {
          for (let x = r.left + 0.5; x < r.right; x += 1) {
            if (stack.contains(document.elementFromPoint(x, y))) {
              wrong.push(
                `${part.outerHTML.slice(0, 30)} at ${x.toFixed(1)},${(y - r.top).toFixed(2)}`,
              );
            }
          }
        }
      }
    }
    expect(wrong.slice(0, 5), `${String(wrong.length)} points`).toEqual([]);
  });
});

// A tip names its control as an anchor while it shows; the row's first line
// is an anchor already, which the second line's press boxes are placed by.
describe.each([TIER])(
  "a two-line row whose tipped first line shows its tip under a %s pointer",
  () => {
    it("keeps every press in the row where it was, from the keyboard and the mouse", async () => {
      const tips = new AbortController();
      installTooltips({ signal: tips.signal, delay: 50 });
      onTestFinished(() => {
        tips.abort();
      });
      const ul = document.createElement("ul");
      ul.className = "cp-list";
      ul.style.inlineSize = "22rem";
      // Static test markup, never caller text.
      ul.setHTMLUnsafe(
        '<li><div class="cp-list-row"><span class="cp-cell-stack">' +
          '<a href="#f" data-cp-tip="Frieren: Beyond Journey\'s End">Frieren</a>' +
          '<small>By <a href="#m">Sonarr</a></small></span></div></li>',
      );
      const host = document.createElement("div");
      host.style.padding = "6rem 2rem 2rem";
      host.append(ul);
      const off = document.createElement("div");
      off.style.blockSize = "2rem";
      document.body.append(host, off);
      await userEvent.hover(off);
      const row = ul.querySelector(".cp-list-row") as HTMLElement;
      const [title, by] = ul.querySelectorAll("a");
      const tip = () => document.querySelector(".cp-tooltip");
      const open = () => tip()?.matches(":popover-open") === true;
      // Which link each point of the row presses, under the tip if it shows.
      const map = (): string => {
        const r = row.getBoundingClientRect();
        const hits: string[] = [];
        for (let y = r.top + 0.25; y < r.bottom; y += 0.5) {
          for (let x = r.left + 0.5; x < r.right; x += 2) {
            const el = document.elementsFromPoint(x, y).find((e) => !(tip()?.contains(e) ?? false));
            hits.push(el?.closest("a")?.textContent ?? "-");
          }
        }
        return hits.join(" ");
      };
      const before = map();
      expect(before).toContain("Sonarr");
      (title as HTMLAnchorElement).focus({ focusVisible: true });
      await expect.poll(open).toBe(true);
      expect(map()).toBe(before);
      (title as HTMLAnchorElement).blur();
      await expect.poll(open).toBe(false);
      expect(map()).toBe(before);
      expect((title as HTMLAnchorElement).style.getPropertyValue("anchor-name")).toBe("");
      await userEvent.hover(title as HTMLAnchorElement);
      await expect.poll(open).toBe(true);
      expect(map()).toBe(before);
      await userEvent.hover(off);
      await expect.poll(open).toBe(false);
      expect(map()).toBe(before);
      expect(by?.textContent).toBe("Sonarr");
    });
  },
);
