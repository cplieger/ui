import { ASYNC_TIMING } from "@cplieger/reactive/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cdp, page as frame, server, userEvent } from "vitest/browser";

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { enhanceRovingFocus } from "../../core/roving-focus/roving-focus.js";
import { guardChanges } from "../../forms/form/form.js";
import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { enhanceSettings } from "./settings.js";

let life = new AbortController();

afterEach(async () => {
  vi.useRealTimers();
  life.abort();
  life = new AbortController();
  // Home while the case's page still stands, so the move is a scroll of its
  // own with a scrollend, and it stops a glide still running: the next
  // case's press meets no late event of this page.
  await jumpTo(window, 0);
  document.body.replaceChildren();
  document.documentElement.style.scrollBehavior = "";
  document.documentElement.style.scrollPaddingTop = "";
  document.documentElement.style.zoom = "";
  document.documentElement.style.transform = "";
  document.documentElement.style.transformOrigin = "";
});

const task = (): Promise<void> => new Promise((r) => setTimeout(r));

/** `target`'s scroll offset, `window` for the page's. */
const offsetOf = (target: Window | Element): number =>
  target instanceof Element ? target.scrollTop : scrollY;

/** Resolves at `target`'s first scrollend at which `done` holds. */
function endWhen(target: Window | Element, done: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const seen = new AbortController();
    target.addEventListener(
      "scrollend",
      () => {
        if (done()) {
          seen.abort();
          resolve();
        }
      },
      { signal: AbortSignal.any([life.signal, seen.signal]) },
    );
  });
}

/** Resolves once each of `targets`, `window` for the page, has ended a
 *  scroll away from where it is now. Arm it before the action that scrolls
 *  them, and name only the scrollers that action moves: a scroll that moves
 *  nothing ends with no scrollend, and an end still queued from an earlier
 *  scroll leaves the offset as it is. */
function ends(...targets: (Window | Element)[]): Promise<unknown> {
  return Promise.all(
    targets.map((target) => {
      const from = offsetOf(target);
      return endWhen(target, () => offsetOf(target) !== from);
    }),
  );
}

/** Scrolls `target` at once to `top` and waits for that scroll's end at its
 *  new offset, unless the write left it where it was. An instant write also
 *  stops a glide the target is still running. */
async function jumpTo(target: Window | Element, top: number): Promise<void> {
  const from = offsetOf(target);
  target.scrollTo({ top, behavior: "instant" });
  const to = offsetOf(target);
  if (to !== from) {
    await endWhen(target, () => offsetOf(target) === to);
  }
}

/** Holds the browser's own scroll and scrollend events back from the module
 *  for the rest of the case: a capture listener on the window, added before
 *  the module's, stops each one. The case then writes each offset at once and
 *  delivers the events it tests, in its order, with `frameTo` and `land`. */
function driveScrolls(): void {
  for (const type of ["scroll", "scrollend"]) {
    addEventListener(
      type,
      (e) => {
        if (e.isTrusted) {
          e.stopImmediatePropagation();
        }
      },
      { capture: true, signal: life.signal },
    );
  }
}

/** One frame of a driven jump: `target`, else the page, at `top`, and its
 *  scroll event. */
function frameTo(top: number, target?: Element): void {
  (target ?? window).scrollTo({ top, behavior: "instant" });
  (target ?? document).dispatchEvent(new Event("scroll", { bubbles: target === undefined }));
}

/** The end of a driven jump of `target`, else the page. */
function land(target?: Element): void {
  (target ?? document).dispatchEvent(new Event("scrollend", { bubbles: target === undefined }));
}

/** The page's offset at its end. */
const pageEnd = (): number =>
  document.documentElement.scrollHeight - document.documentElement.clientHeight;

/** Takes every press of `links` as a router would, so the browser makes no
 *  fragment jump and the case drives the jump the module waits for. */
function route(links: readonly HTMLAnchorElement[]): void {
  for (const link of links) {
    link.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
      },
      { signal: life.signal },
    );
  }
}

const row = (name: string, href: string, current = ""): string =>
  `<li><a class="cp-list-row" href="${href}"${current}><span class="cp-cell-stack">${name}</span></a></li>`;

/** A page of sections, each a category the nav's fragment links name. */
function page(tall = false): {
  form: HTMLFormElement;
  nav: HTMLElement;
  bar: HTMLElement;
  fields: HTMLInputElement[];
  links: HTMLAnchorElement[];
} {
  const height = tall ? ' style="min-block-size: 120vh"' : "";
  const host = document.createElement("div");
  host.innerHTML =
    '<div class="cp-settings"><nav class="cp-settings-nav" aria-label="Settings"><ul class="cp-list" data-surface="plain" data-divider="none" data-density="control">' +
    row("Connections", "#s-con", ' aria-current="location"') +
    row("Checks", "#s-chk") +
    row("Display", "#s-dis") +
    "</ul></nav><form>" +
    `<section id="s-con"${height}><h2>Connections</h2><input name="url"></section>` +
    `<section id="s-chk"${height}><h2>Checks</h2><input name="every"><input name="retries"></section>` +
    '<section id="s-dis"><h2>Display</h2><input name="theme"></section>' +
    '<div class="cp-savebar" role="group" aria-label="Unsaved changes" hidden><span data-part="count"></span><button class="cp-button" type="reset">Discard</button><button class="cp-button" data-variant="primary" type="submit">Save changes</button></div>' +
    "</form></div>";
  document.body.append(host);
  const form = host.querySelector("form") as HTMLFormElement;
  return {
    form,
    nav: host.querySelector("nav") as HTMLElement,
    bar: host.querySelector(".cp-savebar") as HTMLElement,
    fields: [...form.querySelectorAll("input")],
    links: [...host.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")],
  };
}

/** Whether the select's picker shows, where the engine can say. */
const open = (select: HTMLSelectElement): boolean =>
  CSS.supports("selector(:open)") && select.matches(":open");

const dots = (links: readonly HTMLAnchorElement[]): string[] =>
  links.map((l) => (l.querySelector(".cp-dot") === null ? "" : (l.textContent ?? "")));

/** Resolves once `el` is in the band the module watches, as a probe of the
 *  same band sees it, and then a frame and a task later: Chromium may
 *  deliver the module's own observer's entries a task after the probe's. */
async function reported(el: Element): Promise<void> {
  await new Promise<void>((resolve) => {
    const probe = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          probe.disconnect();
          resolve();
        }
      },
      { rootMargin: "-20% 0px -60% 0px" },
    );
    probe.observe(el);
  });
  await new Promise(requestAnimationFrame);
  await task();
}

/** Presses the last, short category, whose section never reaches the band,
 *  and waits until the one before it has. */
async function holdLast(links: readonly HTMLAnchorElement[]): Promise<void> {
  const landed = ends(window);
  links[2]?.click();
  await landed;
  await reported(document.getElementById("s-chk") as HTMLElement);
}

/** Scrolls `box`, else the page, to its top, waits for its scrollend and
 *  then for `first` to be seen in the band, as the module's observer sees
 *  it, so no poll bounds a scroll a loaded engine delivers late. */
async function scrollHome(first: Element, box?: Element): Promise<void> {
  await jumpTo(box ?? window, 0);
  await reported(first);
}

