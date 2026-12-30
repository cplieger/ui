// The page before its app is there: the shell as the build writes it, in a frame, with
// scripts and stylesheets that come, come late or never come.
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { shellOf } from "../vite/shell.ts";
import { watchStart } from "./first.ts";

const blobs: string[] = [];
const fileOf = (body: string, type = "text/javascript"): string => {
  const url = URL.createObjectURL(new Blob([body], { type }));
  blobs.push(url);
  return url;
};
const COMES = `document.getElementById("app").append(document.createElement("main"));`;
const after = (ms: number, code: string): string => `setTimeout(() => { ${code} }, ${String(ms)});`;
/** An address where nothing is any more. */
const gone = (): string => {
  const url = URL.createObjectURL(new Blob());
  URL.revokeObjectURL(url);
  return url;
};
const wait = (ms: number): Promise<void> =>
  new Promise((over) => {
    setTimeout(over, ms);
  });

let frame: HTMLIFrameElement;
beforeEach(() => {
  frame = document.createElement("iframe");
  Object.assign(window, { watchStart });
});
afterEach(() => {
  frame.remove();
  Reflect.deleteProperty(window, "watchStart");
  blobs.splice(0).forEach((url) => {
    URL.revokeObjectURL(url);
  });
});

/** Opens the shell of an app whose script is `code`, or is not there. */
async function open(
  code: string | undefined,
  more: Partial<Parameters<typeof shellOf>[0]> = {},
): Promise<Document> {
  frame.srcdoc = shellOf({
    title: "Reel & Co",
    scripts: [fileOf("parent.watchStart(document);")],
    imports: [],
    entry: code === undefined ? gone() : fileOf(code),
    ...more,
  });
  document.body.append(frame);
  await expect.poll(() => frame.contentDocument?.getElementById("app-failed")).toBeTruthy();
  return frame.contentDocument ?? document;
}
const bar = (doc: Document): HTMLElement | null => doc.getElementById("app-loading");
const box = (doc: Document): HTMLDialogElement | null => doc.querySelector("dialog#app-failed");
const said = (doc: Document): string[] =>
  [...doc.querySelectorAll<HTMLElement>("#app-failed p")]
    .filter((one) => one.checkVisibility())
    .map((one) => one.textContent);

describe("an app that comes", () => {
  test("at once shows nothing before it", async () => {
    const doc = await open(COMES);
    await expect.poll(() => doc.querySelector("#app main")).toBeTruthy();
    await wait(400);
    expect(bar(doc)).toBeNull();
    expect(box(doc)?.open).toBe(false);
  });

  test("late shows a bar until then, in the theme of the page", async () => {
    const doc = await open(after(900, COMES), { home: { fonts: [], theme: "dark" } });
    await wait(150);
    expect(bar(doc)?.checkVisibility()).toBe(false);
    await expect.poll(() => bar(doc)?.checkVisibility()).toBe(true);
    expect(getComputedStyle(bar(doc) ?? doc.body).colorScheme).toBe("dark");
    await expect.poll(() => bar(doc)).toBeNull();
    expect(doc.querySelector("#app main")).not.toBeNull();
    expect(box(doc)?.open).toBe(false);
  });

  test("in spite of an error that is somebody else's is left alone", async () => {
    const doc = await open(after(300, COMES));
    frame.contentWindow?.dispatchEvent(new ErrorEvent("error", { message: "an extension" }));
    await expect.poll(() => doc.querySelector("#app main")).toBeTruthy();
    await wait(1100);
    expect(box(doc)?.open).toBe(false);
  });

  test("without its icon and its theme's script is left alone", async () => {
    const doc = await open(after(200, COMES), {
      scripts: [fileOf("parent.watchStart(document);"), gone()],
    });
    const icon = doc.createElement("link");
    Object.assign(icon, { rel: "icon", href: gone() });
    doc.head.append(icon);
    icon.dispatchEvent(new Event("error"));
    await expect.poll(() => doc.querySelector("#app main")).toBeTruthy();
    expect(box(doc)?.open).toBe(false);
  });
});

describe("an app that does not come", () => {
  test("for want of its script says so, and tries again at a press", async () => {
    const doc = await open(undefined);
    await expect.poll(() => box(doc)?.open).toBe(true);
    expect(box(doc)?.querySelector("h1")?.textContent).toBe("Reel & Co could not be loaded");
    expect(said(doc)).toEqual([expect.stringContaining("Its program did not arrive.")]);
    expect(bar(doc)).toBeNull();
    const again = box(doc)?.querySelector("button");
    expect(doc.activeElement).toBe(again);
    const isLoadedAgain = new Promise((resolve) => {
      frame.addEventListener("load", resolve, { once: true });
    });
    again?.click();
    await isLoadedAgain;
  });

  test("for want of its stylesheet says so, though its script is there", async () => {
    const doc = await open(COMES, { style: gone() });
    await expect.poll(() => box(doc)?.open).toBe(true);
    expect(said(doc)).toEqual([expect.stringContaining("Its stylesheet did not arrive.")]);
    await wait(100);
    expect(box(doc)?.open).toBe(true);
  });

  test.each([
    ["stops with an error", `throw new Error("wrong");`],
    ["fails at something it waits for", `await Promise.reject(new Error("wrong"));`],
    ["leaves a promise that fails", `void Promise.reject(new Error("wrong"));`],
  ])("because its script %s says so", async (_, code) => {
    // The frame's errors are the subject here, and not faults of this test.
    const doc = await open(`addEventListener("error", (e) => e.preventDefault());
      addEventListener("unhandledrejection", (e) => e.preventDefault()); ${code}`);
    await expect.poll(() => box(doc)?.open, { timeout: 3000 }).toBe(true);
    expect(said(doc)).toEqual([expect.stringContaining("stopped with an error")]);
  });

  test("keeps saying so at Escape", async () => {
    const doc = await open(undefined);
    await expect.poll(() => box(doc)?.open).toBe(true);
    expect(box(doc)?.getAttribute("closedby")).toBe("none");
  });
});
