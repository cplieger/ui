import { expect, vi } from "vitest";

const READS = [
  [Element.prototype, ["scrollWidth", "scrollHeight", "clientWidth", "clientHeight"]],
  [HTMLElement.prototype, ["offsetLeft", "offsetTop", "offsetWidth", "offsetHeight"]],
] as const;
const WRITES = ["setAttribute", "removeAttribute", "toggleAttribute"] as const;
const STYLE_WRITES = ["setProperty", "removeProperty"] as const;
const SCROLLS = ["scrollLeft", "scrollTop"] as const;

const frame = (): Promise<void> =>
  new Promise((r) => {
    requestAnimationFrame(() => {
      r();
    });
  });

/** One animation frame's instrumented calls. */
export interface FrameReads {
  /** The runs of layout reads and scroll setter calls on nodes under the
   *  root that no instrumented write splits: an attribute write under the
   *  root, or any `setProperty()` or `removeProperty()` call in the page.
   *  Above 1, the frame read layout again after a write. */
  readonly passes: number;
  /** The nodes a layout read or scroll setter was called on. */
  readonly read: ReadonlySet<Node>;
}

/** The most passes any of `frames` made. */
export const mostPasses = (frames: readonly FrameReads[]): number =>
  Math.max(...frames.map((f) => f.passes));

/** Whether one of `frames` read the layout of every one of `nodes`. */
export const readInOneFrame = (frames: readonly FrameReads[], nodes: readonly Node[]): boolean =>
  frames.some((f) => nodes.every((n) => f.read.has(n)));

/**
 * The instrumented calls in each animation frame from `act` until `settled`
 * holds (its own calls uncounted) and two frames more, one entry per frame
 * that read. The counts are of calls, not of the engine's own layouts; the
 * style writes counted are `setProperty()` and `removeProperty()` only,
 * wherever their declaration is.
 */
export async function layoutPasses(
  root: Node,
  act: () => void,
  settled: () => boolean,
): Promise<FrameReads[]> {
  // `tick` asks for each frame before `act` and the code under test do, so it
  // opens each frame's entry, though a frame asked for before this call runs
  // ahead of it in the first frame.
  let now = { seq: "", read: new Set<Node>() };
  const frames = [now];
  let checking = false;
  const note = (el: unknown, kind: "r" | "w"): void => {
    if (checking || !(el instanceof Node) || !root.contains(el)) {
      return;
    }
    if (!now.seq.endsWith(kind)) {
      now.seq += kind;
    }
    if (kind === "r") {
      now.read.add(el);
    }
  };
  for (const [proto, names] of READS) {
    for (const name of names) {
      const get = Object.getOwnPropertyDescriptor(proto, name)!.get!;
      vi.spyOn(proto as HTMLElement, name, "get").mockImplementation(function (this: Element) {
        note(this, "r");
        return get.call(this) as number;
      });
    }
  }
  // Not vi.spyOn per accessor: restoreAllMocks restores in spying order, so
  // the setter spy's saved descriptor would put the getter spy back.
  const scrolls = SCROLLS.map((name) => {
    const was = Object.getOwnPropertyDescriptor(Element.prototype, name)!;
    Object.defineProperty(Element.prototype, name, {
      ...was,
      get(this: Element) {
        note(this, "r");
        return was.get!.call(this) as number;
      },
      // Grouped with the reads: the setter clamps its value to the layout.
      set(this: Element, value: number) {
        note(this, "r");
        was.set!.call(this, value);
      },
    });
    return [name, was] as const;
  });
  const rect = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    note(this, "r");
    return rect.call(this);
  });
  const computed = window.getComputedStyle;
  vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
    note(el, "r");
    return computed.call(window, el, pseudo);
  });
  for (const name of WRITES) {
    const write = Element.prototype[name] as (...args: unknown[]) => unknown;
    vi.spyOn(Element.prototype, name).mockImplementation(function (
      this: Element,
      ...args: unknown[]
    ) {
      note(this, "w");
      return write.apply(this, args);
    });
  }
  // A declaration does not say whose it is, so every call counts, as a write
  // under the root.
  for (const name of STYLE_WRITES) {
    const write = CSSStyleDeclaration.prototype[name] as (...args: unknown[]) => unknown;
    vi.spyOn(CSSStyleDeclaration.prototype, name).mockImplementation(function (
      this: CSSStyleDeclaration,
      ...args: unknown[]
    ) {
      note(root, "w");
      return write.apply(this, args);
    });
  }
  const tick = (): void => {
    now = { seq: "", read: new Set() };
    frames.push(now);
    id = requestAnimationFrame(tick);
  };
  let id = requestAnimationFrame(tick);
  try {
    act();
    await expect
      .poll(() => {
        checking = true;
        try {
          return settled();
        } finally {
          checking = false;
        }
      })
      .toBe(true);
    await frame();
    await frame();
  } finally {
    cancelAnimationFrame(id);
    vi.restoreAllMocks();
    for (const [name, was] of scrolls) {
      Object.defineProperty(Element.prototype, name, was);
    }
  }
  return frames
    .filter((f) => f.seq.includes("r"))
    .map((f) => ({ passes: f.seq.split("r").length - 1, read: f.read }));
}
