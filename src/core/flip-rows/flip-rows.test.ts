import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { frame } from "../test-helpers/frame.js";
import { endGlides, flipRows, leave } from "./flip-rows.js";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function row(name: string, tag = "li", doc: Document = document): HTMLElement {
  const el = doc.createElement(tag);
  el.dataset["name"] = name;
  el.style.display = "block";
  el.style.blockSize = "40px";
  el.style.margin = "0";
  el.textContent = name;
  return el;
}

function list(names = ["a", "b", "c"], doc: Document = document): HTMLUListElement {
  const ul = doc.createElement("ul");
  ul.style.margin = "0";
  ul.style.padding = "0";
  ul.append(...names.map((n) => row(n, "li", doc)));
  doc.body.append(ul);
  return ul;
}

const plainList = list;

const at = (ul: Element, name: string): HTMLElement =>
  ul.querySelector(`[data-name="${name}"]`) as HTMLElement;

/** The script glides on `el`: flipRows' own, never a CSS animation. */
const glidesOf = (el: Element): Animation[] =>
  el.getAnimations().filter((a) => !(a instanceof CSSAnimation || a instanceof CSSTransition));

const offset = (a: Animation): string | undefined => {
  const frames = (a.effect as KeyframeEffect).getKeyframes();
  return frames[0]?.["translate"] as string | undefined;
};

