/**
 * Checks that an app draws its screens with the design language only.
 * @module
 */

export { checkCSS, type CheckCSSOptions } from "./check-css.js";
export { checkDOM, type CheckDOMOptions } from "./check-dom.js";
export { checkSeeds } from "./check-seeds.js";
export { checkSource } from "./check-source.js";
export type { Finding } from "./finding.js";
export {
  expectRowsEqualFreshRead,
  heldRead,
  missFrame,
  openTabs,
  settle,
  type FreshRead,
  type OpenTabs,
  type OpenTabsOptions,
  type RequestMatch,
  type SettleOptions,
  type Tab,
  type TabFrame,
  type TabRequest,
} from "./fl6/tabs.js";
export { ELEMENTS, ICONS, SEED_PROPERTIES, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./lists.gen.js";
