/**
 * motion.ts — the gallery's Reduced motion switch stands in for the system
 * setting: the stylesheets' `prefers-reduced-motion` rules and every
 * `matchMedia` read of it answer the switch, so a card shows the library's
 * own reduced-motion look rather than a gallery imitation of it.
 */

const FEATURE = /\(\s*prefers-reduced-motion(?:\s*:\s*(reduce|no-preference))?\s*\)/g;
// A feature that always or never holds, valid anywhere in a media query list.
const ALWAYS = "(width >= 0)";
const NEVER = "(width < 0)";

let forced: boolean | null = null;
let patched = false;
const written = new WeakMap<MediaList, string>();

function answer(query: string): string {
  return forced === null
    ? query
    : query.replace(FEATURE, (_, value: string | undefined) =>
        (value !== "no-preference") === forced ? ALWAYS : NEVER,
      );
}

function walk(rules: CSSRuleList): void {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      const text = written.get(rule.media) ?? rule.media.mediaText;
      if (text.includes("prefers-reduced-motion")) {
        written.set(rule.media, text);
        rule.media.mediaText = answer(text);
      }
    }
    if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) {
      walk(rule.cssRules);
    }
  }
}

/** Makes this document answer as if the system asked for reduced motion
 *  (`true`), for full motion (`false`), or as the system does (`null`). Its
 *  stylesheets must be readable: same origin, or linked `crossorigin`. */
export function emulateMotion(reduce: boolean | null): void {
  if (patched && forced === reduce) {
    return;
  }
  forced = reduce;
  if (!patched) {
    patched = true;
    const native = matchMedia.bind(window);
    window.matchMedia = (query: string): MediaQueryList => native(answer(query));
    // WebKit runs a module script before the page's stylesheets have arrived
    // (measured, 27.2), so a sheet is answered as it loads too.
    document.addEventListener(
      "load",
      (e) => {
        if (e.target instanceof HTMLLinkElement && e.target.sheet !== null) {
          walk(e.target.sheet.cssRules);
        }
      },
      { capture: true },
    );
  }
  for (const sheet of document.styleSheets) {
    walk(sheet.cssRules);
  }
}
