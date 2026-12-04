import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { page, server, userEvent } from "vitest/browser";

import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { drawMarks, LINE_MARKS, reachIntoOtherLine } from "../../system/test-helpers/marks.js";
import { installRowActions, markKept, skeletonListRow } from "./list-row.js";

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
function list(): HTMLUListElement {
  const link = document.createElement("a");
  link.href = "#frieren";
  link.textContent = "Frieren";
  const small = document.createElement("small");
  small.textContent = "Checked 4 minutes ago";
  const stack = document.createElement("span");
  stack.className = "cp-cell-stack";
  stack.append(link, small);
  const row = document.createElement("div");
  row.className = "cp-list-row";
  row.append(stack);
  const li = document.createElement("li");
  li.append(row);
  const ul = document.createElement("ul");
  ul.className = "cp-list";
  ul.append(li);
  document.body.append(ul);
  return ul;
}

/** A Library row: a title link over its meta line, in a `.cp-table`. */
function libraryRow(): { readonly row: HTMLTableRowElement; readonly link: HTMLAnchorElement } {
  const link = document.createElement("a");
  link.href = "#mushishi";
  link.textContent = "Mushishi";
  const meta = document.createElement("span");
  meta.className = "cp-meta";
  meta.textContent = "Sonarr, TV, 2005";
  const stack = document.createElement("div");
  stack.className = "cp-cell-stack";
  stack.append(link, meta);
  const cell = document.createElement("td");
  cell.append(stack);
  const row = document.createElement("tr");
  row.append(cell);
  const body = document.createElement("tbody");
  body.append(row);
  const table = document.createElement("table");
  table.className = "cp-table";
  table.append(body);
  document.body.append(table);
  return { row, link };
}

function colour(token: string, property: "color" | "backgroundColor" = "color"): string {
  const probe = document.createElement("span");
  probe.style.setProperty(property === "color" ? "color" : "background-color", `var(${token})`);
  document.body.append(probe);
  const value = getComputedStyle(probe)[property];
  probe.remove();
  return value;
}

const muted = () => colour("--cp-ink-muted");

const today = (h: number, m: number) => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
};

