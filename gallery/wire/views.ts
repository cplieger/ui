/**
 * views.ts — the gallery's wiring for the view cards that run on the
 * library: the list and detail, routed by the page's hash, the splitter
 * between two panes, and the video preview whose caption offset the signed
 * stepper sets.
 */

import { type DetailOpenEvent, enhanceListDetail } from "@cplieger/ui/list-detail";
import { enhanceSplitter } from "@cplieger/ui/splitter";
import { enhanceTabs } from "@cplieger/ui/tabs";
import { enhanceVideo } from "@cplieger/ui/video";

import { routeListDetail } from "./route.js";

const split = document.querySelector<HTMLElement>("[data-splitter-demo]");
const side = document.getElementById("splitter-side");
const handle = split?.querySelector<HTMLElement>(".cp-splitter");
if (split != null && side !== null && handle != null) {
  const MIN = 96;
  const width = (px: number | null): void => {
    split.toggleAttribute("data-closed", px === 0);
    if (px === null) {
      split.style.removeProperty("--g-split-side");
    } else {
      split.style.setProperty("--g-split-side", `${String(px)}px`);
    }
  };
  // The handle's negative margins leave it a line's width of the row.
  const share = (): number => {
    const box = getComputedStyle(handle);
    return handle.offsetWidth + parseFloat(box.marginLeft) + parseFloat(box.marginRight);
  };
  const splitter = enhanceSplitter(handle, {
    orientation: "vertical",
    primary: "before",
    size: () => side.getBoundingClientRect().width,
    span: () => split.clientWidth - share(),
    limits: () => ({ min: MIN, max: Math.max(MIN, split.clientWidth - share() - MIN) }),
    onMove: width,
    onCommit: width,
    onReset: () => {
      width(null);
    },
    valueText: (px) => `${String(Math.round(px))} pixels`,
    collapse: {
      restore: "handle",
      grace: 48,
      onCollapse: (pane) => {
        if (pane === "secondary") {
          return false;
        }
        width(0);
        return true;
      },
    },
  });
  new ResizeObserver(() => {
    splitter.refresh();
  }).observe(split);
}

const pane = document.getElementById("video-preview");
const nudge = document.getElementById("nudge-video-input");
if (pane !== null && nudge instanceof HTMLInputElement) {
  const video = enhanceVideo(pane);
  // The stepper writes a typographic minus, which Number() refuses.
  nudge.addEventListener("change", () => {
    video.offset = Number(nudge.value.replace("\u2212", "-"));
  });
}

const md = document.getElementById("md");
const mdTabs = document.getElementById("md-tabs");
if (md !== null && mdTabs !== null) {
  const rows = [...md.querySelectorAll<HTMLAnchorElement>("a.cp-list-row")];
  // Ids, since list-detail puts a new heading in place for each entry.
  const fill: Record<string, string> = {
    title: "md-title",
    meta: "md-meta",
    episodes: "md-p1",
    subtitles: "md-p2",
  };
  enhanceTabs(mdTabs);
  const current = (): HTMLAnchorElement | undefined => rows.find((r) => r.hash === location.hash);
  const route = routeListDetail({
    names: (hash) => rows.some((r) => r.hash === hash),
    list: "#detail",
    sync: render,
  });
  const detail = enhanceListDetail(md, {
    onDismiss: route.close,
    entry: (key) => rows.find((r) => r.hash === key) ?? null,
  });
  md.addEventListener("detailopen", (e) => {
    const row = rows.find((r) => r.hash === (e as DetailOpenEvent).detail.key);
    for (const [key, id] of Object.entries(fill)) {
      const el = document.getElementById(id);
      if (el !== null) {
        el.textContent = row?.dataset[key] ?? "";
      }
    }
  });
  function render(still: boolean): void {
    const row = current();
    for (const r of rows) {
      if (r === row) {
        r.setAttribute("aria-current", "true");
      } else {
        r.removeAttribute("aria-current");
      }
    }
    if (row === undefined) {
      detail.show(null);
      return;
    }
    if (detail.key === row.hash) {
      return;
    }
    detail.show(row.hash, { still });
  }
  route.start(detail);
}
