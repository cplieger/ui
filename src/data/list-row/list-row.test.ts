import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
} from "vitest";
import { userEvent } from "vitest/browser";

import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";
import { installRowActions, markKept, skeletonListRow } from "./list-row.js";
import { copyInto, frame } from "../../core/test-helpers/frame.js";
import { sameValueWrites } from "../../core/test-helpers/writes.js";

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
    expect(kept.textContent).toBe("As of 03:00: Sonarr walk partial");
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
      `As of ${day}, 14:02: Radarr is not answering`,
    );
  });

  it("takes the app's words, and a second mark rewrites the one line", () => {
    const ul = list();
    const row = ul.querySelector(".cp-list-row") as HTMLElement;
    const words = (time: string, reason = "") => `${reason}, since ${time}`;
    markKept(row, { from: today(3, 0), reason: "Partial" }, { words, locale: "en-GB" });
    markKept(row, { from: today(4, 30), reason: "Partial" }, { words, locale: "en-GB" });
    const lines = row.querySelectorAll(".cp-kept");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.textContent).toBe("Partial, since 04:30");
  });

  it("says the time alone with no reason", () => {
    const ul = list();
    markKept(ul.firstElementChild as Element, { from: today(14, 2) }, { locale: "en-GB" });
    expect(ul.querySelector(".cp-kept")?.textContent).toBe("As of 14:02");
  });

  describe("on a block", () => {
    const block = (html: string): HTMLElement => {
      const host = document.createElement("div");
      host.innerHTML = html;
      document.body.append(host);
      return host.firstElementChild as HTMLElement;
    };
    const cases = [
      [
        "a track",
        '<ol class="cp-track" role="list"><li data-state="done">Grabbed</li><li aria-current="step">Downloading</li></ol>',
        "next",
      ],
      [
        "a compact track",
        '<button class="cp-track-compact" type="button">Downloading</button>',
        "next",
      ],
      ["a facts list", '<dl class="cp-facts"><dt>Disk</dt><dd>1.2 TB free</dd></dl>', "next"],
      [
        "a meter group",
        '<div><div class="cp-meter"><span data-part="label">Disk</span><div data-part="bar"><meter value="0.4"></meter></div></div><div class="cp-meter"><span data-part="label">Memory</span><div data-part="bar"><meter value="0.6"></meter></div></div></div>',
        "next",
      ],
      [
        "a figure",
        '<div class="cp-figure"><span data-part="label">Open issues</span><span data-part="value">33</span></div>',
        "last",
      ],
    ] as const;
    for (const [name, html, place] of cases) {
      it(`gives ${name} data-kept and one small.cp-kept in its place, rewritten and taken away`, () => {
        const el = block(html);
        const markup = el.outerHTML;
        markKept(
          el,
          { from: today(14, 2), reason: "Netdata is not answering" },
          { locale: "en-GB" },
        );
        expect(el.hasAttribute("data-kept")).toBe(true);
        const line = place === "last" ? el.lastElementChild : el.nextElementSibling;
        expect(line?.matches("small.cp-kept")).toBe(true);
        expect(line?.textContent).toBe("As of 14:02: Netdata is not answering");
        markKept(el, { from: today(15, 30) }, { locale: "en-GB" });
        expect(document.querySelectorAll(".cp-kept")).toHaveLength(1);
        expect(document.querySelector(".cp-kept")?.textContent).toBe("As of 15:30");
        markKept(el, null);
        expect(document.querySelector(".cp-kept")).toBeNull();
        expect(el.outerHTML).toBe(markup);
      });
    }

    it("takes over the line a page wrote for a block, rewriting it and taking it away", () => {
      const host = document.createElement("div");
      host.innerHTML =
        '<dl class="cp-facts" data-kept><dt>Disk</dt><dd>1.2 TB</dd></dl><small class="cp-kept">As of 14:02</small>';
      document.body.append(host);
      const facts = host.firstElementChild as Element;
      markKept(
        facts,
        { from: today(15, 30), reason: "Netdata is not answering" },
        { locale: "en-GB" },
      );
      expect(host.querySelectorAll(".cp-kept")).toHaveLength(1);
      expect(facts.nextElementSibling?.textContent).toBe("As of 15:30: Netdata is not answering");
      markKept(facts, null);
      expect(host.querySelector(".cp-kept")).toBeNull();
      expect(facts.hasAttribute("data-kept")).toBe(false);
    });

    it("mutes a kept block's words and keeps its marks drawn", () => {
      const facts = block('<dl class="cp-facts"><dt>Disk</dt><dd>1.2 TB free</dd></dl>');
      const figure = block(
        '<div class="cp-figure" data-tone="success"><span data-part="label">Checks</span><span data-part="value">12</span></div>',
      );
      const meters = block(
        '<div><div class="cp-meter"><span data-part="label">Disk</span><div data-part="bar"><meter value="0.4"></meter></div></div></div>',
      );
      const meter = meters.querySelector("meter") as HTMLElement;
      const fill = getComputedStyle(meter).color;
      for (const el of [facts, figure, meters]) {
        markKept(el, { from: today(14, 2) });
      }
      expect(getComputedStyle(facts.querySelector("dd") as Element).color).toBe(muted());
      expect(getComputedStyle(figure.querySelector('[data-part="value"]') as Element).color).toBe(
        muted(),
      );
      expect(getComputedStyle(meters.querySelector('[data-part="label"]') as Element).color).toBe(
        muted(),
      );
      expect(getComputedStyle(meter).color).toBe(fill);
    });

    it("words a partial figure as the app asks", () => {
      const figure = block(
        '<div class="cp-figure"><span data-part="label">Open issues</span><span data-part="value">33</span></div>',
      );
      markKept(
        figure,
        { from: today(14, 2), reason: "two repos unread" },
        { words: (time) => `Partial, as of ${time}`, locale: "en-GB" },
      );
      expect(figure.lastElementChild?.textContent).toBe("Partial, as of 14:02");
    });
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
    expect(stack.lastElementChild?.textContent).toBe("As of 03:00: Sonarr walk partial");
    markKept(row, { from: today(4, 30), reason: "Radarr is not answering" }, { locale: "en-GB" });
    expect(row.querySelectorAll(".cp-kept")).toHaveLength(1);
    expect(row.querySelector(".cp-kept")?.textContent).toBe("As of 04:30: Radarr is not answering");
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

  it.each(["table", "list"] as const)(
    "keeps the focus and the selection on a stackless %s row's title link when marking wraps it",
    (kind) => {
      const link = document.createElement("a");
      link.href = "#frieren";
      link.textContent = "Frieren";
      let row: Element;
      if (kind === "table") {
        const cell = document.createElement("td");
        cell.append(link);
        const tr = document.createElement("tr");
        tr.append(cell);
        const table = document.createElement("table");
        table.className = "cp-table";
        table.createTBody().append(tr);
        document.body.append(table);
        row = tr;
      } else {
        const div = document.createElement("div");
        div.className = "cp-list-row";
        div.append(link, " 2023");
        const li = document.createElement("li");
        li.append(div);
        const ul = document.createElement("ul");
        ul.className = "cp-list";
        ul.append(li);
        document.body.append(ul);
        row = li;
      }
      const text = link.firstChild as Text;
      link.focus();
      document.getSelection()?.setBaseAndExtent(text, 1, text, 4);
      markKept(row, { from: today(3, 0), reason: "Partial" });
      expect(link.closest(".cp-cell-stack")).not.toBeNull();
      expect(document.activeElement).toBe(link);
      const sel = document.getSelection();
      expect([sel?.anchorNode, sel?.anchorOffset, sel?.focusNode, sel?.focusOffset]).toEqual([
        text,
        1,
        text,
        4,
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
      expect(stack.lastElementChild?.textContent).toBe("As of 03:00: Sonarr walk partial");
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
    expect(line.dataset["cpTip"]).toBe("As of 03:00: Sonarr walk partial");
    expect(line.matches('button[type="button"]:not([tabindex], [role], [aria-label])')).toBe(true);
    expect(line.hasAttribute("data-cp-tip-toggle")).toBe(true);
    markKept(row, { from: today(4, 30), reason: "Radarr is not answering" }, { locale: "en-GB" });
    expect(line.dataset["cpTip"]).toBe("As of 04:30: Radarr is not answering");
    markKept(row, null);
    expect(row.querySelector(".cp-kept")).toBeNull();
  });

  it("writes no same-value data-kept or tip when a row is marked again as it is", async () => {
    const { row } = libraryRow();
    const stack = row.querySelector(".cp-cell-stack") as HTMLElement;
    const cell = document.createElement("div");
    cell.className = "cp-title-cell";
    stack.replaceWith(cell);
    cell.append(stack);
    const kept = { from: today(3, 0), reason: "Sonarr walk partial" };
    markKept(row, kept, { locale: "en-GB" });
    const writes = await sameValueWrites(row, () => {
      markKept(row, kept, { locale: "en-GB" });
    }, ["data-kept", "data-cp-tip"]);
    expect(writes).toEqual([]);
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
    expect(stack.lastElementChild?.textContent).toBe("As of 03:00: Sonarr walk partial");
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
      if (state === "current") {
        const bar = document.createElement("progress");
        bar.max = 100;
        bar.value = 40;
        step.prepend(bar);
      }
      steps.append(step);
    }
    row.append(steps);
    markKept(row, { from: today(3, 0), reason: "Sonarr walk partial" });
    const [done, , todo] = [...steps.children].map((li) => getComputedStyle(li, "::before"));
    expect(done?.backgroundColor).toBe(colour("--cp-neutral-8", "backgroundColor"));
    expect(todo?.backgroundColor).toBe(colour("--cp-neutral-5", "backgroundColor"));
    const bar = getComputedStyle(steps.querySelector("progress") as Element);
    expect([bar.color, bar.backgroundColor]).toEqual([
      colour("--cp-neutral-8", "color"),
      colour("--cp-neutral-8", "backgroundColor"),
    ]);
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
    ol.dataset["divider"] = "timeline";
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

describe("a message's card", () => {
  /** Where the first line of `el`'s text sits. */
  function baseline(el: Element): number {
    const mark = document.createElement("span");
    mark.style.cssText = "display: inline-block; inline-size: 0; block-size: 0";
    el.prepend(mark);
    const at = mark.getBoundingClientRect().bottom;
    mark.remove();
    return at;
  }

  it("spaces its author line over its prose as a subject over its prose", async () => {
    const ol = document.createElement("ol");
    ol.className = "cp-list";
    ol.dataset["surface"] = "card";
    ol.dataset["lines"] = "wrap";
    ol.style.inlineSize = "40rem";
    const message = (subject: string) =>
      `<li><div class="cp-list-row"><div class="cp-cell-stack"><p><a href="#gpt">gpt</a></p>${subject}<div class="cp-prose"><p>The offer says yes.</p></div></div><span data-part="end"><time>3m ago</time></span></div></li>`;
    ol.innerHTML = message("<h3>Feed scroll</h3>") + message("");
    document.body.append(ol);
    await document.fonts.ready;
    const [titled, plain] = [...ol.querySelectorAll(".cp-cell-stack")];
    const over = (stack: Element | undefined, line: string) =>
      baseline(q(stack as Element, ".cp-prose > p")) - baseline(q(stack as Element, line));
    expect(Math.abs(over(plain, ":scope > p") - over(titled, ":scope > h3"))).toBeLessThanOrEqual(
      0.5,
    );
  });

  it("spaces its two lines over a hidden prose as two lines with none", async () => {
    const ol = document.createElement("ol");
    ol.className = "cp-list";
    ol.dataset["surface"] = "card";
    ol.dataset["lines"] = "wrap";
    ol.style.inlineSize = "40rem";
    const message = (prose: string) =>
      `<li><div class="cp-list-row"><div class="cp-cell-stack"><p><a href="#gpt">gpt</a></p><h3>Feed scroll</h3>${prose}</div><span data-part="end"><time>3m ago</time></span></div></li>`;
    ol.innerHTML =
      message('<div class="cp-prose" hidden><p>The offer says yes.</p></div>') + message("");
    document.body.append(ol);
    await document.fonts.ready;
    const [hidden, none] = [...ol.querySelectorAll(".cp-cell-stack")];
    const pitch = (stack: Element | undefined) =>
      baseline(q(stack as Element, ":scope > h3")) - baseline(q(stack as Element, ":scope > p"));
    expect(Math.abs(pitch(hidden) - pitch(none))).toBeLessThanOrEqual(0.5);
  });
});

describe("a timeline's joining line", () => {
  it("stops before a new-since marker, a day's heading and the foot, and nowhere else", () => {
    const ol = document.createElement("ol");
    ol.className = "cp-list";
    ol.dataset["divider"] = "timeline";
    const event = '<li><div class="cp-list-row">Added</div></li>';
    ol.innerHTML =
      event +
      event +
      '<li class="cp-since">Since your last visit</li>' +
      event +
      event +
      '<li><h3 class="cp-list-heading">Today</h3></li>' +
      event +
      event +
      '<li class="cp-list-foot"><button class="cp-button" type="button">Load older</button></li>';
    document.body.append(ol);
    const lines = [...ol.children].map((li) => getComputedStyle(li, "::before").content !== "none");
    expect(lines).toEqual([true, false, false, true, false, false, true, false, false]);
  });

  it("stops over a later rule a class short of its own", () => {
    const style = document.createElement("style");
    style.textContent = '.app .cp-list[data-divider="timeline"] > li::before { content: "x"; }';
    const app = document.createElement("div");
    app.className = "app";
    // Static test markup, never caller text.
    app.setHTMLUnsafe(
      '<ol class="cp-list" data-divider="timeline"><li><div class="cp-list-row">Added</div></li><li class="cp-since">Since</li><li><div class="cp-list-row">Added</div></li><li><h3 class="cp-list-heading">Today</h3></li></ol>',
    );
    document.body.append(style, app);
    const lines = [...app.querySelectorAll("li")].map(
      (li) => getComputedStyle(li, "::before").content,
    );
    expect([lines[0], lines[2]]).toEqual(["none", "none"]);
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
    expect(fill(r)).toBe(colour("--cp-wash-hover", "backgroundColor"));
    expect(fill(r)).not.toBe(rest);
  });

  it("writes no same-value stretch marks when a marked row changes", async () => {
    const r = row('<span class="cp-truncate"><a href="#frieren">Frieren</a></span>');
    await settle();
    expect(r.querySelector(".cp-truncate")?.hasAttribute("data-cp-stretch-line")).toBe(true);
    const writes = await sameValueWrites(r, async () => {
      (r.querySelector("small") as HTMLElement).textContent = "Checked now";
      await settle();
    }, ["data-cp-stretch", "data-cp-stretch-line"]);
    expect(writes).toEqual([]);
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

  const toggle =
    '<button class="cp-track-compact" type="button" data-cp-tip-toggle data-cp-tip="Step 2 of 4: Found, Sent, Downloading, Imported">Sent</button>';
  /** A row of `family` holding a title link and `parts` after it. */
  function rowOf(family: "list" | "table", ...parts: string[]): HTMLElement {
    const title = '<a href="#dungeon">Delicious in Dungeon</a>';
    if (family === "list") {
      return row(title, ...parts);
    }
    const host = document.createElement("div");
    host.style.inlineSize = "40rem";
    host.innerHTML = `<table class="cp-table"><tbody><tr><td><div class="cp-cell-stack">${title}<span class="cp-meta">Sonarr, TV, 2024</span></div></td><td>${parts.join("")}</td></tr></tbody></table>`;
    document.body.append(host);
    return host.querySelector("tr") as HTMLElement;
  }

  for (const family of ["list", "table"] as const) {
    it(`keeps a ${family} row's title link its one action beside a tip toggle, which keeps its own target`, async () => {
      const r = rowOf(family, toggle);
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const part = r.querySelector("button") as HTMLButtonElement;
      expect(r.hasAttribute("data-cp-row-action")).toBe(true);
      expect(r.querySelector("[data-cp-stretch]")).toBe(link);
      const box = part.getBoundingClientRect();
      expect(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)).toBe(
        part,
      );
      const heard = clicks(link);
      const rowBox = r.getBoundingClientRect();
      await userEvent.click(r, { position: { x: rowBox.width - 2, y: rowBox.height - 2 } });
      expect(heard).toEqual([link]);
    });
  }

  it("gives a row whose only control is a tip toggle no row action", async () => {
    const r = row(
      "<span>Seeders</span>",
      '<button type="button" class="cp-info" data-cp-tip="People sharing the release right now" data-cp-tip-toggle><span class="cp-visually-hidden">About seeders</span></button>',
    );
    await settle();
    expect(r.hasAttribute("data-cp-row-action")).toBe(false);
    expect(r.querySelector("[data-cp-stretch]")).toBeNull();
  });

  it("reads a row again when a button becomes or stops being a tip toggle", async () => {
    const r = row(
      '<a href="#frieren">Frieren</a>',
      '<button class="cp-button" type="button">Grab</button>',
    );
    await settle();
    const button = r.querySelector("button") as HTMLButtonElement;
    expect(r.hasAttribute("data-cp-row-action")).toBe(false);
    button.toggleAttribute("data-cp-tip-toggle", true);
    await settle();
    expect(r.querySelector("[data-cp-stretch]")).toBe(r.querySelector("a"));
    button.toggleAttribute("data-cp-tip-toggle", false);
    await settle();
    expect(r.hasAttribute("data-cp-row-action")).toBe(false);
    expect(r.querySelector("[data-cp-stretch]")).toBeNull();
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

    it("puts a focusable part over the row's action: its own target, its tip shown to a mouse's rest and kept by its click", async () => {
      const r = row(
        '<a href="#frieren">Frieren</a>',
        '<button type="button" data-cp-tip-toggle data-cp-tip="Step 2 of 4: grabbing">2/4</button>',
      );
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const part = r.querySelector("[data-cp-tip-toggle]") as HTMLElement;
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
      // A press keeps a tip toggle's tip once the mouse leaves, until a
      // second press.
      await mouseAway();
      expect(tipSays()).toBe("Step 2 of 4: grabbing");
      await userEvent.pointer({ target: r, coords: at, keys: "[MouseLeft]" });
      expect(tipSays()).toBeNull();
    });

    const tipped = () =>
      row(
        '<a href="#frieren">Frieren</a>',
        '<button type="button" data-cp-tip-toggle data-cp-tip="Step 2 of 4: grabbing">2/4</button>',
      );

    it("follows neither row's action when a row lands above the row a mouse press holds", async () => {
      const r = tipped();
      await settle();
      const ul = r.closest("ul") as HTMLElement;
      const link = r.querySelector("a") as HTMLAnchorElement;
      const part = r.querySelector("[data-cp-tip-toggle]") as HTMLElement;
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

    it("takes Enter on the row's link as its action, and on a tip toggle as its tip's toggle, never the action", async () => {
      const r = tipped();
      await settle();
      const link = r.querySelector("a") as HTMLAnchorElement;
      const part = r.querySelector("[data-cp-tip-toggle]") as HTMLElement;
      const heard = clicks(link);
      part.focus({ focusVisible: true });
      expect(tipSays()).toBe("Step 2 of 4: grabbing");
      await userEvent.keyboard("{Enter}");
      expect(heard).toEqual([]);
      expect(tipSays()).toBeNull();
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
      expect(fill(r)).toBe(colour("--cp-wash-hover", "backgroundColor"));
      await userEvent.hover(r, { position: { x: 4, y: at.y } });
      await expect.poll(tipSays).toBeNull();
      await userEvent.hover(r, { position: at });
      await expect.poll(tipSays).toBe("18 Nov 2026, 10:00");
      await userEvent.pointer({ target: r, coords: at, keys: "[MouseLeft>]" });
      expect(fill(r)).toBe(colour("--cp-wash-active", "backgroundColor"));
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

    it("keeps a row whole whose action sits inside a cut line", async () => {
      const r = row(
        '<span class="cp-truncate"><a href="#frieren" data-cp-tip="Frieren: Beyond Journey\'s End">Frieren: Beyond Journey\'s End</a></span>',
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
    expect(fill(cell)).toBe(colour("--cp-wash-hover", "backgroundColor"));
    const rest = fill(two.cells[0] as Element);
    await userEvent.hover(two.cells[0] as Element, { position: { x: 1, y: 1 } });
    expect(fill(two.cells[0] as Element)).toBe(rest);
  });

  describe("a cut line holding the row's one action", () => {
    const GLYPH = (id: string) =>
      `<button type="button" class="cp-info" id="${id}" data-cp-tip="Kept" data-cp-tip-toggle><span class="cp-visually-hidden">About</span></button>`;
    const CUT = (id: string, inner: string) =>
      `<small class="cp-truncate" id="${id}">From ${inner} today</small>`;
    const ACTION = '<a href="#m" id="act">Sonarr</a>';
    /** A list row whose stack holds `lines` under its title. */
    const listOf = (lines: string) => row(`<span>Frieren</span>${lines}`);
    /** A table row whose title cell holds the title link over `line`. */
    function titled(line: string): HTMLElement {
      const host = document.createElement("div");
      host.style.inlineSize = "40rem";
      host.innerHTML = `<table class="cp-table"><tbody><tr><td><div class="cp-title-cell"><div class="cp-cell-stack"><a href="#t" id="title">Frieren</a>${line}</div></div></td><td>1</td></tr></tbody></table>`;
      document.body.append(host);
      return host.querySelector("tr") as HTMLElement;
    }
    /** How `line` places its links' and glyphs' boxes. */
    const placed = (r: Element, line: string) => {
      const el = q(r, line);
      const after = (part: Element) => getComputedStyle(part, "::after");
      return [
        `${line} ${getComputedStyle(el).position} edge ${getComputedStyle(el).getPropertyValue("--cp-press-edge").trim() || "-"}`,
        ...[...el.querySelectorAll(":scope > a:not([data-cp-stretch]), .cp-info")].map((part) =>
          [
            part.id,
            getComputedStyle(part).position,
            part.matches(".cp-info") ? getComputedStyle(part, "::before").display : "-",
            after(part).insetBlockStart === "0px" ? "top 0" : "top off",
            after(part).translate === "none" ? "still" : "moved",
          ].join(" "),
        ),
      ];
    };

    it("places a glyph's box in a list row's cut line holding the action, then in one that does not", async () => {
      const r = listOf(CUT("cut", ACTION + GLYPH("g")));
      await settle();
      const holding = placed(r, "#cut");
      r.append(Object.assign(document.createElement("button"), { textContent: "Grab" }));
      await settle();
      const apart = placed(r, "#cut");
      (r.lastElementChild as HTMLElement).remove();
      await settle();
      const held = ["#cut static edge -", "g relative block top 0 still"];
      expect({ holding, apart, back: placed(r, "#cut") }).toEqual({
        holding: held,
        apart: ["#cut relative edge 0px", "act static - top 0 still", "g static block top 0 still"],
        back: held,
      });
    });

    it("places the boxes of a title cell's line beside a title link that is the action", async () => {
      const r = titled(`<small id="line">By Sonarr${GLYPH("g")}</small>`);
      await settle();
      expect(r.querySelector("[data-cp-stretch]")?.id).toBe("title");
      expect([placed(r, "#title"), placed(r, "#line")]).toEqual([
        ["#title static edge 0px"],
        ["#line relative edge 0px", "g static block top 0 still"],
      ]);
    });

    it("moves its boxes with the action from one cut line to another", async () => {
      const r = listOf(CUT("one", ACTION + GLYPH("g1")) + CUT("two", GLYPH("g2")));
      await settle();
      const before = [placed(r, "#one"), placed(r, "#two")];
      q(r, "#two").prepend(q(r, "#act"));
      await settle();
      const held = (line: string, glyph: string) => [
        `${line} static edge -`,
        `${glyph} relative block top 0 still`,
      ];
      const apart = (line: string, glyph: string) => [
        `${line} relative edge 0px`,
        `${glyph} static block top 0 still`,
      ];
      expect({ before, after: [placed(r, "#one"), placed(r, "#two")] }).toEqual({
        before: [held("#one", "g1"), apart("#two", "g2")],
        after: [apart("#one", "g1"), held("#two", "g2")],
      });
    });

    it("marks the cut line round the action, never a line that is the action, and moves and clears the mark", async () => {
      const r = listOf(CUT("one", ACTION + GLYPH("g1")) + CUT("two", GLYPH("g2")));
      const t = titled(CUT("cut", GLYPH("g")));
      await settle();
      const marked = () =>
        [r, t].flatMap((el) =>
          [...el.querySelectorAll("[id][data-cp-stretch-line]")].map((m) => m.id),
        );
      expect(marked()).toEqual(["one"]);
      expect(t.querySelector("#title")?.hasAttribute("data-cp-stretch")).toBe(true);
      q(r, "#two").prepend(q(r, "#act"));
      await settle();
      expect(marked()).toEqual(["two"]);
      r.append(Object.assign(document.createElement("button"), { textContent: "Grab" }));
      await settle();
      expect(marked()).toEqual([]);
      (r.lastElementChild as HTMLElement).remove();
      await settle();
      expect(marked()).toEqual(["two"]);
    });

    it("places a line made a cut line after the row was read as one holding the action", async () => {
      const r = listOf(`<small id="cut">From ${ACTION}${GLYPH("g")} today</small>`);
      const t = titled(
        `<small id="line">By ${ACTION.replace("act", "act2")}${GLYPH("g2")}</small>`,
      );
      q(t, "#title").removeAttribute("href");
      const wrap = q(t, ".cp-title-cell");
      wrap.className = "";
      await settle();
      q(r, "#cut").classList.add("cp-truncate");
      wrap.className = "cp-title-cell";
      await settle();
      expect([placed(r, "#cut"), placed(t, "#line")]).toEqual([
        ["#cut static edge -", "g relative block top 0 still"],
        ["#line static edge -", "g2 relative block top 0 still"],
      ]);
    });

    it("places a cut line round a row that holds the action as holding it", async () => {
      const r = listOf(
        CUT("cut", `<div class="cp-list-row"><span class="cp-cell-stack">${ACTION}</span></div>`),
      );
      await settle();
      expect(placed(r, "#cut")[0]).toBe("#cut static edge -");
    });

    it("places every cut line round the action, one inside another, as holding it", async () => {
      const r = titled(`<span id="line">Frieren ${CUT("cut", ACTION + GLYPH("g"))}</span>`);
      q(r, "#title").removeAttribute("href");
      await settle();
      expect([placed(r, "#line")[0], placed(r, "#cut")]).toEqual([
        "#line static edge -",
        ["#cut static edge -", "g relative block top 0 still"],
      ]);
    });
  });
});

describe("a list row's parts", () => {
  useSystemSheet({ still: true });

  const row = (inner: string, attrs = ""): HTMLElement =>
    build(`<ul class="cp-list"><li><div class="cp-list-row"${attrs}>${inner}</div></li></ul>`);
  const STACK = '<span class="cp-cell-stack">Upload</span>';
  const ACTION = '<button class="cp-button" type="button">Retry</button>';

  it.each([
    ["before", STACK + ACTION],
    ["after", ACTION + STACK],
  ])("lets its words %s its own action shrink to 4rem, and not without one", (_, inner) => {
    const stack = getComputedStyle(q(row(inner), ".cp-cell-stack"));
    expect([stack.flexGrow, stack.flexBasis]).toEqual(["1", "64px"]);
    expect(getComputedStyle(q(row(STACK), ".cp-cell-stack")).flexBasis).not.toBe("64px");
  });

  it("follows its action as it moves either side of its words and is removed", () => {
    const el = q(row(STACK + ACTION), ".cp-list-row");
    const basis = (): string => getComputedStyle(q(el, ".cp-cell-stack")).flexBasis;
    el.prepend(q(el, ".cp-button"));
    expect(basis()).toBe("64px");
    el.append(q(el, ".cp-button"));
    expect(basis()).toBe("64px");
    q(el, ".cp-button").remove();
    expect(basis()).not.toBe("64px");
  });

  const ONE =
    '<span class="cp-cell-stack">Frieren</span><button class="cp-button" type="button" aria-label="Open" data-cp-stretch><span class="cp-icon"></span></button>';

  it("lifts a one-action row's plain button under the mouse, pressed too, and not at rest", async () => {
    const el = row(ONE, " data-cp-row-action");
    expect(getComputedStyle(q(el, ".cp-button")).backgroundColor).toBe(resolved("var(--cp-fill)"));
    await userEvent.hover(q(el, ".cp-button"));
    const raised = resolved("var(--cp-surface-raised)");
    expect(getComputedStyle(q(el, ".cp-button")).backgroundColor).toBe(raised);
    q(el, ".cp-button").toggleAttribute("data-cp-pressed", true);
    expect(getComputedStyle(q(el, ".cp-button")).backgroundColor).toBe(raised);
  });

  it("lifts it over a later rule a class short of its own", async () => {
    const el = build(
      `<style>.app .cp-list li .cp-button:not([data-variant]) { background: red; }</style><div class="app"><ul class="cp-list"><li><div class="cp-list-row" data-cp-row-action>${ONE}</div></li></ul></div>`,
    );
    await userEvent.hover(q(el, ".cp-button"));
    expect(getComputedStyle(q(el, ".cp-button")).backgroundColor).toBe(
      resolved("var(--cp-surface-raised)"),
    );
  });
});

describe("markKept in a second document", () => {
  it("marks an item's row, putting the line in its second line's place", () => {
    const { doc } = frame();
    const li = copyInto(doc, list()).firstElementChild as HTMLLIElement;
    markKept(li, { from: today(3, 0), reason: "Partial" }, { locale: "en-GB" });
    const row = li.querySelector(".cp-list-row");
    expect(row?.hasAttribute("data-kept")).toBe(true);
    expect(row?.querySelector(".cp-cell-stack > small.cp-kept")?.textContent).toBe(
      "As of 03:00: Partial",
    );
  });

  it("wraps a stackless row's title in a stack, keeping focus on its link", () => {
    const { doc } = frame();
    const row = doc.createElement("div");
    row.className = "cp-list-row";
    const link = doc.createElement("a");
    link.href = "#frieren";
    link.textContent = "Frieren";
    row.append(link);
    doc.body.append(row);
    link.focus();
    markKept(row, { from: today(3, 0) }, { locale: "en-GB" });
    expect(row.querySelector(".cp-cell-stack > .cp-kept")?.textContent).toBe("As of 03:00");
    expect(doc.activeElement).toBe(link);
  });
});
