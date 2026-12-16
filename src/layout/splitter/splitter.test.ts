import { afterEach, describe, expect, it, vi } from "vitest";
import { page, server, userEvent } from "vitest/browser";

import { frame as inFrame, systemSheetIn } from "../../core/test-helpers/frame.js";
import { attributeWrites, sameValueWrites } from "../../core/test-helpers/writes.js";
import { contrast, resolved } from "../../system/test-helpers/css.js";
import { enhanceSplitter, type Splitter, type SplitterOptions } from "./splitter.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    move: (at: { x: number; y: number }) => Promise<void>;
    /** vitest.config.ts owns it. */
    press: (
      at: { x: number; y: number },
      state: "down" | "up",
      button?: "left" | "middle",
    ) => Promise<void>;
  }
}

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.documentElement.classList.remove("cp");
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.removeProperty("font-size");
  document.head.querySelectorAll("link[data-test]").forEach((l) => {
    l.remove();
  });
  document.body.replaceChildren();
});

interface Split {
  readonly box: HTMLElement;
  readonly handle: HTMLElement;
  readonly primary: HTMLElement;
  readonly moves: number[];
  readonly commits: number[];
  readonly reverts: number[];
  size: number;
  /** What span() returns. */
  span: number;
  min: number;
  max: number;
  /** The options a test passes, the fixture's callbacks filled in. */
  options(more?: Partial<SplitterOptions>): SplitterOptions;
}

/** Two panes and a handle between them, the primary one `start` px across,
 *  sized by what the splitter reports, as a host does. */
function split(
  o: {
    orientation?: "vertical" | "horizontal";
    primary?: "before" | "after";
    start?: number;
    min?: number;
    max?: number;
    doc?: Document;
  } = {},
): Split {
  const doc = o.doc ?? document;
  const orientation = o.orientation ?? "vertical";
  const box = doc.createElement("div");
  box.style.display = "flex";
  box.style.flexDirection = orientation === "vertical" ? "row" : "column";
  box.style.inlineSize = "800px";
  box.style.blockSize = "600px";
  const primary = doc.createElement("div");
  primary.id = "primary-pane";
  const secondary = doc.createElement("div");
  secondary.style.flex = "1 1 0";
  const handle = doc.createElement("div");
  handle.style.flex = "0 0 8px";
  handle.setAttribute("aria-label", "Resize the list");
  handle.setAttribute("aria-controls", "primary-pane");
  box.append(
    ...(o.primary === "after" ? [secondary, handle, primary] : [primary, handle, secondary]),
  );
  doc.body.append(box);
  const s: Split = {
    box,
    handle,
    primary,
    moves: [],
    commits: [],
    reverts: [],
    size: o.start ?? 300,
    span: 1000,
    min: o.min ?? 200,
    max: o.max ?? 600,
    options: (more = {}) => ({
      orientation,
      primary: o.primary ?? "before",
      size: () => s.size,
      span: () => s.span,
      limits: () => ({ min: s.min, max: s.max }),
      onMove: (size) => {
        s.moves.push(size);
        s.size = size;
        primary.style.flex = `0 0 ${String(Math.max(0, size))}px`;
      },
      onCommit: (size) => {
        s.commits.push(size);
      },
      onRevert: (size) => {
        s.reverts.push(size);
        s.size = size;
        primary.style.flex = `0 0 ${String(Math.max(0, size))}px`;
      },
      signal: life.signal,
      ...more,
    }),
  };
  primary.style.flex = `0 0 ${String(s.size)}px`;
  return s;
}

const frame = (win: Window = window): Promise<number> =>
  new Promise((resolve) => win.requestAnimationFrame(resolve));

const centre = (el: Element): { x: number; y: number } => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** The panel at its final size: the popover opens from scale 0.96. */
function landed(panel: HTMLElement): HTMLElement {
  for (const a of panel.getAnimations()) {
    a.finish();
  }
  return panel;
}

const ID = 7;

/** A synthetic pointer event of pointer `ID`, the main button's. */
function pointer(
  target: EventTarget,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  at: { x: number; y: number },
  more: PointerEventInit = {},
  win: Window & typeof globalThis = window,
): void {
  target.dispatchEvent(
    new win.PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: ID,
      pointerType: "mouse",
      isPrimary: true,
      button: type === "pointermove" ? -1 : 0,
      buttons: type === "pointerup" || type === "pointercancel" ? 0 : 1,
      clientX: at.x,
      clientY: at.y,
      ...more,
    }),
  );
}

/** Presses the handle at its centre, moves through `offsets` along `axis`
 *  with a frame after each, and leaves the pointer down. */
async function hold(
  s: Split,
  offsets: readonly number[],
  axis: "x" | "y" = "x",
): Promise<{ x: number; y: number }> {
  const at = centre(s.handle);
  pointer(s.handle, "pointerdown", at);
  let to = at;
  for (const d of offsets) {
    to = axis === "x" ? { x: at.x + d, y: at.y } : { x: at.x, y: at.y + d };
    pointer(document.body, "pointermove", to);
    await frame();
  }
  return to;
}

function key(
  el: Element,
  type: "keydown" | "keyup",
  name: string,
  more: KeyboardEventInit = {},
): KeyboardEvent {
  const ev = new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, ...more });
  el.dispatchEvent(ev);
  return ev;
}

/** aria-valuemin, aria-valuenow and aria-valuemax, in that order. */
const range = (s: Split): number[] =>
  ["aria-valuemin", "aria-valuenow", "aria-valuemax"].map((name) => {
    const v = s.handle.getAttribute(name);
    return v === null ? Number.NaN : Number(v);
  });

const tap = (el: Element, name: string): void => {
  key(el, "keydown", name);
  key(el, "keyup", name);
};

describe("enhanceSplitter: markup", () => {
  it("makes the handle a focusable separator carrying the primary pane's size and range", () => {
    const s = split({ start: 300.4, min: 199.6, max: 600.2 });
    enhanceSplitter(s.handle, s.options());
    expect(s.handle.getAttribute("role")).toBe("separator");
    expect(s.handle.getAttribute("aria-orientation")).toBe("vertical");
    expect(s.handle.getAttribute("tabindex")).toBe("0");
    expect(s.handle.getAttribute("aria-valuenow")).toBe("30");
    expect(s.handle.getAttribute("aria-valuemin")).toBe("20");
    expect(s.handle.getAttribute("aria-valuemax")).toBe("60");
    expect(s.handle.hasAttribute("aria-valuetext")).toBe(false);
    expect(s.handle.getAttribute("aria-label")).toBe("Resize the list");
    expect(s.handle.getAttribute("aria-controls")).toBe("primary-pane");
  });

  it("writes the horizontal orientation and the spoken value it is given", () => {
    const s = split({ orientation: "horizontal" });
    enhanceSplitter(
      s.handle,
      s.options({ valueText: (size) => `${String(Math.round((size / 800) * 100))} percent` }),
    );
    expect(s.handle.getAttribute("aria-orientation")).toBe("horizontal");
    expect(s.handle.getAttribute("aria-valuetext")).toBe("38 percent");
  });

  it("takes a name from aria-labelledby", () => {
    const s = split();
    s.handle.removeAttribute("aria-label");
    s.handle.setAttribute("aria-labelledby", "primary-pane");
    enhanceSplitter(s.handle, s.options());
    expect(s.handle.getAttribute("role")).toBe("separator");
  });

  it("writes the size and the limits as percentages of span, to one decimal place", () => {
    const s = split({ start: 491, min: 360, max: 630 });
    s.span = 990;
    const splitter = enhanceSplitter(s.handle, s.options({ valueText: (n) => `${String(n)} px` }));
    expect(s.handle.getAttribute("aria-valuenow")).toBe("49.6");
    expect(s.handle.getAttribute("aria-valuemin")).toBe("36.4");
    expect(s.handle.getAttribute("aria-valuemax")).toBe("63.6");
    expect(s.handle.getAttribute("aria-valuetext")).toBe("491 px");
    s.size = 475.2;
    splitter.refresh();
    expect(s.handle.getAttribute("aria-valuenow")).toBe("48");
  });

  it("writes a range of 0 to 100 when a pane can close, a size past it at its end", () => {
    const s = split({ start: 491, min: 360, max: 630 });
    s.span = 990;
    const splitter = enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse: () => true } }),
    );
    expect(range(s)).toEqual([0, 49.6, 100]);
    s.size = 1089;
    splitter.refresh();
    expect(range(s)).toEqual([0, 100, 100]);
  });

  it.each([0, -990, Number.NaN, Number.POSITIVE_INFINITY])(
    "writes no aria value while span is %s, keeping the ones before",
    (bad) => {
      const s = split();
      s.span = bad;
      const splitter = enhanceSplitter(s.handle, s.options({ valueText: String }));
      for (const name of ["aria-valuenow", "aria-valuemin", "aria-valuemax", "aria-valuetext"]) {
        expect(s.handle.hasAttribute(name)).toBe(false);
      }
      s.span = 1000;
      splitter.refresh();
      s.span = bad;
      s.size = 500;
      splitter.refresh();
      expect(range(s)).toEqual([20, 30, 60]);
      expect(s.handle.getAttribute("aria-valuetext")).toBe("300");
    },
  );

  it.each<[string, (s: Split) => SplitterOptions]>([
    [
      "no accessible name",
      (s) => {
        s.handle.removeAttribute("aria-label");
        return s.options();
      },
    ],
    [
      "no aria-controls",
      (s) => {
        s.handle.removeAttribute("aria-controls");
        return s.options();
      },
    ],
    ["an orientation it has not", (s) => s.options({ orientation: "diagonal" as "vertical" })],
    ["a primary pane side it has not", (s) => s.options({ primary: "left" as "before" })],
    ["no span", (s) => s.options({ span: undefined as unknown as () => number })],
    ["no onRevert", (s) => s.options({ onRevert: undefined as unknown as () => void })],
    ["a step of 0", (s) => s.options({ step: 0 })],
    ["a negative step", (s) => s.options({ step: -4 })],
    ["a step that is not a number", (s) => s.options({ step: Number.NaN })],
    ["an endless step", (s) => s.options({ step: Number.POSITIVE_INFINITY })],
    [
      "a negative grace",
      (s) => s.options({ collapse: { restore: "handle", grace: -1, onCollapse: () => true } }),
    ],
    [
      "a grace that is not a number",
      (s) =>
        s.options({ collapse: { restore: "handle", grace: Number.NaN, onCollapse: () => true } }),
    ],
    [
      "a collapse with no restore",
      (s) =>
        s.options({
          collapse: { grace: 50, onCollapse: () => true } as unknown as NonNullable<
            SplitterOptions["collapse"]
          >,
        }),
    ],
    [
      "a restore it has not",
      (s) =>
        s.options({
          collapse: { restore: "pane" as "host", grace: 50, onCollapse: () => true },
        }),
    ],
  ])("throws a TypeError before any write on %s", (_, options) => {
    const s = split();
    const o = options(s);
    const seen: MutationRecord[] = [];
    const observer = new MutationObserver((records) => seen.push(...records));
    observer.observe(document, { subtree: true, attributes: true, childList: true });
    expect(() => enhanceSplitter(s.handle, o)).toThrow(
      expect.objectContaining({
        name: "TypeError",
        message: expect.stringMatching(/^splitter: /) as unknown,
      }) as Error,
    );
    seen.push(...observer.takeRecords());
    observer.disconnect();
    expect(seen).toEqual([]);
  });

  it("gives back the attributes the page served when it aborts", () => {
    const s = split();
    s.handle.setAttribute("tabindex", "-1");
    s.handle.setAttribute("role", "presentation");
    const before = s.handle.outerHTML;
    enhanceSplitter(s.handle, s.options({ valueText: String }));
    life.abort();
    expect(s.handle.outerHTML).toBe(before);
  });

  it("rewrites the aria values from size, span and limits on refresh, and nothing after its abort", () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options({ valueText: (n) => `${String(n)} px` }));
    s.size = 420;
    s.span = 800;
    s.min = 100;
    s.max = 700;
    splitter.refresh();
    expect(s.handle.getAttribute("aria-valuenow")).toBe("52.5");
    expect(s.handle.getAttribute("aria-valuemin")).toBe("12.5");
    expect(s.handle.getAttribute("aria-valuemax")).toBe("87.5");
    expect(s.handle.getAttribute("aria-valuetext")).toBe("420 px");
    life.abort();
    s.size = 500;
    splitter.refresh();
    expect(s.handle.hasAttribute("aria-valuenow")).toBe(false);
  });

  it("keeps the limits as the range and writes a size the host set past one at that limit", () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    s.size = 650;
    splitter.refresh();
    expect(range(s)).toEqual([20, 60, 60]);
    s.size = 150;
    splitter.refresh();
    expect(range(s)).toEqual([20, 20, 60]);
  });

  it("keeps a closable pane's range at 0 to 100 over a drag past the maximum", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse: () => false } }),
    );
    expect(range(s)).toEqual([0, 30, 100]);
    const at = await hold(s, [370]);
    expect(range(s)).toEqual([0, 67, 100]);
    pointer(document.body, "pointerup", at);
    expect(range(s)).toEqual([0, 30, 100]);
  });

  it("writes the reported size to aria-valuenow as it moves", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    await hold(s, [40]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("34");
    pointer(document.body, "pointerup", centre(s.handle));
  });

  it("stops a call whose getter enhances the handle again, keeping the second call's markup", () => {
    const s = split();
    let again = true;
    enhanceSplitter(
      s.handle,
      s.options({
        valueText: () => "first",
        span: () => {
          if (again) {
            again = false;
            enhanceSplitter(s.handle, s.options({ valueText: () => "second" }));
          }
          return s.span;
        },
      }),
    );
    expect(s.handle.getAttribute("role")).toBe("separator");
    expect(s.handle.getAttribute("aria-valuetext")).toBe("second");
    tap(s.handle, "ArrowRight");
    expect(s.commits).toEqual([316]);
  });

  it("reads its getters once more for a refresh a getter asks for, never recursing", () => {
    const s = split();
    let reads = 0;
    let depth = 0;
    let deepest = 0;
    const ref: { current?: Splitter } = {};
    const splitter = enhanceSplitter(
      s.handle,
      s.options({
        limits: () => {
          reads += 1;
          depth += 1;
          deepest = Math.max(deepest, depth);
          const now = { min: s.min, max: s.max };
          // The first read is stale: the host has moved on by the time it asks.
          s.max = 550;
          ref.current?.refresh();
          depth -= 1;
          return now;
        },
      }),
    );
    ref.current = splitter;
    reads = 0;
    s.size = 420;
    splitter.refresh();
    expect(reads).toBe(2);
    expect(deepest).toBe(1);
    expect(range(s)).toEqual([20, 42, 55]);
  });

  it("ends the first call's listeners when called again on the handle", async () => {
    const s = split();
    const first = vi.fn();
    enhanceSplitter(s.handle, s.options({ onCommit: first }));
    enhanceSplitter(s.handle, s.options());
    s.handle.focus();
    tap(s.handle, "ArrowRight");
    await frame();
    expect(first).not.toHaveBeenCalled();
    expect(s.commits).toEqual([316]);
  });
});

