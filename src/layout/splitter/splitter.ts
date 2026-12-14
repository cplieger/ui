export interface SplitterOptions {
  readonly orientation: "vertical" | "horizontal";
  readonly primary: "before" | "after";
  readonly size: () => number;
  readonly limits: () => { readonly min: number; readonly max: number };
  readonly onMove: (size: number) => void;
  readonly onCommit: (size: number) => void;
  readonly step?: number;
  readonly valueText?: (size: number) => string;
  readonly onReset?: () => void;
  readonly collapse?: {
    readonly grace: number;
    readonly onCollapse: (pane: "primary" | "secondary") => boolean;
  };
  readonly signal?: AbortSignal;
}
export interface Splitter {
  refresh(): void;
}
export function enhanceSplitter(_handle: HTMLElement, _options: SplitterOptions): Splitter {
  return { refresh: () => undefined };
}
