/**
 * theme.ts — The stored theme choice, light, dark or system, written to an attribute on
 * `<html>` as the concrete theme and following the OS while it is system. It lives under
 * `localStorage["cp-theme"]`, one choice per browser and origin that every app on the origin
 * shares. Every apply also points webbundle's two `theme-color` metas at the choice's
 * colours. `applyTheme` and `themeInitSnippet` apply it before first paint; the module
 * imports nothing, so a pre-paint bundle loads it alone, and keeps its live
 * controller itself.
 * @module
 */

/** The persisted preference: a pinned concrete theme, or `"system"` to follow
 *  the OS preference live. Distinct from the resolved value written to the
 *  document element, which is always concrete. */
export type ThemeChoice = "light" | "dark" | "system";
type Resolved = "light" | "dark";

/** Where the preference is read and written in place of `cp-theme`. */
export interface ThemeStorage {
  /** Read the persisted preference, or `null` when nothing is stored yet. */
  get(): string | null;
  /** Persist the preference value. */
  set(value: string): void;
}

/** Which attribute carries the resolved theme, and a hook for each application. */
export interface ThemeOptions {
  /** Replaces `localStorage["cp-theme"]`, for a test or demo that must not
   *  persist the choice. */
  storage?: ThemeStorage;
  /** Attribute set on `<html>` with the resolved value. Default `data-theme`. */
  attribute?: string;
  /** Called with the resolved concrete theme whenever it changes/applies. */
  onChange?: (resolved: Resolved) => void;
  /** Called when the OS preference changes, whatever the choice, so a label
   *  such as "System (now dark)" stays true. */
  onSystemChange?: (system: Resolved) => void;
  /** Aborting it does what `dispose` does. */
  signal?: AbortSignal;
}

/** A live theme controller. The preference (`get`) and the theme actually
 *  applied (`resolved`) are separate values and differ whenever the preference
 *  is `"system"`. A controller keeps a matchMedia listener until `dispose`. */
export interface ThemeController {
  /** The stored preference (may be `"system"`). */
  get(): ThemeChoice;
  /** Persist + apply a preference. */
  set(choice: ThemeChoice): void;
  /** The concrete resolved theme (`"system"` → OS value via matchMedia). */
  resolved(): Resolved;
  /** Cycle light → dark → system → light. */
  cycle(): void;
  /** The current OS preference. */
  getSystem(): Resolved;
  /** Remove the matchMedia and storage listeners. */
  dispose(): void;
}

// The page's live controller: a second one ends it.
let live: (() => void) | undefined;

const DARK_QUERY = "(prefers-color-scheme: dark)";
const LIGHT_QUERY = "(prefers-color-scheme: light)";
const META_SELECTOR = 'meta[name="theme-color"]';
// The build's colour, copied from `content` before the first repaint: every
// later repaint, in this document or another, reads it rather than `content`.
const RECORD = "data-cp-colour";
const DEFAULT_ATTRIBUTE = "data-theme";
const STORAGE_KEY = "cp-theme";

function isChoice(value: string | null): value is ThemeChoice {
  return value === "light" || value === "dark" || value === "system";
}

/** Throws a `TypeError` for options still carrying the removed `storageKey`,
 *  which a shared options variable or an untyped caller passes unchecked. */
function refuseKey(opts: object): void {
  if ("storageKey" in opts) {
    throw new TypeError(
      "The storageKey option was removed, and ui stores the theme under cp-theme",
    );
  }
}

/** The `cp-theme` adapter. Reads and writes may throw where storage is
 *  blocked; the callers catch. */
function defaultStorage(): ThemeStorage {
  return {
    get: () => window.localStorage.getItem(STORAGE_KEY),
    set: (value) => {
      window.localStorage.setItem(STORAGE_KEY, value);
    },
  };
}

/** Call `onExternalChange` when another document of the origin changes or
 *  clears `cp-theme`. Returns an unsubscribe. */
