import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { renderChart } from "../chart/chart.js";
import { binsFrame, named } from "../chart/test-helpers/frames.js";
import { enhanceShareBar } from "../share-bar/share-bar.js";
import { createStateHistory } from "../state-history/state-history.js";
import { fillEntry, legendEntry, legendList } from "./legend.js";

let life = new AbortController();
let sheet: HTMLLinkElement;

beforeEach(async () => {
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
  document.documentElement.classList.add("cp");
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
  sheet.remove();
  document.documentElement.classList.remove("cp");
});

// Each entry's chip, its swatch's presence and its words.
const entries = (legend: Element) =>
  [...legend.querySelectorAll(":scope > li > :is(.cp-chip, .cp-filter-chip)")].map((chip) => [
    chip.localName,
    chip.firstElementChild?.className,
    chip.querySelector(":scope > bdi")?.textContent,
  ]);

describe("the legend", () => {
  it("is a list of entries, each a chip of its swatch, its words and its value", () => {
    const list = legendList();
    const value = document.createElement("data");
    value.textContent = "12";
    list.append(legendEntry({ "data-tone": "success" }, "Answered", " ", value));
    document.body.append(list);
    expect(list.localName).toBe("ul");
    expect(list.className).toBe("cp-legend cp-cluster");
    expect(list.getAttribute("role")).toBe("list");
    const chip = list.querySelector(":scope > li > .cp-chip") as HTMLElement;
    expect(chip.dataset["tone"]).toBe("success");
    expect([...chip.children].map((c) => c.localName)).toEqual(["span", "bdi", "data"]);
    expect(chip.textContent).toBe("Answered 12");
    expect(getComputedStyle(list).listStyleType).toBe("none");
    expect(getComputedStyle(list).paddingInlineStart).toBe("0px");
    expect(getComputedStyle(value).fontWeight).toBe(getComputedStyle(document.body).fontWeight);
  });

  it("fills a chip again in place, its words' nodes inside the bdi", () => {
    const chip = document.createElement("a");
    chip.append("old");
    const words = document.createElement("em");
    words.textContent = "Best";
    const bdi = fillEntry(chip, [words], " 4");
    expect(chip.firstElementChild?.className).toBe("cp-swatch");
    expect(bdi.parentElement).toBe(chip);
    expect(bdi.innerHTML).toBe("<em>Best</em>");
    expect(chip.textContent).toBe("Best 4");
  });

  it("is what a chart, a share bar and a state history each draw", () => {
    const start = Date.UTC(2026, 10, 11, 7);
    const min = 60_000;
    const host = document.createElement("div");
    host.style.inlineSize = "600px";
    document.body.append(host);
    const figure = document.createElement("figure");
    figure.className = "cp-chart";
    figure.append(Object.assign(document.createElement("figcaption"), { textContent: "Plays" }));
    host.append(figure);
    renderChart(
      figure,
      {
        x: { domain: [start, start + 30 * min] },
        y: { label: "Plays" },
        data: binsFrame([start, start + 15 * min], [start + 15 * min, start + 30 * min], [], {
          series: named(["Movies", [1, 2]], ["Shows", [3, 4]]),
        }),
        mark: { mark: "rect" },
      },
      { signal: life.signal },
    );

    const box = document.createElement("div");
    box.className = "cp-share";
    // Static test markup, never caller text.
    box.setHTMLUnsafe(
      "<table><tbody>" +
        '<tr data-series="1"><th><a href="/best">Best</a></th><td><data value="3">3</data></td></tr>' +
        '<tr data-series="2"><th>Other</th><td><data value="1">1</data></td></tr>' +
        "</tbody></table>",
    );
    document.body.append(box);
    enhanceShareBar(box, { signal: life.signal });

    const history = createStateHistory([{ state: "ok" }, { state: "down" }], {
      name: "Sonarr",
      states: {
        ok: { tone: "success", word: "Answered" },
        down: { tone: "danger", word: "Failed" },
      },
    });
    document.body.append(history);

    const [rows, share, states] = [figure, box, history].map((el) =>
      el.querySelector(":scope > ul.cp-legend"),
    );
    expect(rows?.getAttribute("data-part")).toBe("legend");
    expect(entries(rows as Element).map((e) => e[2])).toEqual(["Movies", "Shows"]);
    expect(entries(share as Element)).toEqual([
      ["a", "cp-swatch", "Best"],
      ["button", "cp-swatch", "Other"],
    ]);
    expect(share?.querySelector("a")?.className).toBe("cp-filter-chip");
    expect(share?.querySelector("a")?.dataset["series"]).toBe("1");
    expect(entries(states as Element)).toEqual([
      ["span", "cp-swatch", "Answered"],
      ["span", "cp-swatch", "Failed"],
    ]);
  });
});
