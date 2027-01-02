/**
 * chrome.ts — the gallery's own page chrome, which is no library element:
 * the page controls, the look a demo page link carries, the colour
 * ladders, the phone, tablet and desktop frames, the full-screen preview,
 * and the name of a screen page's main.
 */

import { enhancePill } from "@cplieger/ui/pill";

import { emulateMotion } from "../motion.js";

const root = document.documentElement;
const all = <E extends Element>(selector: string, from: ParentNode = document): E[] => [
  ...from.querySelectorAll<E>(selector),
];
const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = "",
  className = "",
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className !== "") {
    node.className = className;
  }
  return node;
};

const controls = document.querySelector<HTMLElement>(".controls");
if (controls !== null) {
  const control = <E extends HTMLInputElement | HTMLSelectElement>(name: string): E | null =>
    controls.querySelector<E>(`[name="${name}"]`);
  controls.addEventListener("input", (event) => {
    const changed = event.target;
    if (changed instanceof HTMLSelectElement && changed.name === "theme") {
      root.dataset["theme"] = changed.value;
    } else if (changed instanceof HTMLSelectElement && changed.name === "show") {
      // review.ts marks each card; the page's stylesheet shows those chosen.
      root.dataset["show"] = changed.value;
    } else if (changed instanceof HTMLInputElement && changed.name === "motion") {
      emulateMotion(changed.checked);
      // A scripted effect already playing jumps to its end, so the code
      // awaiting `finished` (a glide's shut, a dialog's close) still runs;
      // cancel() would reject it.
      if (changed.checked) {
        for (const a of document.getAnimations()) {
          if (!(a instanceof CSSAnimation || a instanceof CSSTransition)) {
            a.finish();
          }
        }
        for (const n of all(".cp-sparkle, .cp-sparkles")) {
          n.remove();
        }
      }
      // The demo page links carry it (below).
      root.dataset["motion"] = changed.checked ? "reduced" : "full";
    } else if (changed instanceof HTMLInputElement && changed.name === "hue") {
      root.style.setProperty("--cp-accent-h", changed.value);
      root.style.setProperty("--cp-neutral-h", changed.value);
      root.style.removeProperty("--cp-accent-c");
    }
  });
  // The header's toggle and the settings page's appearance write the theme
  // and the accent too.
  new MutationObserver(() => {
    const theme = control<HTMLSelectElement>("theme");
    const hue = control<HTMLInputElement>("hue");
    if (theme !== null) {
      theme.value = root.dataset["theme"] ?? "light";
    }
    const accent = root.style.getPropertyValue("--cp-accent-h").trim();
    if (hue !== null && accent !== "" && hue.value !== accent) {
      hue.value = accent;
      // The range module fills its track on input; a bubbling one would
      // reach the listener above and drop a chosen accent's chroma.
      hue.dispatchEvent(new Event("input"));
    }
  }).observe(root, { attributes: true, attributeFilter: ["data-theme", "style"] });
  // Focus and scrolling stop above the bar, and a focus ring's 4px with them;
  // a form's save bar rests above it (gallery.css).
  const clear = (): void => {
    const under = Math.ceil(innerHeight - controls.getBoundingClientRect().top) + 4;
    root.style.setProperty("scroll-padding-block-end", `${String(under)}px`);
    root.style.setProperty("--g-controls-clear", `${String(under)}px`);
  };
  new ResizeObserver(clear).observe(controls);
  addEventListener("resize", clear);
  // The switch reads the system's setting until it is pressed.
  const motion = control<HTMLInputElement>("motion");
  const system = matchMedia("(prefers-reduced-motion: reduce)");
  const follow = (): void => {
    if (motion !== null && root.dataset["motion"] === undefined) {
      motion.checked = system.matches;
    }
  };
  system.addEventListener("change", follow);
  follow();
}

// A demo page link opens its page in the look the controls set: frame.ts
// reads it from the query.
const demos = all<HTMLAnchorElement>("a[data-demo]");
const carry = (): void => {
  for (const link of demos) {
    const to = new URL(link.href);
    to.search = "";
    to.searchParams.set("theme", root.dataset["theme"] ?? "light");
    const hue = root.style.getPropertyValue("--cp-accent-h").trim();
    if (hue !== "") {
      to.searchParams.set("hue", hue);
    }
    const motion = root.dataset["motion"];
    if (motion !== undefined) {
      to.searchParams.set("motion", motion);
    }
    link.href = to.href;
  }
};
if (demos.length > 0) {
  new MutationObserver(carry).observe(root, {
    attributes: true,
    attributeFilter: ["data-theme", "data-motion", "style"],
  });
  carry();
}