describe("enhanceSplitter: writes", () => {
  /** The names of the module's attributes written on `el` since the call,
   *  in order, each time `written()` is read. */
  const watch = (el: Element): (() => string[]) => {
    let seen: MutationRecord[] = [];
    const observer = new MutationObserver((records) => {
      seen.push(...records);
    });
    observer.observe(el, {
      attributeFilter: [
        "role",
        "aria-orientation",
        "tabindex",
        "aria-valuenow",
        "aria-valuemin",
        "aria-valuemax",
        "aria-valuetext",
        "data-cp-pressed",
        "data-cp-dragging",
        "data-cp-collapsing",
      ],
    });
    life.signal.addEventListener("abort", () => {
      observer.disconnect();
    });
    return () => {
      const names = [...seen, ...observer.takeRecords()].map((r) => r.attributeName ?? "");
      seen = [];
      return names;
    };
  };

  it("writes nothing on a refresh that leaves every value as it was", () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options({ valueText: (n) => `${String(n)} px` }));
    const written = watch(s.handle);
    splitter.refresh();
    expect(written()).toEqual([]);
  });

  it("writes only the values a drag changes, and its markers once", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({
        valueText: (n) => (n < 100 ? "narrow" : "wide"),
        collapse: { restore: "handle", grace: 50, onCollapse: () => false },
      }),
    );
    const written = watch(s.handle);
    const at = centre(s.handle);
    await hold(s, [40]);
    expect(written()).toEqual(["data-cp-pressed", "data-cp-dragging", "aria-valuenow"]);
    pointer(document.body, "pointermove", { x: at.x - 160, y: at.y });
    await frame();
    expect(written()).toEqual(["data-cp-collapsing", "aria-valuenow"]);
    pointer(document.body, "pointermove", { x: at.x - 170, y: at.y });
    await frame();
    expect(s.moves.at(-1)).toBe(130);
    expect(written()).toEqual(["aria-valuenow"]);
    pointer(document.body, "pointerup", at);
  });

  it("writes nothing for a key step that rounds to the same tenth of a percent", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options({ step: 0.4 }));
    const written = watch(s.handle);
    tap(s.handle, "ArrowRight");
    expect(s.moves).toEqual([300.4]);
    expect(written()).toEqual([]);
  });

  it("rewrites none of the served markup when a second call replaces the first", () => {
    const s = split();
    s.handle.setAttribute("role", "separator");
    s.handle.setAttribute("aria-orientation", "vertical");
    s.handle.setAttribute("tabindex", "0");
    enhanceSplitter(s.handle, s.options());
    const written = watch(s.handle);
    enhanceSplitter(s.handle, s.options());
    const values = ["aria-valuenow", "aria-valuemin", "aria-valuemax"];
    expect(written()).toEqual([...values, ...values]);
  });

  it("leaves a served role unwritten when the signal aborts", () => {
    const s = split();
    s.handle.setAttribute("role", "separator");
    const own = new AbortController();
    enhanceSplitter(s.handle, s.options({ signal: own.signal }));
    const written = watch(s.handle);
    own.abort();
    expect(written()).toEqual([
      "aria-orientation",
      "tabindex",
      "aria-valuenow",
      "aria-valuemin",
      "aria-valuemax",
    ]);
    expect(s.handle.getAttribute("role")).toBe("separator");
  });
});

