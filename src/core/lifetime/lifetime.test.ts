import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, server } from "vitest/browser";

import { afterFontLoads, instances, shared, until, whenAborted } from "./lifetime.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    gc: () => Promise<void>;
  }
}

afterEach(() => {
  document.adoptedStyleSheets = [];
  document.body.replaceChildren();
});

describe("shared", () => {
  it("starts once for every caller and stops when the last caller's signal aborts", () => {
    const runs: AbortSignal[] = [];
    const page = shared((signal) => runs.push(signal));
    const a = new AbortController();
    const b = new AbortController();
    page.install({ signal: a.signal });
    page.install({ signal: b.signal });
    expect(runs).toHaveLength(1);
    expect(page.active).toBe(true);
    a.abort();
    expect(runs[0]?.aborted).toBe(false);
    b.abort();
    expect(runs[0]?.aborted).toBe(true);
    expect(page.active).toBe(false);
    page.install();
    expect(runs).toHaveLength(2);
  });

  it("does nothing for a caller whose signal has already aborted, and keeps the first caller's options", () => {
    const seen: number[] = [];
    const page = shared<{ readonly n?: number }>((_signal, o) => seen.push(o.n ?? 0));
    page.install({ signal: AbortSignal.abort(), n: 1 });
    expect(page.active).toBe(false);
    page.install({ n: 2 });
    page.install({ n: 3 });
    expect(seen).toEqual([2]);
  });
});

describe("instances", () => {
  it("ends the live instance on an element when a second call replaces it", () => {
    const record = instances();
    const el = document.createElement("div");
    const first = record.replace(el);
    const second = record.replace(el);
    expect(first?.aborted).toBe(true);
    expect(second?.aborted).toBe(false);
    expect(record.replace(document.createElement("div"))?.aborted).toBe(false);
    expect(second?.aborted).toBe(false);
  });

  it("ends an instance with its caller's signal, and a later call starts afresh", () => {
    const record = instances();
    const el = document.createElement("div");
    const life = new AbortController();
    const first = record.replace(el, life.signal);
    life.abort();
    expect(first?.aborted).toBe(true);
    const again = record.replace(el);
    expect(again?.aborted).toBe(false);
  });

  it("installs nothing for a signal that has already aborted, and keeps the live instance", () => {
    const record = instances();
    const el = document.createElement("div");
    const live = record.replace(el);
    expect(record.replace(el, AbortSignal.abort())).toBeNull();
    expect(live?.aborted).toBe(false);
  });

  it("lets an element the page drops be collected while its caller's signal lives", async () => {
    const record = instances();
    const life = new AbortController();
    const gone = (() => {
      const el = document.createElement("div");
      record.replace(el, life.signal)?.addEventListener("abort", () => undefined);
      return new WeakRef(el);
    })();
    for (let round = 0; round < 5 && gone.deref() !== undefined; round++) {
      await new Promise((r) => setTimeout(r, 0));
      await commands.gc();
    }
    try {
      expect(gone.deref()).toBeUndefined();
    } finally {
      life.abort();
    }
  });

  it("keeps a record per module, so two modules on one element do not end each other", () => {
    const el = document.createElement("div");
    const a = instances().replace(el);
    const b = instances().replace(el);
    expect(a?.aborted).toBe(false);
    expect(b?.aborted).toBe(false);
  });
});

describe("until and whenAborted", () => {
  it("ends a listener with its signal, and leaves one without a signal on", () => {
    const life = new AbortController();
    const target = new EventTarget();
    let heard = 0;
    target.addEventListener("x", () => (heard += 1), until(life.signal));
    target.addEventListener("x", () => (heard += 10), until(undefined, true));
    life.abort();
    target.dispatchEvent(new Event("x"));
    expect(heard).toBe(10);
  });

  it("runs at once for a signal that has already aborted, else on its abort", () => {
    const calls: string[] = [];
    whenAborted(AbortSignal.abort(), () => calls.push("now"));
    const life = new AbortController();
    whenAborted(life.signal, () => calls.push("later"));
    whenAborted(undefined, () => calls.push("never"));
    expect(calls).toEqual(["now"]);
    life.abort();
    expect(calls).toEqual(["now", "later"]);
  });
});

/** Starts a face of its own, by a stylesheet, as an app's faces load: a
 *  query of its own, so no cached copy loads it at once. */
function lateFace(family: string): void {
  const url = new URL("../../../fonts/atkinson-hyperlegible-next-latin.woff2", import.meta.url);
  url.searchParams.set("late", `${family}-${String(Date.now())}`);
  const faces = new CSSStyleSheet();
  faces.replaceSync(`@font-face { font-family: "${family}"; src: url("${url.href}"); }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, faces];
  const text = document.createElement("span");
  text.style.fontFamily = `"${family}"`;
  text.textContent = "Late";
  document.body.append(text);
  text.getBoundingClientRect();
}

describe("afterFontLoads", () => {
  it("runs once a face that starts later has loaded", async () => {
    await document.fonts.ready;
    const runs: string[] = [];
    afterFontLoads(document, () => runs.push(document.fonts.status), AbortSignal.timeout(20_000));
    lateFace("cp-lifetime-later");
    await vi.waitFor(() => {
      expect(runs).toEqual(["loaded"]);
    });
  });

  it("waits out a load already running, and stops with its signal", async () => {
    lateFace("cp-lifetime-running");
    expect(document.fonts.status).toBe("loading");
    const life = new AbortController();
    const runs: string[] = [];
    afterFontLoads(document, () => runs.push(document.fonts.status), life.signal);
    await document.fonts.ready;
    expect(runs).toEqual(["loaded"]);
    life.abort();
    lateFace("cp-lifetime-after");
    await document.fonts.ready;
    expect(runs).toEqual(["loaded"]);
  });

  it("runs for a load after a collection, though no caller kept document.fonts", async () => {
    await document.fonts.ready;
    const runs: string[] = [];
    const life = new AbortController();
    (() => {
      afterFontLoads(document, () => runs.push(document.fonts.status), life.signal);
    })();
    const gone = new WeakRef({ big: new Array(1000).fill(0) });
    for (let round = 0; round < 60 && gone.deref() !== undefined; round++) {
      Array.from({ length: 100_000 }, (_, i) => ({ i }));
      await new Promise((r) => setTimeout(r, 5));
    }
    lateFace("cp-lifetime-collected");
    try {
      await vi.waitFor(() => {
        expect(runs).toEqual(["loaded"]);
      });
    } finally {
      life.abort();
    }
  }, 60_000);

  // Expected to fail in WebKit, which fires no `loadingdone`: once it
  // passes there, afterFontLoads can listen for that instead.
  (server.browser === "webkit" ? it.fails : it)(
    "sees loadingdone for a face a stylesheet starts",
    async () => {
      await document.fonts.ready;
      const seen: string[] = [];
      const life = new AbortController();
      document.fonts.addEventListener("loadingdone", () => seen.push("done"), life);
      lateFace("cp-lifetime-done");
      await document.fonts.ready;
      try {
        await vi.waitFor(
          () => {
            expect(seen).toEqual(["done"]);
          },
          { timeout: 2000 },
        );
      } finally {
        life.abort();
      }
    },
  );
});
