import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { TARGET, TIER } from "../../core/test-helpers/tier.js";
import { installAnnouncer } from "../announce/announce.js";
import { enhanceOutcome, type OutcomeResult } from "./outcome.js";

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

beforeEach(() => {
  installAnnouncer({ signal: life.signal });
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

async function until(check: () => boolean, ms = 2000): Promise<void> {
  const end = performance.now() + ms;
  while (!check()) {
    if (performance.now() > end) {
      throw new Error("timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

it(`gives the result's link a ${TIER} pointer's minimum press height, its words centred in it`, async () => {
  document.body.insertAdjacentHTML(
    "beforeend",
    '<table class="cp-table"><tbody><tr><td>[Arid] Frieren S01E04</td><td data-col="actions"><span class="cp-outcome">' +
      '<button class="cp-button" data-size="sm" type="button"><span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>' +
      '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span><span class="cp-roll">Download</span></button>' +
      "</span></td></tr></tbody></table>",
  );
  const cell = document.querySelector("td[data-col]") as HTMLTableCellElement;
  const button = cell.querySelector("button") as HTMLButtonElement;
  const { promise, resolve } = Promise.withResolvers<OutcomeResult>();
  enhanceOutcome(button, {
    run: () => promise,
    words: { busy: "Downloading…" },
    signal: life.signal,
  });
  button.click();
  // One line of words, shorter than the tier's minimum.
  resolve({ href: "#arid", words: "Pinned" });
  await until(() => cell.querySelector(".cp-outcome > a") !== null);
  const a = cell.querySelector(".cp-outcome > a") as HTMLElement;
  const link = a.getBoundingClientRect();
  expect(link.height).toBeCloseTo(TARGET, 0);
  const words = document.createRange();
  words.selectNodeContents(a);
  const text = words.getBoundingClientRect();
  expect(text.top + text.height / 2).toBeCloseTo(link.top + link.height / 2, 0);
});
