import { afterEach, describe, expect, it } from "vitest";

import * as thisPage from "./passkey-page.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import { newPage } from "./test-helpers/page.js";

const REFUSED = { kind: "failed", error: "SecurityError" } as const;

afterEach(() => {
  newPage();
});

/** Gives the page a permissions policy that denies `denied`, as Chromium
 *  tells it; one that knows neither ceremony unless `known`. */
function policed(denied: readonly string[], known = true): void {
  Object.defineProperty(document, "permissionsPolicy", {
    configurable: true,
    value: {
      features: () => (known ? ["publickey-credentials-get", "publickey-credentials-create"] : []),
      allowsFeature: (f: string) => !denied.includes(f),
    },
  });
}

describe("passkeysWork", () => {
  afterEach(() => {
    Reflect.deleteProperty(document, "permissionsPolicy");
  });

  it("fails only the ceremony the page's policy denies", () => {
    policed(["publickey-credentials-create"]);
    expect(passkeysWork("get")).toBe(true);
    expect(passkeysWork("create")).toBe(false);
  });

  it("holds when the policy does not know the feature", () => {
    policed(["publickey-credentials-get"], false);
    expect(passkeysWork("get")).toBe(true);
  });

  it("fails for the page's life once a ceremony is refused for the page", () => {
    expect(noteRefusal(REFUSED)).toBe(REFUSED);
    expect(passkeysWork("get")).toBe(false);
    expect(passkeysWork("create")).toBe(false);
  });

  it.each([
    { kind: "failed", error: "NotAllowedError" },
    { kind: "cancelled" },
    { kind: "failed", error: { ok: false, status: 403, error: "SecurityError" } },
    null,
  ])("holds after %j", (outcome) => {
    noteRefusal(outcome);
    expect(passkeysWork("get")).toBe(true);
  });
});

describe("whenRefused", () => {
  it("retires each held control once, on the refusal", () => {
    let runs = 0;
    whenRefused(() => {
      runs += 1;
    });
    noteRefusal({ kind: "cancelled" });
    expect(runs).toBe(0);
    noteRefusal(REFUSED);
    noteRefusal(REFUSED);
    expect(runs).toBe(1);
  });

  it("drops a control whose signal ended", () => {
    let runs = 0;
    const life = new AbortController();
    whenRefused(() => {
      runs += 1;
    }, life.signal);
    life.abort();
    noteRefusal(REFUSED);
    expect(runs).toBe(0);
  });
});

type PageModule = typeof thisPage;

const MODULE = new URL("./passkey-page.ts", import.meta.url).href;

/** A second document of this origin, as another tab or a reload makes,
 *  with its own copy of this module. */
async function openDocument(frame?: HTMLIFrameElement): Promise<HTMLIFrameElement> {
  const at = frame ?? document.createElement("iframe");
  const loaded = new Promise((resolve) => {
    at.addEventListener("load", resolve, { once: true });
  });
  if (frame === undefined) {
    at.srcdoc = "<!doctype html><title>page</title>";
    document.body.append(at);
  } else {
    at.contentWindow?.location.reload();
  }
  await loaded;
  return at;
}

async function moduleOf(frame: HTMLIFrameElement): Promise<PageModule> {
  const win = frame.contentWindow as (Window & { passkeyPage?: Promise<PageModule> }) | null;
  const doc = frame.contentDocument;
  if (win === null || doc === null) {
    throw new Error("moduleOf: the frame has no document");
  }
  const script = doc.createElement("script");
  script.textContent = `window.passkeyPage = import(${JSON.stringify(MODULE)});`;
  doc.head.append(script);
  if (win.passkeyPage === undefined) {
    throw new Error("moduleOf: the frame ran no script");
  }
  return win.passkeyPage;
}

/** Whether `page` had marked a refusal: a new refusal retires a control
 *  only on a page that had none. */
function wasRefused(page: PageModule): boolean {
  let retired = false;
  page.whenRefused(() => {
    retired = true;
  });
  page.noteRefusal(REFUSED);
  return !retired;
}

describe("the refusal mark", () => {
  const frames: HTMLIFrameElement[] = [];
  afterEach(() => {
    for (const frame of frames.splice(0)) {
      frame.remove();
    }
  });

  it("starts fresh when the page reloads", async () => {
    const frame = await openDocument();
    frames.push(frame);
    const before = await moduleOf(frame);
    before.noteRefusal(REFUSED);
    expect(wasRefused(before)).toBe(true);

    await openDocument(frame);
    expect(wasRefused(await moduleOf(frame))).toBe(false);
  });

  it("stays in the page whose ceremony was refused, not a second one", async () => {
    const first = await openDocument();
    frames.push(first);
    const refusedPage = await moduleOf(first);
    refusedPage.noteRefusal(REFUSED);
    const second = await openDocument();
    frames.push(second);
    const otherPage = await moduleOf(second);

    expect(wasRefused(otherPage)).toBe(false);
    expect(wasRefused(refusedPage)).toBe(true);
    expect(wasRefused(thisPage)).toBe(false);
  });
});