describe("markKept", () => {
  it("mutes a list row and puts the time and the reason in its second line's place", () => {
    const ul = list();
    const li = ul.firstElementChild as HTMLLIElement;
    const second = li.querySelector("small") as HTMLElement;
    markKept(li, { from: today(3, 0), reason: "Sonarr walk partial" }, { locale: "en-GB" });
    const row = li.querySelector(".cp-list-row") as HTMLElement;
    expect(row.hasAttribute("data-kept")).toBe(true);
    expect(getComputedStyle(row).color).toBe(muted());
    expect(getComputedStyle(li.querySelector("a") as HTMLElement).color).toBe(muted());
    expect(second.hidden).toBe(true);
    const kept = row.querySelector(".cp-cell-stack > small.cp-kept") as HTMLElement;
    expect(kept.textContent).toBe("Kept from 03:00: Sonarr walk partial");
    const clock = getComputedStyle(kept, "::before");
    expect(clock.maskImage).toMatch(/^url\(/);
    // A two-line row's kept line is trimmed, so its clock is at most the
    // line's band; the band's own test pins that bound.
    expect(clock.width).toBe(clock.height);
    expect(parseFloat(clock.width)).toBeGreaterThan(12);
    expect(parseFloat(clock.width)).toBeLessThanOrEqual(14);
  });

  it("names the day too when the row is from another day", () => {
    const ul = list();
    const from = today(14, 2);
    from.setDate(from.getDate() - 3);
    markKept(
      ul.firstElementChild as Element,
      { from, reason: "Radarr is not answering" },
      { locale: "en-GB" },
    );
    const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(from);
    expect(ul.querySelector(".cp-kept")?.textContent).toBe(
      `Kept from ${day}, 14:02: Radarr is not answering`,
    );
  });

  it("takes the app's words, and a second mark rewrites the one line", () => {
    const ul = list();
    const row = ul.querySelector(".cp-list-row") as HTMLElement;
    const words = (time: string, reason: string) => `${reason}, since ${time}`;
    markKept(row, { from: today(3, 0), reason: "Partial" }, { words, locale: "en-GB" });
    markKept(row, { from: today(4, 30), reason: "Partial" }, { words, locale: "en-GB" });
    const lines = row.querySelectorAll(".cp-kept");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.textContent).toBe("Partial, since 04:30");
  });

  it("marks the row fresh again with null, showing only the lines it hid", () => {
    const ul = list();
    const stack = ul.querySelector(".cp-cell-stack") as HTMLElement;
    const shown = stack.querySelector("small") as HTMLElement;
    const hostHidden = document.createElement("small");
    hostHidden.hidden = true;
    stack.append(hostHidden);
    const li = ul.firstElementChild as Element;
    markKept(li, { from: Date.now(), reason: "Partial" });
    markKept(li, null);
    const row = ul.querySelector(".cp-list-row") as HTMLElement;
    expect(row.hasAttribute("data-kept")).toBe(false);
    expect(row.querySelector(".cp-kept")).toBeNull();
    expect(shown.hidden).toBe(false);
    expect(hostHidden.hidden).toBe(true);
  });

  it("puts the time and the reason under a stackless table row's title, and gives the row back with null", () => {
    const row = document.createElement("tr");
    const select = document.createElement("td");
    select.dataset["col"] = "select";
    select.innerHTML = '<label><input type="checkbox" aria-label="Select Frieren"></label>';
    const first = document.createElement("td");
    const name = document.createElement("a");
    name.href = "#t";
    name.textContent = "Frieren";
    first.append(name, " 2023");
    const second = document.createElement("td");
    second.textContent = "1080p";
    row.append(select, first, second);
    const table = document.createElement("table");
    table.className = "cp-table";
    table.createTBody().append(row);
    document.body.append(table);
    const markup = row.innerHTML;
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" }, { locale: "en-GB" });
    expect(row.hasAttribute("data-kept")).toBe(true);
    expect(getComputedStyle(second).color).toBe(muted());
    expect(select.querySelector(".cp-kept")).toBeNull();
    const stack = first.querySelector(":scope > div.cp-cell-stack") as HTMLElement;
    expect(stack.children).toHaveLength(2);
    expect(stack.firstElementChild?.textContent).toBe("Frieren 2023");
    expect(stack.lastElementChild?.matches("small.cp-kept")).toBe(true);
    expect(stack.lastElementChild?.textContent).toBe("Kept from 03:00: Sonarr walk partial");
    markKept(row, { from: today(4, 30), reason: "Radarr is not answering" }, { locale: "en-GB" });
    expect(row.querySelectorAll(".cp-kept")).toHaveLength(1);
    expect(row.querySelector(".cp-kept")?.textContent).toBe(
      "Kept from 04:30: Radarr is not answering",
    );
    markKept(row, null);
    expect(row.hasAttribute("data-kept")).toBe(false);
    expect(row.innerHTML).toBe(markup);
    expect(getComputedStyle(second).color).not.toBe(muted());
  });

  it("puts a table row's line in its first cell itself when that cell holds one element", () => {
    const { row, link } = libraryRow();
    const cell = row.cells[0] as HTMLTableCellElement;
    cell.replaceChildren(link);
    markKept(row, { from: today(3, 0), reason: "Partial" });
    const stack = cell.querySelector(":scope > .cp-cell-stack") as HTMLElement;
    expect(stack.firstElementChild).toBe(link);
    expect(stack.lastElementChild?.matches(".cp-kept")).toBe(true);
    markKept(row, null);
    expect([...cell.childNodes]).toEqual([link]);
  });

  it.each(["table", "list"] as const)(
    "keeps a field the app put in a %s row's made stack, with its value, focus and caret, when null unwraps it",
    async (kind) => {
      let row: Element;
      let host: Element;
      if (kind === "table") {
        const tr = document.createElement("tr");
        const cell = document.createElement("td");
        cell.textContent = "Frieren 2023";
        tr.append(cell);
        const table = document.createElement("table");
        table.className = "cp-table";
        table.createTBody().append(tr);
        document.body.append(table);
        row = tr;
        host = cell;
      } else {
        const div = document.createElement("div");
        div.className = "cp-list-row";
        div.textContent = "Frieren 2023";
        const li = document.createElement("li");
        li.append(div);
        const ul = document.createElement("ul");
        ul.className = "cp-list";
        ul.append(li);
        document.body.append(ul);
        row = li;
        host = div;
      }
      const words = [...host.childNodes];
      markKept(row, { from: today(3, 0), reason: "Partial" });
      const stack = host.querySelector(":scope > .cp-cell-stack") as HTMLElement;
      const input = document.createElement("input");
      input.setAttribute("aria-label", "Note");
      (stack.firstElementChild as Element).after(input);
      await userEvent.type(input, "S02 rewatch");
      input.setSelectionRange(2, 5, "backward");
      markKept(row, null);
      expect(input.parentNode).toBe(host);
      expect([...host.childNodes]).toEqual([...words, input]);
      for (const [i, node] of words.entries()) {
        expect(host.childNodes[i]).toBe(node);
      }
      expect(host.querySelector(".cp-cell-stack, .cp-kept")).toBeNull();
      expect(input.value).toBe("S02 rewatch");
      expect(document.activeElement).toBe(input);
      expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([
        2,
        5,
        "backward",
      ]);
    },
  );

  it("only mutes a table row whose cells are all controls", () => {
    const row = document.createElement("tr");
    row.innerHTML =
      '<td data-col="select"><label><input type="checkbox" aria-label="Select"></label></td>';
    const table = document.createElement("table");
    table.className = "cp-table";
    table.createTBody().append(row);
    document.body.append(table);
    const markup = row.innerHTML;
    markKept(row, { from: today(3, 0), reason: "Partial" });
    expect(row.hasAttribute("data-kept")).toBe(true);
    expect(row.innerHTML).toBe(markup);
  });

  it.each(["div", "a", "button"] as const)(
    "puts the time and the reason under a stackless %s list row's title, its lead and end in place, one height with its loading row, and back with null",
    (tag) => {
      const row = document.createElement(tag);
      row.className = "cp-list-row";
      if (row instanceof HTMLAnchorElement) {
        row.href = "#f";
      }
      row.innerHTML =
        '\n  <span class="cp-icon" data-cp-icon="tv" aria-hidden="true"></span>\n  Frieren <code>S01</code>\n  <span data-part="end"><time>03:00</time></span>\n';
      const li = document.createElement("li");
      li.append(row);
      const ul = document.createElement("ul");
      ul.className = "cp-list";
      ul.append(li);
      document.body.append(ul);
      const markup = row.innerHTML;
      markKept(li, { from: today(3, 0), reason: "Sonarr walk partial" }, { locale: "en-GB" });
      expect(row.hasAttribute("data-kept")).toBe(true);
      expect(getComputedStyle(row).color).toBe(muted());
      const kids = [...row.children];
      expect(kids.map((k) => k.className || k.getAttribute("data-part"))).toEqual([
        "cp-icon",
        "cp-cell-stack",
        "end",
      ]);
      const stack = kids[1] as HTMLElement;
      expect(stack.tagName).toBe("SPAN");
      expect(stack.firstElementChild?.textContent?.trim()).toBe("Frieren S01");
      expect(stack.lastElementChild?.textContent).toBe("Kept from 03:00: Sonarr walk partial");
      const bones = skeletonListRow(ul, li);
      ul.append(bones);
      // The rows, since the second item draws the line between them.
      expect((bones.firstElementChild as Element).getBoundingClientRect().height).toBe(
        row.getBoundingClientRect().height,
      );
      bones.remove();
      markKept(li, null);
      expect(row.innerHTML).toBe(markup);
    },
  );

  it("only mutes a list row that shows no title", () => {
    const row = document.createElement("div");
    row.className = "cp-list-row";
    row.innerHTML = '<span class="cp-icon" data-cp-icon="tv" aria-hidden="true"></span>';
    const li = document.createElement("li");
    li.append(row);
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    ul.append(li);
    document.body.append(ul);
    markKept(li, { from: today(3, 0), reason: "Sonarr walk partial" });
    expect(row.hasAttribute("data-kept")).toBe(true);
    expect(row.children).toHaveLength(1);
  });

  it("shows a title cell's cut kept line whole in its tip, from the keys and a tap, rewritten on a second mark", () => {
    const { row } = libraryRow();
    const stack = row.querySelector(".cp-cell-stack") as HTMLElement;
    const cell = document.createElement("div");
    cell.className = "cp-title-cell";
    stack.replaceWith(cell);
    cell.append(stack);
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" }, { locale: "en-GB" });
    const line = row.querySelector(".cp-kept") as HTMLElement;
    expect(line.dataset["cpTip"]).toBe("Kept from 03:00: Sonarr walk partial");
    expect(line.tabIndex).toBe(0);
    expect(line.hasAttribute("data-cp-tip-toggle")).toBe(true);
    markKept(row, { from: today(4, 30), reason: "Radarr is not answering" }, { locale: "en-GB" });
    expect(line.dataset["cpTip"]).toBe("Kept from 04:30: Radarr is not answering");
    markKept(row, null);
    expect(row.querySelector(".cp-kept")).toBeNull();
  });

  it("gives a list row's kept line, which wraps, no tip", () => {
    const ul = list();
    markKept(ul.firstElementChild as Element, { from: today(3, 0), reason: "Partial" });
    const line = ul.querySelector(".cp-kept") as HTMLElement;
    expect(line.hasAttribute("data-cp-tip")).toBe(false);
    expect(line.hasAttribute("tabindex")).toBe(false);
  });

  it("puts a table title's meta line aside for the kept line, and back with null", () => {
    const { row } = libraryRow();
    const meta = row.querySelector(".cp-meta") as HTMLElement;
    const stack = row.querySelector(".cp-cell-stack") as HTMLElement;
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" }, { locale: "en-GB" });
    expect(meta.hidden).toBe(true);
    expect(stack.lastElementChild?.matches("small.cp-kept")).toBe(true);
    expect(stack.lastElementChild?.textContent).toBe("Kept from 03:00: Sonarr walk partial");
    markKept(row, null);
    expect(meta.hidden).toBe(false);
    expect(stack.querySelector(".cp-kept")).toBeNull();
  });

  it("mutes a kept row's title link, which still takes the accent from the keyboard", async () => {
    const { row, link } = libraryRow();
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" });
    expect(link.hidden).toBe(false);
    expect(getComputedStyle(link).color).toBe(muted());
    await userEvent.tab();
    expect(document.activeElement).toBe(link);
    expect(getComputedStyle(link).color).toBe(colour("--cp-accent-ink"));
  });

  it("greys the compact step track in a kept table row, and gives it back its accent", () => {
    const { row } = libraryRow();
    const cell = document.createElement("td");
    const track = document.createElement("button");
    track.type = "button";
    track.className = "cp-track-compact";
    track.textContent = "Downloading";
    cell.append(track);
    row.append(cell);
    const accent = colour("--cp-accent-11");
    expect(getComputedStyle(track).color).toBe(accent);
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" });
    expect(getComputedStyle(track).color).toBe(muted());
    markKept(row, null);
    expect(getComputedStyle(track).color).toBe(accent);
  });

  it("greys the step track under a kept list row as a kept track is", () => {
    const ul = list();
    const row = ul.querySelector(".cp-list-row") as HTMLElement;
    const steps = document.createElement("ol");
    steps.className = "cp-track";
    for (const [state, name] of [
      ["done", "Found"],
      ["current", "Downloading"],
      ["todo", "Imported"],
    ] as const) {
      const step = document.createElement("li");
      step.dataset["state"] = state;
      step.textContent = name;
      steps.append(step);
    }
    row.append(steps);
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" });
    const [done, current, todo] = [...steps.children].map((li) => getComputedStyle(li, "::before"));
    expect(done?.backgroundColor).toBe(colour("--cp-neutral-8", "backgroundColor"));
    expect(todo?.backgroundColor).toBe(colour("--cp-neutral-5", "backgroundColor"));
    const stops = [...(current?.backgroundImage ?? "").matchAll(/rgb\([^)]+\)|oklch\([^)]+\)/g)];
    expect(new Set(stops.map((m) => m[0]))).toHaveProperty("size", 1);
    expect(getComputedStyle(steps.children[1] as Element).color).toBe(muted());
  });

  it("refuses an invalid date", () => {
    const ul = list();
    expect(() => {
      markKept(ul.firstElementChild as Element, { from: Number.NaN, reason: "Partial" });
    }).toThrow(TypeError);
    expect(ul.querySelector("[data-kept]")).toBeNull();
  });
});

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
    document.documentElement.removeAttribute("data-pointer");
    await page.viewport(1280, 720);
  });

  const SIZES = [1440, 390].flatMap((width) =>
    (["fine", "coarse"] as const).map((tier) => [width, tier] as const),
  );

  it.each(
    ["", "data-density=compact"].flatMap((density) =>
      SIZES.map(([width, tier]) => [width, tier, density] as const),
    ),
  )(
    "keeps every row and the list one height while loading at %ipx under a %s pointer (%s)",
    async (width, tier, density) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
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
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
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
        `<li><a class="cp-list-row" href="#t"><span class="cp-cell-stack"><strong>${title}</strong>${lines}</span>${END}</a></li>`,
    ],
    [
      "button",
      (title: string, lines: string) =>
        `<li><button class="cp-list-row" type="button"><span class="cp-cell-stack"><strong>${title}</strong>${lines}</span>${END}</button></li>`,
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
    async (_form, _name, width, tier, item) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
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
    async (_form, width, tier, row) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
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
          if (reach.some((px) => px > 0.01)) {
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
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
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
    async (width, tier, density) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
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
    async (width, tier, density) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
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

  it.each(["fine", "coarse"] as const)(
    "makes a compact row of a data-row length one line that tall under a %s pointer",
    (tier) => {
      document.documentElement.dataset["pointer"] = tier;
      const loaded = listOf(
        "data-density=compact",
        '<li><div class="cp-list-row"><span class="cp-cell-stack"><span>Mushishi</span></span></div></li>',
      );
      const want = heights(loaded)[0] ?? 0;
      const ul = listOf("data-density=compact", "");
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
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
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

describe("a row that holds its own action", () => {
  /** A failed upload's row, its Retry beside the state, in a list `width` wide. */
  function retryRow(width: string): {
    readonly body: HTMLElement;
    readonly retry: HTMLButtonElement;
  } {
    const ul = list();
    ul.style.inlineSize = width;
    const row = ul.querySelector<HTMLElement>(".cp-list-row");
    const body = row?.querySelector<HTMLElement>(".cp-cell-stack");
    if (row == null || body == null) {
      throw new Error("no row");
    }
    const lead = document.createElement("span");
    lead.className = "cp-icon";
    lead.dataset["cpIcon"] = "file-text";
    const end = document.createElement("span");
    end.dataset["part"] = "end";
    end.innerHTML = '<span class="cp-state" data-cp-state="failed">Not uploaded</span>';
    const retry = document.createElement("button");
    retry.className = "cp-button";
    retry.type = "button";
    retry.dataset["size"] = "sm";
    retry.innerHTML =
      '<span class="cp-icon" data-cp-icon="refresh-cw"></span><span class="cp-roll">Retry</span>';
    row.prepend(lead);
    row.append(end, retry);
    return { body, retry };
  }

  it("moves its state and action under the words when they leave the words no room", () => {
    const { body, retry } = retryRow("13rem");
    expect(body.getBoundingClientRect().width).toBeGreaterThanOrEqual(4 * 16 - 1);
    const roll = retry.querySelector(".cp-roll");
    expect(roll?.scrollWidth).toBeLessThanOrEqual(roll?.clientWidth ?? 0);
    expect(retry.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      body.getBoundingClientRect().bottom - 1,
    );
    expect(retry.getBoundingClientRect().right).toBeCloseTo(
      (body.closest(".cp-list-row") as HTMLElement).getBoundingClientRect().right - 16,
      0,
    );
  });

  it("keeps them on the words' line when the row has room", () => {
    const { body, retry } = retryRow("40rem");
    const line = (el: Element): number => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2;
    };
    expect(line(retry)).toBeCloseTo(line(body), 0);
  });
});

describe("a timeline's event", () => {
  /** A timeline of one event per text: its mark, its words and its time. */
  function timeline(texts: readonly string[]): HTMLOListElement {
    const ol = document.createElement("ol");
    ol.className = "cp-list";
    ol.dataset["variant"] = "timeline";
    ol.dataset["surface"] = "plain";
    ol.style.inlineSize = "20rem";
    for (const text of texts) {
      const mark = document.createElement("span");
      mark.dataset["part"] = "mark";
      mark.dataset["tone"] = "success";
      const words = document.createElement("p");
      words.textContent = text;
      const body = document.createElement("div");
      body.append(words);
      const time = document.createElement("time");
      time.textContent = "14:05";
      const end = document.createElement("span");
      end.dataset["part"] = "end";
      end.append(time);
      const row = document.createElement("div");
      row.className = "cp-list-row";
      row.dataset["lines"] = "wrap";
      row.append(mark, body, end);
      const li = document.createElement("li");
      li.append(row);
      ol.append(li);
    }
    document.body.append(ol);
    return ol;
  }

  /** The centre of the cap band of the first line `el`'s text draws. */
  function capCentre(el: Element): number {
    const mark = document.createElement("span");
    mark.style.cssText = "display: inline-block; inline-size: 0; block-size: 0";
    el.prepend(mark);
    const baseline = mark.getBoundingClientRect().bottom;
    mark.remove();
    const style = getComputedStyle(el);
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx === null) {
      throw new TypeError("no 2d context");
    }
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return baseline - ctx.measureText("H").actualBoundingBoxAscent / 2;
  }

  it("centres its glyph and its time on its first line's cap band, on one line or several", async () => {
    const ol = timeline([
      "Grabbed Arid's BD release",
      "Grabbed Arid's BD release of all 24 episodes, dual audio, replacing the web release",
    ]);
    await document.fonts.ready;
    const rows = [...ol.querySelectorAll(".cp-list-row")];
    const lines = rows.map((row) => {
      const p = row.querySelector("p") as HTMLElement;
      return Math.round(
        p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight),
      );
    });
    expect(lines[0]).toBe(1);
    expect(lines[1]).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      const first = capCentre(row.querySelector("p") as Element);
      const box = (row.querySelector('[data-part="mark"]') as Element).getBoundingClientRect();
      expect(Math.abs((box.top + box.bottom) / 2 - first)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(capCentre(row.querySelector("time") as Element) - first)).toBeLessThanOrEqual(
        0.5,
      );
    }
  });
});

