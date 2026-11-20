/**
 * legacy.ts — the gallery's wiring of library modules for its loader cards,
 * the header card's mark and cog, the buttons page's zoom, the settings
 * page's appearance and the overlays page's palette and shortcuts.
 */

import { announce } from "@cplieger/ui/announce";
import { enhanceLoader } from "@cplieger/ui/loader";
import { enhancePalette, type Palette } from "@cplieger/ui/palette";
import { enhanceRovingFocus } from "@cplieger/ui/roving-focus";
import { roll } from "@cplieger/ui/roll";
import { enhanceShortcuts, type Shortcut } from "@cplieger/ui/shortcuts";
import { createTheme, type ThemeChoice } from "@cplieger/ui/theme";
import { toast } from "@cplieger/ui/toast";
import { turn } from "@cplieger/ui/turn";
import { viewTransition } from "@cplieger/ui/view-transition";
import { enhanceWordmark } from "@cplieger/ui/wordmark";

// A loader rests within 5 seconds, so Play again, or opening a screen full
// size, puts back each loader of its card as it was before it moved.
const replays = new Map<Element, () => void>();
for (const button of document.querySelectorAll("[data-replay], [data-full]")) {
  const card = button.closest(".card");
  if (card === null) {
    continue;
  }
  let replay = replays.get(card);
  if (replay === undefined) {
    let shown = [...card.querySelectorAll<HTMLElement>(".cp-loader")];
    const copies = shown.map((l) => l.cloneNode(true) as HTMLElement);
    replay = () => {
      shown = copies.map((copy, n) => {
        const next = copy.cloneNode(true) as HTMLElement;
        shown[n]?.replaceWith(next);
        if (next.hasAttribute("data-random")) {
          enhanceLoader(next);
        }
        return next;
      });
    };
    replays.set(card, replay);
  }
  button.addEventListener("click", replay);
}

for (const loader of document.querySelectorAll<HTMLElement>(".cp-loader[data-random]")) {
  enhanceLoader(loader);
}

for (const wordmark of document.querySelectorAll<HTMLElement>("[data-demo-wordmark]")) {
  enhanceWordmark(wordmark);
}

for (const cog of document.querySelectorAll<HTMLElement>("[data-demo-cog]")) {
  cog.addEventListener("click", () => {
    turn(cog, { by: 1 / 6 });
  });
}

for (const value of document.querySelectorAll<HTMLButtonElement>("[data-demo-zoom]")) {
  const line = value.querySelector<HTMLElement>(".cp-roll");
  const [out, , inn] = value.parentElement?.querySelectorAll("button") ?? [];
  if (line === null || out === undefined || inn === undefined) {
    continue;
  }
  let zoom = 100;
  const to = (next: number): void => {
    const z = Math.min(200, Math.max(50, next));
    if (z === zoom) {
      return;
    }
    roll(line, `${String(z)}%`, { down: z < zoom });
    zoom = z;
    announce(`Zoom ${String(z)}%`);
  };
  out.addEventListener("click", () => {
    to(zoom - 10);
  });
  inn.addEventListener("click", () => {
    to(zoom + 10);
  });
  value.addEventListener("click", () => {
    to(100);
  });
}

// The settings page's theme and accent apply at once, so each new choice is
// also the group's saved state, which a form's reset and its unsaved count
// read from.
const root = document.documentElement;
const pick = (group: HTMLElement, value: string | null): void => {
  for (const radio of group.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    radio.checked = radio.value === value;
    radio.defaultChecked = radio.checked;
  }
  // Setting `checked` fires nothing, and the pill follows a change.
  group.dispatchEvent(new Event("change", { bubbles: true }));
};
const isChoice = (value: string): value is ThemeChoice =>
  value === "light" || value === "dark" || value === "system";

