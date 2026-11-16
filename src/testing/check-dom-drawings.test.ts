import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { renderMarkdown } from "../content/markdown/render.js";
import { renderChart, type ChartSpec } from "../data/chart/chart.js";
import { grid, named, points, seriesFrame } from "../data/chart/test-helpers/frames.js";
import { renderSparkline } from "../data/sparkline/sparkline.js";
import { createStateHistory } from "../data/state-history/state-history.js";
import { checkDOM, type Finding } from "./testing.js";

let styles: string[] = [];
const lives: AbortController[] = [];

beforeAll(async () => {
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
  document.documentElement.classList.add("cp");
  styles = [...document.styleSheets].flatMap((s) => (s.href === null ? [] : [s.href]));
});

afterEach(() => {
  for (const life of lives.splice(0)) {
    life.abort();
  }
  for (const n of document.querySelectorAll("[data-fixture]")) {
    n.remove();
  }
});

const check = (root: ParentNode): readonly Finding[] => checkDOM(root, { styles });

function figure(): HTMLElement {
  const box = document.createElement("div");
  box.dataset["fixture"] = "";
  box.style.inlineSize = "600px";
  const fig = document.createElement("figure");
  fig.className = "cp-chart";
  fig.append(Object.assign(document.createElement("figcaption"), { textContent: "Posts" }));
  box.append(fig);
  document.body.append(box);
  return fig;
}

function chart(spec: ChartSpec): HTMLElement {
  const fig = figure();
  const life = new AbortController();
  lives.push(life);
  renderChart(fig, spec, { signal: life.signal });
  return fig;
}

const months = Array.from({ length: 6 }, (_, i) => Date.UTC(2024, i, 1));
const line = (key: string) =>
  seriesFrame(months, [], { unit: "none", series: named([key, months.map((_, i) => i + 1)]) });

describe("checkDOM over the drawings ui makes", () => {
  it("passes a chart, its nested plot area included", () => {
    const fig = chart({ data: line("Posts"), mark: { mark: "line" } });
    expect(fig.querySelector("svg svg")).not.toBeNull();
    expect(check(fig)).toEqual([]);
  });

  it("passes a bubble chart's size key", () => {
    const fig = chart({
      x: { label: "GDP", domain: [0, 100] },
      y: { label: "Life", domain: [0, 100] },
      r: { label: "Population" },
      data: points([
        { key: "Asia", names: ["Laos", "Nepal"], x: [50, 20], y: [50, 20], r: [9, 1] },
      ]),
      mark: { mark: "scatter" },
    });
    expect(fig.querySelector('[data-part="size"] svg')).not.toBeNull();
    expect(check(fig)).toEqual([]);
  });

  it("passes a heatmap's colour key swatches", () => {
    const fig = chart({
      colour: { label: "Posts", thresholds: [4, 8, 12, 16] },
      data: grid({ names: ["0", "1", "2", "3"] }, { names: ["Mon", "Tue"] }, [
        [0, 3, 6, 9],
        [null, 12, 15, 18],
      ]),
      mark: { mark: "cell" },
    });
    expect(fig.querySelectorAll('[data-part="legend"] svg').length).toBeGreaterThan(0);
    expect(check(fig)).toEqual([]);
  });

  it("passes small multiples' panels", () => {
    const fig = chart({
      x: { type: "time", domain: [months[0] ?? 0, months.at(-1) ?? 0] },
      mark: { mark: "line" },
      facets: {
        unit: { one: "region", other: "regions" },
        panels: ["North", "South"].map((key) => ({ key, data: line(key) })),
      },
    });
    expect(fig.querySelectorAll('[data-part="panel"] [data-part="frame"] > svg').length).toBe(2);
    expect(check(fig)).toEqual([]);
  });

  it("passes a sparkline and a state history", () => {
    const box = document.createElement("div");
    box.dataset["fixture"] = "";
    const spark = document.createElement("span");
    spark.className = "cp-sparkline";
    box.append(spark);
    document.body.append(box);
    renderSparkline(spark, [4, 8, 6]);
    box.append(
      createStateHistory([{ state: "ok" }, { state: "down" }], {
        name: "Sonarr",
        states: {
          ok: { tone: "success", word: "Answered" },
          down: { tone: "danger", word: "Failed" },
        },
      }),
    );
    expect(box.querySelectorAll("svg").length).toBe(2);
    expect(check(box)).toEqual([]);
  });

  it("passes the code blocks and tables the markdown renderer draws", () => {
    const box = document.createElement("div");
    box.dataset["fixture"] = "";
    box.className = "cp-prose";
    document.body.append(box);
    renderMarkdown(box, "# Run\n\n```go\nfunc Run() {}\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n");
    expect(box.querySelector("code.language-go")).not.toBeNull();
    expect(check(box)).toEqual([]);
  });
});
