const OWN = new WeakSet<CSSStyleSheet>();

/** A constructed sheet holding `css`, which `checkDOM` counts as ui's own.
 *  Only ui's modules call it: the module is outside the exports map, so no
 *  app can mark a sheet of its own as ui's. */
export function constructSheet(css: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  OWN.add(sheet);
  return sheet;
}

/** Whether `constructSheet` made `sheet`. */
export function isOwnSheet(sheet: CSSStyleSheet): boolean {
  return OWN.has(sheet);
}