describe("flipRows", () => {
  it("glides the rows that stayed from their old place, on translate alone", () => {
    const ul = list();
    flipRows(ul, () => ul.prepend(row("new")));
    const [glide] = glidesOf(at(ul, "a"));
    expect(glide).toBeDefined();
    expect(offset(glide as Animation)).toBe("0px -40px");
    const frames = (glide?.effect as KeyframeEffect).getKeyframes();
    expect(frames.some((f) => "opacity" in f)).toBe(false);
    expect((glide?.effect as KeyframeEffect).composite).toBe("add");
    expect(glidesOf(at(ul, "new"))).toEqual([]);
  });

  it("glides a focused row that moved", () => {
    const ul = list();
    const b = at(ul, "b");
    b.tabIndex = -1;
    b.focus();
    // Its neighbour moves across it, as a keyboard Move does, so it keeps focus.
    flipRows(ul, () => ul.append(at(ul, "a")));
    expect(glidesOf(b).map(offset)).toEqual(["0px 40px"]);
    expect(document.activeElement).toBe(b);
  });

  it("returns what apply returns", () => {
    const ul = list();
    expect(flipRows(ul, () => 7)).toBe(7);
  });

  it("leaves a row whose place did not change", () => {
    const ul = list();
    flipRows(ul, () => ul.append(row("d")));
    expect(["a", "b", "c"].flatMap((n) => glidesOf(at(ul, n)))).toEqual([]);
  });

  it("lands at once under reduced motion", () => {
    vi.stubGlobal(
      "matchMedia",
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    const ul = list();
    flipRows(ul, () => ul.prepend(row("new")));
    expect(glidesOf(at(ul, "a"))).toEqual([]);
  });

  it("lands at once while the list is busy", () => {
    const ul = list();
    ul.setAttribute("aria-busy", "true");
    flipRows(ul, () => ul.prepend(row("new")));
    expect(glidesOf(at(ul, "a"))).toEqual([]);
  });

  it("lands at once in a grid layout", () => {
    const ul = list();
    ul.dataset["layout"] = "grid";
    flipRows(ul, () => ul.prepend(row("new")));
    expect(glidesOf(at(ul, "a"))).toEqual([]);
  });

  it("never measures a row out of view", () => {
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    box.style.blockSize = "100px";
    document.body.append(box);
    const ul = list(["a", "b", "c", "d", "e", "f"]);
    box.append(ul);
    flipRows(ul, () => ul.prepend(row("new")));
    expect(glidesOf(at(ul, "a"))).toHaveLength(1);
    expect(glidesOf(at(ul, "f"))).toEqual([]);
  });

  it("skips a leaving row and a lifted one", () => {
    const ul = list();
    at(ul, "b").setAttribute("data-cp-leaving", "");
    at(ul, "c").setAttribute("data-cp-lifted", "");
    flipRows(ul, () => ul.prepend(row("new")));
    expect(glidesOf(at(ul, "a"))).toHaveLength(1);
    expect(glidesOf(at(ul, "b"))).toEqual([]);
    expect(glidesOf(at(ul, "c"))).toEqual([]);
  });

  it("glides once when a caller nests a call on the same rows", () => {
    const ul = list();
    flipRows(ul, () => flipRows(ul, () => ul.prepend(row("new"))));
    expect(glidesOf(at(ul, "a")).map(offset)).toEqual(["0px -40px"]);
  });

  it("glides a table body's rows", () => {
    const table = document.createElement("table");
    const body = table.createTBody();
    for (const n of ["a", "b"]) {
      const tr = body.insertRow();
      tr.dataset["name"] = n;
      tr.insertCell().textContent = n;
    }
    document.body.append(table);
    const b = at(body, "b");
    const was = b.getBoundingClientRect().top;
    flipRows(body, () => body.prepend(b));
    const [glide] = glidesOf(b);
    expect(glide).toBeDefined();
    glide?.pause();
    expect(b.getBoundingClientRect().top).toBeCloseTo(was, 0);
  });

  it("starts a second call's glide from where the row is drawn", () => {
    const ul = list();
    const c = at(ul, "c");
    flipRows(ul, () => ul.prepend(row("x")));
    const [firstGlide] = glidesOf(c);
    if (firstGlide !== undefined) {
      firstGlide.pause();
      firstGlide.currentTime = 60;
    }
    const drawn = c.getBoundingClientRect().top;
    flipRows(ul, () => ul.prepend(row("y")));
    expect(firstGlide?.playState).toBe("idle");
    const [glide] = glidesOf(c);
    glide?.pause();
    expect(c.getBoundingClientRect().top).toBeCloseTo(drawn, 0);
  });

  it("starts from the row's place once its glide has ended", async () => {
    const ul = list();
    const c = at(ul, "c");
    flipRows(ul, () => ul.prepend(row("x")));
    const [firstGlide] = glidesOf(c);
    firstGlide?.finish();
    await firstGlide?.finished;
    flipRows(ul, () => ul.prepend(row("y")));
    expect(glidesOf(c).map(offset)).toEqual(["0px -40px"]);
  });

  it("ends every glide at its end state for a caller about to measure", () => {
    const ul = list();
    const c = at(ul, "c");
    flipRows(ul, () => ul.prepend(row("x")));
    endGlides(ul);
    expect(glidesOf(c)).toEqual([]);
    expect(c.getBoundingClientRect().top).toBe(ul.getBoundingClientRect().top + 120);
  });
});

describe("arrivals and leaves, drawn by the stylesheet", () => {
  let sheet: HTMLLinkElement;
  beforeEach(async () => {
    document.documentElement.classList.add("cp");
    sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../../../css/system.css", import.meta.url).href;
    const loaded = new Promise((resolve, reject) => {
      sheet.addEventListener("load", resolve, { once: true });
      sheet.addEventListener("error", reject, { once: true });
    });
    document.head.append(sheet);
    await loaded;
  });
  afterEach(() => {
    sheet.remove();
    document.documentElement.classList.remove("cp");
  });

  // A list as an app writes it, so the stylesheet's row rules apply, laid
  // out as the plain lists above.
  const list = (names?: string[]): HTMLUListElement => {
    const ul = plainList(names);
    ul.className = "cp-list";
    ul.style.display = "block";
    ul.style.border = "0";
    return ul;
  };

  const fadeOf = (el: Element, name: string): CSSAnimation | undefined =>
    el
      .getAnimations()
      .find((a): a is CSSAnimation => a instanceof CSSAnimation && a.animationName === name);
  const settled = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  it("marks an arrival data-cp-added until its animationend", async () => {
    const ul = list();
    const x = row("x");
    flipRows(ul, () => ul.prepend(x));
    expect(x.hasAttribute("data-cp-added")).toBe(true);
    const fade = fadeOf(x, "cp-row-in");
    expect(fade).toBeDefined();
    await fade?.finished;
    await settled();
    expect(x.hasAttribute("data-cp-added")).toBe(false);
  });

  it("marks an arrival under reduced motion, where nothing glides", () => {
    vi.stubGlobal(
      "matchMedia",
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    const ul = list();
    const x = row("x");
    flipRows(ul, () => ul.prepend(x));
    expect(x.hasAttribute("data-cp-added")).toBe(true);
    expect(glidesOf(at(ul, "a"))).toEqual([]);
  });

  it("marks no arrival while the list is busy", () => {
    const ul = list();
    ul.setAttribute("aria-busy", "true");
    const x = row("x");
    flipRows(ul, () => ul.prepend(x));
    expect(x.hasAttribute("data-cp-added")).toBe(false);
  });

  it("removes a leaver with no animation in the same task, the next row closed up", async () => {
    const ul = list();
    const a = at(ul, "a");
    a.style.animation = "none";
    const top = a.offsetTop;
    leave(a);
    expect(a.hasAttribute("data-cp-leaving")).toBe(true);
    expect(a.inert).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(a.isConnected).toBe(false);
    expect(at(ul, "b").offsetTop).toBe(top);
  });

  it("removes a leaver in a hidden panel in the same task", async () => {
    const ul = list();
    ul.hidden = true;
    const a = at(ul, "a");
    leave(a);
    await Promise.resolve();
    await Promise.resolve();
    expect(a.isConnected).toBe(false);
  });

  it("fades a leaver out, removes it when cp-row-out ends, and glides the next up", async () => {
    const ul = list();
    const a = at(ul, "a");
    const b = at(ul, "b");
    leave(a);
    const fade = fadeOf(a, "cp-row-out");
    expect(fade).toBeDefined();
    expect(a.isConnected).toBe(true);
    await fade?.finished;
    await settled();
    expect(a.isConnected).toBe(false);
    const [glide] = glidesOf(b);
    expect(glide).toBeDefined();
    expect(offset(glide as Animation)).toBe("0px 40px");
  });

  it("plays cp-row-out under reduced motion and closes up with no glide", async () => {
    vi.stubGlobal(
      "matchMedia",
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    const ul = list();
    const a = at(ul, "a");
    leave(a);
    const fade = fadeOf(a, "cp-row-out");
    expect(fade).toBeDefined();
    await fade?.finished;
    await settled();
    expect(a.isConnected).toBe(false);
    expect(glidesOf(at(ul, "b"))).toEqual([]);
    expect(at(ul, "b").getBoundingClientRect().top).toBe(ul.getBoundingClientRect().top);
  });

  it("waits on the row's own fade, never a busy state's endless spin inside it", async () => {
    const ul = list();
    const a = at(ul, "a");
    const state = document.createElement("span");
    state.style.display = "inline-block";
    state.style.animation = "cp-spin 0.8s linear infinite";
    a.append(state);
    leave(a);
    await fadeOf(a, "cp-row-out")?.finished;
    await settled();
    expect(a.isConnected).toBe(false);

    const table = document.createElement("table");
    const body = table.createTBody();
    for (const n of ["r", "s"]) {
      const tr = body.insertRow();
      tr.dataset["name"] = n;
      tr.insertCell().textContent = n;
    }
    document.body.append(table);
    const r = at(body, "r");
    (r as HTMLTableRowElement).cells[0]?.append(state);
    leave(r);
    await fadeOf(r, "cp-row-out")?.finished;
    await settled();
    expect(r.isConnected).toBe(false);
  });

  it("raises nothing when the list is emptied during the fade", async () => {
    const errors: unknown[] = [];
    const onError = (e: PromiseRejectionEvent): void => {
      errors.push(e.reason);
    };
    addEventListener("unhandledrejection", onError);
    const ul = list();
    const a = at(ul, "a");
    leave(a);
    ul.replaceChildren();
    // A fade cut off by its row's removal never settles in Firefox and
    // WebKit, so the test waits past its length.
    await new Promise((resolve) => setTimeout(resolve, 200));
    removeEventListener("unhandledrejection", onError);
    expect(errors).toEqual([]);
  });

  it("closes up from where a row is drawn while an earlier glide still runs", async () => {
    const ul = list(["a", "b", "c", "d"]);
    const c = at(ul, "c");
    const d = at(ul, "d");
    flipRows(ul, () => ul.prepend(row("x")));
    // Held mid-glide, so the drawn place is the same from read to read.
    const [moving] = glidesOf(d);
    moving?.pause();
    if (moving !== undefined) {
      moving.currentTime = 100;
    }
    leave(c);
    const before = d.getBoundingClientRect().top;
    await fadeOf(c, "cp-row-out")?.finished;
    // Read in the task that removes the leaver, before a frame moves on.
    for (let i = 0; i < 10 && c.isConnected; i += 1) {
      await Promise.resolve();
    }
    expect(c.isConnected).toBe(false);
    expect(Math.abs(d.getBoundingClientRect().top - before)).toBeLessThan(1);
    expect(moving?.playState).toBe("idle");
  });

  it("glides an entering row pushed down, which loses data-cp-added on its own animationend", async () => {
    const ul = list();
    const x = row("x");
    flipRows(ul, () => ul.prepend(x));
    flipRows(ul, () => ul.prepend(row("y")));
    expect(glidesOf(x)).toHaveLength(1);
    expect(x.hasAttribute("data-cp-added")).toBe(true);
    await fadeOf(x, "cp-row-in")?.finished;
    await settled();
    expect(x.hasAttribute("data-cp-added")).toBe(false);
  });

  it("fades out a row omitted while it enters", async () => {
    const ul = list();
    const x = row("x");
    flipRows(ul, () => ul.prepend(x));
    leave(x);
    expect(x.hasAttribute("data-cp-added")).toBe(false);
    expect(x.hasAttribute("data-cp-leaving")).toBe(true);
    expect(fadeOf(x, "cp-row-in")).toBeUndefined();
    await fadeOf(x, "cp-row-out")?.finished;
    await settled();
    expect(x.isConnected).toBe(false);
  });

  it("lets a leaver's glide run out, untouched by a later call", async () => {
    const errors: unknown[] = [];
    const onError = (e: PromiseRejectionEvent): void => {
      errors.push(e.reason);
    };
    addEventListener("unhandledrejection", onError);
    const ul = list();
    const c = at(ul, "c");
    flipRows(ul, () => ul.prepend(row("x")));
    const [glide] = glidesOf(c);
    leave(c);
    flipRows(ul, () => ul.prepend(row("y")));
    expect(glidesOf(c)).toEqual([glide]);
    expect(c.hasAttribute("data-cp-leaving")).toBe(true);
    await glide?.finished;
    expect(glide?.playState).toBe("finished");
    await fadeOf(c, "cp-row-out")?.finished;
    await settled();
    expect(c.isConnected).toBe(false);
    removeEventListener("unhandledrejection", onError);
    expect(errors).toEqual([]);
  });

  it("fades a leaver that glides, the glide carrying no opacity", async () => {
    const ul = list();
    const c = at(ul, "c");
    flipRows(ul, () => ul.prepend(row("x")));
    const [glide] = glidesOf(c);
    glide?.pause();
    if (glide !== undefined) {
      glide.currentTime = 20;
    }
    leave(c);
    const fade = fadeOf(c, "cp-row-out");
    fade?.pause();
    if (fade !== undefined) {
      fade.currentTime = 60;
    }
    expect(Number(getComputedStyle(c).opacity)).toBeLessThan(1);
    expect(glidesOf(c)).toEqual([glide]);
  });

  it("fades in an arrival that a second call glides, its settle kept", () => {
    const ul = list();
    const x = row("x");
    flipRows(ul, () => ul.prepend(x));
    const fade = fadeOf(x, "cp-row-in");
    fade?.pause();
    if (fade !== undefined) {
      fade.currentTime = 30;
    }
    const drawn = x.getBoundingClientRect().top;
    flipRows(ul, () => ul.prepend(row("y")));
    const [glide] = glidesOf(x);
    glide?.pause();
    expect(Number(getComputedStyle(x).opacity)).toBeLessThan(1);
    expect(Math.abs(x.getBoundingClientRect().top - drawn)).toBeLessThan(0.5);
  });

  it("removes a leaver whose panel is hidden mid-fade", async () => {
    const box = document.createElement("div");
    document.body.append(box);
    const ul = list();
    box.append(ul);
    const a = at(ul, "a");
    leave(a);
    box.hidden = true;
    await fadeOf(a, "cp-row-out")?.finished.catch(() => undefined);
    await settled();
    expect(a.isConnected).toBe(false);
  });
});

describe("flipRows in a second document", () => {
  it("lands at once in a grid layout, and makes a leaver inert", () => {
    const { doc } = frame();
    const ul = list(["a", "b", "c"], doc);
    ul.dataset["layout"] = "grid";
    flipRows(ul, () => ul.prepend(row("new", "li", doc)));
    expect(glidesOf(at(ul, "a"))).toEqual([]);
    const b = at(ul, "b");
    leave(b);
    expect(b.inert).toBe(true);
  });
});
