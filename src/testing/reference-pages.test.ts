import { beforeAll, describe, expect, it } from "vitest";

import { build, useSystemSheet } from "../system/test-helpers/css.js";
import { checkDOM } from "./testing.js";

useSystemSheet();

declare global {
  // Vite's static glob, typed for the one form used here.
  interface ImportMeta {
    glob<T>(
      pattern: string,
      o: { query: "?raw"; import: "default"; eager: true },
    ): Record<string, T>;
  }
}

const PAGES = {
  ...import.meta.glob<string>("../../docs/system/*.html", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
  ...import.meta.glob<string>("../../templates/*.html", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
};

let styles: string[] = [];

beforeAll(() => {
  styles = [...document.styleSheets].flatMap((s) => (s.href === null ? [] : [s.href]));
});

describe("checkDOM over ui's reference pages", () => {
  const pages = Object.entries(PAGES).map(([path, html]) => [path.replace("../../", ""), html]);

  it("finds the reference pages and the templates", () => {
    expect(pages.map(([name]) => name)).toEqual(
      expect.arrayContaining(["docs/system/parts.html", "templates/app.html"]),
    );
  });

  it.each(pages)("passes %s as rendered", (_, html) => {
    const page = new DOMParser().parseFromString(html ?? "", "text/html");
    const host = build(page.body.innerHTML);
    expect(checkDOM(host, { styles })).toEqual([]);
  });
});
