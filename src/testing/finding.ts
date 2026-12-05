/** One way a screen, source or sheet steps outside the design language. */
export interface Finding {
  readonly rule: "class" | "style" | "element" | "css" | "icon" | "seed" | "window";
  /** The node's selector, the source's `path:line`, or the sheet's rule. */
  readonly where: string;
  readonly detail: string;
}

/** The path inside `@cplieger/ui` that `target` names, by the bare package
 *  specifier or a relative or rooted path through `node_modules`; never one
 *  on another origin. */
export function uiFile(target: string): string | undefined {
  if (/^[a-z][\w+.-]*:|^\/\//i.test(target)) {
    return undefined;
  }
  return /^(?:@cplieger\/ui|(?:[^?#]*\/)?node_modules\/@cplieger\/ui)\/([^?#]*)$/.exec(target)?.[1];
}
