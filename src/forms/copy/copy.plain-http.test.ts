import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { enhanceCopy } from "./copy.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

describe("enhanceCopy on a page that is not a secure context", () => {
  it("selects the text and names the copy keys, and never calls the clipboard", async () => {
    vi.stubGlobal("isSecureContext", false);
    const written = vi.spyOn(Clipboard.prototype, "writeText").mockResolvedValue();
    const box = document.createElement("div");
    box.className = "cp-code";
    const code = document.createElement("code");
    code.textContent = "ABCD-1234";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cp-button cp-copy";
    button.textContent = "Copy";
    box.append(code, button);
    document.body.append(box);
    enhanceCopy(button, { source: code, signal: life.signal });
    await userEvent.click(button);
    const hint = box.nextElementSibling as HTMLElement;
    await expect.poll(() => hint.hidden).toBe(false);
    expect(hint.textContent).toMatch(/^Selected\. Press (Ctrl\+C|⌘C) to copy\.$/);
    expect(getSelection()?.toString()).toBe("ABCD-1234");
    expect(written).not.toHaveBeenCalled();
    expect(button.hasAttribute("data-cp-state")).toBe(false);
  });
});
