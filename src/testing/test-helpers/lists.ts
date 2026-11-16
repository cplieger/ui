export interface Source {
  /** The path from the package root, as a finding names it. */
  readonly path: string;
  readonly text: string;
}

/** Every class a selector of `css` names, sorted. Throws for a sheet with no
 *  `cp-stack`, so a moved stylesheet cannot empty the list. */
export function systemClasses(_css: string): string[] {
  throw new Error("not built");
}

/** Every property `sources` write inline, and every custom property `css`
 *  reads and never declares, sorted. Throws naming `path:line` for a write
 *  whose name it cannot resolve. */
export function styleProperties(_sources: readonly Source[], _css: string): string[] {
  throw new Error("not built");
}

/** Every `--cp-*-h` and `--cp-*-c` the `:root` rule of `seeds` declares,
 *  the tone pair left out, in declaration order. */
export function seedProperties(_seeds: string): string[] {
  throw new Error("not built");
}

/** Every custom element `sources` define, sorted. */
export function elements(_sources: readonly Source[]): string[] {
  throw new Error("not built");
}

/** `src/testing/lists.gen.ts` as the package under `root` generates it. */
export function generate(_root: string): Promise<string> {
  throw new Error("not built");
}
