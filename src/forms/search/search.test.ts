import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { enhanceSearch } from "./search.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

describe("enhanceSearch", () => {
  it("empties the field on a press of Clear, tells the page as typing would, and gives focus back", async () => {
    const search = document.createElement("div");
    search.className = "cp-search";
    // Static test markup, never caller text.
    search.setHTMLUnsafe(
      '<input class="cp-input" type="search" placeholder="Search titles…" aria-label="Search titles" value="Frieren"><button class="cp-button" aria-label="Clear search"></button>',
    );
    document.body.append(search);
    const input = search.querySelector("input") as HTMLInputElement;
    const clear = search.querySelector("button") as HTMLButtonElement;
    const heard: string[] = [];
    input.addEventListener("input", () => heard.push(input.value));
    enhanceSearch(search, { signal: life.signal });
    expect(clear.type).toBe("button");
    await userEvent.click(clear);
    expect([input.value, heard, document.activeElement]).toEqual(["", [""], input]);
  });
});

describe("a search's clear button", () => {
  useSystemSheet({ still: true });

  const INPUT = '<input class="cp-input" type="search" placeholder="Search" aria-label="Search">';
  const CLEAR = '<button class="cp-button" type="button" aria-label="Clear search"></button>';

  it.each([
    ["after", INPUT + CLEAR],
    ["before", CLEAR + INPUT],
  ])("hides a clear button %s its field while the field is empty", (_, inner) => {
    const el = build(`<div class="cp-search">${inner}</div>`);
    expect(getComputedStyle(q(el, ".cp-button")).visibility).toBe("hidden");
    q(el, "input").setAttribute("value", "Frieren");
    expect(getComputedStyle(q(el, ".cp-button")).visibility).toBe("visible");
  });

  it("keeps hiding the clear button of an empty field as the two swap places", () => {
    const box = q(build(`<div class="cp-search">${INPUT + CLEAR}</div>`), ".cp-search");
    const clear = (): string => getComputedStyle(q(box, ".cp-button")).visibility;
    box.prepend(q(box, ".cp-button"));
    expect(clear()).toBe("hidden");
    box.prepend(q(box, "input"));
    expect(clear()).toBe("hidden");
    q(box, "input").remove();
    expect(clear()).toBe("visible");
  });
});
