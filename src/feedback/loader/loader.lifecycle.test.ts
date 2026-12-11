import { afterAll, beforeAll, beforeEach, vi } from "vitest";

import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceLoader } from "./loader.js";

let sheet: HTMLLinkElement;

beforeAll(async () => {
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve) => sheet.addEventListener("load", resolve, { once: true }));
  document.head.append(sheet);
  await loaded;
  document.documentElement.classList.add("cp");
});

afterAll(() => {
  sheet.remove();
  document.documentElement.classList.remove("cp");
});

// Every pick takes the first choice: no wait, then the first move.
beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  return () => {
    vi.restoreAllMocks();
  };
});

interface Loader {
  readonly el: HTMLElement;
  readonly seen: WeakSet<Animation>;
}

lifecycle<Loader>({
  module: "loader",
  contract: "refuse",
  setup: () => {
    const el = document.createElement("span");
    el.className = "cp-loader";
    el.setAttribute("aria-hidden", "true");
    el.append(document.createElement("span"));
    document.body.append(el);
    return { el, seen: new WeakSet() };
  },
  enhance: ({ el }, signal) => {
    enhanceLoader(el, { signal });
  },
  // A moment passes: a move playing ends, and the next one is due after
  // the shortest rest, 70ms.
  act: async ({ el }) => {
    for (const a of el.getAnimations({ subtree: true })) {
      if (!(a instanceof CSSAnimation)) {
        a.finish();
      }
    }
    for (let i = 0; i < 2; i += 1) {
      await new Promise(requestAnimationFrame);
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  },
  // A move of the script's started since the last read.
  effects: ({ el, seen }) => {
    const fresh = el
      .getAnimations({ subtree: true })
      .filter((a) => !(a instanceof CSSAnimation) && !seen.has(a));
    for (const a of fresh) {
      seen.add(a);
    }
    return fresh.length > 0 ? 1 : 0;
  },
});
