/** Each bundle's size, minified and gzipped the way an app's bundler ships
 *  it, when its budget was last set. A change that passes a budget sets its
 *  size to the one the failure prints and says why in its pull request. */
export const MEASURED = {
  // Every account screen with the form, dialog, menu, table, tooltip, QR and
  // relative-time modules it imports.
  account: 87_506,
  // The chart with its marks, facets, explorer, table view and readout, and
  // the scale, frame and tooltip code it draws through.
  chart: 82_601,
  // Every app loads the stylesheet whole, a cost the library accepts over
  // splitting it.
  "css/system": 42_556,
  // What a live menu adds to an app, built from the installed package.
  menu: 3_249,
} as const;

/** The most bytes a bundle measured at `measured` may reach: growth past
 *  10 % is a decision, taken by measuring it again. */
export const ceiling = (measured: number): number => Math.floor(measured * 1.1);
