/**
 * ways.ts: checks where an app's screens lead.
 * @module
 */

/** What holds values of the app, where a name such as "screen" is no screen. */
const VALUES = new Set(["input", "with", "and", "not", "keeps"]);

/** Throws when a screen leads to one there is not. The compiler cannot see it,
 *  and a person would only find a title that is no link. */
export function checkWays(screens: Readonly<Record<string, unknown>>): void {
  const lead = (name: string, to: unknown): void => {
    if (typeof to === "string" && !Object.hasOwn(screens, to)) {
      throw new TypeError(`the screen “${name}” leads to “${to}”, and there is no such screen`);
    }
  };
  const look = (x: unknown, name: string): void => {
    if (typeof x !== "object" || x === null) {
      return;
    }
    for (const [key, v] of Object.entries(x)) {
      if ((key === "opens" || key === "edit") && typeof v === "object" && v !== null) {
        lead(name, (v as { readonly screen?: unknown }).screen);
      } else if (!VALUES.has(key)) {
        look(v, name);
      }
    }
  };
  for (const [name, screen] of Object.entries(screens)) {
    lead(name, (screen as { readonly back?: unknown } | null)?.back);
    look(screen, name);
  }
}
