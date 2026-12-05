/** Every class a selector of `css/system.css` names. */
export declare const SYSTEM_CLASSES: ReadonlySet<string>;

/** Each property ui's modules write inline, as `"ui"`, and each custom
 *  property `css/system.css` reads for an app to set, as `"app"`. */
export declare const STYLE_PROPERTIES: ReadonlyMap<string, "app" | "ui">;

/** The seeds an app may set on `:root`. */
export declare const SEED_PROPERTIES: readonly string[];

/** The number ui sets each seed to, where it sets one. */
export declare const SEED_DEFAULTS: ReadonlyMap<string, number>;

/** The custom elements ui defines. */
export declare const ELEMENTS: ReadonlySet<string>;

/** Every glyph `icons/svg/` holds. */
export declare const ICONS: ReadonlySet<string>;
