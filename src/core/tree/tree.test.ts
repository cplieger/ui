import { afterEach, describe, expect, it } from "vitest";

import { byId, h } from "./tree.js";

afterEach(() => {
  document.body.replaceChildren();
});

describe("h", () => {
  it("builds the tag with its attributes and skips an undefined one", () => {
    const a = h("a", { class: "cp-pill", href: "/x", title: undefined });
    expect(a).toBeInstanceOf(HTMLAnchorElement);
    expect(a.className).toBe("cp-pill");
    expect(a.getAttribute("href")).toBe("/x");
    expect(a.hasAttribute("title")).toBe(false);
  });

  it("appends nodes and strings in order, as text, and skips false, undefined and empty", () => {
    const b = h("b", {}, "<i>bold</i>");
    const p = h("p", {}, "one ", b, false, undefined, "", " two");
    expect(p.childNodes).toHaveLength(3);
    expect(p.textContent).toBe("one <i>bold</i> two");
    expect(p.querySelector("i")).toBeNull();
  });

  it("builds a bare element with no attributes", () => {
    const div = h("div");
    expect(div.attributes).toHaveLength(0);
    expect(div.childNodes).toHaveLength(0);
  });
});

describe("byId", () => {
  it("finds an id in a tree not yet in the document", () => {
    const inner = h("span", { id: "inner" });
    const top = h("div", {}, h("p", {}, inner));
    expect(byId(inner, "inner")).toBe(inner);
    expect(byId(top, "missing")).toBeNull();
  });

  it("finds an id in the document", () => {
    const span = h("span", { id: "here" });
    document.body.append(span);
    expect(byId(document.body, "here")).toBe(span);
  });
});
