import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { output } from "./output.js";

useSystemSheet({ still: true });

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  host.className = "cp";
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
});

const lines = (from: number, to: number): string[] =>
  Array.from({ length: to - from }, (_, i) => `line ${String(from + i)}`);
const make = () => output(host, { name: "Output of the update", signal: life.signal });
const box = (): HTMLElement => host.querySelector("pre") as HTMLElement;
const fromEnd = (): number => box().scrollHeight - box().scrollTop - box().clientHeight;
const button = (): HTMLButtonElement | null => host.querySelector("button");
const frame = (): Promise<unknown> =>
  new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(done));
  });
/** Scrolls as a person does, and waits until the page has heard of it. */
const scroll = async (top: number): Promise<void> => {
  box().scrollTop = top;
  await frame();
};
const topLine = (): string => {
  const height = Number.parseFloat(getComputedStyle(box()).lineHeight);
  const inset = Number.parseFloat(getComputedStyle(box()).paddingTop);
  return (
    box().textContent.split("\n")[Math.round((box().scrollTop - inset) / height)] ?? ""
  ).trim();
};

describe("the output of a job", () => {
  it("shows its lines and follows the end", () => {
    const out = make();
    out.show(lines(0, 3));
    expect(box().textContent).toBe("line 0\nline 1\nline 2");
    out.show(lines(0, 100));
    expect(fromEnd()).toBeLessThan(2);
    out.show(lines(0, 140));
    expect(box().textContent.split("\n")).toEqual(lines(0, 140));
    expect(fromEnd()).toBeLessThan(2);
    expect(button()).toBeNull();
  });

  it("stays where somebody reads, while lines come at the end and go at the start", async () => {
    const out = make();
    out.show(lines(0, 200));
    await frame();
    await scroll(1000);
    const read = topLine();
    out.show(lines(0, 260));
    expect(topLine()).toBe(read);
    out.show(lines(30, 280));
    expect(box().textContent.split("\n")).toEqual(lines(30, 280));
    expect(topLine()).toBe(read);
    expect(fromEnd()).toBeGreaterThan(100);
  });

  it("goes back to the end by a button, and follows it again", async () => {
    const out = make();
    out.show(lines(0, 200));
    await frame();
    await scroll(100);
    expect(button()?.textContent).toBe("To the end");
    button()?.click();
    await frame();
    expect(fromEnd()).toBeLessThan(2);
    expect(button()).toBeNull();
    expect(document.activeElement).toBe(box());
    out.show(lines(0, 220));
    expect(fromEnd()).toBeLessThan(2);
  });

  it("has the button as soon as the last line is out of view", async () => {
    const out = make();
    out.show(lines(0, 200));
    await frame();
    await scroll(box().scrollTop - 30);
    expect(button()).not.toBeNull();
  });

  it("stays where somebody reads near the end, while the start goes", async () => {
    const out = make();
    out.show(lines(0, 200));
    await frame();
    await scroll(box().scrollTop - 100);
    const read = topLine();
    out.show(lines(100, 210));
    expect(topLine()).toBe(read);
  });

  it("shows an empty line at the end, too", () => {
    const out = make();
    out.show(["a"]);
    out.show(["a", ""]);
    out.show(["a", "", "b"]);
    expect(box().textContent).toBe("a\n\nb");
  });

  it("stands at its end when it is shown after it was hidden", async () => {
    const out = make();
    host.hidden = true;
    out.show(lines(0, 200));
    await frame();
    host.hidden = false;
    await vi.waitFor(() => {
      expect(fromEnd()).toBeLessThan(2);
    });
    expect(button()).toBeNull();
  });

  it("takes a list that the app goes on writing into", () => {
    const out = make();
    const all = lines(0, 3);
    out.show(all);
    all.push("line 3");
    out.show(all);
    expect(box().textContent.split("\n")).toEqual(lines(0, 4));
  });

  it("begins anew with another text, at its end", async () => {
    const out = make();
    out.show(lines(0, 200));
    await frame();
    await scroll(100);
    out.show(lines(500, 700));
    expect(box().textContent.split("\n")).toEqual(lines(500, 700));
    expect(fromEnd()).toBeLessThan(2);
    expect(button()).toBeNull();
    out.show([]);
    expect(box().textContent).toBe("");
    out.show(["one"]);
    expect(box().textContent).toBe("one");
  });

  it("keeps what somebody has marked in it", () => {
    const out = make();
    out.show(lines(0, 5));
    getSelection()?.setBaseAndExtent(box().firstChild as Node, 7, box().firstChild as Node, 13);
    out.show(lines(0, 9));
    expect(getSelection()?.toString()).toBe("line 1");
    out.show(lines(1, 9));
    expect(getSelection()?.toString()).toBe("line 1");
    getSelection()?.removeAllRanges();
  });

  it("is a named place for the keyboard once it scrolls", async () => {
    const out = make();
    out.show(lines(0, 100));
    await vi.waitFor(() => {
      expect(box().tabIndex).toBe(0);
    });
    expect(box().getAttribute("role")).toBe("region");
    expect(box().getAttribute("aria-label")).toBe("Output of the update");
  });

  it("is replaced by a second one, and ends with its signal", () => {
    const first = make();
    const second = output(host, { name: "Another", end: "Down", signal: life.signal });
    first.show(["first"]);
    second.show(["second"]);
    expect(host.textContent).toBe("second");
    life.abort();
    second.show(["third"]);
    expect(host.textContent).toBe("second");
    expect(host.querySelectorAll("pre")).toHaveLength(1);
  });
});
