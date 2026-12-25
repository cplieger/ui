import * as fc from "fast-check";
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { cdp, server } from "vitest/browser";

import { attributeWrites } from "../test-helpers/writes.js";
import { applyTheme, createTheme, themeInitSnippet } from "./theme.js";
import type { ThemeStorage } from "./theme.js";

interface MediaState {
  matches: boolean;
  listeners: Set<(e: MediaQueryListEvent) => void>;
}

let media: MediaState;
let originalMatchMedia: typeof window.matchMedia;

function installMatchMedia(state: MediaState): void {
  window.matchMedia = ((query: string) => ({
    media: query,
    get matches() {
      return state.matches;
    },
    addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
      state.listeners.add(cb);
    },
    removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
      state.listeners.delete(cb);
    },
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => true,
  })) as unknown as typeof window.matchMedia;
}

function fireSystemChange(matches: boolean): void {
  media.matches = matches;
  for (const cb of media.listeners) {
    cb({ matches } as MediaQueryListEvent);
  }
}

/** A single-slot in-memory ThemeStorage adapter. */
function memoryStorage(): ThemeStorage {
  let value: string | null = null;
  return {
    get: () => value,
    set: (v) => {
      value = v;
    },
  };
}

beforeEach(() => {
  originalMatchMedia = window.matchMedia;
  media = { matches: false, listeners: new Set() };
  installMatchMedia(media);
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-mode");
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe("createTheme", () => {
  it("defaults to system and resolves the concrete theme via matchMedia", () => {
    media.matches = true; // system = dark
    const t = createTheme({ storage: memoryStorage() });
    expect(t.get()).toBe("system");
    expect(t.resolved()).toBe("dark");
    expect(t.getSystem()).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    t.dispose();
  });

  it("set() persists and applies a concrete choice", () => {
    const storage = memoryStorage();
    const t = createTheme({ storage });
    t.set("light");
    expect(t.get()).toBe("light");
    expect(t.resolved()).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(storage.get()).toBe("light");
    t.dispose();
  });

  it("cycle goes light -> dark -> system -> light", () => {
    const t = createTheme({ storage: memoryStorage() });
    t.set("light");
    t.cycle();
    expect(t.get()).toBe("dark");
    t.cycle();
    expect(t.get()).toBe("system");
    t.cycle();
    expect(t.get()).toBe("light");
    t.dispose();
  });

  it("follows the OS while in system, but not once pinned", () => {
    const onChange = vi.fn();
    const t = createTheme({ storage: memoryStorage(), onChange });
    expect(t.resolved()).toBe("light");
    fireSystemChange(true);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(onChange).toHaveBeenCalledWith("dark");
    t.set("light");
    fireSystemChange(false);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    t.dispose();
  });

  it("reads a persisted preference on creation", () => {
    const storage = memoryStorage();
    storage.set("dark");
    const t = createTheme({ storage });
    expect(t.get()).toBe("dark");
    expect(t.resolved()).toBe("dark");
    t.dispose();
  });

  it("honors a persisted light preference over a dark OS preference", () => {
    media.matches = true; // OS = dark
    const storage = memoryStorage();
    storage.set("light");
    const t = createTheme({ storage });
    expect(t.get()).toBe("light");
    expect(t.resolved()).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    t.dispose();
  });

  it("ignores an OS change once a concrete choice is pinned", () => {
    const onChange = vi.fn();
    const t = createTheme({ storage: memoryStorage(), onChange });
    t.set("light");
    onChange.mockClear();
    fireSystemChange(true); // OS flips to dark
    expect(onChange).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    t.dispose();
  });

  it("dispose removes the matchMedia listener", () => {
    const t = createTheme({ storage: memoryStorage() });
    expect(media.listeners.size).toBe(1);
    t.dispose();
    expect(media.listeners.size).toBe(0);
  });

  it("supports a custom attribute", () => {
    const t = createTheme({ storage: memoryStorage(), attribute: "data-mode" });
    t.set("dark");
    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
    t.dispose();
  });
});

describe("themeInitSnippet", () => {
  afterEach(() => {
    localStorage.removeItem("cp-theme");
  });

  it("returns an IIFE string that applies a stored concrete theme when evaluated", () => {
    localStorage.setItem("cp-theme", "dark");
    const snippet = themeInitSnippet();
    document.documentElement.removeAttribute("data-theme");
    (0, eval)(snippet);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("resolves a system preference via matchMedia and honors a custom attribute", () => {
    media.matches = true; // dark
    localStorage.setItem("cp-theme", "system");
    const snippet = themeInitSnippet({ attribute: "data-mode" });
    (0, eval)(snippet);
    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
  });

  it("escapes the attribute against the <script> context (no raw </script> or line seps)", () => {
    const snippet = themeInitSnippet({ attribute: "</script><x>\u2028\u2029" });
    expect(snippet).not.toContain("</script>");
    expect(snippet).not.toContain("\u2028");
    expect(snippet).not.toContain("\u2029");
    expect(snippet).toContain("\\x3C"); // '<' was escaped
  });

  it("refuses the old positional key string, in types and when it runs", () => {
    // @ts-expect-error The attribute goes in the options object, so a call passing a key string fails to compile.
    expect(() => themeInitSnippet("app-theme", "data-mode")).toThrow(
      "themeInitSnippet takes no key: call themeInitSnippet({ attribute })",
    );
  });

  it("paints light with no matchMedia for an absent, unknown or blocked choice, and a pinned dark as dark", () => {
    vi.stubGlobal("matchMedia", undefined);
    const paint = (): string | null => {
      document.documentElement.removeAttribute("data-theme");
      (0, eval)(themeInitSnippet());
      return document.documentElement.getAttribute("data-theme");
    };
    const absent = paint();
    localStorage.setItem("cp-theme", "system");
    const system = paint();
    localStorage.setItem("cp-theme", "dark");
    const dark = paint();
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    const blocked = paint();
    spy.mockRestore();
    expect([absent, system, dark, blocked]).toEqual(["light", "light", "dark", "light"]);
    expect(applyTheme({ storage: memoryStorage() })).toBe("light");
  });

  it("its catch fallback resolves the system preference, not a hardcoded light", () => {
    media.matches = true; // system = dark
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    const snippet = themeInitSnippet();
    document.documentElement.removeAttribute("data-theme");
    (0, eval)(snippet);
    // catch resolves system (dark), not a flash of light.
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    spy.mockRestore();
  });
});

describe("the cp-theme key", () => {
  afterEach(() => {
    localStorage.removeItem("cp-theme");
  });

  it("is where createTheme writes and reads the choice", () => {
    const t = createTheme();
    t.set("dark");
    expect(localStorage.getItem("cp-theme")).toBe("dark");
    const t2 = createTheme();
    expect(t2.get()).toBe("dark");
    t.dispose();
    t2.dispose();
  });

  it("is where applyTheme reads the choice", () => {
    localStorage.setItem("cp-theme", "dark");
    expect(applyTheme()).toBe("dark");
  });

  it.each([false, true])(
    "resolves an unknown stored value as system, with a dark OS %s",
    (dark) => {
      media.matches = dark;
      localStorage.setItem("cp-theme", "sepia");
      document.documentElement.removeAttribute("data-theme");
      (0, eval)(themeInitSnippet());
      const painted = document.documentElement.getAttribute("data-theme");
      const t = createTheme();
      const live = [t.get(), t.resolved()];
      t.dispose();
      expect([painted, live, applyTheme()]).toEqual([
        dark ? "dark" : "light",
        ["system", dark ? "dark" : "light"],
        dark ? "dark" : "light",
      ]);
    },
  );
});

describe("the removed storageKey option", () => {
  const removed = "The storageKey option was removed, and ui stores the theme under cp-theme";

  it("throws in each entry point when a shared options variable carries it", () => {
    const opts = { storageKey: "app-theme", attribute: "data-theme" };
    const thrown = (call: () => unknown): unknown => {
      try {
        call();
      } catch (e) {
        return e;
      }
      return undefined;
    };
    expect([
      thrown(() => applyTheme(opts)),
      thrown(() => createTheme(opts)),
      thrown(() => themeInitSnippet(opts)),
    ]).toEqual([new TypeError(removed), new TypeError(removed), new TypeError(removed)]);
  });

  it("throws for an untyped caller, before writing anything", () => {
    const untyped = createTheme as (opts: unknown) => unknown;
    expect(() => untyped({ storageKey: "app-theme" })).toThrow(removed);
    expect(() => (applyTheme as (opts: unknown) => unknown)({ storageKey: undefined })).toThrow(
      removed,
    );
    expect([
      localStorage.getItem("cp-theme"),
      document.documentElement.getAttribute("data-theme"),
    ]).toEqual([null, null]);
  });
});

describe("the upgrade guide's copy from an old key", () => {
  let copy: (oldKey: string, field?: string) => void;
  beforeAll(async () => {
    const guide = await server.commands.readFile("docs/migrating.md");
    const code = /### Copying a choice stored under the old key\n[\s\S]*?```js\n([\s\S]*?)```/.exec(
      guide,
    )?.[1];
    expect(code).toBeDefined();
    copy = (0, eval)(`(function () {\n${code ?? ""}\nreturn copyOldTheme;\n})()`) as typeof copy;
  });
  afterEach(() => {
    localStorage.clear();
  });

  it("keeps a choice made after the copy through a reload and another app's copy", () => {
    localStorage.clear();
    localStorage.setItem("app-theme", "dark");
    const reload = (): string => {
      copy("app-theme");
      return applyTheme();
    };
    const first = reload();
    const theme = createTheme();
    theme.set("light");
    theme.dispose();
    const again = reload();
    const sibling = JSON.stringify({ theme: "dark", lang: "fr" });
    localStorage.setItem("other-settings", sibling);
    copy("other-settings", "theme");
    expect([first, again, applyTheme(), localStorage.getItem("other-settings")]).toEqual([
      "dark",
      "light",
      "light",
      sibling,
    ]);
  });

  it("copies a JSON field, and skips invalid JSON, an unknown value and blocked storage", () => {
    const stored = JSON.stringify({ theme: "system", lang: "fr" });
    localStorage.setItem("app-settings", stored);
    copy("app-settings", "theme");
    const field = localStorage.getItem("cp-theme");
    localStorage.removeItem("cp-theme");
    localStorage.setItem("broken", "{");
    copy("broken", "theme");
    localStorage.setItem("empty", "null");
    copy("empty", "theme");
    localStorage.setItem("odd", "sepia");
    copy("odd");
    const skipped = localStorage.getItem("cp-theme");
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    expect(() => {
      copy("app-theme");
    }).not.toThrow();
    spy.mockRestore();
    expect([field, skipped, localStorage.getItem("app-settings")]).toEqual([
      "system",
      null,
      stored,
    ]);
  });
});

describe("createTheme — custom storage adapter", () => {
  it("reads via adapter.get() on creation and writes via adapter.set() on set()", () => {
    let stored: string | null = "dark";
    let getCalls = 0;
    const writes: string[] = [];
    const storage: ThemeStorage = {
      get: () => {
        getCalls++;
        return stored;
      },
      set: (v) => {
        writes.push(v);
        stored = v;
      },
    };
    const t = createTheme({ storage });
    expect(getCalls).toBeGreaterThan(0);
    expect(t.get()).toBe("dark");
    t.set("light");
    expect(writes).toEqual(["light"]);
    expect(stored).toBe("light");
    t.dispose();
  });

  it("degrades to in-memory when the adapter throws on get and set", () => {
    const t = createTheme({
      storage: {
        get: () => {
          throw new Error("blocked");
        },
        set: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(t.get()).toBe("system");
    expect(() => {
      t.set("dark");
    }).not.toThrow();
    expect(t.get()).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    t.dispose();
  });
});

describe("createTheme: an engine with no matchMedia", () => {
  it("degrades to light and attaches no OS listener", () => {
    vi.stubGlobal("matchMedia", undefined);
    const t = createTheme({ storage: memoryStorage() });
    // No matchMedia means nothing to subscribe to; consulting it would throw.
    expect(t.getSystem()).toBe("light");
    expect(t.resolved()).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    t.dispose();
  });
});

describe("applyTheme", () => {
  const KEY = "cp-theme";
  afterEach(() => {
    localStorage.removeItem(KEY);
  });

  it.each([
    ["light", false, "light"],
    ["light", true, "light"],
    ["dark", false, "dark"],
    ["system", true, "dark"],
    ["system", false, "light"],
    ["garbage", true, "dark"],
    [null, false, "light"],
  ])("writes %s with a dark OS %s as %s, and leaves no listener", (stored, dark, written) => {
    if (stored !== null) {
      localStorage.setItem(KEY, stored);
    }
    media.matches = dark;
    expect(applyTheme()).toBe(written);
    expect(document.documentElement.getAttribute("data-theme")).toBe(written);
    expect(media.listeners.size).toBe(0);
  });

  it("resolves as system when the adapter throws, and as light with no matchMedia", () => {
    media.matches = true;
    const throwing: ThemeStorage = {
      get: () => {
        throw new Error("blocked");
      },
      set: () => undefined,
    };
    expect(applyTheme({ storage: throwing, attribute: "data-mode" })).toBe("dark");
    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
    (window as { matchMedia?: unknown }).matchMedia = undefined;
    expect(applyTheme({ storage: throwing })).toBe("light");
  });

  it("agrees with a live controller for any stored value and OS preference", async () => {
    await fc.assert(
      fc.property(
        fc.oneof(fc.constantFrom("light", "dark", "system"), fc.string()),
        fc.boolean(),
        (stored, dark) => {
          const storage = memoryStorage();
          storage.set(stored);
          media.matches = dark;
          const live = createTheme({ storage });
          const expected = live.resolved();
          live.dispose();
          expect(applyTheme({ storage })).toBe(expected);
        },
      ),
    );
  });
});

describe("createTheme: other tabs", () => {
  const KEY = "cp-theme";
  afterEach(() => {
    localStorage.removeItem(KEY);
  });

  function otherTab(key: string | null, value: string | null, area: Storage = localStorage): void {
    if (key !== null && area === localStorage) {
      if (value === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, value);
      }
    }
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: value, storageArea: area }));
  }

  it("follows a choice another tab stored, without writing it back", () => {
    const changes: string[] = [];
    const theme = createTheme({ onChange: (r) => changes.push(r) });
    changes.length = 0;
    otherTab(KEY, "dark");
    expect([theme.get(), document.documentElement.getAttribute("data-theme"), changes]).toEqual([
      "dark",
      "dark",
      ["dark"],
    ]);
    expect(localStorage.getItem(KEY)).toBe("dark");
    theme.dispose();
  });

  it("re-reads after another tab clears storage", () => {
    localStorage.setItem(KEY, "dark");
    const theme = createTheme();
    localStorage.clear();
    otherTab(null, null);
    expect([theme.get(), localStorage.getItem(KEY)]).toEqual(["system", null]);
    theme.dispose();
  });

  it("ignores another key, session storage, and everything once disposed", () => {
    const theme = createTheme();
    localStorage.setItem(KEY, "dark");
    otherTab("another-key", "dark");
    otherTab(KEY, "dark", sessionStorage);
    expect(theme.get()).toBe("system");
    theme.dispose();
    otherTab(KEY, "dark");
    expect(theme.get()).toBe("system");
  });

  it("follows no other tab through a custom adapter, and never calls its subscribe", () => {
    let subscribed = 0;
    const subscribe = (): (() => void) => (subscribed++, () => undefined);
    const storage = memoryStorage();
    const theme = createTheme({ storage: Object.assign(storage, { subscribe }) });
    storage.set("dark");
    otherTab(KEY, "dark");
    expect([theme.get(), subscribed]).toEqual(["system", 0]);
    theme.dispose();
  });
});

describe("createTheme: onSystemChange", () => {
  it("reports an OS change while pinned and while following it", () => {
    const seen: string[] = [];
    const storage = memoryStorage();
    const theme = createTheme({ storage, onSystemChange: (s) => seen.push(s) });
    fireSystemChange(true);
    theme.set("light");
    fireSystemChange(false);
    expect(seen).toEqual(["dark", "light"]);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    theme.dispose();
  });
});

describe("createTheme's signal", () => {
  it("applies nothing and calls back nothing under a signal that has already aborted", () => {
    document.documentElement.setAttribute("data-theme", "served");
    const seen: string[] = [];
    const storage = memoryStorage();
    storage.set("dark");
    const theme = createTheme({
      storage,
      onChange: (v) => seen.push(v),
      signal: AbortSignal.abort(),
    });
    fireSystemChange(true);
    expect([document.documentElement.getAttribute("data-theme"), seen, theme.get()]).toEqual([
      "served",
      [],
      "dark",
    ]);
  });

  it("keeps set and cycle in memory alone under a signal that has already aborted", () => {
    document.documentElement.setAttribute("data-theme", "served");
    const storage = memoryStorage();
    const theme = createTheme({ storage, signal: AbortSignal.abort() });
    const seen: string[] = [];
    theme.set("light");
    seen.push(theme.get());
    theme.cycle();
    seen.push(theme.get());
    theme.cycle();
    seen.push(theme.get());
    expect([seen, document.documentElement.getAttribute("data-theme"), storage.get()]).toEqual([
      ["light", "dark", "system"],
      "served",
      null,
    ]);
  });

  it("stops following the OS once its signal aborts", () => {
    const life = new AbortController();
    const seen: string[] = [];
    const store = new Map<string, string>();
    const storage: ThemeStorage = {
      get: () => store.get("t") ?? null,
      set: (v) => {
        store.set("t", v);
      },
    };
    const listeners: (() => void)[] = [];
    const real = globalThis.matchMedia.bind(globalThis);
    const mql = {
      matches: false,
      addEventListener: (_: string, f: () => void) => listeners.push(f),
      removeEventListener: (_: string, f: () => void) => listeners.splice(listeners.indexOf(f), 1),
    };
    globalThis.matchMedia = ((q: string) =>
      q.includes("color-scheme") ? mql : real(q)) as typeof globalThis.matchMedia;
    try {
      createTheme({
        storage,
        onSystemChange: (s) => seen.push(s),
        signal: life.signal,
      });
      expect(listeners).toHaveLength(1);
      life.abort();
      expect(listeners).toHaveLength(0);
    } finally {
      globalThis.matchMedia = real;
    }
    expect(seen).toEqual([]);
  });
});

describe("the theme-color metas", () => {
  const KEY = "cp-theme";
  const LIGHT = "#3672bb";
  const DARK = "#113866";
  const LIGHT_MEDIA = "(prefers-color-scheme: light)";
  const DARK_MEDIA = "(prefers-color-scheme: dark)";
  let added: HTMLMetaElement[] = [];

  function addMeta(media: string | null, content: string): HTMLMetaElement {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    if (media !== null) {
      meta.media = media;
    }
    meta.content = content;
    document.head.prepend(meta);
    added.push(meta);
    return meta;
  }

  /** webbundle's head block: the light meta, then the dark one, first in the head. */
  function shell(): [HTMLMetaElement, HTMLMetaElement] {
    const dark = addMeta(DARK_MEDIA, DARK);
    const light = addMeta(LIGHT_MEDIA, LIGHT);
    return [light, dark];
  }

  const read = (metas: readonly HTMLMetaElement[]): (string | null)[][] =>
    metas.map((m) => [m.getAttribute("content"), m.getAttribute("data-cp-colour")]);

  beforeEach(() => {
    added = [];
  });

  afterEach(() => {
    for (const meta of added) {
      meta.remove();
    }
    localStorage.removeItem(KEY);
  });

  it.each([
    ["dark", false, [DARK, DARK]],
    ["dark", true, [DARK, DARK]],
    ["light", true, [LIGHT, LIGHT]],
    ["light", false, [LIGHT, LIGHT]],
    ["system", true, [LIGHT, DARK]],
    [null, false, [LIGHT, DARK]],
  ])("applyTheme with %s stored and a dark OS %s paints %j", (stored, dark, painted) => {
    if (stored !== null) {
      localStorage.setItem(KEY, stored);
    }
    media.matches = dark;
    const metas = shell();
    applyTheme();
    expect(read(metas)).toEqual([
      [painted[0], LIGHT],
      [painted[1], DARK],
    ]);
  });

  it("rewrites no colour or theme attribute when the choice it holds is set again", async () => {
    shell();
    localStorage.setItem(KEY, "dark");
    const theme = createTheme({ storage: memoryStorage() });
    theme.set("dark");
    const writes = await attributeWrites(
      document.documentElement,
      () => {
        theme.set("dark");
        applyTheme();
      },
      ["content", "data-theme"],
    );
    theme.dispose();
    expect(writes).toEqual([]);
  });

  it("never loses a colour across dark, light, system and dark", () => {
    const metas = shell();
    const theme = createTheme({ storage: memoryStorage() });
    const seen: (string | null)[][][] = [];
    for (const choice of ["dark", "light", "system", "dark"] as const) {
      theme.set(choice);
      seen.push(read(metas));
    }
    theme.dispose();
    expect(seen).toEqual([
      [
        [DARK, LIGHT],
        [DARK, DARK],
      ],
      [
        [LIGHT, LIGHT],
        [LIGHT, DARK],
      ],
      [
        [LIGHT, LIGHT],
        [DARK, DARK],
      ],
      [
        [DARK, LIGHT],
        [DARK, DARK],
      ],
    ]);
  });

  it("keeps the build's colours from applyTheme to a later controller", () => {
    localStorage.setItem(KEY, "dark");
    const metas = shell();
    applyTheme();
    localStorage.setItem(KEY, "light");
    const theme = createTheme();
    const pinned = read(metas);
    theme.set("system");
    expect([pinned, read(metas)]).toEqual([
      [
        [LIGHT, LIGHT],
        [LIGHT, DARK],
      ],
      [
        [LIGHT, LIGHT],
        [DARK, DARK],
      ],
    ]);
    theme.dispose();
  });

  it("repaints for a choice another tab stored", () => {
    const metas = shell();
    const theme = createTheme();
    localStorage.setItem(KEY, "dark");
    window.dispatchEvent(
      new StorageEvent("storage", { key: KEY, newValue: "dark", storageArea: localStorage }),
    );
    expect(read(metas).map(([content]) => content)).toEqual([DARK, DARK]);
    theme.dispose();
  });

  it("repaints when the OS changes under system", () => {
    const metas = shell();
    const theme = createTheme({ storage: memoryStorage() });
    metas[0].content = "#ff0000";
    fireSystemChange(true);
    expect(read(metas).map(([content]) => content)).toEqual([LIGHT, DARK]);
    theme.dispose();
  });

  it.each([
    ["one meta", () => [addMeta(LIGHT_MEDIA, LIGHT)]],
    ["three metas", () => [...shell(), addMeta(null, "#000000")]],
    ["two light metas", () => [addMeta(LIGHT_MEDIA, LIGHT), addMeta(LIGHT_MEDIA, "#ffffff")]],
    [
      "a media one character off",
      () => [addMeta(LIGHT_MEDIA, LIGHT), addMeta("(prefers-color-scheme:dark)", DARK)],
    ],
    ["metas with no media", () => [addMeta(null, LIGHT), addMeta(null, DARK)]],
  ])("leaves %s untouched", (_name, build) => {
    localStorage.setItem(KEY, "dark");
    const metas = build();
    const before = read(metas);
    applyTheme();
    (0, eval)(themeInitSnippet());
    const theme = createTheme();
    theme.set("light");
    theme.dispose();
    expect(read(metas)).toEqual(before);
    expect(before.every(([, record]) => record === null)).toBe(true);
  });

  it("paints a head with no theme-color meta without throwing", () => {
    localStorage.setItem(KEY, "dark");
    expect(applyTheme()).toBe("dark");
    expect(() => {
      (0, eval)(themeInitSnippet());
    }).not.toThrow();
    expect(document.head.querySelector('meta[name="theme-color"]')).toBeNull();
  });

  it("repaints before onChange runs", () => {
    const metas = shell();
    const seen: (string | null)[] = [];
    const theme = createTheme({
      storage: memoryStorage(),
      onChange: () => seen.push(metas[0].content),
    });
    theme.set("dark");
    theme.dispose();
    expect(seen).toEqual([LIGHT, DARK]);
  });

  it("repaints nothing under a signal that has already aborted", () => {
    const metas = shell();
    const storage = memoryStorage();
    storage.set("dark");
    const theme = createTheme({ storage, signal: AbortSignal.abort() });
    theme.set("dark");
    fireSystemChange(true);
    expect(read(metas)).toEqual([
      [LIGHT, null],
      [DARK, null],
    ]);
  });

  it("restores a content the app changed from the build's record", () => {
    const metas = shell();
    applyTheme();
    metas[0].content = "#ff0000";
    metas[1].content = "#00ff00";
    applyTheme();
    expect(read(metas)).toEqual([
      [LIGHT, LIGHT],
      [DARK, DARK],
    ]);
  });

  it.each([
    ["light", false],
    ["dark", true],
    ["system", true],
    ["system", false],
    [null, true],
    ["garbage", false],
  ])(
    "themeInitSnippet paints as applyTheme does with %s stored and a dark OS %s",
    (stored, dark) => {
      if (stored !== null) {
        localStorage.setItem(KEY, stored);
      }
      media.matches = dark;
      const paint = (run: () => void): (string | null)[][] => {
        const metas = shell();
        run();
        const painted = read(metas);
        for (const meta of metas) {
          meta.remove();
        }
        return painted;
      };
      const fromModule = paint(() => applyTheme());
      const fromSnippet = paint(() => (0, eval)(themeInitSnippet()));
      expect(fromSnippet).toEqual(fromModule);
    },
  );

  it("themeInitSnippet keeps the attribute when the repaint throws", () => {
    localStorage.setItem(KEY, "dark");
    media.matches = false;
    const spy = vi.spyOn(Document.prototype, "head", "get").mockImplementation(() => {
      throw new Error("no head");
    });
    try {
      (0, eval)(themeInitSnippet());
      applyTheme({ attribute: "data-mode" });
    } finally {
      spy.mockRestore();
    }
    expect([
      document.documentElement.getAttribute("data-theme"),
      document.documentElement.getAttribute("data-mode"),
    ]).toEqual(["dark", "dark"]);
  });

  const emulates = server.browser === "chromium";
  // Captured at import: vi.stubGlobal's restore can leave originalMatchMedia
  // holding an earlier test's fake.
  const nativeMatchMedia = window.matchMedia;
  it.skipIf(!emulates)(
    "leaves the media to pick the colour as the OS changes under system",
    async () => {
      window.matchMedia = nativeMatchMedia;
      const metas = shell();
      const theme = createTheme({ storage: memoryStorage() });
      try {
        await cdp().send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-color-scheme", value: "dark" }],
        });
        await expect.poll(() => theme.resolved()).toBe("dark");
        await new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame)));
        expect([theme.resolved(), read(metas)]).toEqual([
          "dark",
          [
            [LIGHT, LIGHT],
            [DARK, DARK],
          ],
        ]);
      } finally {
        await cdp().send("Emulation.setEmulatedMedia", { features: [] });
        theme.dispose();
      }
    },
  );
});
