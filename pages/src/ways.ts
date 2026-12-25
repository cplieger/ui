/**
 * ways.ts: checks where an app's screens lead.
 * @module
 */

/** Throws when a screen leads to one there is not. The compiler cannot see it,
 *  and a person would only find a title that is no link. */
export function checkWays(screens: Readonly<Record<string, unknown>>): void {
  const look = (x: unknown, name: string): void => {
    if (typeof x !== "object" || x === null) {
      return;
    }
    for (const [key, v] of Object.entries(x)) {
      if ((key === "screen" || key === "back") && typeof v === "string") {
        if (!Object.hasOwn(screens, v)) {
          throw new TypeError(`the screen “${name}” leads to “${v}”, and there is no such screen`);
        }
      } else {
        look(v, name);
      }
    }
  };
  for (const [name, screen] of Object.entries(screens)) {
    look(screen, name);
  }
}
