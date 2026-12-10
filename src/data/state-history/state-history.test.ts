import { afterEach, describe, expect, it } from "vitest";

import { createStateHistory } from "./state-history.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const STATES = {
  ok: { tone: "success", word: "Answered" },
  slow: { tone: "warning", word: "Slow" },
  down: { tone: "danger", word: "Failed" },
  skip: { tone: "neutral", word: "Not checked" },
} as const;

const checks = (...keys: (keyof typeof STATES)[]) => keys.map((state) => ({ state }));

const texts = (root: Element, selector: string) =>
  [...root.querySelectorAll(selector)].map((n) => n.textContent);

const chip = (pressed = false) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cp-filter-chip";
  button.setAttribute("aria-pressed", String(pressed));
  button.hidden = true;
  button.textContent = "Table view";
  document.body.append(button);
  return button;
};

const parts = (el: Element) => ({
  strip: el.querySelector("svg")?.hasAttribute("hidden"),
  legend: el.querySelector<HTMLElement>('[data-part="legend"]')?.hidden,
  table: el.querySelector<HTMLElement>('[data-part="table"]')?.hidden,
});

describe("createStateHistory", () => {
  it("draws one cell per observation, oldest first, in its state's tone", () => {
    const el = createStateHistory(checks("ok", "slow", "ok", "down"), {
      name: "Sonarr",
      states: STATES,
    });
    expect(el.className).toBe("cp-state-history");
    const cells = [...el.querySelectorAll("svg > rect")];
    expect(cells.map((c) => c.getAttribute("data-tone"))).toEqual([
      "success",
      "warning",
      "success",
      "danger",
    ]);
    expect(cells.map((c) => Number(c.getAttribute("x")))).toEqual([0.15, 25.15, 50.15, 75.15]);
    expect(cells[0]?.getAttribute("width")).toBe("24.7");
  });

  it("keeps every cell of a long history drawn, thinning the gap between them", () => {
    const el = createStateHistory(
      Array.from({ length: 400 }, () => ({ state: "ok" as const })),
      { name: "Sonarr", states: STATES },
    );
    const cells = [...el.querySelectorAll("svg > rect")];
    const widths = cells.map((c) => Number(c.getAttribute("width")));
    expect(cells).toHaveLength(400);
    expect(widths.every((w) => w > 0)).toBe(true);
    const last = cells.at(-1) as Element;
    expect(Number(last.getAttribute("x")) + Number(last.getAttribute("width"))).toBeLessThan(100);
  });

  it("names the strip with each state's count, in the order the states are given", () => {
    const el = createStateHistory(checks("down", "ok", "ok", "skip"), {
      name: "Sonarr, the last 4 checks",
      states: STATES,
    });
    const strip = el.querySelector("svg") as SVGSVGElement;
    expect(strip.getAttribute("role")).toBe("img");
    expect(strip.getAttribute("aria-label")).toBe(
      "Sonarr, the last 4 checks: 2 answered, 1 failed, 1 not checked",
    );
  });

  it("lists in the legend only the states that occur, each with its tone", () => {
    const el = createStateHistory(checks("skip", "ok"), { name: "Sonarr", states: STATES });
    const keys = [...el.querySelectorAll('[data-part="legend"] > span')];
    expect(keys.map((k) => [k.textContent, k.getAttribute("data-tone")])).toEqual([
      ["Answered", "success"],
      ["Not checked", "neutral"],
    ]);
  });

  it("writes the same observations as a table, the newest first, each row headed by its check", () => {
    const el = createStateHistory([{ state: "ok", label: "14:00" }, ...checks("down", "ok")], {
      name: "Sonarr",
      states: STATES,
    });
    const table = el.querySelector(
      '.cp-panel[data-flush][data-part="table"] > table.cp-table',
    ) as HTMLTableElement;
    expect(table.getAttribute("aria-label")).toBe("Sonarr");
    expect(
      [...(table.tHead?.rows[0]?.cells ?? [])].map((c) => [c.textContent, c.getAttribute("scope")]),
    ).toEqual([
      ["Check", "col"],
      ["State", "col"],
    ]);
    expect(
      [...(table.tBodies[0]?.rows ?? [])].map((r) => [
        r.cells[0]?.localName,
        r.cells[0]?.getAttribute("scope"),
        r.cells[0]?.textContent,
        r.cells[1]?.localName,
        r.cells[1]?.textContent,
      ]),
    ).toEqual([
      ["th", "row", "Check 3, the latest", "td", "Answered"],
      ["th", "row", "Check 2", "td", "Failed"],
      ["th", "row", "14:00", "td", "Answered"],
    ]);
    expect(el.querySelector("details, summary")).toBeNull();
  });

  it("shows the table in the strip's place through its Table view chip, by its aria-pressed", () => {
    const toggle = chip();
    const el = createStateHistory(checks("ok", "down"), {
      name: "Sonarr",
      states: STATES,
      toggle,
      signal: life.signal,
    });
    document.body.append(el);
    expect(toggle.hidden).toBe(false);
    expect(parts(el)).toEqual({ strip: false, legend: false, table: true });
    toggle.click();
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(parts(el)).toEqual({ strip: true, legend: true, table: false });
    expect(el.querySelector("table")?.checkVisibility()).toBe(true);
    toggle.click();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(parts(el)).toEqual({ strip: false, legend: false, table: true });
  });

  it("starts on the table when its chip starts pressed", () => {
    const el = createStateHistory(checks("ok"), {
      name: "Sonarr",
      states: STATES,
      toggle: chip(true),
    });
    expect(parts(el)).toEqual({ strip: true, legend: true, table: false });
  });

  it("keeps the table hidden with no chip", () => {
    const el = createStateHistory(checks("ok"), { name: "Sonarr", states: STATES });
    expect(parts(el)).toEqual({ strip: false, legend: false, table: true });
  });

  it("hides its chip, shows the strip and stops following the chip when its signal aborts", () => {
    const toggle = chip(true);
    const el = createStateHistory(checks("ok"), {
      name: "Sonarr",
      states: STATES,
      toggle,
      signal: life.signal,
    });
    life.abort();
    expect(toggle.hidden).toBe(true);
    expect(parts(el)).toEqual({ strip: false, legend: false, table: true });
    toggle.hidden = false;
    toggle.click();
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(parts(el)).toEqual({ strip: false, legend: false, table: true });
  });

  it("writes its words in another language", () => {
    const el = createStateHistory([{ state: "ok" }, { state: "ok" }], {
      name: "Sonarr",
      states: { ok: { tone: "success", word: "Répond" } },
      words: {
        tally: (n, w) => `${w} : ${String(n)}`,
        point: "Contrôle",
        state: "État",
        label: (n, latest) => (latest ? `Dernier (${String(n)})` : `N° ${String(n)}`),
      },
    });
    expect(el.querySelector("svg")?.getAttribute("aria-label")).toBe("Sonarr: Répond : 2");
    expect(texts(el, "thead th")).toEqual(["Contrôle", "État"]);
    expect(texts(el, "tbody th")).toEqual(["Dernier (2)", "N° 1"]);
  });

  it("names an empty strip by its name alone", () => {
    const el = createStateHistory([], { name: "Sonarr", states: STATES });
    expect(el.querySelector("svg")?.getAttribute("aria-label")).toBe("Sonarr");
    expect(el.querySelectorAll("rect, [data-part='legend'] > *, tbody tr")).toHaveLength(0);
  });

  it("refuses a state it was not given, an inherited name included", () => {
    const states: Record<string, { tone: "success"; word: string }> = {
      ok: { tone: "success", word: "Answered" },
    };
    expect(() =>
      createStateHistory([{ state: "constructor" }], { name: "Sonarr", states }),
    ).toThrow(RangeError);
  });
});
