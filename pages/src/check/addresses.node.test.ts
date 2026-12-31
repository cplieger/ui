import { describe, expect, it } from "vitest";

import type { PagePlan } from "../plan.ts";
import { addressesOf } from "./addresses.ts";

const page = (name: string, at?: string): PagePlan => ({
  page: name,
  ...(at !== undefined && { at }),
  title: { words: "" },
  data: {},
  pieces: {},
  zones: "",
});
const never = (name: string, why: string): never => {
  throw new Error(`${name}: ${why}`);
};
const patterns = (...ats: string[]): string[] =>
  addressesOf(
    { pages: ats.map((at, i) => page(`p${String(i)}`, at)), menu: [] },
    ["/api/films"],
    never,
  ).map(({ pattern }) => pattern);

describe("an address in Go", () => {
  it.each([
    ["/", ["/{$}"]],
    ["/films", ["/films"]],
    ["/films/:id", ["/films/{id}"]],
    ["/tasks/:path*", ["/tasks/{path...}"]],
    ["/jobs/:id?", ["/jobs/{id}", "/jobs"]],
    ["/:id?", ["/{id}", "/{$}"]],
  ])("%s", (at, all) => {
    expect(patterns(at)).toEqual(all);
  });

  it.each([
    ["/films", ["/films", "/{$}"]],
    ["/films/:id?", ["/films/{id}", "/films", "/{$}"]],
    ["/", ["/{$}"]],
    ["/:id?", ["/{id}", "/{$}"]],
  ])("is / as well for the first of the menu, beside %s", (at, all) => {
    const menu = [{ page: "films", icon: "", label: "" }];
    const found = addressesOf({ pages: [page("films", at)], menu }, [], never);
    expect(found.map(({ name, pattern }) => [name, pattern])).toEqual(
      all.map((pattern, i) => [["films", "films$", "films$$"][i], pattern]),
    );
  });

  it("is that of the home where there is one, and of no page then", () => {
    const own = { pages: [page("films", "/films")], menu: [], home: true } as const;
    const menu = [{ page: "films", icon: "", label: "" }];
    expect(addressesOf({ ...own, menu }, [], never)).toEqual([
      { name: "films", pattern: "/films", shell: "index.html" },
      { name: "$home", pattern: "/{$}", shell: "home.html" },
    ]);
    for (const at of ["/", "/:id?"]) {
      expect(() => addressesOf({ ...own, pages: [page("films", at)] }, [], never)).toThrow(
        "films: / is the home that app.json names",
      );
    }
  });

  it("is left out for a page that only opens from another", () => {
    expect(addressesOf({ pages: [page("part")], menu: [] }, [], never)).toEqual([]);
  });

  it.each([
    ["/a/:id?/b", 'only the last part can be ":id?"'],
    ["/a/:1", '"1" is no name'],
    ["/a/:x/:x", "two parts"],
    ["/a/..", '".." cannot stand'],
    ["/a b", '"a b" cannot stand'],
    ["/a/", '"" cannot stand'],
    ["/api/x", "the server answers /api itself"],
    ["/licenses", "the server answers /licenses itself"],
    ["/index.html", "the server answers /index.html itself"],
    ["/home.html", "the server answers /home.html itself"],
    ["/favicon.ico", "the server answers /favicon.ico itself"],
  ])("%s is refused", (at, why) => {
    expect(() => patterns(at)).toThrow(`p0: ${why}`);
  });

  it("is that of ui's own pages as well, and no page's then", () => {
    const app = {
      pages: [page("films", "/films")],
      menu: [],
      own: ["account", "settings"],
    } as const;
    expect(addressesOf(app, [], never).map(({ name, pattern }) => [name, pattern])).toEqual([
      ["$account", "/account"],
      ["$account$", "/account/{part...}"],
      ["$settings", "/settings/{section}"],
      ["$settings$", "/settings"],
      ["films", "/films"],
    ]);
    for (const at of ["/settings", "/account/:id"]) {
      expect(() => addressesOf({ ...app, pages: [page("films", at)] }, [], never)).toThrow(
        /films: \/\w+ is a page that ui draws in every app/u,
      );
    }
    // Go's ServeMux stops the server at two patterns of which neither is the narrower one.
    for (const at of ["/:repo/runs", "/:owner/:repo/pull/:n"]) {
      expect(() => addressesOf({ ...app, pages: [page("films", at)] }, [], never)).toThrow(
        "a page that ui draws in every app, answers some of the same addresses",
      );
    }
    expect(addressesOf({ ...app, pages: [page("films", "/:any*")] }, [], never)).toHaveLength(5);
  });

  it("is the sign-in's as well where the app has accounts, and no page's then", () => {
    const own = { pages: [page("films", "/films")], menu: [], accounts: "/api/auth" };
    expect(addressesOf(own, [], never).map(({ name, pattern }) => [name, pattern])).toEqual([
      ["films", "/films"],
      ["$sign_in", "/sign-in"],
      ["$setup", "/setup"],
      ["$invite", "/invite"],
      ["$register", "/register"],
    ]);
    expect(() => addressesOf({ ...own, pages: [page("setup", "/setup")] }, [], never)).toThrow(
      "setup: /setup is where people sign in",
    );
  });

  it("is refused under a name that Go does not take", () => {
    expect(() => addressesOf({ pages: [page("two-words", "/x")], menu: [] }, [], never)).toThrow(
      "only with letters",
    );
  });

  // The pairs and their answers are those of ServeMux's own rule
  // (https://pkg.go.dev/net/http#hdr-Precedence-ServeMux).
  it.each([
    ["/a/:x", "/:y/b"],
    ["/a/:x", "/a/:y"],
    ["/:x/b/:rest*", "/a/:y/c"],
  ])("%s beside %s is refused", (one, two) => {
    expect(() => patterns(one, two)).toThrow("neither is the narrower one");
  });
  it.each([
    ["/a/:x", "/a/new"],
    ["/:rest*", "/a/:x"],
    ["/:rest*", "/"],
    ["/a/:x/b", "/a/:x/c"],
    ["/a", "/a/:rest*"],
  ])("%s beside %s is taken", (one, two) => {
    expect(patterns(one, two)).toHaveLength(2);
  });
});
