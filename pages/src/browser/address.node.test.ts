import { describe, expect, test } from "vitest";

import type { PagePlan, Read, Term } from "../plan.ts";
import { addressesOf, sentBy } from "./address.ts";

const term = (name: string, kind: Term["kind"]): Term => ({ name, label: name, kind });
const films: Read = {
  call: "films.list",
  args: [{ to: ["limit"], value: { from: "is", value: 50 } }],
  terms: [
    term("q", "search"),
    term("state", "choices"),
    term("seen", "yes"),
    term("size", "number"),
    term("sort", "order"),
  ],
};
const counts: Read = { call: "films.counts", args: [], terms: [], same_as: "films" };
const page = (name: string, at?: string, data: PagePlan["data"] = {}): PagePlan => ({
  page: name,
  ...(at !== undefined && { at }),
  title: { words: "" },
  data,
  pieces: {},
  zones: "",
});
const { routes, href } = addressesOf([
  page("films", "/films", { films, counts }),
  page("film", "/films/:id"),
  page("new", "/films/new"),
  page("thread", "/threads/:path*"),
  page("why"),
]);
const field = (name: string) => ({ from: "field", at: `/${name}` }) as const;

describe("an address", () => {
  test("names its page and the terms of the page's reads", () => {
    const { route, dropped } = routes.parse(
      "/films",
      "?state=open&state=shut&q=heat&seen=true&x=1",
    );
    expect(route).toEqual({
      name: "films",
      params: {},
      query: { q: "heat", state: ["open", "shut"], seen: true, size: null, sort: null },
    });
    expect(dropped).toEqual(["x=1"]);
  });

  test("takes no number that is none", () => {
    expect(routes.parse("/films", "?size=1e9").route).toMatchObject({ query: { size: null } });
    expect(routes.parse("/films", "?size=-1.5").route).toMatchObject({ query: { size: "-1.5" } });
  });
});

describe("href", () => {
  const row = { id: "a/b ?", path: "work/a b", states: ["shut", "open"], none: "", new: "new" };
  const at = (go: Parameters<typeof href>[0]): string | undefined => href(go, { row });

  test("writes the parts of the path and the terms", () => {
    expect(at({ page: "film", with: { id: field("id") } })).toBe("/films/a%2Fb%20%3F");
    expect(at({ page: "thread", with: { path: field("path") } })).toBe("/threads/work/a%20b");
    expect(
      at({ page: "films", with: { state: field("states"), seen: { from: "is", value: true } } }),
    ).toBe("/films?state=open&state=shut&seen=true");
  });

  test("leaves out a term that is missing, and is none without a part of the path", () => {
    expect(at({ page: "films", with: { q: field("none") } })).toBe("/films");
    expect(at({ page: "film", with: { id: field("none") } })).toBeUndefined();
  });

  test("is none where a part of the path is no text an address can hold", () => {
    expect(
      href({ page: "film", with: { id: field("id") } }, { row: { id: "\uD800" } }),
    ).toBeUndefined();
  });

  test("is none for a page without an address, or where another page would open", () => {
    expect(at({ page: "why", with: {} })).toBeUndefined();
    expect(at({ page: "film", with: { id: field("new") } })).toBeUndefined();
  });

  test("takes the terms a row holds whole, and only those the page knows", () => {
    const go = {
      page: "films",
      with: { q: { from: "is", value: "x" } },
      terms: "/search",
    } as const;
    const saved = (search: unknown): string | undefined => href(go, { row: { search } });
    expect(saved({ state: ["open", "shut"], seen: true, size: "", from: "elsewhere" })).toBe(
      "/films?q=x&state=open&state=shut&seen=true",
    );
    expect(saved(null)).toBe("/films?q=x");
  });
});

describe("what a read sends", () => {
  const { route } = routes.parse("/films", "?state=open&seen=false");
  const terms = "query" in route ? route.query : {};

  test("is its own values and the terms that are set", () => {
    expect(sentBy(films, { films, counts }, terms, {})).toStrictEqual({
      limit: 50,
      state: ["open"],
      seen: false,
    });
  });

  test("is also what another read of the page is asked for", () => {
    expect(sentBy(counts, { films, counts }, terms, {})).toStrictEqual({
      state: ["open"],
      seen: false,
    });
  });
});