describe("enhanceSplitter: pointer", () => {
  it("drags under a real mouse, marking the drag from its start to its release", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    await server.commands.press(at, "down");
    await server.commands.move({ x: at.x + 4, y: at.y });
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    await server.commands.move({ x: at.x + 60, y: at.y });
    expect(s.handle.getAttribute("data-cp-dragging")).toBe("");
    await server.commands.move({ x: at.x + 100, y: at.y });
    await server.commands.press({ x: at.x + 100, y: at.y }, "up");
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    expect(s.commits).toEqual([400]);
    expect(s.moves.at(-1)).toBe(400);
    expect(s.primary.getBoundingClientRect().width).toBe(400);
  });

  it("marks a real mouse's press from the press, before any travel, to its release", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    await server.commands.press(at, "down");
    expect(s.handle.getAttribute("data-cp-pressed")).toBe("");
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    await server.commands.move({ x: at.x + 4, y: at.y });
    expect(s.handle.getAttribute("data-cp-pressed")).toBe("");
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    await server.commands.press({ x: at.x + 4, y: at.y }, "up");
    expect(s.handle.hasAttribute("data-cp-pressed")).toBe(false);
  });

  it.each<[string, (at: { x: number; y: number }) => void]>([
    [
      "its release",
      (at) => {
        pointer(document.body, "pointerup", at);
      },
    ],
    [
      "its cancel",
      (at) => {
        pointer(document.body, "pointercancel", at);
      },
    ],
    [
      "a move with no button down",
      (at) => {
        pointer(document.body, "pointermove", at, { buttons: 0 });
      },
    ],
    [
      "the splitter's abort",
      () => {
        life.abort();
      },
    ],
  ])("keeps a drag's press marked until %s", async (_, end) => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [60]);
    expect(s.handle.getAttribute("data-cp-pressed")).toBe("");
    expect(s.handle.getAttribute("data-cp-dragging")).toBe("");
    end(at);
    expect(s.handle.hasAttribute("data-cp-pressed")).toBe(false);
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
  });

  it("commits nothing for a real tap and keeps the press from selecting text or moving focus", async () => {
    const s = split();
    s.primary.textContent = "Some words to select";
    const before = document.createElement("button");
    document.body.prepend(before);
    before.focus();
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    await server.commands.press(at, "down");
    await server.commands.move({ x: at.x + 3, y: at.y });
    await server.commands.press({ x: at.x + 3, y: at.y }, "up");
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
    expect(document.getSelection()?.toString()).toBe("");
    expect(document.activeElement).toBe(before);
  });

  it("starts a drag only after 8px of travel along its axis", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [7, -7]);
    pointer(document.body, "pointermove", { x: at.x, y: at.y + 50 });
    await frame();
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it("reports at most one move per frame, the last, and flushes a pending one on release", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    pointer(s.handle, "pointerdown", at);
    for (const d of [10, 20, 30]) {
      pointer(document.body, "pointermove", { x: at.x + d, y: at.y });
    }
    await frame();
    await frame();
    expect(s.moves).toEqual([330]);
    pointer(document.body, "pointermove", { x: at.x + 50, y: at.y });
    pointer(document.body, "pointerup", { x: at.x + 50, y: at.y });
    expect(s.moves).toEqual([330, 350]);
    expect(s.commits).toEqual([350]);
    await frame();
    expect(s.moves).toEqual([330, 350]);
  });

  it("clamps a drag to the limits and reports a size held there once", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [-150, -200, 400, 500]);
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([200, 600]);
    expect(s.commits).toEqual([600]);
  });

  it("clamps to the limits read at the frame, not at the press", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    s.max = 320;
    const at = await hold(s, [100]);
    pointer(document.body, "pointerup", at);
    expect(s.commits).toEqual([320]);
  });

  it("writes and clamps to the range a resize brings in mid-drag, at the next frame", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [100]);
    expect(range(s)).toEqual([20, 40, 60]);
    s.span = 800;
    s.max = 380;
    pointer(document.body, "pointermove", { x: at.x + 50, y: at.y });
    await frame();
    expect(s.moves).toEqual([400, 380]);
    expect(range(s)).toEqual([25, 47.5, 47.5]);
    pointer(document.body, "pointerup", { x: at.x + 50, y: at.y });
    expect(s.moves).toEqual([400, 380]);
    expect(s.commits).toEqual([380]);
  });

  it("clamps a drag to the range of a refresh mid-drag at the next frame, with no move", async () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [200]);
    expect(s.moves).toEqual([500]);
    s.max = 400;
    splitter.refresh();
    await frame();
    expect(s.moves).toEqual([500, 400]);
    expect(range(s)).toEqual([20, 40, 40]);
    pointer(document.body, "pointerup", at);
    expect(s.commits).toEqual([400]);
  });

  it("clamps a release to the range read at the release", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [200]);
    s.max = 450;
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([500, 450]);
    expect(range(s)).toEqual([20, 45, 45]);
    expect(s.commits).toEqual([450]);
  });

  it("grows a primary pane after the handle as the handle moves away from it", async () => {
    const s = split({ primary: "after" });
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [-50]);
    pointer(document.body, "pointerup", at);
    expect(s.commits).toEqual([350]);
  });

  it("follows y for a horizontal handle and ignores x", async () => {
    const s = split({ orientation: "horizontal", start: 250, max: 500 });
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    pointer(s.handle, "pointerdown", at);
    pointer(document.body, "pointermove", { x: at.x + 90, y: at.y });
    await frame();
    expect(s.moves).toEqual([]);
    pointer(document.body, "pointermove", { x: at.x + 90, y: at.y + 30 });
    pointer(document.body, "pointerup", { x: at.x + 90, y: at.y + 30 });
    expect(s.commits).toEqual([280]);
  });

  it("shrinks a bottom primary pane as the handle moves down", async () => {
    const s = split({ orientation: "horizontal", primary: "after", start: 250 });
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [30], "y");
    pointer(document.body, "pointerup", at);
    expect(s.commits).toEqual([220]);
  });

  it.each<[string, PointerEventInit]>([
    ["another button", { button: 1, buttons: 4 }],
    ["a second finger", { isPrimary: false, pointerType: "touch" }],
  ])("drags nothing under %s", async (_, more) => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    pointer(s.handle, "pointerdown", at, more);
    expect(s.handle.hasAttribute("data-cp-pressed")).toBe(false);
    pointer(document.body, "pointermove", { x: at.x + 50, y: at.y }, more);
    await frame();
    pointer(document.body, "pointerup", { x: at.x + 50, y: at.y }, more);
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it("follows only the pointer that pressed", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    pointer(s.handle, "pointerdown", at);
    pointer(document.body, "pointermove", { x: at.x + 50, y: at.y }, { pointerId: ID + 1 });
    pointer(document.body, "pointerup", { x: at.x + 50, y: at.y }, { pointerId: ID + 1 });
    await frame();
    expect(s.moves).toEqual([]);
    pointer(document.body, "pointermove", { x: at.x + 20, y: at.y });
    pointer(document.body, "pointerup", { x: at.x + 20, y: at.y });
    expect(s.commits).toEqual([320]);
  });

  it("follows the drag on the window when the capture throws", async () => {
    const s = split();
    const capture = vi.spyOn(s.handle, "setPointerCapture").mockImplementation(() => {
      throw new DOMException("No active pointer", "NotFoundError");
    });
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [40]);
    pointer(document.body, "pointerup", at);
    expect(capture).toHaveBeenCalledWith(ID);
    expect(s.commits).toEqual([340]);
  });

  it("reverts a drag whose release never reached the window at the pointer's next press, before it reads the new start", async () => {
    const s = split();
    vi.spyOn(s.handle, "setPointerCapture").mockImplementation(() => {
      throw new DOMException("No active pointer", "NotFoundError");
    });
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [40]);
    expect(s.moves).toEqual([340]);
    pointer(s.handle, "pointerdown", at);
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    expect(s.moves).toEqual([340]);
    expect(s.reverts).toEqual([300]);
    pointer(document.body, "pointermove", { x: at.x + 20, y: at.y });
    await frame();
    pointer(document.body, "pointerup", { x: at.x + 20, y: at.y });
    expect(s.commits).toEqual([320]);
    tap(s.handle, "ArrowRight");
    expect(s.commits).toEqual([320, 336]);
  });

  it("reverts a drag whose pointer moves with no button down, with no move or commit", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [40]);
    pointer(document.body, "pointermove", { x: at.x + 20, y: at.y }, { buttons: 0 });
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    expect(s.reverts).toEqual([300]);
    await frame();
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([340]);
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
    tap(s.handle, "ArrowRight");
    expect(s.commits).toEqual([316]);
  });

  it("puts a cancelled drag back through onRevert, with no move or commit", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [60]);
    expect(s.handle.getAttribute("data-cp-dragging")).toBe("");
    pointer(document.body, "pointercancel", at);
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    expect(s.reverts).toEqual([300]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("30");
    pointer(document.body, "pointerup", at);
    await frame();
    expect(s.commits).toEqual([]);
    expect(s.moves).toEqual([360]);
    expect(s.reverts).toEqual([300]);
  });

  it("reverts a cancelled drag that has come back to its press size", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [40, 0]);
    expect(s.moves).toEqual([340, 300]);
    pointer(document.body, "pointercancel", at);
    expect(s.reverts).toEqual([300]);
    expect(s.moves).toEqual([340, 300]);
    expect(s.commits).toEqual([]);
  });

  it("commits a drag released at its press size, reverting nothing", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [40, 0]);
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([340, 300]);
    expect(s.commits).toEqual([300]);
    expect(s.reverts).toEqual([]);
  });

  it("calls nothing back for a press cancelled before any travel", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    pointer(s.handle, "pointerdown", at);
    pointer(document.body, "pointercancel", at);
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
    expect(s.reverts).toEqual([]);
  });

  it("ends a drag when it aborts, calling nothing back", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
    );
    const at = await hold(s, [-400]);
    expect(s.handle.getAttribute("data-cp-dragging")).toBe("");
    expect(s.handle.getAttribute("data-cp-collapsing")).toBe("primary");
    pointer(document.body, "pointermove", { x: at.x + 300, y: at.y });
    life.abort();
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    expect(s.handle.hasAttribute("data-cp-collapsing")).toBe(false);
    await frame();
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([0]);
    expect(s.commits).toEqual([]);
    expect(s.reverts).toEqual([]);
  });

  it("commits nothing when the host calls cancel() from the release's own move", async () => {
    const s = split();
    const ref: { current?: Splitter } = {};
    const base = s.options();
    ref.current = enhanceSplitter(s.handle, {
      ...base,
      onMove: (n) => {
        base.onMove(n);
        if (n === 340) {
          ref.current?.cancel();
        }
      },
    });
    const at = await hold(s, [20]);
    pointer(document.body, "pointermove", { x: at.x + 20, y: at.y });
    pointer(document.body, "pointerup", { x: at.x + 20, y: at.y });
    expect(s.moves).toEqual([320, 340]);
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
  });

  it("takes the release's own position, a move or a dip since the last frame included", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [20]);
    pointer(document.body, "pointerup", { x: at.x + 30, y: at.y });
    expect(s.moves).toEqual([320, 350]);
    expect(s.commits).toEqual([350]);
    const t = split();
    enhanceSplitter(t.handle, t.options());
    const from = centre(t.handle);
    pointer(t.handle, "pointerdown", from);
    pointer(document.body, "pointerup", { x: from.x + 40, y: from.y });
    expect(t.moves).toEqual([340]);
    expect(t.commits).toEqual([340]);
  });

  it("sends no move from a release that a dip since the last frame reverts", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse: () => true } }),
    );
    const at = await hold(s, [20]);
    pointer(document.body, "pointermove", { x: at.x - 300, y: at.y });
    pointer(document.body, "pointermove", { x: at.x + 10, y: at.y });
    pointer(document.body, "pointerup", { x: at.x + 10, y: at.y });
    expect(s.moves).toEqual([320]);
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
  });

  it("sends no move from a release past a grace whose close is refused", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse: () => false } }),
    );
    const at = await hold(s, [20]);
    pointer(document.body, "pointermove", { x: at.x - 300, y: at.y });
    pointer(document.body, "pointerup", { x: at.x - 300, y: at.y });
    expect(s.moves).toEqual([320]);
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
  });

  it("calls no onRevert for a drag cancelled before its first frame, over the host's own size", () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    pointer(s.handle, "pointerdown", at);
    pointer(document.body, "pointermove", { x: at.x + 40, y: at.y });
    s.size = 250;
    splitter.cancel();
    expect(s.moves).toEqual([]);
    expect(s.reverts).toEqual([]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("25");
  });

  it("sends a move and a commit for a drag a limit holds at its press size", async () => {
    const s = split({ start: 600 });
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [100]);
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([600]);
    expect(s.commits).toEqual([600]);
  });

  it("rewrites the percentages at each frame and the release when only span and the limits change", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [100]);
    expect(range(s)).toEqual([20, 40, 60]);
    s.span = 800;
    s.max = 500;
    pointer(document.body, "pointermove", at);
    await frame();
    expect(range(s)).toEqual([25, 50, 62.5]);
    s.span = 500;
    pointer(document.body, "pointerup", at);
    expect(range(s)).toEqual([40, 80, 100]);
    expect(s.moves).toEqual([400]);
    expect(s.commits).toEqual([400]);
  });

  it("installs no press when cancel() runs inside the size read at the press", async () => {
    const s = split();
    let inside = false;
    const ref: { current?: Splitter } = {};
    ref.current = enhanceSplitter(
      s.handle,
      s.options({
        size: () => {
          if (inside) {
            inside = false;
            ref.current?.cancel();
          }
          return s.size;
        },
      }),
    );
    inside = true;
    const at = await hold(s, [40]);
    expect(s.handle.hasAttribute("data-cp-pressed")).toBe(false);
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it("puts nothing back for a call that onCollapse replaced before refusing", async () => {
    const s = split();
    const second = vi.fn();
    enhanceSplitter(
      s.handle,
      s.options({
        collapse: {
          restore: "handle",
          grace: 50,
          onCollapse: () => {
            enhanceSplitter(s.handle, s.options({ onRevert: second }));
            return false;
          },
        },
      }),
    );
    const at = await hold(s, [-300]);
    pointer(document.body, "pointerup", at);
    expect(s.reverts).toEqual([]);
    expect(second).not.toHaveBeenCalled();
  });

  it("schedules no frame for a refresh a getter asks for during the release", async () => {
    const s = split();
    let releasing = false;
    const ref: { current?: Splitter } = {};
    ref.current = enhanceSplitter(
      s.handle,
      s.options({
        limits: () => {
          if (releasing) {
            releasing = false;
            ref.current?.refresh();
          }
          return { min: s.min, max: s.max };
        },
      }),
    );
    const at = await hold(s, [40]);
    releasing = true;
    const asks = vi.spyOn(window, "requestAnimationFrame");
    pointer(document.body, "pointerup", { x: at.x + 20, y: at.y });
    expect(asks).not.toHaveBeenCalled();
    asks.mockRestore();
    expect(s.moves).toEqual([340, 360]);
    expect(s.commits).toEqual([360]);
  });

  it("runs in the document and window its handle is in", async () => {
    const frameEl = document.createElement("iframe");
    frameEl.style.inlineSize = "900px";
    frameEl.style.blockSize = "700px";
    document.body.append(frameEl);
    const doc = frameEl.contentDocument as Document;
    const win = frameEl.contentWindow as Window & typeof globalThis;
    doc.documentElement.style.fontSize = "10px";
    const s = split({ doc });
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    pointer(s.handle, "pointerdown", at, {}, win);
    pointer(doc.body, "pointermove", { x: at.x + 40, y: at.y }, {}, win);
    await frame(win);
    expect(s.moves).toEqual([340]);
    pointer(doc.body, "pointerup", { x: at.x + 40, y: at.y }, {}, win);
    expect(s.commits).toEqual([340]);
    s.handle.dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    s.handle.dispatchEvent(new win.KeyboardEvent("keyup", { key: "ArrowRight", bubbles: true }));
    expect(s.commits).toEqual([340, 350]);
  });
});

