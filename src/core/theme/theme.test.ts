import fc from "fast-check";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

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

  it("types a bare string argument as an error", () => {
    // @ts-expect-error The attribute goes in the options object, so a call passing a key string fails to compile.
    const snippet = themeInitSnippet("app-theme");
    expect(snippet).toBe(themeInitSnippet());
  });

  it("its catch fallback resolves the system preference, not a hardcoded light", () => {
    media.matches = true; // system = dark
    const spy = vi.spyOn(localStorage, "getItem").mockImplementation(() => {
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

  it("resolves an unknown stored value as system", () => {
    media.matches = true;
    localStorage.setItem("cp-theme", "sepia");
    const t = createTheme();
    expect([t.get(), t.resolved()]).toEqual(["system", "dark"]);
    t.dispose();
    expect(applyTheme()).toBe("dark");
    media.matches = false;
    (0, eval)(themeInitSnippet());
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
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

  it("agrees with a live controller for any stored value and OS preference", () => {
    fc.assert(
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
