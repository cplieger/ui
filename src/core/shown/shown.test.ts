import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { draw } from "../draw/draw.js";
import { isShown, shown, textOf, unlinked, type Thing } from "./shown.js";

let host: HTMLElement;
beforeEach(() => {
  host = document.createElement("p");
  document.body.append(host);
});
afterEach(() => {
  draw(host);
  host.remove();
});
const html = (thing: Thing, between?: string): string => {
  draw(host, shown(thing, between));
  return host.innerHTML;
};

describe("shown", () => {
  it("writes a text as text and a number in the reader's way", () => {
    expect(html("<b>")).toBe("&lt;b&gt;");
    expect(html(20114)).toBe((20114).toLocaleString());
  });

  it("puts what is between only between things that are there", () => {
    expect(html(["a", null, "", ["b", undefined], false, 3], " · ")).toBe("a · b · 3");
  });

  it("leads to a page of the app, and outside only where the link check agrees", () => {
    expect(html({ text: "Job", href: "/jobs/3" })).toBe('<a href="/jobs/3">Job</a>');
    expect(html({ text: "Repo", out: "https://example.org/a" })).toBe(
      '<a href="https://example.org/a" rel="external noreferrer">Repo</a>',
    );
    for (const out of ["javascript:alert(1)", "https://github.com@evil.example/", "/jobs", ""]) {
      expect(html({ text: "Repo", out })).toBe("Repo");
    }
  });

  it("is its words alone where a page's address is none to follow", () => {
    expect(html({ text: "Job", href: "javascript:alert(1)" })).toBe("Job");
  });

  it("keeps a time current and shows none for no time", () => {
    html({ at: Date.now() - 3 * 3_600_000 });
    const time = host.querySelector("time");
    expect(time?.dateTime).toMatch(/^\d{4}-/);
    expect(time?.textContent).toMatch(/3/);
    expect(html({ at: Number.NaN })).toBe("");
    html([{ at: 0 }, [{ at: 0 }]]);
    expect(host.querySelectorAll("time")).toHaveLength(2);
  });

  it("draws a state in its tone with the tone's glyph or its own", () => {
    html({ state: "Failed", tone: "danger" });
    expect(host.querySelector(".cp-state")?.getAttribute("data-tone")).toBe("danger");
    expect(host.querySelector(".cp-icon")?.getAttribute("data-cp-icon")).toBe("circle-x");
    html({ state: "Waiting", tone: "accent", icon: "clock" });
    expect(host.querySelector(".cp-icon")?.getAttribute("data-cp-icon")).toBe("clock");
    html({ state: "Cancelled" });
    expect(host.querySelector(".cp-icon")).toBeNull();
    expect(host.textContent).toBe("Cancelled");
  });

  it("reads as one text where only words can stand", () => {
    expect(
      textOf([
        "Akira",
        " ",
        { state: "new" },
        { code: "a1" },
        { text: "x", href: "/" },
        { icon: "x" },
        null,
        3,
      ]),
    ).toBe("Akira newa1x3");
    expect(textOf({ at: Date.UTC(1988, 6, 16, 12) })).toContain("1988");
    expect(textOf({ at: Number.NaN })).toBe("");
  });

  it("knows what shows nothing", () => {
    const none: Thing[] = [undefined, null, false, "", [], [null, [""]]];
    expect(none.map(isShown)).toEqual([false, false, false, false, false, false]);
    const some: Thing[] = [0, "a", [null, "a"], { icon: "x" }];
    expect(some.map(isShown)).toEqual([true, true, true, true]);
  });
});

describe("unlinked", () => {
  it("leaves the words of a link, also among others, and nothing else changes", () => {
    const state = { state: "new" };
    expect(
      unlinked([
        { text: "Page", href: "#p" },
        [{ text: "Out", out: "https://example.com" }],
        state,
        null,
      ]),
    ).toEqual(["Page", ["Out"], state, null]);
  });
});
