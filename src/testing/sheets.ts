/** A constructed sheet holding `css`, which `checkDOM` counts as ui's own.
 *  Only ui's modules call it: the module is outside the exports map, so no
 *  app can mark a sheet of its own as ui's. */
export function constructSheet(_css: string): CSSStyleSheet {
  throw new Error("not built");
}

/** Whether `constructSheet` made `sheet`. */
export function isOwnSheet(_sheet: CSSStyleSheet): boolean {
  throw new Error("not built");
}
