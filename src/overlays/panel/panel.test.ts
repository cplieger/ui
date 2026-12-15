import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { ask } from "../ask/ask.js";
import { installTooltips } from "../tooltip/tooltip.js";
import { enhancePanel } from "./panel.js";
import { copyInto, frame } from "../../core/test-helpers/frame.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) {
    p.hidePopover();
  }
  document.body.replaceChildren();
});

function page(
  heading = true,
  controls = true,
): {
  opener: HTMLButtonElement;
  panel: HTMLElement;
  after: HTMLButtonElement;
} {
  const root = document.createElement("div");
  // Static test markup, never caller text.
  root.setHTMLUnsafe(
    '<button type="button" id="opener" popovertarget="status">All good</button><button type="button" id="after">Search</button>' +
      `<div class="cp-popover" data-variant="panel" popover id="status">${heading ? "<h2>Status</h2>" : ""}${controls ? '<button type="button" id="first">Run a check</button><button type="button" id="last">Open the log</button>' : "<p>Every check passed.</p>"}</div>`,
  );
  document.body.append(root);
  const get = (id: string) => root.querySelector(`#${id}`) as HTMLElement;
  return {
    opener: get("opener") as HTMLButtonElement,
    panel: get("status"),
    after: get("after") as HTMLButtonElement,
  };
}

/** A message's read receipt: the composer, a line of the thread, the
 *  receipt's button and its panel. */
function receipt(): {
  composer: HTMLTextAreaElement;
  line: HTMLElement;
  opener: HTMLButtonElement;
  panel: HTMLElement;
} {
  const root = document.createElement("div");
  // Static test markup, never caller text.
  root.setHTMLUnsafe(
    '<textarea id="composer"></textarea><p id="line">Merge the scroll fix first.</p>' +
      '<button type="button" id="read" popovertarget="readers" aria-label="Read by 2 of 4">✓✓</button>' +
      '<div class="cp-popover" data-variant="panel" popover id="readers"><h2>Read by 2 of 4</h2><ul><li>kiro</li><li>codex</li></ul></div>',
  );
  document.body.append(root);
  const get = (id: string) => root.querySelector(`#${id}`) as HTMLElement;
  return {
    composer: get("composer") as HTMLTextAreaElement,
    line: get("line"),
    opener: get("read") as HTMLButtonElement,
    panel: get("readers"),
  };
}

const open = (panel: HTMLElement) => panel.matches(":popover-open");
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