describe("enhanceSplitter: collapse", () => {
  const collapsing = (s: Split): string | null => s.handle.getAttribute("data-cp-collapsing");

  it("lets the primary pane follow the pointer past the grace and closes it on release", async () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    const at = centre(s.handle);
    const to = (dx: number) => ({ x: at.x + dx, y: at.y });
    pointer(s.handle, "pointerdown", at);
    pointer(document.body, "pointermove", to(-120));
    await frame();
    expect(s.moves).toEqual([200]);
    expect(collapsing(s)).toBeNull();
    pointer(document.body, "pointermove", to(-260));
    await frame();
    expect(s.moves).toEqual([200, 40]);
    expect(collapsing(s)).toBe("primary");
    pointer(document.body, "pointermove", to(-400));
    await frame();
    expect(s.moves).toEqual([200, 40, 0]);
    pointer(document.body, "pointerup", to(-400));
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith("primary");
    expect(s.commits).toEqual([]);
    expect(collapsing(s)).toBeNull();
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
  });

  it("offers the secondary pane's close past the grace beyond the maximum", async () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    const at = await hold(s, [370]);
    expect(s.moves.at(-1)).toBe(670);
    expect(collapsing(s)).toBe("secondary");
    pointer(document.body, "pointerup", at);
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith("secondary");
  });

  it("reverts to the gesture's start size when the close is refused, committing nothing", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse: () => false } }),
    );
    const at = await hold(s, [-260]);
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([40]);
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("30");
    expect(collapsing(s)).toBeNull();
  });

  it("reverts to the start size for a drag that dipped past the grace and came back", async () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    const at = await hold(s, [-260, -40]);
    expect(collapsing(s)).toBeNull();
    pointer(document.body, "pointerup", at);
    expect(onCollapse).not.toHaveBeenCalled();
    expect(s.moves).toEqual([40, 260]);
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
  });

  it("commits the minimum for a drag held there inside the grace, after a dip", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse: () => true } }),
    );
    const at = await hold(s, [-260, -130]);
    pointer(document.body, "pointerup", at);
    expect(s.commits).toEqual([200]);
  });

  it("clamps past the minimum without a collapse option", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [-400]);
    expect(collapsing(s)).toBeNull();
    pointer(document.body, "pointerup", at);
    expect(s.commits).toEqual([200]);
  });

  it("closes the primary pane on Enter and restores the size from before on the next", () => {
    const s = split();
    const onCollapse = vi.fn((pane: "primary" | "secondary") => {
      expect(pane).toBe("primary");
      s.size = 0;
      return true;
    });
    const splitter = enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    tap(s.handle, "Enter");
    expect(onCollapse).toHaveBeenCalledOnce();
    splitter.refresh();
    expect(range(s)).toEqual([0, 0, 100]);
    tap(s.handle, "Enter");
    expect(onCollapse).toHaveBeenCalledOnce();
    expect(s.moves).toEqual([300]);
    expect(s.commits).toEqual([300]);
  });

  it("restores the size from before a drag closed the pane, on Enter", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({
        collapse: {
          restore: "handle",
          grace: 50,
          onCollapse: () => {
            s.size = 0;
            return true;
          },
        },
      }),
    );
    const at = await hold(s, [-260]);
    pointer(document.body, "pointerup", at);
    tap(s.handle, "Enter");
    expect(s.commits).toEqual([300]);
  });

  it("closes on Enter a pane the app opened again since Enter closed it", () => {
    const s = split();
    const onCollapse = vi.fn(() => {
      s.size = 0;
      return true;
    });
    const splitter = enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    tap(s.handle, "Enter");
    s.size = 300;
    splitter.refresh();
    tap(s.handle, "Enter");
    expect(onCollapse).toHaveBeenCalledTimes(2);
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it("opens on Enter a pane the app closed, at its minimum", () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    const splitter = enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    s.size = 0;
    splitter.refresh();
    tap(s.handle, "Enter");
    expect(onCollapse).not.toHaveBeenCalled();
    expect(s.moves).toEqual([200]);
    expect(s.commits).toEqual([200]);
  });

  it("closes again on Enter after a commit moved the size since the close", () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    tap(s.handle, "Enter");
    tap(s.handle, "End");
    tap(s.handle, "Enter");
    expect(onCollapse).toHaveBeenCalledTimes(2);
  });

  it("keeps the size when Enter's close is refused", () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse: () => false } }),
    );
    tap(s.handle, "Enter");
    tap(s.handle, "Enter");
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it("closes once for a held Enter, its auto-repeats doing nothing", () => {
    const s = split();
    const onCollapse = vi.fn(() => {
      s.size = 0;
      return true;
    });
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    key(s.handle, "keydown", "Enter");
    const repeats = [1, 2, 3].map(() => key(s.handle, "keydown", "Enter", { repeat: true }));
    key(s.handle, "keyup", "Enter");
    expect(onCollapse).toHaveBeenCalledOnce();
    expect(repeats.map((ev) => ev.defaultPrevented)).toEqual([true, true, true]);
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it("rewrites the aria values after Enter's close, as the drag close does", () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({
        collapse: {
          restore: "handle",
          grace: 50,
          onCollapse: () => {
            s.size = 0;
            return true;
          },
        },
      }),
    );
    tap(s.handle, "Enter");
    expect(range(s)).toEqual([0, 0, 100]);
  });

  it("restores on Enter a secondary pane a drag closed, closing no primary pane", async () => {
    const s = split();
    const onCollapse = vi.fn(() => {
      s.size = 800;
      return true;
    });
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    const at = await hold(s, [370]);
    pointer(document.body, "pointerup", at);
    s.moves.length = 0;
    tap(s.handle, "Enter");
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith("secondary");
    expect(s.moves).toEqual([300]);
    expect(s.commits).toEqual([300]);
  });

  it("opens on Enter a secondary pane the app closed, at the primary pane's maximum", () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    const splitter = enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 50, onCollapse } }),
    );
    s.size = 800;
    splitter.refresh();
    tap(s.handle, "Enter");
    expect(onCollapse).not.toHaveBeenCalled();
    expect(s.moves).toEqual([600]);
    expect(s.commits).toEqual([600]);
  });

  it("restores on Enter a primary pane closed to a minimum of 0, and offers Restore", () => {
    const s = split({ min: 0 });
    const onCollapse = vi.fn(() => {
      s.size = 0;
      return true;
    });
    enhanceSplitter(
      s.handle,
      s.options({ step: 16, collapse: { restore: "handle", grace: 20, onCollapse } }),
    );
    tap(s.handle, "Enter");
    click(s);
    expect(names()).toEqual(["Move divider left", "Move divider right", "Restore left pane"]);
    expect(button("Move divider left").getAttribute("aria-disabled")).toBe("true");
    tap(s.handle, "Enter");
    expect(onCollapse).toHaveBeenCalledOnce();
    expect(s.commits).toEqual([300]);
  });

  it("restores on Enter a secondary pane closed to a maximum of the whole span", async () => {
    const s = split({ max: 1000 });
    const onCollapse = vi.fn(() => {
      s.size = 1000;
      return true;
    });
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse } }),
    );
    const at = await hold(s, [750]);
    pointer(document.body, "pointerup", at);
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith("secondary");
    s.moves.length = 0;
    tap(s.handle, "Enter");
    expect(onCollapse).toHaveBeenCalledOnce();
    expect(s.moves).toEqual([300]);
    expect(s.commits).toEqual([300]);
  });

  it("keeps a pane closed at its limit through a drag the host refreshes in and cancels", async () => {
    const s = split({ min: 0 });
    const ref: { current?: Splitter } = {};
    const base = s.options();
    ref.current = enhanceSplitter(s.handle, {
      ...base,
      onMove: (n) => {
        base.onMove(n);
        ref.current?.refresh();
      },
      collapse: {
        restore: "handle",
        grace: 20,
        onCollapse: () => {
          s.size = 0;
          return true;
        },
      },
    });
    tap(s.handle, "Enter");
    await hold(s, [40]);
    expect(s.moves).toEqual([40]);
    ref.current.cancel();
    expect(s.reverts).toEqual([0]);
    tap(s.handle, "Enter");
    expect(s.commits).toEqual([300]);
  });

  it("leaves Enter to the page when the host restores a closed pane", async () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    enhanceSplitter(s.handle, s.options({ collapse: { restore: "host", grace: 50, onCollapse } }));
    const ev = key(s.handle, "keydown", "Enter");
    expect(ev.defaultPrevented).toBe(false);
    s.size = 0;
    expect(key(s.handle, "keydown", "Enter").defaultPrevented).toBe(false);
    expect(onCollapse).not.toHaveBeenCalled();
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
    const at = await hold(s, [-260]);
    pointer(document.body, "pointerup", at);
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith("primary");
  });

  it("does nothing on Enter without a collapse option", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const ev = key(s.handle, "keydown", "Enter");
    expect(ev.defaultPrevented).toBe(false);
    expect(s.moves).toEqual([]);
  });
});