const themes = document.querySelector<HTMLElement>("[data-demo-theme]");
if (themes !== null) {
  const system = themes.querySelector<HTMLElement>("[data-demo-system]");
  const now = (shown: "light" | "dark"): void => {
    if (system !== null) {
      system.textContent = `System (now ${shown})`;
    }
  };
  let stored = root.dataset["theme"] === "dark" ? "dark" : "light";
  const theme = createTheme({
    storageKey: "gallery-theme",
    storage: {
      get: () => stored,
      set: (value) => {
        stored = value;
      },
    },
    onSystemChange: now,
  });
  now(theme.getSystem());
  pick(themes, theme.get());
  themes.addEventListener("change", (event) => {
    const radio = event.target;
    if (
      !(radio instanceof HTMLInputElement) ||
      !isChoice(radio.value) ||
      radio.value === theme.get()
    ) {
      return;
    }
    const choice = radio.value;
    pick(themes, choice);
    if ((choice === "system" ? theme.getSystem() : choice) === theme.resolved()) {
      theme.set(choice);
      return;
    }
    void viewTransition(
      () => {
        theme.set(choice);
      },
      { from: radio.closest("label") ?? radio },
    );
  });
  // The header's toggle and the gallery's controls pin a theme of their own.
  new MutationObserver(() => {
    const shown = root.dataset["theme"];
    if ((shown === "light" || shown === "dark") && shown !== theme.resolved()) {
      theme.set(shown);
      pick(themes, shown);
    }
  }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
}

const accents = document.querySelector<HTMLElement>("[data-demo-accent]");
if (accents !== null) {
  for (const radio of accents.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    const swatch = radio.parentElement?.querySelector<HTMLElement>(".cp-swatch");
    swatch?.style.setProperty("--cp-tone-h", radio.value);
    swatch?.style.setProperty("--cp-tone-c", radio.dataset["chroma"] ?? "");
  }
  accents.addEventListener("change", (event) => {
    const radio = event.target;
    if (!(radio instanceof HTMLInputElement)) {
      return;
    }
    pick(accents, radio.value);
    root.style.setProperty("--cp-accent-h", radio.value);
    root.style.setProperty("--cp-accent-c", radio.dataset["chroma"] ?? "");
  });
  // The gallery's Hue control moves the accent off the choices, or onto one.
  new MutationObserver(() => {
    const hue = root.style.getPropertyValue("--cp-accent-h").trim();
    const chosen = accents.querySelector<HTMLInputElement>("input:checked");
    if (hue !== "" && chosen?.value !== hue) {
      const match = [...accents.querySelectorAll<HTMLInputElement>("input")].find(
        (radio) => radio.value === hue,
      );
      pick(accents, match?.value ?? null);
    }
  }).observe(root, { attributes: true, attributeFilter: ["style"] });
}

// The palette's actions only say what they would do.
const paletteDialog = document.getElementById("palette");
const palette: Palette | null =
  paletteDialog instanceof HTMLDialogElement
    ? enhancePalette(paletteDialog, {
        onRun: (option) => {
          toast({
            kind: "info",
            title: option.querySelector("span:not(.cp-icon)")?.textContent ?? "",
          });
        },
      })
    : null;

const keysList = document.getElementById("keys");
const keyRows = document.querySelector<HTMLElement>("[data-demo-keys-rows]");
if (keysList instanceof HTMLDialogElement && keyRows !== null) {
  const rows = enhanceRovingFocus(keyRows, { items: "a", orientation: "vertical" });
  const map: Shortcut[] = [
    {
      id: "palette-section",
      keys: "g p",
      label: "Go to the command palette",
      group: "Anywhere",
      run: () => {
        location.hash = "#palette-sec";
      },
    },
    { id: "next", keys: "j", label: "Next row", group: "Library", run: () => rows.move(1) },
    {
      id: "previous",
      keys: "k",
      label: "Previous row",
      group: "Library",
      run: () => rows.move(-1),
    },
    {
      id: "select",
      keys: "x",
      label: "Select the row",
      group: "Library",
      run: () => {
        rows.current()?.closest(".cp-list-row")?.querySelector("input")?.click();
      },
    },
  ];
  if (palette !== null) {
    map.unshift({
      id: "palette",
      keys: "Mod+K",
      label: "Command palette",
      group: "Anywhere",
      run: () => palette.open(),
    });
  }
  const shortcuts = enhanceShortcuts(map, { list: keysList });
  const on = document.querySelector<HTMLInputElement>("[data-demo-keys-on]");
  on?.addEventListener("change", () => {
    shortcuts.setEnabled(on.checked);
  });
}
