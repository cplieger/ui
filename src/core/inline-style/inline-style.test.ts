import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { copyInlineStyle } from "./inline-style.js";

beforeAll(() => {
  const csp = document.createElement("meta");
  csp.httpEquiv = "Content-Security-Policy";
  csp.content = "style-src 'self'";
  document.head.append(csp);
});

afterEach(() => {
  document.body.replaceChildren();
});

const span = (): HTMLElement => {
  const el = document.createElement("span");
  document.body.append(el);
  return el;
};

describe("copyInlineStyle under a strict style policy", () => {
  it("refuses a style attribute on this page", () => {
    const probe = span();
    probe.setAttribute("style", "color: red");
    expect(probe.style.color).toBe("");
  });

  it("copies each property with its value and its priority", () => {
    const from = span();
    from.style.setProperty("--cp-icon-image", 'url("a.svg")', "important");
    from.style.setProperty("inline-size", "2rem");
    const to = span();
    copyInlineStyle(from, to);
    expect(to.style.getPropertyValue("--cp-icon-image")).toBe('url("a.svg")');
    expect(to.style.getPropertyPriority("--cp-icon-image")).toBe("important");
    expect(to.style.getPropertyValue("inline-size")).toBe("2rem");
    expect(to.style.getPropertyPriority("inline-size")).toBe("");
    expect(getComputedStyle(to).getPropertyValue("--cp-icon-image")).toBe('url("a.svg")');
  });

  it("drops every property of the target's own that the source lacks", () => {
    const from = span();
    from.style.setProperty("color", "red");
    const to = span();
    to.style.setProperty("inline-size", "2rem", "important");
    to.style.setProperty("color", "blue", "important");
    copyInlineStyle(from, to);
    expect([...to.style]).toEqual(["color"]);
    expect(to.style.getPropertyValue("color")).toBe("red");
    expect(to.style.getPropertyPriority("color")).toBe("");
  });

  it("leaves the source as it was", () => {
    const from = span();
    from.style.setProperty("color", "red", "important");
    copyInlineStyle(from, span());
    expect([...from.style]).toEqual(["color"]);
    expect(from.style.getPropertyPriority("color")).toBe("important");
  });

  it("keeps a shorthand whose value reads a custom property, with its priority", () => {
    const from = span();
    from.style.setProperty("--gap", "8px");
    from.style.setProperty("margin", "var(--gap)", "important");
    const to = span();
    copyInlineStyle(from, to);
    expect(getComputedStyle(to).marginInlineStart).toBe("8px");
    expect(getComputedStyle(to).marginBlockEnd).toBe("8px");
    expect(to.style.getPropertyPriority("margin")).toBe("important");
  });

  it("leaves an element copied onto itself as it was", () => {
    const el = span();
    el.style.setProperty("color", "red", "important");
    el.style.setProperty("inline-size", "2rem");
    copyInlineStyle(el, el);
    expect(el.style.getPropertyValue("color")).toBe("red");
    expect(el.style.getPropertyPriority("color")).toBe("important");
    expect(el.style.getPropertyValue("inline-size")).toBe("2rem");
  });
});