describe("enhanceSplitter: keys", () => {
  it("moves a vertical handle by a root font size per arrow and commits on the key's release", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    s.handle.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(s.moves).toEqual([316]);
    expect(s.commits).toEqual([316]);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(s.moves).toEqual([316, 300, 284]);
    expect(s.commits).toEqual([316, 300, 284]);
  });

  it("commits a held arrow once, on its release", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    key(s.handle, "keydown", "ArrowRight");
    key(s.handle, "keydown", "ArrowRight", { repeat: true });
    key(s.handle, "keydown", "ArrowRight", { repeat: true });
    expect(s.moves).toEqual([316, 332, 348]);
    expect(s.commits).toEqual([]);
    key(s.handle, "keyup", "ArrowRight");
    expect(s.commits).toEqual([348]);
  });

  it("commits a pending arrow run when the handle loses focus", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    s.handle.focus();
    key(s.handle, "keydown", "ArrowLeft");
    s.handle.blur();
    expect(s.commits).toEqual([284]);
    s.handle.focus();
    s.handle.blur();
    expect(s.commits).toEqual([284]);
  });

  it("moves physically: Left grows a primary pane on the right", () => {
    const s = split({ primary: "after" });
    enhanceSplitter(s.handle, s.options());
    tap(s.handle, "ArrowLeft");
    tap(s.handle, "ArrowRight");
    tap(s.handle, "ArrowRight");
    expect(s.commits).toEqual([316, 300, 284]);
  });

  it("moves a horizontal handle with Up and Down only", () => {
    const s = split({ orientation: "horizontal", primary: "after" });
    enhanceSplitter(s.handle, s.options());
    const left = key(s.handle, "keydown", "ArrowLeft");
    key(s.handle, "keyup", "ArrowLeft");
    expect(left.defaultPrevented).toBe(false);
    tap(s.handle, "ArrowUp");
    tap(s.handle, "ArrowDown");
    tap(s.handle, "ArrowDown");
    expect(s.commits).toEqual([316, 300, 284]);
  });

  it("steps by the root font size read at each press, or the step it is given", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    document.documentElement.style.fontSize = "20px";
    tap(s.handle, "ArrowRight");
    expect(s.commits).toEqual([320]);
    const t = split();
    enhanceSplitter(t.handle, t.options({ step: 5 }));
    tap(t.handle, "ArrowRight");
    expect(t.commits).toEqual([305]);
  });

  it("stops at a limit and moves nothing there", () => {
    const s = split({ start: 590 });
    enhanceSplitter(s.handle, s.options());
    tap(s.handle, "ArrowRight");
    tap(s.handle, "ArrowRight");
    expect(s.moves).toEqual([600]);
    expect(s.commits).toEqual([600]);
  });

  it("gives Home the minimum and End the maximum, each a commit", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const home = key(s.handle, "keydown", "Home");
    expect(home.defaultPrevented).toBe(true);
    key(s.handle, "keyup", "Home");
    tap(s.handle, "End");
    tap(s.handle, "End");
    expect(s.moves).toEqual([200, 600]);
    expect(s.commits).toEqual([200, 600]);
  });

  it("folds a pending arrow run into Home's commit", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    key(s.handle, "keydown", "ArrowRight");
    tap(s.handle, "Home");
    key(s.handle, "keyup", "ArrowRight");
    expect(s.commits).toEqual([200]);
  });

  it("ends a held arrow at cancel(): its repeats and release do nothing, a fresh press works", () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    key(s.handle, "keydown", "ArrowRight");
    splitter.cancel();
    key(s.handle, "keydown", "ArrowRight", { repeat: true });
    key(s.handle, "keyup", "ArrowRight");
    expect(s.moves).toEqual([316]);
    expect(s.commits).toEqual([]);
    tap(s.handle, "ArrowRight");
    expect(s.commits).toEqual([332]);
  });

  it("drops a key press that cancel() ends from inside limits()", () => {
    const s = split();
    let inside = false;
    const ref: { current?: Splitter } = {};
    ref.current = enhanceSplitter(
      s.handle,
      s.options({
        limits: () => {
          if (inside) {
            inside = false;
            ref.current?.cancel();
          }
          return { min: s.min, max: s.max };
        },
      }),
    );
    inside = true;
    key(s.handle, "keydown", "ArrowRight");
    key(s.handle, "keyup", "ArrowRight");
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it.each(["Home", "End"])("commits no %s whose move the host answers with cancel()", (name) => {
    const s = split();
    const ref: { current?: Splitter } = {};
    const base = s.options();
    ref.current = enhanceSplitter(s.handle, {
      ...base,
      onMove: (n) => {
        base.onMove(n);
        ref.current?.cancel();
      },
    });
    tap(s.handle, name);
    expect(s.moves).toHaveLength(1);
    expect(s.commits).toEqual([]);
  });

  it("moves an arrow from a closed pane only the way that opens it, to the limit first", () => {
    const s = split({ start: 0 });
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
    );
    const left = key(s.handle, "keydown", "ArrowLeft");
    key(s.handle, "keyup", "ArrowLeft");
    expect(left.defaultPrevented).toBe(true);
    expect(s.moves).toEqual([]);
    tap(s.handle, "ArrowRight");
    tap(s.handle, "ArrowRight");
    expect(s.commits).toEqual([200, 216]);
  });

  it("leaves the keys alone during a drag", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = await hold(s, [40]);
    const ev = key(s.handle, "keydown", "End");
    expect(ev.defaultPrevented).toBe(false);
    pointer(document.body, "pointerup", at);
    expect(s.commits).toEqual([340]);
  });

  it("leaves a modified arrow to the page", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const ev = key(s.handle, "keydown", "ArrowRight", { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(false);
    expect(s.moves).toEqual([]);
  });
});

describe("enhanceSplitter: reset", () => {
  it("calls onReset on a double-click, commits nothing for its presses, and refreshes", async () => {
    const s = split();
    const onReset = vi.fn(() => {
      s.size = 250;
    });
    enhanceSplitter(s.handle, s.options({ onReset }));
    await userEvent.dblClick(s.handle);
    expect(onReset).toHaveBeenCalledOnce();
    expect(s.commits).toEqual([]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("25");
  });
});

describe("enhanceSplitter: cancel", () => {
  it("reverts a drag on cancel(), calling nothing else back, drops its markers and rewrites the aria values", async () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    const onReset = vi.fn();
    const splitter = enhanceSplitter(
      s.handle,
      s.options({ onReset, collapse: { restore: "handle", grace: 20, onCollapse } }),
    );
    const at = await hold(s, [-400]);
    expect(s.handle.getAttribute("data-cp-collapsing")).toBe("primary");
    expect(s.moves).toEqual([0]);
    splitter.cancel();
    for (const name of ["data-cp-pressed", "data-cp-dragging", "data-cp-collapsing"]) {
      expect(s.handle.hasAttribute(name)).toBe(false);
    }
    expect(s.reverts).toEqual([300]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("30");
    pointer(document.body, "pointermove", { x: at.x + 300, y: at.y });
    await frame();
    pointer(document.body, "pointerup", { x: at.x + 300, y: at.y });
    await frame();
    expect(s.moves).toEqual([0]);
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
    expect(onCollapse).not.toHaveBeenCalled();
    expect(onReset).not.toHaveBeenCalled();
  });

  it("ends a press on cancel() before any travel, its later moves and release ignored", async () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    pointer(s.handle, "pointerdown", at);
    expect(s.handle.getAttribute("data-cp-pressed")).toBe("");
    splitter.cancel();
    expect(s.handle.hasAttribute("data-cp-pressed")).toBe(false);
    pointer(document.body, "pointermove", { x: at.x + 40, y: at.y });
    await frame();
    pointer(document.body, "pointerup", { x: at.x + 40, y: at.y });
    expect(s.handle.hasAttribute("data-cp-dragging")).toBe(false);
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
    expect(s.reverts).toEqual([]);
  });

  it("stays live after cancel(): the next press drags and commits", async () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    await hold(s, [60]);
    splitter.cancel();
    const at = await hold(s, [40]);
    pointer(document.body, "pointerup", at);
    expect(s.moves).toEqual([360, 340]);
    expect(s.commits).toEqual([340]);
  });

  it("drops an arrow run on cancel(), so a blur after it commits nothing", () => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    s.handle.focus();
    key(s.handle, "keydown", "ArrowRight");
    expect(s.moves).toEqual([316]);
    s.size = 300;
    splitter.cancel();
    expect(s.handle.getAttribute("aria-valuenow")).toBe("30");
    key(s.handle, "keyup", "ArrowRight");
    s.handle.blur();
    expect(s.moves).toEqual([316]);
    expect(s.commits).toEqual([]);
  });

  it("keeps the size Enter restores across cancel()", () => {
    const s = split();
    const splitter = enhanceSplitter(
      s.handle,
      s.options({
        collapse: {
          restore: "handle",
          grace: 50,
          onCollapse: () => {
            s.size = 0;
            return true;
          },
        },
      }),
    );
    tap(s.handle, "Enter");
    splitter.cancel();
    tap(s.handle, "Enter");
    expect(s.commits).toEqual([300]);
  });

  it("does nothing on cancel() after its abort, or on an already-aborted signal", () => {
    const s = split();
    const before = s.handle.outerHTML;
    const splitter = enhanceSplitter(s.handle, s.options());
    life.abort();
    splitter.cancel();
    expect(s.handle.outerHTML).toBe(before);
    const dead = enhanceSplitter(s.handle, s.options({ signal: AbortSignal.abort() }));
    dead.cancel();
    expect(s.handle.outerHTML).toBe(before);
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });
});

/** The step panel in `doc`'s body, open or not. */
const panelIn = (doc: Document = document): HTMLElement | null =>
  doc.body.querySelector<HTMLElement>(':scope > [popover][role="group"]');

const isOpen = (doc: Document = document): boolean =>
  panelIn(doc)?.matches(":popover-open") === true;

/** The panel's buttons' names, in order. */
const names = (doc: Document = document): (string | null)[] =>
  [...(panelIn(doc)?.querySelectorAll("button") ?? [])].map((b) => b.getAttribute("aria-label"));

/** The panel's button named `name`. */
function button(name: string, doc: Document = document): HTMLButtonElement {
  const b = [...(panelIn(doc)?.querySelectorAll("button") ?? [])].find(
    (x) => x.getAttribute("aria-label") === name,
  );
  if (b === undefined) {
    throw new Error(`no button named ${name}`);
  }
  return b;
}

/** A synthetic click on the handle as an engine fires one: a press, its
 *  release where it was, and the click, the `detail`th in a row. */
function click(
  s: Split,
  at = centre(s.handle),
  detail = 1,
  win: Window & typeof globalThis = window,
): void {
  pointer(s.handle, "pointerdown", at, {}, win);
  pointer(s.handle.ownerDocument.body, "pointerup", at, {}, win);
  s.handle.dispatchEvent(
    new win.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      composed: true,
      detail,
      clientX: at.x,
      clientY: at.y,
    }),
  );
}

