import { expect, vi } from "vitest";

const READS = ["scrollWidth", "scrollHeight", "clientWidth", "clientHeight"] as const;
const WRITES = ["setAttribute", "removeAttribute", "toggleAttribute"] as const;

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
 * attribute write there splits, so a count above 1 is a layout the frame
 * forced after its own writes.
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
  for (const name of READS) {
    const get = Object.getOwnPropertyDescriptor(Element.prototype, name)!.get!;
    vi.spyOn(Element.prototype, name, "get").mockImplementation(function (this: Element) {
      note(this, "r");
      return get.call(this) as number;
    });
  }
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
  }
  return frames.filter((f) => f.includes("r")).map((f) => f.split("r").length - 1);
}
