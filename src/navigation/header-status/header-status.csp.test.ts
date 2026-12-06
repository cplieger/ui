import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createIcons } from "../../foundations/icons/icons.js";
import { createHeaderStatus, type StatusModel, type StatusStart } from "./header-status.js";

let destroy: () => void = () => undefined;

beforeAll(() => {
  const csp = document.createElement("meta");
  csp.httpEquiv = "Content-Security-Policy";
  csp.content = "style-src 'self'";
  document.head.append(csp);
});

afterEach(() => {
  destroy();
  document.body.replaceChildren();
});

function mount(): { panel: HTMLElement; update: (m: Partial<StatusModel>) => void } {
  const header = document.createElement("header");
  header.className = "cp-header";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cp-header-status";
  const words = document.createElement("span");
  words.textContent = "All good";
  button.append(words);
  const panel = document.createElement("div");
  panel.className = "cp-popover cp-status-panel";
  panel.popover = "auto";
  header.append(button, panel);
  document.body.append(header);
  const status = createHeaderStatus({ button, panel });
  destroy = () => {
    status.destroy();
  };
  return { panel, update: (m) => status.update({ conditions: [], work: [], ...m }) };
}

const { icon } = createIcons({ base: "/static/icons/" });
const start = (glyph: "play" | "refresh-cw"): StatusStart => ({
  id: "q",
  label: "Quick check",
  icon: icon(glyph),
  run: () => Promise.resolve(),
});
const drawn = (panel: HTMLElement) =>
  (panel.querySelector('[data-cp-start="q"] .cp-icon') as HTMLElement).style.getPropertyValue(
    "--cp-icon-image",
  );

describe("header status under a strict style policy", () => {
  it("refuses a style attribute on this page", () => {
    const probe = document.createElement("p");
    probe.setAttribute("style", "color: red");
    expect(probe.style.color).toBe("");
  });

  it("copies an app's icon with its drawing, and a later icon over it", () => {
    const { panel, update } = mount();
    update({ starts: [start("play")] });
    expect(drawn(panel)).toBe(icon("play").style.getPropertyValue("--cp-icon-image"));
    update({ starts: [start("refresh-cw")] });
    expect(drawn(panel)).toBe(icon("refresh-cw").style.getPropertyValue("--cp-icon-image"));
  });

  it("keeps an important icon property's priority in the copy and in a later icon over it", () => {
    const { panel, update } = mount();
    const sized = (glyph: "play" | "refresh-cw"): StatusStart => {
      const own = icon(glyph);
      own.style.setProperty("inline-size", "20px", "important");
      return { ...start(glyph), icon: own };
    };
    const copied = () => panel.querySelector('[data-cp-start="q"] .cp-icon') as HTMLElement;
    update({ starts: [sized("play")] });
    expect(copied().style.getPropertyPriority("inline-size")).toBe("important");
    update({ starts: [sized("refresh-cw")] });
    expect(drawn(panel)).toBe(icon("refresh-cw").style.getPropertyValue("--cp-icon-image"));
    expect(copied().style.getPropertyPriority("inline-size")).toBe("important");
  });

  it("keeps a shorthand that reads a custom property, with its priority, in the copy and in a later icon over it", () => {
    const { panel, update } = mount();
    const spaced = (glyph: "play" | "refresh-cw"): StatusStart => {
      const own = icon(glyph);
      own.style.setProperty("--gap", "8px");
      own.style.setProperty("margin", "var(--gap)", "important");
      return { ...start(glyph), icon: own };
    };
    const copied = () => panel.querySelector('[data-cp-start="q"] .cp-icon') as HTMLElement;
    update({ starts: [spaced("play")] });
    expect(getComputedStyle(copied()).marginInlineStart).toBe("8px");
    expect(copied().style.getPropertyPriority("margin")).toBe("important");
    update({ starts: [spaced("refresh-cw")] });
    expect(drawn(panel)).toBe(icon("refresh-cw").style.getPropertyValue("--cp-icon-image"));
    expect(getComputedStyle(copied()).marginInlineStart).toBe("8px");
    expect(copied().style.getPropertyPriority("margin")).toBe("important");
  });
});
