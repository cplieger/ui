// The filters and the text of a page, over the sample that has both.
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { useSystemSheet } from "../../../../src/system/test-helpers/css.js";
import client from "../../check/testdata/reviews/client.gen.ts?raw";
import api from "../../check/testdata/reviews/openapi.json";
import app from "../../check/testdata/reviews/app.json";
import needs from "../../check/testdata/reviews/pages/needs.json";
import pull from "../../check/testdata/reviews/pages/pull.json";
import words from "../../check/testdata/reviews/words/en.json";
import type { Plan, TextPlan } from "../../plan.ts";
import { done, opened, planOf } from "../test-helpers/sample.ts";
import { list } from "./list.ts";
import { facts, figures, filters, text } from "./parts.ts";

useSystemSheet();

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  host.style.width = "1100px";
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
});
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 3000 });
const plan = planOf({ app, pages: { needs, pull }, words, api, client });
const open = (name: string, address: string, answer: object, of: Plan = plan) => {
  const page = opened(host, {
    plan: of,
    page: name,
    makers: { list, filters, figures, facts, text },
    signal: life.signal,
    answer: () => done(answer),
  });
  page.go(address);
  return page;
};

test("a filter by free texts has those the answer counts, and the one that is set", async () => {
  const facets = { owner: { ada: 3, "b & c": 1 } };
  open("needs", "/?owner=gone", { items: [], total: 0, facets });
  const boxes = () =>
    [...host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")]
      .filter((one) =>
        ["ada", "b & c", "gone"].some((n) => one.labels?.[0]?.textContent.includes(n)),
      )
      .map((one) => [one.labels?.[0]?.textContent.trim(), one.checked]);
  await until(() =>
    expect(boxes()).toEqual([
      [expect.stringMatching(/^ada\s*3$/u), false],
      [expect.stringMatching(/^b & c\s*1$/u), false],
      ["gone", true],
    ]),
  );
});

test("a text in Markdown gives way to what stands there instead", async () => {
  const other = structuredClone(plan) as Plan;
  const piece = other.pages.find(({ page }) => page === "pull")!.pieces["text"] as TextPlan;
  Object.assign(piece.text, {
    when: [{ value: { from: "field", at: "/draft" }, is: false }],
    else: { value: { from: "field", at: "/title" }, show: "plain" },
  });
  const answer = { id: "1", title: "**Fix** the door", body: "**now**", offers: [] };
  const page = open("pull", "/pull/1", { ...answer, draft: true }, other);
  const prose = () => host.querySelector(".cp-prose");
  await until(() => expect(prose()?.textContent).toBe("**Fix** the door"));
  life.abort();
  host.replaceChildren();
  life = new AbortController();
  open("pull", "/pull/1", { ...answer, draft: false }, other);
  await until(() => expect(prose()?.querySelector("strong")?.textContent).toBe("now"));
  expect(page.messages).toEqual([]);
});