// Each family's twelve steps, with the ink a step takes for words, then the
// solid step under its on-colour.
for (const host of all<HTMLElement>("[data-ladder]")) {
  for (const family of (host.dataset["ladder"] ?? "").split(" ").filter((f) => f !== "")) {
    const row = make("div", "", "g-ladder");
    row.append(make("span", family));
    for (let i = 1; i <= 12; i++) {
      const step = make("span", String(i));
      step.style.background = `var(--cp-${family}-${String(i)})`;
      // Step 8's fill sits between the inks: neither 12 nor on reaches 4.5:1
      // on it in every family and theme, black or white does.
      step.style.color =
        i === 8
          ? `contrast-color(var(--cp-${family}-8))`
          : `var(--cp-${family}-${i >= 9 ? "on" : i >= 6 ? "12" : "11"})`;
      row.append(step);
    }
    const on = make("span", "Aa");
    on.style.background = `var(--cp-${family}-9)`;
    on.style.color = `var(--cp-${family}-on)`;
    on.style.fontWeight = "600";
    row.append(on);
    host.append(row);
  }
}

// A frame is drawn at a phone's, a tablet's or a desktop's width and scaled
// to its card, so its own container queries do what the window's width would.
const WIDTHS = [
  ["Phone", 390],
  ["Tablet", 820],
  ["Desktop", 1280],
] as const;
for (const [n, host] of all<HTMLElement>(".g-shell[data-frame-name]").entries()) {
  const view = host.querySelector<HTMLElement>(".g-shell-view");
  const frame = view?.querySelector<HTMLElement>(".g-shell-page");
  if (view === null || frame === null || frame === undefined) {
    continue;
  }
  const name = host.dataset["frameName"] ?? "";
  frame.setAttribute("role", "img");
  const group = make("div", "", "cp-segmented");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", `${name}: width`);
  let width: number = innerWidth < 600 ? 390 : 1280;
  const fit = (): void => {
    frame.style.setProperty("--w", `${String(width)}px`);
    view.style.setProperty("--s", String(Math.min(1, view.clientWidth / width)));
    frame.setAttribute("aria-label", `${name}, at ${String(width)}px`);
  };
  for (const [label, w] of WIDTHS) {
    const input = make("input");
    input.type = "radio";
    input.name = `frame-${String(n)}`;
    input.value = String(w);
    input.checked = w === width;
    input.addEventListener("change", () => {
      width = w;
      fit();
    });
    const option = make("label");
    option.append(input, `${label}, ${String(w)}px`);
    group.append(option);
  }
  host.prepend(group);
  enhancePill(group);
  new ResizeObserver(fit).observe(view);
  fit();
}

// The button opens its screen over the window in a modal dialog named for
// the app, the screen its one Tab stop, so focus stays in it while it
// covers the page. Escape or a press anywhere closes it, and focus goes
// back to the button; wire/loaders.ts moves its loaders again.
for (const button of all<HTMLButtonElement>("[data-full]")) {
  const screen = button.parentElement?.querySelector<HTMLElement>(".screen");
  if (screen === null || screen === undefined) {
    continue;
  }
  const app = screen.querySelector("strong")?.textContent ?? "App";
  const dialog = document.createElement("dialog");
  dialog.className = "g-full-screen";
  dialog.setAttribute("aria-label", `${app}, full screen`);
  const place = document.createComment("full screen");
  screen.before(place);
  button.after(dialog);
  dialog.addEventListener("close", () => {
    screen.classList.remove("is-full");
    screen.tabIndex = -1;
    screen.removeAttribute("role");
    screen.removeAttribute("aria-label");
    place.after(screen);
    button.focus();
  });
  button.addEventListener("click", () => {
    screen.classList.add("is-full");
    screen.tabIndex = 0;
    screen.setAttribute("role", "region");
    screen.setAttribute("aria-label", app);
    dialog.append(screen);
    dialog.showModal();
    screen.focus();
  });
  dialog.addEventListener("click", () => {
    dialog.close();
  });
}

// The page's skip link moves focus to its main without a new address, which
// a page routed by its fragment would read as leaving its open entry.
for (const skip of all<HTMLAnchorElement>("body > a.cp-skip")) {
  skip.addEventListener("click", (e) => {
    const main = document.getElementById(skip.hash.slice(1));
    if (main !== null) {
      e.preventDefault();
      main.focus();
    }
  });
}

// A screen page's heading is the mounted module's, so its main takes that
// heading's name once the module draws it (build.ts names every other main).
const screenMain = document.querySelector<HTMLElement>("main:not([aria-labelledby], [aria-label])");
if (screenMain !== null) {
  const named = (): boolean => {
    const heading = screenMain.querySelector("h1");
    if (heading === null) {
      return false;
    }
    heading.id ||= "g-title";
    screenMain.setAttribute("aria-labelledby", heading.id);
    return true;
  };
  if (!named()) {
    const drawn = new MutationObserver(() => {
      if (named()) {
        drawn.disconnect();
      }
    });
    drawn.observe(screenMain, { childList: true, subtree: true });
  }
}
