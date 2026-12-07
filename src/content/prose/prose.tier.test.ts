import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { TARGET, TIER } from "../../core/test-helpers/tier.js";
import { renderMarkdown } from "../markdown/markdown.js";

const root = document.documentElement;
let sheet: HTMLLinkElement;

beforeAll(async () => {
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
  root.classList.add("cp");
  root.setAttribute("data-theme", "light");
});

afterAll(() => {
  sheet.remove();
  root.classList.remove("cp");
  root.removeAttribute("data-theme");
});

afterEach(() => {
  document.body.replaceChildren();
});

it(`keeps Copy's hit area at the ${TIER} pointer's ${String(TARGET)}px`, () => {
  const el = document.createElement("div");
  el.className = "cp-prose";
  el.style.inlineSize = "480px";
  document.body.append(el);
  renderMarkdown(el, "```\nx\n```\n", { base: "https://example.test/" });
  const copy = el.querySelector(".cp-copy");
  expect(copy).not.toBeNull();
  const box = (copy as HTMLElement).getBoundingClientRect();
  expect(box.height).toBeGreaterThanOrEqual(TARGET);
  expect(box.width).toBeGreaterThanOrEqual(TARGET);
});