/** Moves the first section into the band with no scroll, as a layout
 *  change would, and waits for the module's observer to see it. */
async function shiftFirstIntoBand(): Promise<void> {
  const first = document.getElementById("s-con") as HTMLElement;
  first.style.translate = `0 ${String(innerHeight * 0.3 - first.getBoundingClientRect().bottom)}px`;
  await reported(first);
}

describe("enhanceSettings", () => {
  it("shows the save bar with its count only while a change waits", () => {
    const { form, bar, fields } = page();
    const s = enhanceSettings(form, { signal: life.signal });
    const count = bar.querySelector('[data-part="count"]');
    s.paint([]);
    expect(bar.hidden).toBe(true);
    s.paint([fields[0] as Element]);
    expect([bar.hidden, count?.textContent]).toEqual([false, "1 unsaved change"]);
    s.paint(fields.slice(0, 3));
    expect(count?.textContent).toBe("3 unsaved changes");
    s.paint([]);
    expect(bar.hidden).toBe(true);
  });

  it("keeps the bar while Save changes plays and recounts once it rests", async () => {
    const { form, bar, fields } = page();
    const s = enhanceSettings(form, { signal: life.signal });
    s.paint(fields.slice(0, 2));
    const save = bar.querySelector('[type="submit"]') as HTMLButtonElement;
    save.setAttribute("data-async-status", "busy");
    s.paint([]);
    expect([bar.hidden, bar.querySelector('[data-part="count"]')?.textContent]).toEqual([
      false,
      "2 unsaved changes",
    ]);
    save.setAttribute("data-async-status", "success");
    await task();
    expect(bar.hidden).toBe(false);
    save.removeAttribute("data-async-status");
    await vi.waitFor(() => {
      expect(bar.hidden).toBe(true);
    });
  });

  it("moves focus from Save changes, once the bar goes at rest, to the first field that waited", async () => {
    const { form, bar, fields } = page();
    const s = enhanceSettings(form, { signal: life.signal });
    s.paint(fields.slice(1, 3));
    const save = bar.querySelector('[type="submit"]') as HTMLButtonElement;
    save.focus();
    save.setAttribute("data-async-status", "busy");
    s.paint([]);
    expect(document.activeElement).toBe(save);
    save.removeAttribute("data-async-status");
    await vi.waitFor(() => {
      expect(bar.hidden).toBe(true);
    });
    expect(document.activeElement).toBe(fields[1]);
  });

  it("gives the form the save bar's height, and takes it back when its signal ends", async () => {
    const { form, bar, fields } = page();
    const s = enhanceSettings(form, { signal: life.signal });
    s.paint([fields[0] as Element]);
    bar.style.blockSize = "90px";
    await vi.waitFor(() => {
      expect(form.style.getPropertyValue("--cp-savebar-size")).toBe("90px");
    });
    life.abort();
    expect(form.style.getPropertyValue("--cp-savebar-size")).toBe("");
  });

  it("puts a dot on each category holding a change, read after its name", async () => {
    const { form, fields, links } = page();
    const s = enhanceSettings(form, { signal: life.signal });
    s.paint([fields[1] as Element]);
    expect(dots(links)).toEqual(["", "Checks, unsaved changes", ""]);
    expect(links[1]?.querySelector(".cp-dot")?.hasAttribute("data-cp-added")).toBe(false);
    await task();
    s.paint([fields[1] as Element, fields[3] as Element]);
    expect(dots(links)).toEqual(["", "Checks, unsaved changes", "Display, unsaved changes"]);
    expect(links[1]?.querySelector(".cp-dot")?.hasAttribute("data-cp-added")).toBe(false);
    expect(links[2]?.querySelector(".cp-dot")?.hasAttribute("data-cp-added")).toBe(true);
    expect(links[2]?.querySelector(".cp-dot")?.getAttribute("aria-hidden")).toBe("true");
    s.paint([]);
    expect(dots(links)).toEqual(["", "", ""]);
    expect(links.map((l) => l.querySelector('[data-part="end"]'))).toEqual([null, null, null]);
  });

  it("keeps an end part the app wrote and drops a dot it wrote when nothing waits", () => {
    const { form, links } = page();
    const first = links[0] as HTMLAnchorElement;
    first.insertAdjacentHTML(
      "beforeend",
      '<span data-part="end"><span class="cp-dot" data-tone="accent" aria-hidden="true"></span><span class="cp-visually-hidden">, unsaved changes</span></span>',
    );
    enhanceSettings(form, { signal: life.signal }).paint([]);
    expect(first.querySelector('[data-part="end"]')?.childNodes.length).toBe(0);
  });

  it("gives every change on a page of one category to its current link", () => {
    document.body.innerHTML =
      '<div class="cp-settings"><nav class="cp-settings-nav"><ul class="cp-list">' +
      row("General", "/settings/general") +
      row("Feeds", "/settings/feeds", ' aria-current="page"') +
      '</ul></nav><form><input name="a"><input name="b"></form></div>';
    const form = document.querySelector("form") as HTMLFormElement;
    const links = [...document.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    enhanceSettings(form, { signal: life.signal }).paint([...form.querySelectorAll("input")]);
    expect(dots(links)).toEqual(["", "Feeds, unsaved changes"]);
  });

  it("takes the app's words", () => {
    const { form, bar, fields, links, nav } = page();
    enhanceSettings(form, {
      signal: life.signal,
      words: {
        count: (n) => `${String(n)} à enregistrer`,
        unsaved: ", modifiée",
        marked: (name) => `${name} (modifiée)`,
        category: "Catégorie",
      },
    }).paint([fields[0] as Element]);
    expect(bar.querySelector('[data-part="count"]')?.textContent).toBe("1 à enregistrer");
    expect(links[0]?.querySelector(".cp-visually-hidden")?.textContent).toBe(", modifiée");
    expect(nav.querySelector("label")?.textContent).toBe("Catégorie");
    expect(nav.querySelector("option")?.textContent).toBe("Connections (modifiée)");
  });

  it("makes a labelled category select, its changed options marked in words", () => {
    const { form, fields, nav } = page();
    enhanceSettings(form, { signal: life.signal }).paint([fields[3] as Element]);
    const field = nav.querySelector(":scope > .cp-field");
    const select = nav.querySelector<HTMLSelectElement>(".cp-select > select.cp-input");
    expect(field?.querySelector("label.cp-label")?.textContent).toBe("Category");
    expect(select?.labels[0]?.textContent).toBe("Category");
    expect([...(select?.options ?? [])].map((o) => o.text)).toEqual([
      "Connections",
      "Checks",
      "Display, unsaved changes",
    ]);
    expect(select?.selectedIndex).toBe(0);
  });

  it("presses the chosen category's link, so a router or the guard treats it as the link", () => {
    const { form, nav, links } = page();
    enhanceSettings(form, { signal: life.signal });
    const pressed: string[] = [];
    nav.addEventListener("click", (e) => {
      e.preventDefault();
      pressed.push((e.target as HTMLAnchorElement).hash);
    });
    const select = nav.querySelector("select") as HTMLSelectElement;
    select.dispatchEvent(new PointerEvent("pointerdown"));
    select.selectedIndex = 2;
    select.dispatchEvent(new Event("change"));
    expect(pressed).toEqual(["#s-dis"]);
    expect(links[2]?.getAttribute("aria-current")).toBe("location");
    expect(select.selectedIndex).toBe(2);
  });

  it("waits for Enter after a key moves the closed select, and Escape or leaving puts it back", async () => {
    const { form, nav } = page();
    enhanceSettings(form, { signal: life.signal });
    const pressed: string[] = [];
    nav.addEventListener("click", (e) => {
      e.preventDefault();
      pressed.push((e.target as HTMLAnchorElement).hash);
    });
    const select = nav.querySelector("select") as HTMLSelectElement;
    select.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect([pressed, select.selectedIndex]).toEqual([[], 2]);
    await userEvent.keyboard("{Enter}");
    await task();
    expect(pressed).toEqual(["#s-dis"]);
    expect(open(select)).toBe(false);
    await userEvent.keyboard("{ArrowUp}");
    await userEvent.keyboard("{Escape}");
    expect([pressed.length, select.selectedIndex]).toEqual([1, 2]);
    await userEvent.keyboard("c");
    expect(select.selectedIndex).toBe(0);
    select.blur();
    expect([pressed.length, select.selectedIndex]).toEqual([1, 2]);
  });

  it("waits for Enter after a letter whose keypress comes a task after its keydown", async () => {
    const { form, nav } = page();
    enhanceSettings(form, { signal: life.signal });
    const pressed: string[] = [];
    nav.addEventListener("click", (e) => {
      e.preventDefault();
      pressed.push((e.target as HTMLAnchorElement).hash);
    });
    const select = nav.querySelector("select") as HTMLSelectElement;
    select.focus();
    await new Promise(requestAnimationFrame);
    await task();
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "d", bubbles: true }));
    await task();
    select.dispatchEvent(new KeyboardEvent("keypress", { key: "d", bubbles: true }));
    select.selectedIndex = 2;
    select.dispatchEvent(new Event("change"));
    await task();
    expect(pressed).toEqual([]);
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(pressed).toEqual(["#s-dis"]);
  });

  it("keeps a key choice waiting for Enter through a repaint", () => {
    const { form, nav, fields } = page();
    const s = enhanceSettings(form, { signal: life.signal });
    const pressed: string[] = [];
    nav.addEventListener("click", (e) => {
      e.preventDefault();
      pressed.push((e.target as HTMLAnchorElement).hash);
    });
    const select = nav.querySelector("select") as HTMLSelectElement;
    select.focus();
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    select.selectedIndex = 2;
    select.dispatchEvent(new Event("change"));
    s.paint([fields[0] as Element]);
    expect([select.selectedIndex, select.options[0]?.text]).toEqual([
      2,
      "Connections, unsaved changes",
    ]);
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(pressed).toEqual(["#s-dis"]);
  });

  it("keeps a key choice waiting for Enter while the current category moves", async () => {
    const { form, nav, links } = page();
    enhanceSettings(form, { signal: life.signal });
    const pressed: string[] = [];
    nav.addEventListener("click", (e) => {
      e.preventDefault();
      pressed.push((e.target as HTMLAnchorElement).hash);
    });
    const select = nav.querySelector("select") as HTMLSelectElement;
    select.focus();
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    select.selectedIndex = 2;
    select.dispatchEvent(new Event("change"));
    links[0]?.removeAttribute("aria-current");
    links[1]?.setAttribute("aria-current", "location");
    await task();
    expect(select.selectedIndex).toBe(2);
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(pressed).toEqual(["#s-dis"]);
  });

  it("keeps a key choice on its category when update adds one before it", () => {
    const { form, nav } = page();
    const s = enhanceSettings(form, { signal: life.signal });
    const pressed: string[] = [];
    nav.addEventListener("click", (e) => {
      e.preventDefault();
      pressed.push((e.target as HTMLAnchorElement).hash);
    });
    const select = nav.querySelector("select") as HTMLSelectElement;
    select.focus();
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    select.selectedIndex = 2;
    select.dispatchEvent(new Event("change"));
    nav.querySelector("ul")?.insertAdjacentHTML("afterbegin", row("Alerts", "#s-alerts"));
    s.update();
    expect(select.options[select.selectedIndex]?.text).toBe("Display");
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(pressed).toEqual(["#s-dis"]);
  });

  it.runIf(server.browser === "chromium")(
    "waits for Enter after a letter Chromium sends as a key and then its character",
    async () => {
      const { form, nav } = page();
      enhanceSettings(form, { signal: life.signal });
      const pressed: string[] = [];
      nav.addEventListener("click", (e) => {
        e.preventDefault();
        pressed.push((e.target as HTMLAnchorElement).hash);
      });
      const select = nav.querySelector("select") as HTMLSelectElement;
      select.focus();
      for (let i = 0; i < 5; i++) {
        select.selectedIndex = 0;
        await cdp().send("Input.dispatchKeyEvent", {
          type: "rawKeyDown",
          key: "d",
          code: "KeyD",
          windowsVirtualKeyCode: 68,
        });
        await task();
        await cdp().send("Input.dispatchKeyEvent", { type: "char", key: "d", text: "d" });
        await task();
        expect([pressed, select.selectedIndex]).toEqual([[], 2]);
        await cdp().send("Input.dispatchKeyEvent", { type: "keyUp", key: "d", code: "KeyD" });
        select.blur();
        select.focus();
      }
    },
  );

  it("moves at once on a change a task after the key, as a picker the arrows opened commits", async () => {
    const { form, nav } = page();
    enhanceSettings(form, { signal: life.signal });
    const pressed: string[] = [];
    nav.addEventListener("click", (e) => {
      e.preventDefault();
      pressed.push((e.target as HTMLAnchorElement).hash);
    });
    const select = nav.querySelector("select") as HTMLSelectElement;
    select.focus();
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await task();
    select.selectedIndex = 1;
    select.dispatchEvent(new Event("change"));
    expect(pressed).toEqual(["#s-chk"]);
  });

  it("glides to the select's category unless motion is reduced, then gives the page its own scroll-behavior back", async () => {
    const { form, nav } = page(true);
    enhanceSettings(form, { signal: life.signal });
    const select = nav.querySelector("select") as HTMLSelectElement;
    const html = document.documentElement;
    // The page's own behaviour, a jump, which the glide overrides.
    html.style.scrollBehavior = "auto";
    const own = (): string => html.style.scrollBehavior;
    const real = matchMedia.bind(window);
    /** The page's scroll-behavior as its first scroll from choosing `index`
     *  starts, which the browser glides or jumps by: a loaded engine may run
     *  a whole glide in one frame, so the scroll events cannot tell. This
     *  listener, added before the press, runs before the module's own. */
    const behaviour = async (index: number, reduce: boolean): Promise<string> => {
      vi.spyOn(window, "matchMedia").mockImplementation((query: string) =>
        query === "(prefers-reduced-motion: reduce)"
          ? real(reduce ? "all" : "not all")
          : real(query),
      );
      let seen = "";
      const read = (e: Event): void => {
        if (e.target === document) {
          seen ||= getComputedStyle(html).scrollBehavior;
        }
      };
      addEventListener("scroll", read, { capture: true });
      try {
        // A loaded engine may start the jump several frames after the press.
        const landed = ends(window);
        select.selectedIndex = index;
        select.dispatchEvent(new Event("change"));
        await landed;
      } finally {
        removeEventListener("scroll", read, { capture: true });
        vi.restoreAllMocks();
      }
      return seen;
    };
    expect(await behaviour(2, false)).toBe("smooth");
    expect([scrollY > 0, own()]).toEqual([true, "auto"]);
    await jumpTo(window, 0);
    expect(await behaviour(1, true)).toBe("auto");
    expect([scrollY > 0, own()]).toEqual([true, "auto"]);
  });

  it("follows the current link the app moves, and puts back a choice the page refused", async () => {
    document.body.innerHTML =
      '<div class="cp-settings"><nav class="cp-settings-nav"><ul class="cp-list">' +
      row("General", "/settings/general", ' aria-current="page"') +
      row("Feeds", "/settings/feeds") +
      "</ul></nav><form></form></div>";
    const form = document.querySelector("form") as HTMLFormElement;
    const links = [...document.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    enhanceSettings(form, { signal: life.signal });
    const nav = document.querySelector("nav") as HTMLElement;
    nav.addEventListener("click", (e) => {
      e.preventDefault();
    });
    const select = nav.querySelector("select") as HTMLSelectElement;
    select.selectedIndex = 1;
    select.dispatchEvent(new Event("change"));
    expect(select.selectedIndex).toBe(0);
    links[0]?.removeAttribute("aria-current");
    links[1]?.setAttribute("aria-current", "page");
    await vi.waitFor(() => {
      expect(select.selectedIndex).toBe(1);
    });
  });

  it("marks the section in view as current, and keeps a pressed one until the person scrolls", async () => {
    const { form, links } = page(true);
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    const shown = ends(window);
    (document.getElementById("s-chk") as HTMLElement).scrollIntoView();
    await shown;
    await reported(document.getElementById("s-chk") as HTMLElement);
    expect(current()).toBe(1);
    await scrollHome(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
    const landed = ends(window);
    links[2]?.click();
    expect(current()).toBe(2);
    await landed;
    await reported(document.getElementById("s-chk") as HTMLElement);
    expect(current()).toBe(2);
    await scrollHome(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
  });

  it("ends a pressed category's hold on a page scroll that no wheel, touch or key made", async () => {
    const { form, links } = page(true);
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    await holdLast(links);
    expect(current()).toBe(2);
    await scrollHome(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
  });

  it("keeps a pressed category through its own gliding jump, and ends the hold on a later scroll", async () => {
    const { form, links } = page(true);
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    document.documentElement.style.scrollBehavior = "smooth";
    try {
      const landed = ends(window);
      links[2]?.click();
      await landed;
      await reported(document.getElementById("s-chk") as HTMLElement);
      expect([current(), scrollY > 0]).toEqual([2, true]);
    } finally {
      document.documentElement.style.scrollBehavior = "";
    }
    // Firefox may still glide a scroll made just after the style changes.
    await scrollHome(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
  });

  it("ends the hold of a press at the page's end, which scrolls nothing, on the next scroll", async () => {
    const { form, links } = page(true);
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    await holdLast(links);
    const before = scrollY;
    links[2]?.click();
    await new Promise(requestAnimationFrame);
    await task();
    expect([current(), scrollY]).toEqual([2, before]);
    await scrollHome(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
  });

  it("ends the hold of a press that scrolled nothing on the person's scroll toward its section", async () => {
    const { form, links } = page(true);
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    await holdLast(links);
    const before = scrollY;
    links[2]?.click();
    await new Promise(requestAnimationFrame);
    await task();
    expect([current(), scrollY]).toEqual([2, before]);
    const display = document.getElementById("s-dis") as HTMLElement;
    display.insertAdjacentHTML("afterend", '<div style="block-size: 200vh"></div>');
    dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
    const ended = ends(window);
    scrollBy(0, 100);
    await ended;
    await shiftFirstIntoBand();
    expect(current()).toBe(0);
  });

  it("keeps a pressed category through a widget's key and a box's own scroll, which leave the page still", async () => {
    const { form, links } = page(true);
    const section = document.getElementById("s-dis") as HTMLElement;
    section.insertAdjacentHTML(
      "beforeend",
      '<div class="cp-cluster"><button type="button">PGS</button><button type="button">VobSub</button></div>' +
        '<textarea rows="2">1\n2\n3\n4\n5\n6\n7\n8</textarea>',
    );
    const group = section.querySelector(".cp-cluster") as HTMLElement;
    enhanceRovingFocus(group, { signal: life.signal });
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    await holdLast(links);
    const buttons = [...group.querySelectorAll("button")];
    buttons[1]?.focus();
    const home = new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true });
    buttons[1]?.dispatchEvent(home);
    expect([home.defaultPrevented, document.activeElement]).toEqual([true, buttons[0]]);
    const notes = section.querySelector("textarea") as HTMLTextAreaElement;
    const boxScrolled = new Promise((r) => {
      notes.addEventListener("scroll", r, { once: true });
    });
    notes.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 40 }));
    notes.scrollTop = 40;
    await boxScrolled;
    await shiftFirstIntoBand();
    expect(current()).toBe(2);
  });

  it("keeps a pressed category through keys a field takes, which scroll nothing", async () => {
    const { form, fields, links } = page(true);
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    await holdLast(links);
    const theme = fields[3] as HTMLInputElement;
    for (const key of ["a", "ArrowDown", "Home", " "]) {
      theme.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    }
    await shiftFirstIntoBand();
    expect(current()).toBe(2);
  });

  it("keeps a pressed category through an input halfway through its jump, and ends the hold on a later scroll", async () => {
    const { form, links } = page(true);
    driveScrolls();
    enhanceSettings(form, { signal: life.signal });
    route(links);
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    // Display's jump ends at the page's end.
    const end = pageEnd();
    links[2]?.click();
    frameTo(end / 2);
    dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    dispatchEvent(new PointerEvent("pointerdown"));
    expect(current()).toBe(2);
    frameTo(end);
    land();
    await reported(document.getElementById("s-chk") as HTMLElement);
    expect(current()).toBe(2);
    frameTo(0);
    await reported(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
  });

  it("keeps a pressed category through a box's scrollend that comes before its jump lands", async () => {
    const { form, links } = page(true);
    const box = document.createElement("textarea");
    box.rows = 2;
    box.value = "1\n2\n3\n4\n5\n6\n7\n8";
    document.getElementById("s-dis")?.append(box);
    driveScrolls();
    enhanceSettings(form, { signal: life.signal });
    route(links);
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    // Display's jump ends at the page's end.
    const end = pageEnd();
    links[2]?.click();
    frameTo(end / 3);
    frameTo(40, box);
    land(box);
    // The page moves on after the box's end, so a hold the box's end had
    // settled would end here.
    frameTo((end * 2) / 3);
    frameTo(end);
    land();
    await reported(document.getElementById("s-chk") as HTMLElement);
    expect([current(), box.scrollTop]).toEqual([2, 40]);
    frameTo(0);
    await reported(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
  });

  it.each([0, 100])(
    "keeps a pressed short category through its upward jump in a box %ipx below the window's top",
    async (offset) => {
      const host = document.createElement("div");
      host.style.cssText = "position: fixed; inset: 0";
      host.innerHTML =
        `<header style="block-size: ${String(offset)}px"></header>` +
        `<div class="cp-settings" style="block-size: calc(100vh - ${String(offset)}px); overflow-y: auto">` +
        '<nav class="cp-settings-nav"><ul class="cp-list">' +
        row("Connections", "#b-con") +
        row("Checks", "#b-chk") +
        row("Display", "#b-dis") +
        '</ul></nav><form><section id="b-con" style="block-size: 120vh"><input></section>' +
        '<section id="b-chk" style="block-size: 40px"><input></section>' +
        '<section id="b-dis" style="block-size: 120vh"><input></section></form></div>';
      document.body.append(host);
      const box = host.querySelector(".cp-settings") as HTMLElement;
      const links = [...host.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
      enhanceSettings(host.querySelector("form") as HTMLFormElement, { signal: life.signal });
      await jumpTo(box, box.scrollHeight);
      const landed = ends(box);
      links[1]?.click();
      await landed;
      const checks = document.getElementById("b-chk") as HTMLElement;
      const current = links.findIndex((l) => l.hasAttribute("aria-current"));
      expect([current, Math.round(checks.getBoundingClientRect().top)]).toEqual([1, offset]);
    },
  );

  /** Connections and Display, 120vh each, around a 40px Checks, the
   *  section the cases press; `wrap` gives the box that holds them. */
  const short = (wrap: string, after = ""): { box: HTMLElement; links: HTMLAnchorElement[] } => {
    const host = document.createElement("div");
    host.innerHTML =
      wrap.replace(
        "></div>",
        '><nav class="cp-settings-nav"><ul class="cp-list">' +
          row("Connections", "#b-con") +
          row("Checks", "#b-chk") +
          row("Display", "#b-dis") +
          '</ul></nav><form><section id="b-con" style="block-size: 120vh"><input></section>' +
          '<section id="b-chk" style="block-size: 40px"><input></section>' +
          '<section id="b-dis" style="block-size: 120vh"><input></section></form></div>',
      ) + after;
    document.body.append(host);
    const links = [...host.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    enhanceSettings(host.querySelector("form") as HTMLFormElement, { signal: life.signal });
    return { box: host.querySelector(".cp-settings") as HTMLElement, links };
  };
  /** Presses Checks, waits for the end of the jump on each of `moved`, the
   *  scrollers it moves, checks that its section rests within 1px of `want`
   *  px below the window's top, and resolves to the current link's index
   *  once the band has reported the page at rest. */
  const pressChecks = async (
    links: readonly HTMLAnchorElement[],
    want: number,
    ...moved: (Window | Element)[]
  ): Promise<number> => {
    const checks = document.getElementById("b-chk") as HTMLElement;
    const landed = ends(...moved);
    links[1]?.click();
    await landed;
    expect(Math.abs(checks.getBoundingClientRect().top - want)).toBeLessThanOrEqual(1);
    // Display fills the band below Checks, which is too short to reach it,
    // so a hold the landing released would mark Display once the band reports.
    await reported(document.getElementById("b-dis") as HTMLElement);
    return links.findIndex((l) => l.hasAttribute("aria-current"));
  };

  it("keeps a pressed short category in a box whose border and scroll-padding sit under a header", async () => {
    const { box, links } = short(
      '<div style="position: fixed; inset: 0"><header style="block-size: 100px"></header>' +
        '<div class="cp-settings" style="block-size: calc(100vh - 100px); overflow-y: auto; border-top: 10px solid; scroll-padding-top: 50px"></div></div>',
    );
    await jumpTo(box, box.scrollHeight);
    expect(await pressChecks(links, 160, box)).toBe(1);
  });

  it.each([
    ["10%", "up"],
    ["10%", "down"],
    ["calc(10% + 8px)", "down"],
  ])(
    "keeps a pressed short category through a jump under the root's scroll-padding-top %s, %sward",
    async (padding, dir) => {
      document.documentElement.style.scrollPaddingTop = padding;
      const { links } = short('<div class="cp-settings"></div>');
      if (dir === "up") {
        await jumpTo(window, document.documentElement.scrollHeight);
      }
      const port = document.documentElement.clientHeight;
      const want = padding === "10%" ? port * 0.1 : port * 0.1 + 8;
      expect(await pressChecks(links, want, window)).toBe(1);
    },
  );

  it("keeps a pressed short category through a jump in a box whose scroll-padding-top is 10%", async () => {
    const { box, links } = short(
      '<div style="position: fixed; inset: 0"><div class="cp-settings" style="block-size: 100vh; overflow-y: auto; scroll-padding-top: 10%"></div></div>',
    );
    await jumpTo(box, box.scrollHeight);
    expect(await pressChecks(links, box.clientHeight * 0.1, box)).toBe(1);
  });

  it.each([
    ["no", "up"],
    ["no", "down"],
    ["the root's", "up"],
    ["the root's", "down"],
    ["the root's and the box's", "up"],
    ["the root's and the box's", "down"],
  ])(
    "keeps a pressed short category through a jump that scrolls its box and the page, with %s smooth scrolling, %sward",
    async (smooth, dir) => {
      const { box, links } = short(
        '<header style="block-size: 60vh"></header><div class="cp-settings" style="block-size: 80vh; overflow-y: auto"></div>',
        '<footer style="block-size: 150vh"></footer>',
      );
      if (dir === "up") {
        await jumpTo(box, box.scrollHeight);
      }
      if (smooth !== "no") {
        document.documentElement.style.scrollBehavior = "smooth";
      }
      if (smooth === "the root's and the box's") {
        box.style.scrollBehavior = "smooth";
      }
      // Each scroller brings Checks to its own top: the box's, then the window's.
      expect(await pressChecks(links, 0, box, window)).toBe(1);
      const checks = (document.getElementById("b-chk") as HTMLElement).getBoundingClientRect();
      const port = box.getBoundingClientRect();
      expect([Math.abs(port.top) <= 1, Math.abs(checks.top - port.top) <= 1]).toEqual([true, true]);
    },
  );

  it.each(["its own tree", "a shadow root it is slotted into"])(
    "keeps a pressed short category in a box in %s, and ends the hold when the box scrolls back",
    async (where) => {
      const host = document.createElement("div");
      document.body.append(host);
      const inner =
        '<div class="cp-settings"><nav class="cp-settings-nav"><ul class="cp-list">' +
        row("Connections", "#b-con") +
        row("Checks", "#b-chk") +
        row("Display", "#b-dis") +
        '</ul></nav><form><section id="b-con" style="block-size: 120vh"><input></section>' +
        '<section id="b-chk" style="block-size: 40px"><input></section>' +
        '<section id="b-dis" style="block-size: 120vh"><input></section></form></div>';
      const scrolling = 'style="block-size: 80vh; overflow-y: auto"';
      if (where === "its own tree") {
        host.innerHTML = `<div id="b-box" ${scrolling}>${inner}</div>`;
      } else {
        host.innerHTML = `<settings-test-pane>${inner}</settings-test-pane>`;
        const pane = host.querySelector("settings-test-pane") as HTMLElement;
        pane.attachShadow({ mode: "open" }).innerHTML =
          `<div id="b-box" ${scrolling}><slot></slot></div>`;
      }
      const box = (host.querySelector("#b-box") ??
        host
          .querySelector("settings-test-pane")
          ?.shadowRoot?.getElementById("b-box")) as HTMLElement;
      const links = [...host.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
      enhanceSettings(host.querySelector("form") as HTMLFormElement, { signal: life.signal });
      const pressed = await pressChecks(links, box.getBoundingClientRect().top, box);
      await scrollHome(document.getElementById("b-con") as HTMLElement, box);
      const current = links.findIndex((l) => l.hasAttribute("aria-current"));
      expect([pressed, current]).toEqual([1, 0]);
    },
  );

  it("keeps a short category pressed during another press's smooth glide the other way", async () => {
    const host = document.createElement("div");
    host.innerHTML =
      '<div class="cp-settings"><nav class="cp-settings-nav"><ul class="cp-list">' +
      row("Connections", "#b-con") +
      row("Checks", "#b-chk") +
      row("Display", "#b-dis") +
      row("More", "#b-more") +
      '</ul></nav><form><section id="b-con" style="block-size: 120vh"><input></section>' +
      '<section id="b-chk" style="block-size: 40px"><input></section>' +
      '<section id="b-dis" style="block-size: 120vh"><input></section>' +
      '<section id="b-more" style="block-size: 300vh"><input></section></form></div>';
    document.body.append(host);
    const links = [...host.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    driveScrolls();
    enhanceSettings(host.querySelector("form") as HTMLFormElement, { signal: life.signal });
    route(links);
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    const at = (id: string): number =>
      (document.getElementById(id) as HTMLElement).getBoundingClientRect().top + scrollY;
    const checks = Math.round(at("b-chk"));
    links[3]?.click();
    // The glide toward More is past Checks' place and short of More's.
    frameTo(checks + 200);
    expect(checks + 200).toBeLessThan(at("b-more"));
    links[1]?.click();
    // Firefox moves a running glide one more frame toward its old place
    // before the new jump starts, past where the new jump set out from.
    frameTo(checks + 210);
    expect(current()).toBe(1);
    frameTo(checks + 100);
    frameTo(checks);
    land();
    // Display fills the band below Checks, which is too short to reach it.
    await reported(document.getElementById("b-dis") as HTMLElement);
    expect([scrollY, current()]).toEqual([checks, 1]);
  });

  it.each([
    ["zoom: 1.5", "down", 1.5, 16],
    ["zoom: 1.5", "up", 1.5, 16],
    ["zoom: 0.8", "down", 0.8, 16],
    ["zoom: 0.8", "up", 0.8, 16],
    // WebKit divides the section's scroll-margin by a transform's scale (16px
    // lands at 12.8), so this case leaves the margin out.
    ["transform: scale(1.25)", "down", 1.25, 0],
    ["transform: scale(1.25)", "up", 1.25, 0],
  ])(
    "keeps a pressed short category in a scrolling box under %s, %sward",
    async (rule, dir, scale, margin) => {
      const { box, links } = short(
        '<div style="position: fixed; inset: 0"><div class="cp-settings" style="block-size: 400px; overflow-y: auto; ' +
          `border-top: 10px solid; scroll-padding-top: 24px; ${rule}"></div></div>`,
      );
      (document.getElementById("b-chk") as HTMLElement).style.scrollMarginTop =
        `${String(margin)}px`;
      if (dir === "up") {
        await jumpTo(box, box.scrollHeight);
      }
      // The border, the box's padding and the section's margin, all scaled.
      const want = box.getBoundingClientRect().top + (10 + 24 + margin) * scale;
      expect(await pressChecks(links, want, box)).toBe(1);
    },
  );

  it.each([
    ["48px", 1.5, 0, "down"],
    ["48px", 1.5, 0, "up"],
    ["48px", 0.8, 16, "down"],
    ["48px", 0.8, 16, "up"],
    ["calc(10% + 8px)", 1.5, 8, "down"],
    ["calc(10% + 8px)", 1.5, 8, "up"],
  ])(
    "keeps a pressed short category through a jump under the root's scroll-padding-top %s and zoom %s, its margin %spx, %sward",
    async (padding, zoom, margin, dir) => {
      const root = document.documentElement;
      // The scrollport in screen pixels, which a zoom on the root leaves as it is.
      const port = root.clientHeight;
      root.style.zoom = String(zoom);
      root.style.scrollPaddingTop = padding;
      const { links } = short('<div class="cp-settings"></div>');
      const checks = document.getElementById("b-chk") as HTMLElement;
      // Short enough to rest above the band, so only the hold marks it.
      checks.style.blockSize = "20px";
      checks.style.scrollMarginTop = `${String(margin)}px`;
      if (dir === "up") {
        await jumpTo(window, root.scrollHeight);
      }
      // The root's lengths scale by its zoom; 10% of the scrollport does not.
      const want = padding === "48px" ? (48 + margin) * zoom : port * 0.1 + (8 + margin) * zoom;
      expect(await pressChecks(links, want, window)).toBe(1);
    },
  );

  it.each(["down", "up"])(
    "keeps a pressed short category through a jump under the root's scroll-padding-top 48px and transform: scale(1.25), %sward",
    async (dir) => {
      const root = document.documentElement;
      root.style.transform = "scale(1.25)";
      root.style.transformOrigin = "0 0";
      root.style.scrollPaddingTop = "48px";
      const { links } = short('<div class="cp-settings"></div>');
      (document.getElementById("b-chk") as HTMLElement).style.blockSize = "20px";
      if (dir === "up") {
        await jumpTo(window, root.scrollHeight);
      }
      // A transform, unlike a zoom, leaves the root's scroll-padding as written.
      expect(await pressChecks(links, 48, window)).toBe(1);
    },
  );

  it.each([
    ["short", 1 / 6],
    ["back to the top", 0],
  ])("ends the hold when the person's scroll stops the press's jump %s", async (_, share) => {
    const { form, links } = page(true);
    driveScrolls();
    enhanceSettings(form, { signal: life.signal });
    route(links);
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    const end = pageEnd();
    const stop = Math.round(end * share);
    links[2]?.click();
    frameTo(end / 2);
    // The person's own scroll, a wheel's or a drag's, takes the page back
    // and stops there.
    frameTo(stop);
    land();
    // Connections is 120vh tall, so it fills the band at any scroll under 80vh.
    await reported(document.getElementById("s-con") as HTMLElement);
    expect([scrollY, stop < innerHeight * 0.8, current()]).toEqual([stop, true, 0]);
  });

  it("carries a pressed category's hold to its new link when update replaces the links", async () => {
    const { form, nav, links } = page(true);
    const s = enhanceSettings(form, { signal: life.signal });
    await holdLast(links);
    // At the page's end this press scrolls nothing, so it is held at once.
    links[2]?.click();
    await new Promise(requestAnimationFrame);
    await task();
    const ul = nav.querySelector("ul") as HTMLElement;
    ul.innerHTML =
      row("Connections", "#s-con") + row("Checks", "#s-chk") + row("Display", "#s-dis");
    s.update();
    const fresh = [...nav.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    const current = (): number => fresh.findIndex((l) => l.hasAttribute("aria-current"));
    expect(current()).toBe(2);
    dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    await scrollHome(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
  });

  it("carries the hold through an app that renders its categories again on hashchange", async () => {
    const { form, nav } = page(true);
    const s = enhanceSettings(form, { signal: life.signal });
    const ul = nav.querySelector("ul") as HTMLElement;
    addEventListener(
      "hashchange",
      () => {
        ul.innerHTML =
          row("Connections", "#s-con") + row("Checks", "#s-chk") + row("Display", "#s-dis");
        s.update();
      },
      { signal: life.signal },
    );
    history.replaceState(null, "", location.pathname + location.search);
    const rebuilt = new Promise((resolve) => {
      addEventListener("hashchange", resolve, { once: true, signal: life.signal });
    });
    const landed = ends(window);
    nav.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")[2]?.click();
    await Promise.all([rebuilt, landed]);
    await reported(document.getElementById("s-chk") as HTMLElement);
    const fresh = [...nav.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    const current = (): number => fresh.findIndex((l) => l.hasAttribute("aria-current"));
    expect(current()).toBe(2);
    dispatchEvent(new PointerEvent("pointerdown"));
    await scrollHome(document.getElementById("s-con") as HTMLElement);
    expect(current()).toBe(0);
  });

  it.each([
    ["shortens the page under it", [1, 2], [null, "location"]],
    ["lengthens the page above it", [0, 3, 1, 2], [null, null, null, "location"]],
  ] as const)(
    "keeps a pressed category through its jump when update %s",
    async (_, rows, marks) => {
      const { form, nav, links } = page(true);
      driveScrolls();
      const s = enhanceSettings(form, { signal: life.signal });
      route(links);
      const names = ["Connections", "Checks", "Display", "Account"];
      const ids = ["#s-con", "#s-chk", "#s-dis", "#s-acc"];
      // Display's jump ends at the page's end. Before its first scroll the
      // app renders its rows again, so the page ends elsewhere than planned.
      const planned = pageEnd();
      links[2]?.click();
      (nav.querySelector("ul") as HTMLElement).innerHTML = rows
        .map((i) => row(names[i] ?? "", ids[i] ?? ""))
        .join("");
      s.update();
      const end = pageEnd();
      expect(Math.abs(end - planned)).toBeGreaterThan(1);
      frameTo(end / 2);
      frameTo(end);
      land();
      await reported(document.getElementById("s-chk") as HTMLElement);
      const fresh = [...nav.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
      expect(fresh.map((l) => l.getAttribute("aria-current"))).toEqual(marks);
    },
  );

  it("ends the hold when update removes the pressed category, and marks the section in view", async () => {
    const { form, nav, links } = page(true);
    const s = enhanceSettings(form, { signal: life.signal });
    await holdLast(links);
    const ul = nav.querySelector("ul") as HTMLElement;
    ul.innerHTML = row("Connections", "#s-con") + row("Checks", "#s-chk");
    s.update();
    const fresh = [...nav.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    // update observes the sections again, and the band reports them anew.
    await reported(document.getElementById("s-chk") as HTMLElement);
    expect(fresh.map((l) => l.getAttribute("aria-current"))).toEqual([null, "location"]);
  });

  it("marks the section in view as soon as a small scroll ends the hold", async () => {
    const { form, links } = page(true);
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    await holdLast(links);
    expect(current()).toBe(2);
    const moved = new Promise((r) => {
      addEventListener("scroll", r, { once: true });
    });
    dispatchEvent(new WheelEvent("wheel", { deltaY: -30 }));
    scrollBy(0, -30);
    await moved;
    await task();
    // Checks still fills the band, so no section crosses its edge.
    expect(current()).toBe(1);
  });

  it("leaves the current category to a router that marks it page, one section shown at a time", async () => {
    const { form, links } = page(true);
    links[0]?.setAttribute("aria-current", "page");
    for (const link of links) {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        for (const other of links) {
          const section = document.getElementById(other.hash.slice(1)) as HTMLElement;
          section.hidden = other !== link;
          if (other === link) {
            other.setAttribute("aria-current", "page");
          } else {
            other.removeAttribute("aria-current");
          }
        }
      });
    }
    enhanceSettings(form, { signal: life.signal });
    const currents = (): (string | null)[] => links.map((l) => l.getAttribute("aria-current"));
    // With no press held, the band's report of another section leaves the
    // router's mark.
    const checks = document.getElementById("s-chk") as HTMLElement;
    await jumpTo(window, checks.getBoundingClientRect().top + scrollY);
    await reported(checks);
    expect(currents()).toEqual(["page", null, null]);
    links[1]?.click();
    expect(currents()).toEqual([null, "page", null]);
    // Checks, the one section shown, fills the band.
    await reported(document.getElementById("s-chk") as HTMLElement);
    expect(currents()).toEqual([null, "page", null]);
  });

  it("reads the categories again on update and removes what it made when its signal ends", () => {
    const { form, fields, nav, links } = page();
    const s = enhanceSettings(form, { signal: life.signal });
    s.paint([fields[3] as Element]);
    nav.querySelector("ul")?.insertAdjacentHTML("beforeend", row("Alerts", "#s-dis"));
    s.update();
    const select = nav.querySelector("select") as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toEqual([
      "Connections",
      "Checks",
      "Display, unsaved changes",
      "Alerts",
    ]);
    life.abort();
    expect(nav.querySelector(".cp-field")).toBeNull();
    expect(dots(links)).toEqual(["", "", ""]);
  });

  it("finds a category's section in the form's shadow root", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML =
      '<div class="cp-settings"><nav class="cp-settings-nav"><ul class="cp-list">' +
      row("Connections", "#s-con") +
      row("Checks", "#s-chk") +
      '</ul></nav><form><section id="s-con"><input></section><section id="s-chk"><input></section></form></div>';
    const form = shadow.querySelector("form") as HTMLFormElement;
    const links = [...shadow.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    enhanceSettings(form, { signal: life.signal }).paint([
      shadow.querySelectorAll("input")[1] as Element,
    ]);
    expect(dots(links)).toEqual(["", "Checks, unsaved changes"]);
  });

  it("follows a scroller in the form's shadow root: the press's own jump keeps the hold, a later scroll ends it", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const tall = ' style="min-block-size: 120vh"';
    shadow.innerHTML =
      '<div class="cp-settings" style="block-size: 80vh; overflow-y: auto"><nav class="cp-settings-nav"><ul class="cp-list">' +
      row("Connections", "#s-con", ' aria-current="location"') +
      row("Checks", "#s-chk") +
      row("Display", "#s-dis") +
      `</ul></nav><form><section id="s-con"${tall}><input></section>` +
      `<section id="s-chk"${tall}><input></section><section id="s-dis"><input></section></form></div>`;
    const scroller = shadow.querySelector(".cp-settings") as HTMLElement;
    const form = shadow.querySelector("form") as HTMLFormElement;
    const links = [...shadow.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    for (const link of links) {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        shadow.getElementById(link.hash.slice(1))?.scrollIntoView();
      });
    }
    enhanceSettings(form, { signal: life.signal });
    const current = (): number => links.findIndex((l) => l.hasAttribute("aria-current"));
    const landed = ends(scroller);
    links[2]?.click();
    await landed;
    await reported(shadow.getElementById("s-chk") as HTMLElement);
    expect([current(), scroller.scrollTop > 0]).toEqual([2, true]);
    await scrollHome(shadow.getElementById("s-con") as HTMLElement, scroller);
    expect(current()).toBe(0);
  });

  it("finds a section whose fragment does not percent-decode whole, as the browser does", () => {
    const { form, nav, fields } = page();
    nav
      .querySelector("ul")
      ?.insertAdjacentHTML("beforeend", row("Offers", "#50%-off") + row("Sale", "#50% off"));
    form.insertAdjacentHTML(
      "beforeend",
      '<section id="50%-off"><input name="rate"></section><section id="50% off"><input name="sale"></section>',
    );
    const s = enhanceSettings(form, { signal: life.signal });
    const links = [...nav.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
    expect(links[4]?.hash).toBe("#50%%20off");
    s.paint([
      form.querySelector('[name="rate"]') as Element,
      form.querySelector('[name="sale"]') as Element,
      fields[1] as Element,
    ]);
    expect(dots(links)).toEqual([
      "",
      "Checks, unsaved changes",
      "",
      "Offers, unsaved changes",
      "Sale, unsaved changes",
    ]);
  });

  it("keeps the current category through a modified or non-primary press, which opens the link elsewhere", () => {
    const { form, links } = page();
    enhanceSettings(form, { signal: life.signal });
    const target = links[2] as HTMLAnchorElement;
    target.addEventListener("click", (e) => {
      e.preventDefault();
    });
    for (const init of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
    }
    expect(links.map((l) => l.getAttribute("aria-current"))).toEqual(["location", null, null]);
    target.click();
    expect(links.map((l) => l.getAttribute("aria-current"))).toEqual([null, null, "location"]);
  });

  it("throws without a settings nav", () => {
    const form = document.createElement("form");
    expect(() => enhanceSettings(form)).toThrow(TypeError);
  });
});

describe("enhanceSettings on the unsaved-changes guard", () => {
  const type = (field: HTMLInputElement, value: string): void => {
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const options = (nav: HTMLElement): string[] =>
    [...(nav.querySelector("select") as HTMLSelectElement).options].map((o) => o.text);

  function guarded(): ReturnType<typeof page> & {
    guard: ReturnType<typeof guardChanges>;
    count: () => string | null | undefined;
  } {
    const p = page();
    const settings = enhanceSettings(p.form, { signal: life.signal });
    const guard = guardChanges(p.form, { onChange: settings.paint, signal: life.signal });
    settings.paint(guard.changes());
    return { ...p, guard, count: () => p.bar.querySelector('[data-part="count"]')?.textContent };
  }

  it("paints what the guard reports as the person types, and Discard clears it", async () => {
    const { bar, nav, fields, links, count } = guarded();
    expect(bar.hidden).toBe(true);
    type(fields[1] as HTMLInputElement, "45");
    type(fields[3] as HTMLInputElement, "dark");
    await vi.waitFor(() => {
      expect([bar.hidden, count()]).toEqual([false, "2 unsaved changes"]);
    });
    expect(dots(links)).toEqual(["", "Checks, unsaved changes", "Display, unsaved changes"]);
    expect(options(nav)).toEqual([
      "Connections",
      "Checks, unsaved changes",
      "Display, unsaved changes",
    ]);
    (bar.querySelector('[type="reset"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(bar.hidden).toBe(true);
    });
    expect(dots(links)).toEqual(["", "", ""]);
    expect(options(nav)).toEqual(["Connections", "Checks", "Display"]);
  });

  it("keeps the bar through Save changes' cycle, then shows only what was typed during the save", async () => {
    const { form, bar, fields, links, guard, count } = guarded();
    const button = bar.querySelector('[type="submit"]') as HTMLButtonElement;
    button.innerHTML = '<span class="cp-roll">Save changes</span>';
    const rested = vi.fn();
    const save = enhanceConfirm(button, {
      busy: "Saving…",
      done: "Saved",
      onRest: rested,
      signal: life.signal,
    });
    type(fields[1] as HTMLInputElement, "45");
    await vi.waitFor(() => {
      expect(count()).toBe("1 unsaved change");
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { promise, resolve: answer } = Promise.withResolvers<undefined>();
    const done = save.run(() => promise);
    await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyDelay);
    type(fields[3] as HTMLInputElement, "dark");
    await vi.advanceTimersByTimeAsync(0);
    expect(count()).toBe("2 unsaved changes");
    guard.saved({ every: "45" });
    answer(undefined);
    await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyMin);
    await done;
    expect([bar.hidden, button.getAttribute("data-async-status")]).toEqual([false, "success"]);
    expect(dots(links)).toEqual(["", "", "Display, unsaved changes"]);
    await vi.advanceTimersByTimeAsync(ASYNC_TIMING.successHold - 1);
    expect(rested).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(rested).toHaveBeenCalledOnce();
    vi.useRealTimers();
    expect([bar.hidden, count()]).toEqual([false, "1 unsaved change"]);
    expect(form.querySelector<HTMLInputElement>('[name="every"]')?.defaultValue).toBe("45");
    guard.saved();
    await vi.waitFor(() => {
      expect(bar.hidden).toBe(true);
    });
    expect(dots(links)).toEqual(["", "", ""]);
  });

  it("paints again when the latest values come in, keeping the person's change", async () => {
    const { bar, fields, links, guard, count } = guarded();
    type(fields[1] as HTMLInputElement, "45");
    await vi.waitFor(() => {
      expect(count()).toBe("1 unsaved change");
    });
    expect(guard.rebase({ url: "http://sonarr:8989", every: "60", theme: "light" })).toBe(1);
    expect([bar.hidden, count()]).toEqual([false, "1 unsaved change"]);
    expect(dots(links)).toEqual(["", "Checks, unsaved changes", ""]);
    expect((fields[0] as HTMLInputElement).value).toBe("http://sonarr:8989");
    guard.discard();
    await vi.waitFor(() => {
      expect(bar.hidden).toBe(true);
    });
    expect((fields[1] as HTMLInputElement).value).toBe("60");
  });
});

describe("a narrow settings nav", () => {
  useSystemSheet();

  afterEach(async () => {
    await frame.viewport(1280, 720);
  });

  const LIST = '<ul class="cp-list"><li>General</li></ul>';
  const FIELD = '<div class="cp-field"></div>';

  it.each([
    ["after", LIST + FIELD],
    ["before", FIELD + LIST],
  ])("swaps its links for a select %s them, and keeps them with no select", async (_, inner) => {
    await frame.viewport(390, 800);
    const nav = (html: string): HTMLElement =>
      build(`<div class="cp-settings"><nav class="cp-settings-nav">${html}</nav></div>`);
    expect(getComputedStyle(q(nav(inner), ".cp-list")).display).toBe("none");
    expect(getComputedStyle(q(nav(LIST), ".cp-list")).display).toBe("flex");
  });

  it("swaps its links as a select is added before them, and back as it is removed", async () => {
    await frame.viewport(390, 800);
    const nav = q(
      build(`<div class="cp-settings"><nav class="cp-settings-nav">${LIST}</nav></div>`),
      ".cp-settings-nav",
    );
    const links = (): string => getComputedStyle(q(nav, ".cp-list")).display;
    expect(links()).toBe("flex");
    nav.insertAdjacentHTML("afterbegin", FIELD);
    expect(links()).toBe("none");
    nav.append(q(nav, ".cp-field"));
    expect(links()).toBe("none");
    q(nav, ".cp-field").remove();
    expect(links()).toBe("flex");
  });
});
