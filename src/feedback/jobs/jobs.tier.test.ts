import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { TIER } from "../../core/test-helpers/tier.js";
import { enhanceJobs } from "./jobs.js";

let life = new AbortController();
let sheet: HTMLLinkElement;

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
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

it(`keeps a small Cancel at the ${TIER} pointer's control height`, () => {
  const ul = document.createElement("ul");
  ul.className = "cp-list";
  ul.innerHTML =
    '<li><div class="cp-list-row"><span class="cp-cell-stack"><strong data-part="kind">Finding subtitles</strong><a href="#job">Frieren, Season 1</a></span><button class="cp-button" data-size="sm" type="button" data-part="stop">Cancel</button><progress max="40" value="12" aria-label="Finding subtitles, Frieren, Season 1"></progress><small><span data-part="count">12 of 40</span> · <span data-part="phase">Searching providers</span></small></div></li>';
  document.body.append(ul);
  enhanceJobs(ul, { stop: () => Promise.resolve(), signal: life.signal });
  const row = ul.querySelector(".cp-list-row") as HTMLElement;
  const stop = row.querySelector('[data-part="stop"]') as HTMLElement;
  if (TIER === "coarse") {
    expect(stop.getBoundingClientRect().height).toBeCloseTo(44, 1);
    return;
  }
  const probe = document.createElement("div");
  probe.style.blockSize = "var(--cp-control-h-sm)";
  document.body.append(probe);
  const small = probe.getBoundingClientRect().height;
  expect(small).toBeLessThan(row.querySelector(".cp-cell-stack")?.clientHeight ?? 0);
  expect(stop.getBoundingClientRect().height).toBeCloseTo(small, 1);
});
