import { describe, expect, it } from "vitest";
import { merge } from "./merge.js";

const base = {
  every: 60,
  languages: ["en"],
  sites: [
    { id: "a", url: "https://a.example", key: { set: true } },
    { id: "b", url: "https://b.example" },
  ],
};

describe("my changes on top of theirs", () => {
  it("keep what the other one saved, where I changed nothing", () => {
    const theirs = { ...base, sites: [...base.sites, { id: "c", url: "https://c.example" }] };
    expect(merge(base, { ...base, every: 30 }, theirs)).toEqual({ ...theirs, every: 30 });
  });
  it("win where both changed the same value", () => {
    expect(merge(base, { ...base, every: 30 }, { ...base, every: 45 })).toEqual({
      ...base,
      every: 30,
    });
  });
  it("meet in one entry of a list, and carry a new secret alone", () => {
    const [a, b] = base.sites;
    const mine = { ...base, sites: [{ ...a, key: { value: "new" } }, b] };
    const theirs = { ...base, sites: [{ ...a, url: "https://a2.example" }, b] };
    expect(merge(base, mine, theirs)).toEqual({
      ...base,
      sites: [{ id: "a", url: "https://a2.example", key: { value: "new" } }, b],
    });
  });
  it("take away and add what I took away and added, and nothing else", () => {
    const [a, b] = base.sites;
    const c = { id: "c", url: "https://c.example" };
    const mine = { ...base, languages: ["fr"], sites: [b, { id: "", url: "https://new.example" }] };
    const theirs = { ...base, languages: ["en", "de"], sites: [a, b, c] };
    expect(merge(base, mine, theirs)).toEqual({
      every: 60,
      languages: ["de", "fr"],
      sites: [b, c, { id: "", url: "https://new.example" }],
    });
  });
  it("bring back an entry I changed while they removed it, not one I left alone", () => {
    const [a, b] = base.sites;
    const mine = { ...base, sites: [{ ...a, url: "https://a3.example" }, b] };
    expect(merge(base, mine, { ...base, sites: [] })).toEqual({
      ...base,
      sites: [{ ...a, url: "https://a3.example" }],
    });
  });
});