function followOtherTabs(onExternalChange: () => void): () => void {
  // The storage event fires only in other documents of the origin, so a
  // tab's own write never calls back (HTML "The storage event").
  const onStorage = (e: StorageEvent): void => {
    let ours: boolean;
    try {
      ours = e.storageArea === window.localStorage;
    } catch {
      // Reading localStorage throws where storage is blocked.
      ours = false;
    }
    if (ours && (e.key === STORAGE_KEY || e.key === null)) {
      onExternalChange();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener("storage", onStorage);
  };
}

function readChoice(storage: ThemeStorage): ThemeChoice {
  let stored: string | null;
  try {
    stored = storage.get();
  } catch {
    stored = null;
  }
  return isChoice(stored) ? stored : "system";
}

function systemTheme(): Resolved {
  const match = (window as { matchMedia?: (q: string) => MediaQueryList }).matchMedia;
  return typeof match === "function" && match.call(window, DARK_QUERY).matches ? "dark" : "light";
}

function resolve(choice: ThemeChoice, system: Resolved): Resolved {
  return choice === "system" ? system : choice;
}

/** `setAttr` from core/tree, kept here since the module imports nothing. */
function put(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

/** Point webbundle's two `theme-color` metas at the choice: both at a pinned
 *  theme's colour, or each back at its own under system, so the media picks.
 *  A head without exactly the light and the dark meta is left alone.
 *  `themeInitSnippet` inlines the same steps. */
function repaint(choice: ThemeChoice): void {
  try {
    const metas = document.head.querySelectorAll(META_SELECTOR);
    const light = [...metas].find((m) => m.getAttribute("media") === LIGHT_QUERY);
    const dark = [...metas].find((m) => m.getAttribute("media") === DARK_QUERY);
    if (metas.length !== 2 || light === undefined || dark === undefined) {
      return;
    }
    for (const meta of [light, dark]) {
      if (!meta.hasAttribute(RECORD)) {
        meta.setAttribute(RECORD, meta.getAttribute("content") ?? "");
      }
    }
    const lightColour = light.getAttribute(RECORD) ?? "";
    const darkColour = dark.getAttribute(RECORD) ?? "";
    put(light, "content", choice === "dark" ? darkColour : lightColour);
    put(dark, "content", choice === "light" ? lightColour : darkColour);
  } catch {
    // A document with no head: the metas, if any, keep their colours.
  }
}

/** Resolve the stored choice once and write the attribute, leaving no
 *  listener: the call for an external blocking pre-paint script. Throws only
 *  the `storageKey` `TypeError`: a storage error or an unknown stored value
 *  resolves as "system", and a missing `matchMedia` as "light". Returns the
 *  value written. */
export function applyTheme(opts: Pick<ThemeOptions, "storage" | "attribute"> = {}): Resolved {
  refuseKey(opts);
  const choice = readChoice(opts.storage ?? defaultStorage());
  const value = resolve(choice, systemTheme());
  try {
    put(document.documentElement, opts.attribute ?? DEFAULT_ATTRIBUTE, value);
    repaint(choice);
  } catch {
    // An attribute name the DOM refuses leaves the page on its default theme.
  }
  return value;
}

/** Create a theme controller. Applies the resolved theme immediately and
 *  starts following the OS while in "system", ending the page's earlier
 *  controller. Under an aborted signal it applies and follows nothing.
 *  Throws the `storageKey` `TypeError`. */
export function createTheme(opts: ThemeOptions = {}): ThemeController {
  refuseKey(opts);
  const ended = opts.signal?.aborted === true;
  const attribute = opts.attribute ?? DEFAULT_ATTRIBUTE;
  // try/catch-wrapped below, so blocked or absent storage degrades to
  // in-memory rather than throwing at construction.
  const storage: ThemeStorage = opts.storage ?? defaultStorage();
  const mql = typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY) : null;

  let choice: ThemeChoice = readChoice(storage);

  const getSystem = (): Resolved => (mql?.matches === true ? "dark" : "light");
  const resolved = (): Resolved => resolve(choice, getSystem());

  const apply = (): void => {
    const value = resolved();
    put(document.documentElement, attribute, value);
    repaint(choice);
    opts.onChange?.(value);
  };

  const after = (): ThemeChoice =>
    choice === "light" ? "dark" : choice === "dark" ? "system" : "light";

  if (ended) {
    return {
      get: () => choice,
      set: (next) => {
        choice = next;
      },
      resolved,
      cycle: () => {
        choice = after();
      },
      getSystem,
      dispose: () => undefined,
    };
  }
  live?.();

  const set = (next: ThemeChoice): void => {
    choice = next;
    try {
      storage.set(next);
    } catch {
      // Storage denied: apply in memory only.
    }
    apply();
  };

  const cycle = (): void => {
    set(after());
  };

  const onSystemChange = (): void => {
    if (choice === "system") {
      apply();
    }
    opts.onSystemChange?.(getSystem());
  };
  mql?.addEventListener("change", onSystemChange);

  // Only `cp-theme` follows another tab. Its choice re-applies here without
  // writing it back, so two tabs never echo each other.
  const unsubscribe =
    opts.storage === undefined
      ? followOtherTabs(() => {
          choice = readChoice(storage);
          apply();
        })
      : undefined;

  apply();

  const dispose = (): void => {
    mql?.removeEventListener("change", onSystemChange);
    unsubscribe?.();
    if (live === dispose) {
      live = undefined;
    }
  };
  live = dispose;
  opts.signal?.addEventListener("abort", dispose, { once: true });

  return {
    get: () => choice,
    set,
    resolved,
    cycle,
    getSystem,
    dispose,
  };
}

/** Build a self-contained IIFE string that reads the stored preference and sets
 *  the resolved theme attribute synchronously, for a blocking `<head>` script
 *  that paints the theme before stylesheets parse. Throws a `TypeError` for a
 *  key string or the `storageKey` option; the snippet itself never throws. */
export function themeInitSnippet(opts: Pick<ThemeOptions, "attribute"> = {}): string {
  if (typeof opts !== "object") {
    throw new TypeError("themeInitSnippet takes no key: call themeInitSnippet({ attribute })");
  }
  refuseKey(opts);
  const key = jsonForScript(STORAGE_KEY);
  const attr = jsonForScript(opts.attribute ?? DEFAULT_ATTRIBUTE);
  const system = `window.matchMedia&&window.matchMedia("${DARK_QUERY}").matches?"dark":"light"`;
  const record = jsonForScript(RECORD);
  return (
    `(function(){try{` +
    `var c=localStorage.getItem(${key});` +
    `if(c!=="light"&&c!=="dark"&&c!=="system"){c="system";}` +
    `var r=c==="system"?(${system}):c;` +
    `document.documentElement.setAttribute(${attr},r);` +
    // repaint(c), in ES5; its own try keeps the attribute out of the catch below.
    `try{var m=document.head.querySelectorAll(${jsonForScript(META_SELECTOR)}),l,d,i,q;` +
    `for(i=0;i<m.length;i++){q=m[i].getAttribute("media");` +
    `if(q===${jsonForScript(LIGHT_QUERY)}){l=m[i];}else if(q===${jsonForScript(DARK_QUERY)}){d=m[i];}}` +
    `if(m.length===2&&l&&d){` +
    `if(!l.hasAttribute(${record})){l.setAttribute(${record},l.getAttribute("content")||"");}` +
    `if(!d.hasAttribute(${record})){d.setAttribute(${record},d.getAttribute("content")||"");}` +
    `var x=l.getAttribute(${record}),y=d.getAttribute(${record});` +
    `l.setAttribute("content",c==="dark"?y:x);d.setAttribute("content",c==="light"?x:y);}` +
    `}catch(e){}` +
    // Falls back to the system preference, matching createTheme's runtime
    // default, rather than a hardcoded "light".
    `}catch(e){document.documentElement.setAttribute(${attr},${system});}})();`
  );
}

/** `JSON.stringify` a value, then neutralize the characters that could break
 *  out of an inline `<script>` context: `<` (so `</script>` can't close the
 *  tag) and the raw line separators U+2028 / U+2029 (invalid in JS strings in
 *  older engines, and stray line breaks in HTML). */
function jsonForScript(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, "\\x3C")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
