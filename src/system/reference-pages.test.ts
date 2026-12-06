import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

afterEach(async () => {
  document.body.replaceChildren();
  await page.viewport(1280, 720);
});

/** A reference page loaded whole in a frame `width` px wide, its fonts in. */
async function open(name: string, width: number): Promise<Document> {
  await page.viewport(width, 800);
  const frame = document.createElement("iframe");
  Object.assign(frame.style, { inlineSize: `${String(width)}px`, blockSize: "800px", border: "0" });
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  frame.src = new URL(`../../docs/system/${name}`, import.meta.url).href;
  document.body.style.margin = "0";
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument as Document;
  await doc.fonts.ready;
  return doc;
}

const at = (doc: Document, selector: string): HTMLElement => {
  const el = doc.querySelector<HTMLElement>(selector);
  if (el === null) {
    throw new Error(`no ${selector}`);
  }
  return el;
};

describe("the parts reference page", () => {
  it.each([320, 390])(
    "shows each source's whole name in the list and detail at %ipx",
    async (w) => {
      const doc = await open("parts.html", w);
      for (const name of ["sonarr", "radarr"]) {
        const link = at(doc, `.cp-list-detail a[href="#${name}"]`);
        expect(link.getBoundingClientRect().width).toBeGreaterThan(0);
        expect(link.scrollWidth).toBeLessThanOrEqual(link.clientWidth + 1);
      }
      const box = at(doc, ".cp-list-detail > .cp-panel");
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1);
      const panel = box.getBoundingClientRect();
      const detail = at(doc, ".cp-list-detail > .cp-detail").getBoundingClientRect();
      expect(detail.top).toBeGreaterThanOrEqual(panel.bottom);
    },
  );

  it("docks the detail beside the list on a wide page", async () => {
    const doc = await open("parts.html", 1280);
    const panel = at(doc, ".cp-list-detail > .cp-panel").getBoundingClientRect();
    const detail = at(doc, ".cp-list-detail > .cp-detail").getBoundingClientRect();
    expect(detail.left).toBeGreaterThanOrEqual(panel.right);
    expect(detail.top).toBe(panel.top);
  });
});

describe.each([
  ["parts.html", "#sheet-title", "Show 42 results"],
  ["security.html", "dialog[open] h3", "Done"],
])("the %s dialog drawn in place", (name, title, primary) => {
  it(`stays on the page when ${primary} is pressed`, async () => {
    const doc = await open(name, 1280);
    const dialog = at(doc, title).closest("dialog") as HTMLDialogElement;
    const button = [...dialog.querySelectorAll<HTMLButtonElement>("footer button")].find(
      (b) => b.textContent.trim() === primary,
    ) as HTMLButtonElement;
    button.scrollIntoView();
    await userEvent.click(button);
    expect(dialog.open).toBe(true);
  });
});