describe("installRowActions", () => {
  const life = new AbortController();
  const still = document.createElement("style");
  still.textContent = "*, *::after { transition: none !important; }";
  beforeAll(() => {
    document.head.append(still);
    installRowActions({ signal: life.signal });
  });
  afterAll(() => {
    life.abort();
    still.remove();
  });

  /** A list row holding `parts` after its title, in a 40rem list. */
  function row(title: string, ...parts: string[]): HTMLElement {
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    ul.style.inlineSize = "40rem";
    ul.innerHTML = `<li><div class="cp-list-row"><span class="cp-cell-stack">${title}<small>Checked 4 minutes ago</small></span>${parts.join("")}</div></li>`;
    document.body.append(ul);
    return ul.querySelector(".cp-list-row") as HTMLElement;
  }

  const settle = () => new Promise((ok) => setTimeout(ok, 0));
  /** Puts the mouse on a block under the rows: an earlier file can leave it where a new row lands. */
  async function mouseAway(): Promise<void> {
    const off = document.createElement("div");
    off.style.blockSize = "2rem";
    document.body.append(off);
    await userEvent.hover(off);
  }
  const fill = (el: Element) => getComputedStyle(el).backgroundColor;
  const farEnd = (el: Element) => {
    const box = el.getBoundingClientRect();
    return { x: box.width - 4, y: box.height / 2 };
  };
  const clicks = (el: Element) => {
    const heard: EventTarget[] = [];
    el.addEventListener("click", (e) => {
      e.preventDefault();
      heard.push(e.target as EventTarget);
    });
    return heard;
  };

  it("makes a row of one link that link, whole: its ring, a press at its far end and the hover fill", async () => {
    const r = row('<a href="#frieren">Frieren</a>');
    await settle();
    const link = r.querySelector("a") as HTMLAnchorElement;
    await userEvent.tab();
    expect(document.activeElement).toBe(link);
    const ring = getComputedStyle(link, "::after");
    expect(ring.outlineStyle).toBe("solid");
    const box = r.getBoundingClientRect();
    expect(parseFloat(ring.inlineSize)).toBeCloseTo(box.width, 0);
    expect(parseFloat(ring.blockSize)).toBeCloseTo(box.height, 0);
    link.blur();
    const heard = clicks(link);
    await mouseAway();
    const rest = fill(r);
    await userEvent.click(r, { position: farEnd(r) });
    expect(heard).toEqual([link]);
    await userEvent.hover(r, { position: farEnd(r) });
    expect(fill(r)).toBe(colour("--cp-fill", "backgroundColor"));
    expect(fill(r)).not.toBe(rest);
  });

  it("makes a row whose one link is on its muted line that link, whole", async () => {
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    ul.style.inlineSize = "40rem";
    ul.innerHTML =
      '<li><div class="cp-list-row"><span class="cp-cell-stack"><span>deploy</span><small><a href="#ci">Minted by ci</a></small></span></div></li>';
    document.body.append(ul);
    await settle();
    const r = ul.querySelector(".cp-list-row") as HTMLElement;
    const link = r.querySelector("a") as HTMLAnchorElement;
    const box = r.getBoundingClientRect();
    const cover = getComputedStyle(link, "::after");
    expect(parseFloat(cover.inlineSize)).toBeCloseTo(box.width, 0);
    expect(parseFloat(cover.blockSize)).toBeCloseTo(box.height, 0);
    for (const [x, y] of [
      [box.left + 2, box.top + 2],
      [box.right - 2, box.bottom - 2],
    ] as const) {
      expect(document.elementFromPoint(x, y), `${String(x)}, ${String(y)}`).toBe(link);
    }
  });

  it("makes a row of one button that button, whole", async () => {
    const r = row(
      "<span>Quick check</span>",
      '<button class="cp-button" type="button">Cancel</button>',
    );
    await settle();
    const button = r.querySelector("button") as HTMLButtonElement;
    const heard = clicks(button);
    await userEvent.click(r, { position: { x: 4, y: 4 } });
    expect(heard).toEqual([button]);
  });

  it("gives a row of two actions no row hover and no row hit area, its title a link that underlines", async () => {
    const r = row(
      '<a href="#frieren">Frieren</a>',
      '<button class="cp-button" type="button">Grab</button>',
    );
    await settle();
    const link = r.querySelector("a") as HTMLAnchorElement;
    const button = r.querySelector("button") as HTMLButtonElement;
    const linkHeard = clicks(link);
    const buttonHeard = clicks(button);
    await mouseAway();
    const rest = fill(r);
    const blank = { x: r.getBoundingClientRect().width / 2, y: 1 };
    await userEvent.click(r, { position: blank });
    expect([...linkHeard, ...buttonHeard]).toEqual([]);
    await userEvent.hover(r, { position: blank });
    expect(fill(r)).toBe(rest);
    await userEvent.hover(link);
    expect(getComputedStyle(link).textDecorationColor).toBe(getComputedStyle(link).color);
  });

  it("gives a row of no action nothing under the mouse", async () => {
    const r = row("<span>Store full</span>");
    await settle();
    await mouseAway();
    const rest = fill(r);
    await userEvent.hover(r);
    expect(fill(r)).toBe(rest);
    expect(r.hasAttribute("data-cp-row-action")).toBe(false);
  });

  it("does not count a menu's items in a row as the row's actions", async () => {
    const r = row(
      "<span>Frieren</span>",
      '<button class="cp-button" type="button" popovertarget="m">More</button><div popover id="m" role="menu"><button role="menuitem" type="button">Rename</button><button role="menuitem" type="button">Delete</button></div>',
    );
    await settle();
    expect(r.hasAttribute("data-cp-row-action")).toBe(true);
    expect(r.querySelector("[data-cp-stretch]")?.textContent).toBe("More");
  });

  it("reads a row again when an action is added or taken away", async () => {
    const r = row('<a href="#frieren">Frieren</a>');
    await settle();
    expect(r.hasAttribute("data-cp-row-action")).toBe(true);
    const grab = document.createElement("button");
    grab.textContent = "Grab";
    r.append(grab);
    await settle();
    expect(r.hasAttribute("data-cp-row-action")).toBe(false);
    expect(r.querySelector("[data-cp-stretch]")).toBeNull();
    grab.remove();
    await settle();
    expect(r.querySelector("[data-cp-stretch]")).toBe(r.querySelector("a"));
  });

  /** A table row holding `outer` beside a nested table of one row holding
   *  `inner`, in a 40rem panel. */
  function nested(outer: string, inner: string): { outer: HTMLElement; inner: HTMLElement } {
    const table = document.createElement("table");
    table.className = "cp-table";
    table.style.inlineSize = "40rem";
    table.innerHTML = `<tbody><tr><td>${outer}</td><td><table class="cp-table"><tbody><tr><td>${inner}</td><td>Blank</td></tr></tbody></table></td></tr></tbody>`;
    document.body.append(table);
    const [o, i] = table.querySelectorAll("tr");
    return { outer: o as HTMLElement, inner: i as HTMLElement };
  }

  it("keeps a nested row its one link, whole, when the row round it is read again", async () => {
    const t = nested('<a href="#outer">Outer</a>', '<a href="#inner">Inner</a>');
    await settle();
    const link = t.inner.querySelector("a") as HTMLAnchorElement;
    (t.outer.querySelector("a") as HTMLAnchorElement).href = "#moved";
    await settle();
    expect(t.outer.hasAttribute("data-cp-row-action")).toBe(false);
    expect(t.inner.hasAttribute("data-cp-row-action")).toBe(true);
    expect(link.hasAttribute("data-cp-stretch")).toBe(true);
    const heard = clicks(link);
    await userEvent.click(t.inner, { position: farEnd(t.inner) });
    expect(heard).toEqual([link]);
  });

  it("does not make a row whole by a link that is a nested row's", async () => {
    const t = nested("<span>Outer</span>", '<a href="#inner">Inner</a>');
    await settle();
    expect(t.outer.hasAttribute("data-cp-row-action")).toBe(false);
    expect(t.inner.hasAttribute("data-cp-row-action")).toBe(true);
    expect(t.inner.querySelector("a")?.hasAttribute("data-cp-stretch")).toBe(true);
  });

  it("reads the row round a nested row again when the nested row takes a link", async () => {
    const t = nested('<a href="#outer">Outer</a>', "<span>Inner</span>");
    await settle();
    expect(t.outer.hasAttribute("data-cp-row-action")).toBe(true);
    const link = document.createElement("a");
    link.href = "#inner";
    link.textContent = "Inner";
    t.inner.querySelector("td")?.replaceChildren(link);
    await settle();
    expect(t.outer.hasAttribute("data-cp-row-action")).toBe(false);
    expect(t.outer.querySelector("[data-cp-stretch]")).toBe(link);
    const heard = clicks(link);
    await userEvent.click(t.inner, { position: farEnd(t.inner) });
    expect(heard).toEqual([link]);
  });

  describe("a row's own tipped parts", () => {
    const tip = () => document.querySelector(".cp-tooltip");
    const tipSays = () => (tip()?.matches(":popover-open") === true ? tip()?.textContent : null);
    /** `part`'s centre, as a position in `r`. */
    const centreIn = (r: Element, part: Element) => {
      const row = r.getBoundingClientRect();
      const box = part.getBoundingClientRect();
      return { x: box.left - row.left + box.width / 2, y: box.top - row.top + box.height / 2 };
    };
    beforeEach(() => {
      const tips = new AbortController();
      installTooltips({ signal: tips.signal, delay: 100 });
      onTestFinished(() => {
        tips.abort();
      });
    });

    it("puts a focusable part over the row's action: its own target, its tip shown to a mouse", async () => {
      const r = row(
        '<a href="#frieren">Frieren</a>',
        '<span tabindex="0" data-cp-tip-toggle data-cp-tip="Step 2 of 4: grabbing">2/4</span>',
      );
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const part = r.querySelector("span[tabindex]") as HTMLElement;
      const at = centreIn(r, part);
      const box = r.getBoundingClientRect();
      expect(document.elementFromPoint(box.left + at.x, box.top + at.y)).toBe(part);
      const heard = clicks(link);
      await mouseAway();
      const rest = fill(r);
      await userEvent.hover(r, { position: at });
      await expect.poll(tipSays).toBe("Step 2 of 4: grabbing");
      expect(fill(r)).toBe(rest);
      await userEvent.pointer({ target: r, coords: at, keys: "[MouseLeft>]" });
      expect(fill(r)).toBe(rest);
      await userEvent.pointer({ target: r, coords: at, keys: "[/MouseLeft]" });
      expect(heard).toEqual([]);
      await mouseAway();
      await expect.poll(tipSays).toBeNull();
    });

    const tipped = () =>
      row(
        '<a href="#frieren">Frieren</a>',
        '<span tabindex="0" data-cp-tip-toggle data-cp-tip="Step 2 of 4: grabbing">2/4</span>',
      );

    it("follows neither row's action when a row lands above the row a mouse press holds", async () => {
      const r = tipped();
      await settle();
      const ul = r.closest("ul") as HTMLElement;
      const link = r.querySelector("a") as HTMLAnchorElement;
      const part = r.querySelector("span[tabindex]") as HTMLElement;
      const at = centreIn(r, part);
      const heard = clicks(link);
      const landed = () => {
        const li = document.createElement("li");
        li.innerHTML = r.outerHTML.replace("#frieren", "#dandadan");
        ul.prepend(li);
        return li.querySelector("a") as HTMLAnchorElement;
      };
      // A mouse on the row's far end: the release lands on the new row's.
      const end = { x: r.getBoundingClientRect().width - 4, y: at.y };
      await userEvent.pointer({ target: r, coords: end, keys: "[MouseLeft>]" });
      const other = clicks(landed());
      await settle();
      const top = ul.querySelector(".cp-list-row") as HTMLElement;
      await userEvent.pointer({ target: top, coords: end, keys: "[/MouseLeft]" });
      expect(heard).toEqual([]);
      expect(other).toEqual([]);
    });

    it("follows no action when a mouse pressed on a row lifts off it", async () => {
      const r = tipped();
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const heard = clicks(link);
      const off = document.createElement("div");
      off.style.blockSize = "2rem";
      document.body.append(off);
      // Moving a press off the link starts the link's native drag, which
      // takes the release, and in Firefox outlives the test and moves a
      // later file's :hover to where the drag went.
      r.addEventListener("dragstart", (e) => {
        e.preventDefault();
      });
      let lifted = false;
      off.addEventListener("pointerup", () => {
        lifted = true;
      });
      const end = { x: r.getBoundingClientRect().width - 4, y: 8 };
      await userEvent.pointer({ target: r, coords: end, keys: "[MouseLeft>]" });
      await userEvent.pointer({ target: off, keys: "[/MouseLeft]" });
      expect(lifted).toBe(true);
      expect(heard).toEqual([]);
      await userEvent.pointer({ target: r, coords: end, keys: "[MouseLeft>]" });
      await userEvent.pointer({ target: r, coords: end, keys: "[/MouseLeft]" });
      expect(heard).toEqual([link]);
    });

    it("takes Enter on the row's link as its action, and on a tipped part as none", async () => {
      const r = tipped();
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const part = r.querySelector("span[tabindex]") as HTMLElement;
      const heard = clicks(link);
      part.focus({ focusVisible: true });
      expect(tipSays()).toBe("Step 2 of 4: grabbing");
      await userEvent.keyboard("{Enter}");
      expect(heard).toEqual([]);
      expect(tipSays()).toBe("Step 2 of 4: grabbing");
      link.focus();
      await userEvent.keyboard("{Enter}");
      expect(heard).toEqual([link]);
    });

    it("shows a plain tipped part's tip to a mouse resting on it, while a press on it follows the action", async () => {
      const r = row(
        '<a href="#frieren">Frieren</a>',
        '<time datetime="2026-11-18T10:00" data-cp-tip="18 Nov 2026, 10:00">2h ago</time>',
      );
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const at = centreIn(r, r.querySelector("time") as Element);
      const heard = clicks(link);
      await mouseAway();
      await userEvent.hover(r, { position: at });
      await expect.poll(tipSays).toBe("18 Nov 2026, 10:00");
      expect(fill(r)).toBe(colour("--cp-fill", "backgroundColor"));
      await userEvent.hover(r, { position: { x: 4, y: at.y } });
      await expect.poll(tipSays).toBeNull();
      await userEvent.hover(r, { position: at });
      await expect.poll(tipSays).toBe("18 Nov 2026, 10:00");
      await userEvent.pointer({ target: r, coords: at, keys: "[MouseLeft>]" });
      expect(fill(r)).toBe(colour("--cp-fill-active", "backgroundColor"));
      await userEvent.pointer({ target: r, coords: at, keys: "[/MouseLeft]" });
      expect(heard).toEqual([link]);
    });

    it("hides a plain tipped part's tip once the mouse leaves the part by one pixel, onto the row's action or off the row", async () => {
      const r = row(
        '<a href="#frieren">Frieren</a>',
        '<time datetime="2026-11-18T10:00" data-cp-tip="18 Nov 2026, 10:00">2h ago</time>',
      );
      await settle();
      const time = r.querySelector("time") as HTMLElement;
      const box = r.getBoundingClientRect();
      const t = time.getBoundingClientRect();
      const past = { x: t.right - box.left, y: centreIn(r, time).y };
      expect(document.elementsFromPoint(t.right, t.top + t.height / 2)).not.toContain(time);
      for (const off of [() => userEvent.hover(r, { position: { x: 4, y: past.y } }), mouseAway]) {
        await mouseAway();
        await userEvent.hover(r, { position: centreIn(r, time) });
        await expect.poll(tipSays).toBe("18 Nov 2026, 10:00");
        await userEvent.hover(r, { position: past });
        await off();
        await expect.poll(tipSays).toBeNull();
      }
    });

    it("lets a press just past a part's open tip, between it and the part, follow the action", async () => {
      const r = row(
        '<a href="#frieren">Frieren</a>',
        '<time datetime="2026-11-18T10:00" data-cp-tip="18 Nov 2026, 10:00">2h ago</time>',
      );
      (r.closest("ul") as HTMLElement).style.marginBlockStart = "6rem";
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const time = r.querySelector("time") as HTMLElement;
      const heard = clicks(link);
      await mouseAway();
      await userEvent.hover(r, { position: centreIn(r, time) });
      await expect.poll(tipSays).toBe("18 Nov 2026, 10:00");
      const above = time.getBoundingClientRect().top - 3;
      expect((tip() as Element).getBoundingClientRect().bottom).toBeLessThan(above);
      const box = r.getBoundingClientRect();
      const at = { x: centreIn(r, time).x, y: above - box.top };
      expect(document.elementFromPoint(box.left + at.x, above)).toBe(link);
      await userEvent.click(r, { position: at, force: true });
      expect(heard).toEqual([link]);
    });

    it("keeps a row whole whose action sits inside a focusable cut line", async () => {
      const r = row(
        '<span class="cp-truncate" tabindex="0" data-cp-tip-toggle data-cp-tip="Frieren: Beyond Journey\'s End"><a href="#frieren">Frieren: Beyond Journey\'s End</a></span>',
      );
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const heard = clicks(link);
      await mouseAway();
      await userEvent.click(r, { position: farEnd(r) });
      expect(heard).toEqual([link]);
    });
  });

  it("makes a table row of one link that link, whole, and leaves a row of two to its cells", async () => {
    const { row: one, link } = libraryRow();
    const two = document.createElement("tr");
    two.innerHTML =
      '<td><a href="#mushishi">Mushishi</a></td><td><button type="button">Grab</button></td>';
    one.after(two);
    one.append(Object.assign(document.createElement("td"), { textContent: "2005" }));
    await settle();
    const heard = clicks(link);
    const cell = one.lastElementChild as HTMLElement;
    await userEvent.click(one, { position: farEnd(one) });
    expect(heard).toEqual([link]);
    await userEvent.hover(one, { position: farEnd(one) });
    expect(fill(cell)).toBe(colour("--cp-fill", "backgroundColor"));
    const rest = fill(two.cells[0] as Element);
    await userEvent.hover(two.cells[0] as Element, { position: { x: 1, y: 1 } });
    expect(fill(two.cells[0] as Element)).toBe(rest);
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
describe.each([
  ["fine", "regular", 24],
  ["coarse", "regular", 27],
  ["fine", "compact", 24],
  ["coarse", "compact", 24],
] as const)("rows side by side under a %s pointer in a %s list", (tier, density, min) => {
  const glyph =
    '<span class="cp-info" tabindex="0" role="img" aria-label="About" data-cp-tip="Kept"></span>';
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
        document.documentElement.removeAttribute("data-pointer");
      });
      document.documentElement.dataset["pointer"] = tier;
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
      // Every press box is wider than 2px, so a 2px step across finds any
      // that reaches into another row.
      for (const row of ul.querySelectorAll(".cp-list-row")) {
        const r = row.getBoundingClientRect();
        for (let y = r.top + 0.25; y < r.bottom; y += 0.5) {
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
describe.each(["fine", "coarse"] as const)(
  "a two-line row's other parts under a %s pointer",
  (tier) => {
    const glyph =
      '<span class="cp-info" tabindex="0" role="img" aria-label="About" data-cp-tip="Kept"></span>';
    const link = '<small>By <a href="#m">S</a></small>';
    const kept = `<small>Kept${glyph}</small>`;
    const actions =
      '<div class="cp-cluster" data-part="actions"><button class="cp-button" data-size="sm" type="button">Fix</button>' +
      '<button class="cp-button" data-size="sm" type="button">Logs</button></div>';
    const track =
      '<ol class="cp-track" aria-label="Grab progress"><li data-state="done">Found</li>' +
      '<li data-state="current" data-track-at="42" aria-current="step">Downloading</li>' +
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
        document.documentElement.removeAttribute("data-pointer");
      });
      document.documentElement.dataset["pointer"] = tier;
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
  },
);

// A tip names its control as an anchor while it shows; the row's first line
// is an anchor already, which the second line's press boxes are placed by.
describe.each(["fine", "coarse"] as const)(
  "a two-line row whose tipped first line shows its tip under a %s pointer",
  (tier) => {
    it("keeps every press in the row where it was, from the keyboard and the mouse", async () => {
      document.documentElement.dataset["pointer"] = tier;
      onTestFinished(() => {
        document.documentElement.removeAttribute("data-pointer");
      });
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