/** A real mouse's press and release at `at`, in the test frame's coordinates. */
async function press(at: { x: number; y: number }): Promise<void> {
  await server.commands.press(at, "down");
  await server.commands.press(at, "up");
}

/** How far `at` is from `el`'s box, 0 inside it. */
function gap(el: Element, at: { x: number; y: number }): number {
  const r = el.getBoundingClientRect();
  const dx = Math.max(r.left - at.x, 0, at.x - r.right);
  const dy = Math.max(r.top - at.y, 0, at.y - r.bottom);
  return Math.hypot(dx, dy);
}

describe("enhanceSplitter: step panel", () => {
  it("opens a step panel at a real click's release point, and none for a drag", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const at = centre(s.handle);
    await server.commands.press(at, "down");
    await server.commands.move({ x: at.x + 60, y: at.y });
    await server.commands.press({ x: at.x + 60, y: at.y }, "up");
    expect(isOpen()).toBe(false);
    s.size = 300;
    s.primary.style.flex = "0 0 300px";
    const here = centre(s.handle);
    await server.commands.press(here, "down");
    await server.commands.move({ x: here.x + 3, y: here.y });
    expect(isOpen()).toBe(false);
    await server.commands.press({ x: here.x + 3, y: here.y }, "up");
    const panel = panelIn();
    expect(isOpen()).toBe(true);
    expect(panel?.getAttribute("popover")).toBe("auto");
    expect(panel?.classList.contains("cp-splitter-panel")).toBe(true);
    expect(s.handle.contains(panel)).toBe(false);
    const point = { x: here.x + 3, y: here.y };
    expect(gap(panel as HTMLElement, point)).toBeLessThanOrEqual(16);
    expect(gap(panel as HTMLElement, point)).toBeGreaterThan(0);
  });

  it("names the panel by the accessible name of a handle in a shadow root", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    const s = split();
    root.append(s.box);
    const name = document.createElement("span");
    name.id = "pane-name";
    name.setAttribute("aria-label", "Files");
    name.textContent = "Not the name";
    root.append(name);
    s.handle.removeAttribute("aria-label");
    s.handle.setAttribute("aria-labelledby", "pane-name");
    enhanceSplitter(s.handle, s.options());
    click(s);
    expect(page.getByRole("group", { name: "Files", exact: true }).query()).toBe(panelIn());
  });

  it("names the panel like the handle, by its aria-label or its aria-labelledby", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    click(s);
    expect(panelIn()?.getAttribute("aria-label")).toBe("Resize the list");
    life.abort();
    life = new AbortController();
    s.handle.removeAttribute("aria-label");
    s.handle.setAttribute("aria-labelledby", "primary-pane");
    enhanceSplitter(s.handle, s.options());
    click(s);
    expect(panelIn()?.getAttribute("aria-labelledby")).toBe("primary-pane");
    expect(panelIn()?.hasAttribute("aria-label")).toBe(false);
  });

  it.each<[string, Parameters<typeof split>[0], (s: Split) => Partial<SplitterOptions>, string[]]>([
    ["a vertical handle", {}, () => ({}), ["Move divider left", "Move divider right"]],
    [
      "a horizontal handle",
      { orientation: "horizontal" },
      () => ({}),
      ["Move divider up", "Move divider down"],
    ],
    [
      "a vertical handle that closes panes and resets",
      {},
      () => ({
        onReset: vi.fn(),
        collapse: { restore: "handle", grace: 20, onCollapse: () => true },
      }),
      [
        "Move divider left",
        "Move divider right",
        "Close left pane",
        "Close right pane",
        "Reset divider",
      ],
    ],
    [
      "a horizontal handle whose primary pane is after it",
      { orientation: "horizontal", primary: "after" },
      () => ({ collapse: { restore: "host", grace: 20, onCollapse: () => true } }),
      ["Move divider up", "Move divider down", "Close top pane", "Close bottom pane"],
    ],
    [
      "a closed primary pane before the handle",
      { start: 0 },
      () => ({ collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
      ["Move divider left", "Move divider right", "Restore left pane"],
    ],
    [
      "a closed primary pane after the handle",
      { start: 0, primary: "after" },
      () => ({ collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
      ["Move divider left", "Move divider right", "Restore right pane"],
    ],
    [
      "a closed secondary pane",
      { start: 1000 },
      () => ({ collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
      ["Move divider left", "Move divider right", "Restore right pane"],
    ],
    [
      "a closed pane the host restores",
      { start: 0 },
      () => ({ collapse: { restore: "host", grace: 20, onCollapse: () => true } }),
      ["Move divider left", "Move divider right"],
    ],
  ])("holds the buttons the item names for %s", (_, at, more, want) => {
    const s = split(at);
    enhanceSplitter(s.handle, s.options(more(s)));
    click(s);
    expect(names()).toEqual(want);
    for (const b of panelIn()?.querySelectorAll("button") ?? []) {
      expect(b.type).toBe("button");
      expect(b.classList.contains("cp-button")).toBe(true);
      expect(b.getAttribute("data-cp-tip")).toBe(b.getAttribute("aria-label"));
    }
  });

  it("moves one step per press, committing each, and stays open", () => {
    const s = split();
    enhanceSplitter(s.handle, s.options({ step: 16 }));
    click(s);
    button("Move divider right").click();
    button("Move divider right").click();
    button("Move divider left").click();
    expect(s.moves).toEqual([316, 332, 316]);
    expect(s.commits).toEqual([316, 332, 316]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("31.6");
    expect(isOpen()).toBe(true);
  });

  it("moves the other way for a primary pane after the handle", () => {
    const s = split({ primary: "after" });
    enhanceSplitter(s.handle, s.options({ step: 16 }));
    click(s);
    button("Move divider right").click();
    expect(s.commits).toEqual([284]);
  });

  it("marks a step button at a limit aria-disabled, and it does nothing", () => {
    const s = split({ start: 590 });
    enhanceSplitter(s.handle, s.options({ step: 16 }));
    click(s);
    expect(button("Move divider right").getAttribute("aria-disabled")).not.toBe("true");
    button("Move divider right").click();
    expect(s.commits).toEqual([600]);
    expect(button("Move divider right").getAttribute("aria-disabled")).toBe("true");
    expect(button("Move divider left").getAttribute("aria-disabled")).not.toBe("true");
    button("Move divider right").click();
    expect(s.moves).toEqual([600]);
    expect(s.commits).toEqual([600]);
  });

  it.each<[string, Parameters<typeof split>[0], string, string, number]>([
    [
      "a closed primary pane before the handle",
      { start: 0 },
      "Move divider left",
      "Move divider right",
      200,
    ],
    [
      "a closed primary pane after it",
      { start: 0, primary: "after" },
      "Move divider right",
      "Move divider left",
      200,
    ],
    ["a closed secondary pane", { start: 1000 }, "Move divider right", "Move divider left", 600],
  ])(
    "from %s, disables the step away from it and opens it by the other",
    (_, at, away, toward, opened) => {
      const s = split(at);
      enhanceSplitter(
        s.handle,
        s.options({ step: 16, collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
      );
      click(s);
      expect(button(away).getAttribute("aria-disabled")).toBe("true");
      button(away).click();
      expect(s.moves).toEqual([]);
      expect(button(toward).getAttribute("aria-disabled")).not.toBe("true");
      button(toward).click();
      expect(s.commits).toEqual([opened]);
    },
  );

  it("keeps a focused Move button in the page as a step from a closed pane brings back the closes", async () => {
    const s = split({ start: 0 });
    enhanceSplitter(
      s.handle,
      s.options({ step: 16, collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
    );
    click(s);
    const right = button("Move divider right");
    right.focus();
    await userEvent.keyboard("{Enter}");
    expect(names()).toEqual([
      "Move divider left",
      "Move divider right",
      "Close left pane",
      "Close right pane",
    ]);
    expect(right.isConnected).toBe(true);
    expect(document.activeElement).toBe(right);
    await userEvent.keyboard("{Enter}");
    expect(s.commits).toEqual([200, 216]);
  });

  it("rewrites no panel button's marks to the values they hold on a refresh", async () => {
    const s = split({ start: 600 });
    const splitter = enhanceSplitter(s.handle, s.options({ step: 16 }));
    click(s);
    const same = await sameValueWrites(
      document.body,
      () => {
        splitter.refresh();
        splitter.refresh();
      },
      ["aria-disabled", "aria-label", "data-cp-tip"],
    );
    expect(same).toEqual([]);
    expect(button("Move divider right").getAttribute("aria-disabled")).toBe("true");
  });

  it("rewrites none of the panel's name on its next opening", async () => {
    const s = split();
    s.handle.setAttribute("aria-label", "Side");
    enhanceSplitter(s.handle, s.options());
    click(s);
    const writes = await attributeWrites(document.body, () => click(s), [
      "aria-label",
      "aria-labelledby",
    ]);
    expect(writes).toEqual([]);
    expect(panelIn(document)?.getAttribute("aria-label")).toBe("Side");
  });

  it.each<["before" | "after", string, "primary" | "secondary"]>([
    ["before", "Close left pane", "primary"],
    ["before", "Close right pane", "secondary"],
    ["after", "Close left pane", "secondary"],
    ["after", "Close right pane", "primary"],
  ])(
    "with the primary pane %s, %s calls onCollapse for the %s pane, closing the panel",
    (primary, name, pane) => {
      const s = split({ primary });
      const onCollapse = vi.fn(() => {
        s.size = pane === "primary" ? 0 : 1000;
        return true;
      });
      enhanceSplitter(
        s.handle,
        s.options({ collapse: { restore: "handle", grace: 20, onCollapse } }),
      );
      click(s);
      button(name).click();
      expect(onCollapse).toHaveBeenCalledExactlyOnceWith(pane);
      expect(isOpen()).toBe(false);
      expect(s.handle.getAttribute("aria-valuenow")).toBe(pane === "primary" ? "0" : "100");
    },
  );

  it("keeps the panel and the size when onCollapse refuses a close", () => {
    const s = split();
    const onCollapse = vi.fn(() => false);
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse } }),
    );
    click(s);
    button("Close left pane").focus();
    button("Close left pane").click();
    expect(onCollapse).toHaveBeenCalledExactlyOnceWith("primary");
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(button("Close left pane"));
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it("restores a closed pane as Enter does, staying open with its focus on a Move button", () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({
        collapse: {
          restore: "handle",
          grace: 20,
          onCollapse: () => {
            s.size = 0;
            return true;
          },
        },
      }),
    );
    click(s);
    button("Close left pane").click();
    click(s);
    expect(names()).toEqual(["Move divider left", "Move divider right", "Restore left pane"]);
    button("Restore left pane").focus();
    button("Restore left pane").click();
    expect(s.commits).toEqual([300]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("30");
    expect(isOpen()).toBe(true);
    expect(names()).toEqual([
      "Move divider left",
      "Move divider right",
      "Close left pane",
      "Close right pane",
    ]);
    expect(document.activeElement).toBe(button("Move divider left"));
  });

  it("resets as a double-click does, and closes the panel", () => {
    const s = split();
    const onReset = vi.fn(() => {
      s.size = 250;
    });
    enhanceSplitter(s.handle, s.options({ onReset }));
    click(s);
    button("Reset divider").click();
    expect(onReset).toHaveBeenCalledOnce();
    expect(s.handle.getAttribute("aria-valuenow")).toBe("25");
    expect(s.commits).toEqual([]);
    expect(isOpen()).toBe(false);
  });

  it.each([
    ["closed, by its Reset, with onReset", true],
    ["open at its second click without onReset", false],
  ])("leaves the panel %s after a real double-click", async (_, resets) => {
    const s = split();
    const onReset = vi.fn();
    enhanceSplitter(s.handle, s.options(resets ? { onReset } : {}));
    await userEvent.dblClick(s.handle);
    expect(isOpen()).toBe(!resets);
    expect(onReset).toHaveBeenCalledTimes(resets ? 1 : 0);
  });

  it("closes at a real press on the handle and opens again at the new point", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    const r = s.handle.getBoundingClientRect();
    const first = { x: r.left + r.width / 2, y: r.top + 100 };
    const second = { x: first.x, y: r.top + 400 };
    await press(first);
    expect(isOpen()).toBe(true);
    await server.commands.press(second, "down");
    expect(isOpen()).toBe(false);
    await server.commands.press(second, "up");
    expect(isOpen()).toBe(true);
    expect(gap(panelIn() as HTMLElement, second)).toBeLessThanOrEqual(16);
  });

  it("closes on Escape from inside it, giving focus to the handle", async () => {
    const s = split();
    enhanceSplitter(s.handle, s.options());
    click(s);
    button("Move divider right").focus();
    await userEvent.keyboard("{Escape}");
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(s.handle);
  });

  it("closes on a close by Enter, on cancel() and at abort, which removes it", () => {
    const s = split();
    const splitter = enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
    );
    s.handle.focus();
    click(s);
    tap(s.handle, "Enter");
    expect(isOpen()).toBe(false);
    click(s);
    expect(isOpen()).toBe(true);
    splitter.cancel();
    expect(isOpen()).toBe(false);
    click(s);
    expect(isOpen()).toBe(true);
    life.abort();
    expect(panelIn()).toBeNull();
  });

  it("opens for no key on the handle", () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse: () => false } }),
    );
    s.handle.focus();
    for (const name of ["ArrowRight", "ArrowLeft", "Home", "End", "Enter", " ", "Escape"]) {
      tap(s.handle, name);
    }
    expect(isOpen()).toBe(false);
  });

  it.each<[Parameters<typeof split>[0], string[]]>([
    [{}, ["Pousser vers left", "Pousser vers right", "Fermer left", "Fermer right", "Remettre"]],
    [
      { orientation: "horizontal" },
      ["Pousser vers top", "Pousser vers bottom", "Fermer top", "Fermer bottom", "Remettre"],
    ],
    [{ start: 0 }, ["Pousser vers left", "Pousser vers right", "Rouvrir left", "Remettre"]],
  ])("rewords every name with words (%o)", (at, want) => {
    const s = split(at);
    enhanceSplitter(
      s.handle,
      s.options({
        onReset: vi.fn(),
        collapse: { restore: "handle", grace: 20, onCollapse: () => true },
        words: {
          move: (toward) => `Pousser vers ${toward}`,
          close: (pane) => `Fermer ${pane}`,
          restore: (pane) => `Rouvrir ${pane}`,
          reset: "Remettre",
        },
      }),
    );
    click(s);
    expect(names()).toEqual(want);
    for (const b of panelIn()?.querySelectorAll("button") ?? []) {
      expect(b.getAttribute("data-cp-tip")).toBe(b.getAttribute("aria-label"));
    }
  });

  it("H1: moves no focus as it opens, or as a press outside, Escape outside, cancel() or abort closes it", async () => {
    const field = document.createElement("input");
    const pad = document.createElement("div");
    Object.assign(pad.style, { inlineSize: "100px", blockSize: "100px" });
    // A surface such as a terminal that keeps focus where it is under a press.
    pad.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
    document.body.append(field, pad);
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    field.focus();
    const at = centre(s.handle);
    await press(at);
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(field);
    await press(centre(pad));
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(field);
    await press(at);
    expect(isOpen()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(field);
    await press(at);
    expect(isOpen()).toBe(true);
    splitter.cancel();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(field);
    await press(at);
    expect(isOpen()).toBe(true);
    life.abort();
    expect(panelIn()).toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it("H1: gives focus inside it to the handle whatever closes it, before onCollapse for a close", async () => {
    const field = document.createElement("input");
    const pad = document.createElement("div");
    Object.assign(pad.style, { inlineSize: "100px", blockSize: "100px" });
    pad.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
    document.body.append(field, pad);
    const s = split();
    let during: Element | null = null;
    const splitter = enhanceSplitter(
      s.handle,
      s.options({
        collapse: {
          restore: "handle",
          grace: 20,
          onCollapse: () => {
            during = document.activeElement;
            return true;
          },
        },
      }),
    );
    const at = centre(s.handle);
    const inside = async (name: string): Promise<void> => {
      field.focus();
      await press(at);
      button(name).focus();
    };
    await inside("Move divider left");
    splitter.cancel();
    expect(document.activeElement).toBe(s.handle);
    await inside("Move divider left");
    await press(centre(pad));
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(s.handle);
    await inside("Close left pane");
    button("Close left pane").click();
    expect(during).toBe(s.handle);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(s.handle);
  });

  it("H2: puts the panel in the handle's own document and places and closes it by that document's window", async () => {
    const { doc, win, el } = inFrame();
    const s = split({ doc });
    s.box.style.blockSize = "200px";
    const field = doc.createElement("input");
    const pad = doc.createElement("div");
    Object.assign(pad.style, { inlineSize: "100px", blockSize: "30px" });
    pad.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
    doc.body.prepend(field, pad);
    doc.body.style.margin = "0";
    enhanceSplitter(s.handle, s.options({ onReset: vi.fn() }));
    field.focus();
    const outer = el.getBoundingClientRect();
    const outside = (p: { x: number; y: number }) => ({ x: outer.left + p.x, y: outer.top + p.y });
    const at = centre(s.handle);
    await press(outside(at));
    const panel = panelIn(doc);
    expect(panel?.parentNode).toBe(doc.body);
    expect(panelIn()).toBeNull();
    expect(isOpen(doc)).toBe(true);
    expect(doc.activeElement).toBe(field);
    // The frame's view is 320 px wide; the panel keeps 8 px inside it.
    const box = landed(panel as HTMLElement).getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(win.innerWidth - 8);
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.bottom).toBeLessThanOrEqual(win.innerHeight - 8);
    expect(box.top).toBeGreaterThanOrEqual(8);
    button("Move divider left", doc).focus();
    button("Move divider left", doc).dispatchEvent(
      new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(isOpen(doc)).toBe(false);
    expect(doc.activeElement).toBe(s.handle);
    field.focus();
    await press(outside(at));
    expect(isOpen(doc)).toBe(true);
    await press(outside(centre(pad)));
    expect(isOpen(doc)).toBe(false);
    expect(doc.activeElement).toBe(field);
    // Near the bottom of the frame's 240px view, the panel goes above the point.
    const low = {
      x: at.x,
      y: Math.min(s.handle.getBoundingClientRect().bottom, win.innerHeight) - 10,
    };
    await press(outside(low));
    const flipped = landed(panelIn(doc) as HTMLElement).getBoundingClientRect();
    expect(flipped.bottom).toBeLessThanOrEqual(Math.min(low.y, win.innerHeight - 8));
    expect(flipped.top).toBeGreaterThanOrEqual(8);
  });
});

describe("enhanceSplitter: host callbacks that end or change the action", () => {
  it("asks no close when the focus move to the handle cancels it", () => {
    const s = split();
    const onCollapse = vi.fn(() => true);
    const ref: { current?: Splitter } = {};
    ref.current = enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse } }),
    );
    s.handle.addEventListener(
      "focus",
      () => {
        ref.current?.cancel();
      },
      { once: true },
    );
    click(s);
    button("Close left pane").focus();
    button("Close left pane").click();
    expect(onCollapse).not.toHaveBeenCalled();
    expect(s.commits).toEqual([]);
  });

  it("resets nothing when the focus move as the panel closes cancels it", () => {
    const s = split();
    const onReset = vi.fn();
    const ref: { current?: Splitter } = {};
    ref.current = enhanceSplitter(s.handle, s.options({ onReset }));
    s.handle.addEventListener(
      "focus",
      () => {
        ref.current?.cancel();
      },
      { once: true },
    );
    click(s);
    button("Reset divider").focus();
    button("Reset divider").click();
    expect(onReset).not.toHaveBeenCalled();
  });

  it("keeps the values cancel() put back when span() at the release cancels", async () => {
    const s = split();
    let releasing = false;
    const ref: { current?: Splitter } = {};
    ref.current = enhanceSplitter(
      s.handle,
      s.options({
        span: () => {
          if (releasing) {
            releasing = false;
            ref.current?.cancel();
          }
          return s.span;
        },
      }),
    );
    const at = await hold(s, [40]);
    expect(range(s)).toEqual([20, 34, 60]);
    releasing = true;
    pointer(document.body, "pointerup", { x: at.x + 40, y: at.y });
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
    expect(range(s)).toEqual([20, 30, 60]);
  });

  it("releases to the limits a refresh asked for inside the release's own read", async () => {
    const s = split();
    let releasing = false;
    const ref: { current?: Splitter } = {};
    ref.current = enhanceSplitter(
      s.handle,
      s.options({
        limits: () => {
          const now = { min: s.min, max: s.max };
          if (releasing) {
            releasing = false;
            s.max = 450;
            ref.current?.refresh();
          }
          return now;
        },
      }),
    );
    const at = await hold(s, [40]);
    releasing = true;
    pointer(document.body, "pointerup", { x: at.x + 200, y: at.y });
    expect(s.commits).toEqual([450]);
    expect(range(s)).toEqual([20, 45, 45]);
  });

  it("starts no press when the old press's onRevert cancels at a re-press", async () => {
    const s = split();
    const ref: { current?: Splitter } = {};
    const base = s.options();
    ref.current = enhanceSplitter(s.handle, {
      ...base,
      onRevert: (n) => {
        base.onRevert(n);
        ref.current?.cancel();
      },
    });
    const at = await hold(s, [40]);
    pointer(s.handle, "pointerdown", at);
    expect(s.reverts).toEqual([300]);
    expect(s.handle.hasAttribute("data-cp-pressed")).toBe(false);
    pointer(document.body, "pointermove", { x: at.x + 40, y: at.y });
    await frame();
    pointer(document.body, "pointerup", { x: at.x + 40, y: at.y });
    expect(s.moves).toEqual([340]);
    expect(s.commits).toEqual([]);
  });

  it("writes the values from the size and span onRevert restored", async () => {
    const s = split();
    const base = s.options();
    enhanceSplitter(s.handle, {
      ...base,
      onRevert: (n) => {
        base.onRevert(n);
        s.span = 900;
      },
    });
    const at = await hold(s, [40]);
    pointer(document.body, "pointercancel", at);
    expect(s.reverts).toEqual([300]);
    expect(s.handle.getAttribute("aria-valuenow")).toBe("33.3");
  });

  it("reverts a drag whose frame showed a close that a resize brought under a still pointer", async () => {
    const s = split();
    const splitter = enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
    );
    const at = await hold(s, [-20]);
    s.min = 320;
    splitter.refresh();
    await frame();
    expect(s.handle.getAttribute("data-cp-collapsing")).toBe("primary");
    s.min = 200;
    pointer(document.body, "pointermove", { x: at.x + 60, y: at.y });
    await frame();
    pointer(document.body, "pointerup", { x: at.x + 60, y: at.y });
    expect(s.reverts).toEqual([300]);
    expect(s.commits).toEqual([]);
  });

  it("sends no step a blur inside span() ended, and commits none ahead of its move", () => {
    const s = split();
    const outside = document.createElement("button");
    document.body.append(outside);
    let stepping = false;
    enhanceSplitter(
      s.handle,
      s.options({
        span: () => {
          if (stepping) {
            stepping = false;
            outside.focus();
          }
          return s.span;
        },
      }),
    );
    s.handle.focus();
    stepping = true;
    key(s.handle, "keydown", "ArrowRight");
    expect(s.moves).toEqual([]);
    expect(s.commits).toEqual([]);
  });

  it("keeps a closed pane through a refused drag close of the other pane", async () => {
    const s = split({ min: 0 });
    const asked: string[] = [];
    enhanceSplitter(
      s.handle,
      s.options({
        collapse: {
          restore: "handle",
          grace: 20,
          onCollapse: (pane) => {
            asked.push(pane);
            if (pane === "primary") {
              s.size = 0;
            }
            return pane === "primary";
          },
        },
      }),
    );
    s.handle.focus();
    tap(s.handle, "Enter");
    expect(asked).toEqual(["primary"]);
    const at = await hold(s, [700]);
    pointer(document.body, "pointerup", at);
    expect(asked).toEqual(["primary", "secondary"]);
    expect(s.reverts).toEqual([0]);
    tap(s.handle, "Enter");
    expect(asked).toEqual(["primary", "secondary"]);
    expect(s.commits).toEqual([300]);
  });

  it("offers the closes in the open panel once an arrow commits the closed pane open", async () => {
    const s = split();
    enhanceSplitter(
      s.handle,
      s.options({ collapse: { restore: "handle", grace: 20, onCollapse: () => true } }),
    );
    const at = await hold(s, [-150]);
    pointer(document.body, "pointerup", at);
    click(s);
    expect(names()).toContain("Restore left pane");
    s.handle.focus();
    key(s.handle, "keydown", "ArrowRight");
    key(s.handle, "keyup", "ArrowRight");
    expect(s.commits).toEqual([200]);
    expect(names()).toEqual([
      "Move divider left",
      "Move divider right",
      "Close left pane",
      "Close right pane",
    ]);
  });

  it("names the panel with an image's alt in a shadow-root label", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    const s = split();
    root.append(s.box);
    const name = document.createElement("span");
    name.id = "pane-name";
    const img = document.createElement("img");
    img.alt = "Files";
    const hidden = document.createElement("span");
    hidden.setAttribute("aria-hidden", "true");
    hidden.textContent = "Not the name";
    name.append(img, hidden);
    const more = document.createElement("span");
    more.id = "pane-more";
    more.textContent = "list";
    root.append(name, more);
    s.handle.removeAttribute("aria-label");
    s.handle.setAttribute("aria-labelledby", "pane-name pane-more");
    enhanceSplitter(s.handle, s.options());
    click(s);
    expect(panelIn()?.getAttribute("aria-label")).toBe("Files list");
    expect(page.getByRole("group", { name: "Files list", exact: true }).query()).toBe(panelIn());
  });

  it("places the open panel again in view when Restore adds buttons", () => {
    const s = split({ start: 0 });
    Object.assign(s.box.style, {
      position: "fixed",
      top: "0",
      left: `${String(window.innerWidth - 24)}px`,
    });
    s.primary.style.flex = "0 0 0px";
    enhanceSplitter(
      s.handle,
      s.options({
        onReset: vi.fn(),
        collapse: { restore: "handle", grace: 20, onCollapse: () => true },
      }),
    );
    click(s);
    expect(names()).toContain("Restore left pane");
    button("Restore left pane").click();
    expect(isOpen()).toBe(true);
    expect(names()).toHaveLength(5);
    const box = landed(panelIn() as HTMLElement).getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(window.innerWidth - 8);
  });

  it.each<[string, (s: Split) => void]>([
    [
      "a minimum over the maximum",
      (s) => {
        s.min = 400;
        s.max = 100;
      },
    ],
    [
      "a size that is not a number",
      (s) => {
        s.size = Number.NaN;
      },
    ],
    [
      "an endless span",
      (s) => {
        s.span = Number.POSITIVE_INFINITY;
      },
    ],
  ])("writes no aria value for %s", (_, change) => {
    const s = split();
    const splitter = enhanceSplitter(s.handle, s.options());
    expect(range(s)).toEqual([20, 30, 60]);
    change(s);
    splitter.refresh();
    expect(range(s)).toEqual([20, 30, 60]);
  });
});

