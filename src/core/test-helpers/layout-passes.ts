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

/**
 * Each animation frame's passes over the layout of elements under `root`,
 * from `act` until `settled` holds (its own reads uncounted) and two frames
 * more, one entry per frame that read: a pass is a run of reads that no
 * attribute, style or scroll write there splits, so a count above 1 is a
 * layout the frame forced after its own writes.
 */
export async function layoutPasses(
  root: Node,
  act: () => void,
  settled: () => boolean,
): Promise<number[]> {
  // `tick` asks for each frame before `act` and the code under test do, so it
  // runs first in every frame and opens that frame's entry.
  const frames = [""];
  let checking = false;
  const note = (el: unknown, kind: "r" | "w"): void => {
    const last = frames.pop() ?? "";
    const counts = !checking && el instanceof Node && root.contains(el);
    frames.push(counts && !last.endsWith(kind) ? last + kind : last);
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
      // Every engine lays out before a scroll write, to clamp it to the
      // box's scroll range, so the write reads first.
      set(this: Element, value: number) {
        note(this, "r");
        note(this, "w");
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
  // A declaration does not say whose it is, so every style write counts.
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
    frames.push("");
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
  return frames.filter((f) => f.includes("r")).map((f) => f.split("r").length - 1);
}
