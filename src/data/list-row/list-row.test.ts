import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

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
    expect(clock.width).toBe("14px");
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

  it("mutes a table row and writes its line in the first cell", () => {
    const row = document.createElement("tr");
    const first = document.createElement("td");
    first.textContent = "Frieren";
    const second = document.createElement("td");
    second.textContent = "1080p";
    row.append(first, second);
    const body = document.createElement("tbody");
    body.append(row);
    const table = document.createElement("table");
    table.className = "cp-table";
    table.append(body);
    document.body.append(table);
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" }, { locale: "en-GB" });
    expect(first.querySelector(".cp-kept")?.textContent).toBe(
      "Kept from 03:00: Sonarr walk partial",
    );
    expect(getComputedStyle(second).color).toBe(muted());
  });

  it("sets a table row's first cell with no stack over its kept line, and back with null", () => {
    const row = document.createElement("tr");
    const first = document.createElement("td");
    const name = document.createElement("a");
    name.href = "#t";
    name.textContent = "Frieren";
    first.append(name, " 2023");
    row.append(first);
    const table = document.createElement("table");
    table.className = "cp-table";
    table.createTBody().append(row);
    document.body.append(table);
    const before = [...first.childNodes];
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" }, { locale: "en-GB" });
    const stack = first.querySelector(":scope > .cp-cell-stack");
    expect(first.children).toHaveLength(1);
    expect(stack?.children).toHaveLength(2);
    expect(stack?.firstElementChild?.childNodes).toHaveLength(before.length);
    expect(before.every((n, i) => stack?.firstElementChild?.childNodes[i] === n)).toBe(true);
    expect(stack?.lastElementChild?.matches("small.cp-kept")).toBe(true);
    markKept(row, { from: today(4, 0), reason: "Sonarr walk partial" }, { locale: "en-GB" });
    expect(first.querySelectorAll(".cp-kept")).toHaveLength(1);
    markKept(row, null);
    expect(first.childNodes).toHaveLength(before.length);
    expect(before.every((n, i) => first.childNodes[i] === n)).toBe(true);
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

  afterEach(async () => {
    document.documentElement.removeAttribute("data-pointer");
    await page.viewport(1280, 720);
  });

  it.each([
    [1440, "fine"],
    [1440, "coarse"],
    [390, "fine"],
    [390, "coarse"],
  ] as const)(
    "keeps every row and the list one height while loading at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const ul = listOf("", ROWS);
      const before = { rows: heights(ul), block: ul.getBoundingClientRect().height };
      // A title in a mono face, a badge or none: every loaded row is one height.
      const lined = before.rows.slice(1);
      expect(Math.max(...lined) - Math.min(...lined)).toBeLessThan(0.01);
      const bones = skeletonListRow(ul);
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
      const bones = skeletonListRow(ul);
      ul.replaceChildren(...[...ul.children].map(() => bones.cloneNode(true)));
      expect(heights(ul)).toEqual(before.rows);
      expect(ul.getBoundingClientRect().height).toBe(before.block);
    },
  );

  // A line's chip is taller than the line's text, and three lines take no
  // trim.
  const chipped =
    '<li><div class="cp-list-row"><span class="cp-cell-stack"><a href="#t">Mushishi</a>' +
    '<span class="cp-meta">Sonarr <span class="cp-chip">Best</span></span><small>Checked 4 minutes ago</small></span>' +
    '<span data-part="end"><time>3h</time></span></div></li>';
  it.each(
    [1440, 390].flatMap((width) =>
      (["fine", "coarse"] as const).map((tier) => [width, tier] as const),
    ),
  )(
    "keeps a row of three lines, one holding a chip, one height loading at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const ul = listOf("", chipped.repeat(2));
      const before = heights(ul);
      const bones = skeletonListRow(ul);
      ul.replaceChildren(...[...ul.children].map(() => bones.cloneNode(true)));
      expect(heights(ul)).toEqual(before);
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