describe(".cp-splitter", () => {
  async function sheet(): Promise<void> {
    document.documentElement.classList.add("cp");
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.dataset["test"] = "";
    link.href = new URL("../../../css/system.css", import.meta.url).href;
    const loaded = new Promise((resolve, reject) => {
      link.addEventListener("load", resolve, { once: true });
      link.addEventListener("error", reject, { once: true });
    });
    document.head.append(link);
    await loaded;
  }

  it.each<["vertical" | "horizontal", string, "width" | "height"]>([
    ["vertical", "col-resize", "width"],
    ["horizontal", "row-resize", "height"],
  ])(
    "gives a %s handle its cursor, no touch panning and a hit area of 24px across",
    async (orientation, cursor, across) => {
      await sheet();
      const s = split({ orientation });
      s.handle.removeAttribute("style");
      s.handle.className = "cp-splitter";
      enhanceSplitter(s.handle, s.options());
      const style = getComputedStyle(s.handle);
      expect(style.cursor).toBe(cursor);
      expect(style.touchAction).toBe("none");
      expect(s.handle.getBoundingClientRect()[across]).toBeGreaterThanOrEqual(24);
    },
  );

  it("draws its line in the accent from a real press, before any travel", async () => {
    await sheet();
    const s = split();
    s.handle.removeAttribute("style");
    s.handle.className = "cp-splitter";
    enhanceSplitter(s.handle, s.options());
    const accent = document.createElement("div");
    accent.style.background = "var(--cp-accent)";
    document.body.append(accent);
    const line = (): string => getComputedStyle(s.handle, "::before").backgroundColor;
    const idle = line();
    expect(idle).not.toBe("rgba(0, 0, 0, 0)");
    expect(idle).not.toBe(getComputedStyle(accent).backgroundColor);
    const at = centre(s.handle);
    await server.commands.press(at, "down");
    expect(line()).toBe(getComputedStyle(accent).backgroundColor);
    await server.commands.press(at, "up");
    expect(line()).not.toBe(getComputedStyle(accent).backgroundColor);
  });

  it.each(["light", "dark"])(
    "draws its line at 3:1 or more on every surface at rest, under a hover and from a press, %s",
    async (theme) => {
      await sheet();
      document.documentElement.setAttribute("data-theme", theme);
      const s = split();
      s.handle.removeAttribute("style");
      s.handle.className = "cp-splitter";
      enhanceSplitter(s.handle, s.options());
      const line = (): string => getComputedStyle(s.handle, "::before").backgroundColor;
      const surfaces = ["page", "raised", "sunken"].map((n) => resolved(`var(--cp-surface-${n})`));
      const at = centre(s.handle);
      const states: string[] = [line()];
      await server.commands.move(at);
      states.push(line());
      await server.commands.press(at, "down");
      states.push(line());
      await server.commands.press(at, "up");
      expect(new Set(states).size).toBe(3);
      for (const colour of states) {
        for (const surface of surfaces) {
          expect(contrast(colour, surface)).toBeGreaterThanOrEqual(3);
        }
      }
    },
  );

  it("wraps the step panel's buttons inside a narrow view at a large text size", async () => {
    const { doc } = inFrame();
    await systemSheetIn(doc);
    doc.documentElement.style.fontSize = "200%";
    const s = split({ doc });
    s.box.style.inlineSize = "300px";
    s.handle.removeAttribute("style");
    s.handle.className = "cp-splitter";
    enhanceSplitter(
      s.handle,
      s.options({
        onReset: vi.fn(),
        collapse: { restore: "handle", grace: 20, onCollapse: () => true },
      }),
    );
    click(s, centre(s.handle), 1, doc.defaultView as Window & typeof globalThis);
    const panel = landed(panelIn(doc) as HTMLElement);
    const box = panel.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.right).toBeLessThanOrEqual(320 - 8);
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
    const boxes = [...panel.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
    for (const b of boxes) {
      expect(b.width).toBeGreaterThanOrEqual(24);
      expect(b.height).toBeGreaterThanOrEqual(24);
      expect(b.right).toBeLessThanOrEqual(box.right);
    }
  });

  it("lays the step panel's buttons in one row, each at least the hit minimum", async () => {
    await sheet();
    const s = split();
    s.handle.removeAttribute("style");
    s.handle.className = "cp-splitter";
    enhanceSplitter(
      s.handle,
      s.options({
        onReset: vi.fn(),
        collapse: { restore: "handle", grace: 20, onCollapse: () => true },
      }),
    );
    click(s);
    const panel = panelIn() as HTMLElement;
    expect(panel.classList.contains("cp-popover")).toBe(true);
    const boxes = [...landed(panel).querySelectorAll("button")].map((b) =>
      b.getBoundingClientRect(),
    );
    expect(boxes).toHaveLength(5);
    for (const [i, b] of boxes.entries()) {
      expect(b.top).toBe(boxes[0]?.top);
      expect(b.width).toBeGreaterThanOrEqual(24);
      expect(b.height).toBeGreaterThanOrEqual(24);
      if (i > 0) {
        expect(b.left).toBeGreaterThanOrEqual(boxes[i - 1]?.right ?? Infinity);
      }
    }
  });
});
