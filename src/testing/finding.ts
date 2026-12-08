/** One way a screen, source or sheet steps outside the design language. */
export interface Finding {
  readonly rule: "class" | "style" | "element" | "css" | "icon" | "seed";
  /** The node's selector, the source's `path:line`, or the sheet's rule. */
  readonly where: string;
  readonly detail: string;
}

const LOCAL = "http://local.invalid/";

/** The path inside `@cplieger/ui` that `target` names, by the bare package
 *  specifier or a relative or rooted path through `node_modules`; never one
 *  on another origin. The target is resolved as a URL parser reads it, so
 *  padding or a scheme cannot move it off the page's own origin. */
export function uiFile(target: string): string | undefined {
  const bare = /^@cplieger\/ui\/([^?#]*)$/.exec(target)?.[1];
  if (bare !== undefined) {
    return bare;
  }
  const url = URL.parse(target, LOCAL);
  if (url?.origin !== new URL(LOCAL).origin) {
    return undefined;
  }
  return /^(?:.*\/)?node_modules\/@cplieger\/ui\/(.*)$/.exec(url.pathname)?.[1];
}