describe("enhancePanel", () => {
  it("moves focus to the panel's heading as it opens, or else to its first control", async () => {
    const a = page();
    enhancePanel(a.panel, { signal: life.signal });
    await userEvent.click(a.opener);
    expect(document.activeElement?.tagName).toBe("H2");
    a.panel.hidePopover();
    document.body.replaceChildren();
    const b = page(false);
    enhancePanel(b.panel, { signal: life.signal });
    await userEvent.click(b.opener);
    expect(document.activeElement?.id).toBe("first");
  });

  it("closes as Tab leaves its last control, and focus goes on from its opener", async () => {
    const { opener, panel, after } = page();
    enhancePanel(panel, { signal: life.signal });
    opener.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Tab}{Tab}");
    expect(document.activeElement?.id).toBe("last");
    await userEvent.keyboard("{Tab}");
    expect(panel.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(after);
  });

  it("makes a panel with no role a dialog named by its heading, and keeps a name it has", () => {
    const { panel } = page();
    enhancePanel(panel, { signal: life.signal });
    expect(panel.getAttribute("role")).toBe("dialog");
    const h = panel.querySelector("h2");
    expect(h?.id).not.toBe("");
    expect(panel.getAttribute("aria-labelledby")).toBe(h?.id);
    document.body.replaceChildren();
    const b = page();
    b.panel.setAttribute("role", "region");
    b.panel.setAttribute("aria-label", "Status");
    enhancePanel(b.panel, { signal: life.signal });
    expect(b.panel.getAttribute("role")).toBe("region");
    expect(b.panel.hasAttribute("aria-labelledby")).toBe(false);
  });

  it("closes as Tab leaves its heading when it holds no control", async () => {
    const { opener, panel, after } = page(true, false);
    enhancePanel(panel, { signal: life.signal });
    opener.focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement?.tagName).toBe("H2");
    await userEvent.keyboard("{Tab}");
    expect(panel.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(after);
  });

  it("stays open as Tab leaves the last button of a question asked from inside it", async () => {
    const { opener, panel } = page();
    enhancePanel(panel, { signal: life.signal });
    opener.focus();
    await userEvent.keyboard("{Enter}");
    (panel.querySelector("#last") as HTMLElement).focus();
    const reply = ask("Open the log?", { focus: "answer" });
    const question = panel.querySelector("dialog");
    expect(question?.matches(":modal")).toBe(true);
    expect(document.activeElement).toBe(question?.querySelector('button[value="confirm"]'));
    await userEvent.keyboard("{Tab}");
    expect(panel.matches(":popover-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect(reply).resolves.toBe(false);
    expect(panel.matches(":popover-open")).toBe(true);
  });

  it("closes as Tab leaves its last control after a mouse press, and focus goes on from its opener", async () => {
    const { opener, panel, after } = page();
    enhancePanel(panel, { signal: life.signal });
    // A click that focuses no button, as WebKit's mouse press does.
    opener.click();
    await expect.poll(() => document.activeElement?.tagName).toBe("H2");
    await userEvent.keyboard("{Tab}{Tab}{Tab}");
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(after);
  });

  it("returns focus to its opener at Escape from inside a panel a press opened", async () => {
    const { composer, opener, panel } = receipt();
    enhancePanel(panel, { signal: life.signal });
    composer.focus();
    // A click that focuses no button, as WebKit's mouse press does.
    opener.click();
    await expect.poll(() => document.activeElement?.tagName).toBe("H2");
    await userEvent.keyboard("{Escape}");
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(opener);
  });
});

describe("enhancePanel with hover, under the system sheet", () => {
  useSystemSheet();
  beforeEach(() => {
    document.documentElement.classList.add("cp");
  });

  it("closes a panel a press opened at a click in the composer, which keeps the focus", async () => {
    const { composer, opener, panel } = receipt();
    enhancePanel(panel, { hover: true, signal: life.signal });
    await userEvent.click(opener);
    expect(open(panel)).toBe(true);
    await userEvent.click(composer);
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(composer);
  });

  it("opens once at a mouse's rest on its opener, focus left in the composer and no tip shown", async () => {
    installTooltips({ signal: life.signal });
    const { composer, opener, panel } = receipt();
    enhancePanel(panel, { hover: true, signal: life.signal });
    let opens = 0;
    panel.addEventListener("toggle", (e) => {
      opens += e.newState === "open" ? 1 : 0;
    });
    composer.focus();
    await userEvent.hover(opener);
    await expect.poll(() => open(panel), { timeout: 3000 }).toBe(true);
    await wait(800);
    expect(opens).toBe(1);
    expect(document.activeElement).toBe(composer);
    expect(document.querySelector(".cp-tooltip:popover-open")).toBeNull();
  });

  it("opens at no rest without hover, nor while another popover is open", async () => {
    const plain = receipt();
    enhancePanel(plain.panel, { signal: life.signal });
    await userEvent.hover(plain.opener);
    await wait(900);
    expect(open(plain.panel)).toBe(false);
    document.body.replaceChildren();
    const { opener, panel } = receipt();
    enhancePanel(panel, { hover: true, signal: life.signal });
    const menu = document.createElement("div");
    menu.popover = "manual";
    menu.textContent = "Sort by date";
    document.body.append(menu);
    menu.showPopover();
    await userEvent.hover(opener);
    await wait(900);
    expect(open(panel)).toBe(false);
  });

  it("keeps a panel a rest opened while the mouse is in it, and closes it 300ms after the mouse leaves both", async () => {
    const { line, opener, panel } = receipt();
    enhancePanel(panel, { hover: true, signal: life.signal });
    await userEvent.hover(opener);
    await expect.poll(() => open(panel), { timeout: 3000 }).toBe(true);
    await userEvent.hover(panel.querySelector("h2") as HTMLElement);
    await wait(700);
    expect(open(panel)).toBe(true);
    let left = Infinity;
    line.addEventListener(
      "pointerover",
      () => {
        left = performance.now();
      },
      { once: true },
    );
    await userEvent.hover(line);
    await expect.poll(() => open(panel), { timeout: 3000, interval: 20 }).toBe(false);
    expect(performance.now() - left).toBeGreaterThanOrEqual(250);
  });

  it("keeps a panel a rest opened open at a press on its opener, focuses its heading, and then stays as the mouse leaves", async () => {
    const { line, opener, panel } = receipt();
    enhancePanel(panel, { hover: true, signal: life.signal });
    const shown = new Promise((r) => {
      panel.addEventListener("toggle", r, { once: true });
    });
    await userEvent.hover(opener);
    await expect.poll(() => open(panel), { timeout: 3000 }).toBe(true);
    await shown;
    await userEvent.click(opener);
    expect(open(panel)).toBe(true);
    await expect.poll(() => document.activeElement?.tagName).toBe("H2");
    await userEvent.hover(line);
    await wait(700);
    expect(open(panel)).toBe(true);
  });

  it("moves no focus when a panel a rest opened closes at Escape, the caret staying in the composer", async () => {
    const { composer, opener, panel } = receipt();
    enhancePanel(panel, { hover: true, signal: life.signal });
    composer.focus();
    await userEvent.hover(opener);
    await expect.poll(() => open(panel), { timeout: 3000 }).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(open(panel)).toBe(false);
    expect(document.activeElement).toBe(composer);
  });
});

describe("enhancePanel in a second document", () => {
  it("closes as Tab leaves its heading when it holds no control", async () => {
    const { doc } = frame();
    const root = copyInto(doc, page(true, false).panel.parentElement as HTMLElement);
    const opener = root.querySelector("#opener") as HTMLButtonElement;
    const panel = root.querySelector("#status") as HTMLElement;
    enhancePanel(panel, { signal: life.signal });
    opener.click();
    await expect.poll(() => doc.activeElement?.tagName).toBe("H2");
    await userEvent.keyboard("{Tab}");
    expect(open(panel)).toBe(false);
  });
});
