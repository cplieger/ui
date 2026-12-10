/**
 * frame.ts — the script of a gallery demo page, a page of its own that a
 * card's link opens, so the library's narrow-width and full-height rules
 * answer its window. It runs the library as an app does and takes the
 * gallery's theme, hue and motion from the query the card's link carries
 * (wire/chrome.ts writes it).
 */

import { installAnchors } from "@cplieger/ui/anchor";
import { installAnnouncer } from "@cplieger/ui/announce";
import { guardChanges } from "@cplieger/ui/form";
import { createHeaderStatus } from "@cplieger/ui/header-status";
import { createIcons } from "@cplieger/ui/icons";
import { installRowActions } from "@cplieger/ui/list-row";
import { enhanceMenu } from "@cplieger/ui/menu";
import { enhancePill } from "@cplieger/ui/pill";
import { enhanceSettings } from "@cplieger/ui/settings";
import { enhanceToggle } from "@cplieger/ui/toggle";

import { emulateMotion } from "./motion.js";

installAnchors();
installAnnouncer();
installRowActions();

const root = document.documentElement;
const icons = createIcons<string>({ base: new URL("icons/svg/", import.meta.url).href });
// In place, so a span keeps its other attributes, such as a toggle's
// data-part="on".
for (const span of document.querySelectorAll<HTMLElement>("[data-cp-icon]")) {
  const image = icons.icon(span.dataset["cpIcon"] ?? "").style.getPropertyValue("--cp-icon-image");
  span.style.setProperty("--cp-icon-image", image);
}

// A value outside each one's set is dropped, so the page keeps its own.
const look = new URLSearchParams(location.search);
const theme = look.get("theme");
if (theme === "light" || theme === "dark") {
  root.dataset["theme"] = theme;
}
const hue = look.get("hue") ?? "";
if (/^\d{1,3}$/.test(hue) && Number(hue) < 360) {
  root.style.setProperty("--cp-accent-h", hue);
  root.style.setProperty("--cp-neutral-h", hue);
}
const motion = look.get("motion");
if (motion === "reduced" || motion === "full") {
  emulateMotion(motion === "reduced");
}

// The header's menus, and its theme toggle: pressed while the page is dark,
// whether a press or the card's link set it.
for (const menu of document.querySelectorAll<HTMLElement>(".cp-header .cp-menu[popover]")) {
  enhanceMenu(menu);
}
for (const button of document.querySelectorAll<HTMLButtonElement>(
  ".cp-toggle[data-kind='theme']",
)) {
  const toggle = enhanceToggle(button, {
    onChange: (dark) => {
      root.dataset["theme"] = dark ? "dark" : "light";
    },
  });
  const show = (): void => {
    const dark = root.dataset["theme"] === "dark";
    if (toggle.on !== dark) {
      toggle.set(dark);
    }
  };
  new MutationObserver(show).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  show();
}

// The bottom bar's selection slides as an app's router moves aria-current.
for (const nav of document.querySelectorAll<HTMLElement>(".cp-header > .cp-nav")) {
  enhancePill(nav);
}

// A press on a destination shows its screen here, where an app would load it.
// Only a screen titled by its current destination is retitled: the not-found
// page has none, and its heading and nav stay as they are.
const heading = document.querySelector("h1");
const current = document.querySelector(".cp-nav-item[aria-current='page'] .cp-nav-label");
const retitle = heading !== null && current !== null && current.textContent === heading.textContent;
for (const item of document.querySelectorAll<HTMLAnchorElement>(".cp-nav-item")) {
  item.addEventListener("click", (e) => {
    e.preventDefault();
    if (!retitle) {
      return;
    }
    for (const other of document.querySelectorAll(".cp-nav-item")) {
      if (other === item) {
        other.setAttribute("aria-current", "page");
      } else {
        other.removeAttribute("aria-current");
      }
    }
    heading.textContent = item.querySelector(".cp-nav-label")?.textContent ?? "";
    heading.focus();
  });
}

// The template's header status, on a quiet model.
const pill = document.querySelector<HTMLButtonElement>("button.cp-header-status");
const panel = document.getElementById("status");
if (pill !== null && panel !== null) {
  const now = Date.now();
  const banner = document.getElementById("urgent");
  const parts = banner === null ? { button: pill, panel } : { button: pill, panel, banner };
  createHeaderStatus(parts).update({
    conditions: [],
    work: [],
    next: "Next scan 03:00",
    recent: [
      { id: "scan", words: "Library scan finished", at: now - 12 * 60_000 },
      { id: "check", words: "Quick check found 2 releases", at: now - 95 * 60_000 },
    ],
    history: { href: "#", label: "Open activity" },
  });
}

for (const form of document.querySelectorAll<HTMLFormElement>(".cp-settings form")) {
  const settings = enhanceSettings(form);
  const guard = guardChanges(form, { onChange: settings.paint });
  settings.paint(guard.changes());
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    guard.saved();
  });
}
