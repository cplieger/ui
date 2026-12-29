/**
 * nav-feedback.ts — the gallery's wiring for the navigation and feedback
 * cards that run on the library: the header's status demo, the jump field,
 * the content tabs, the accordion, the toasts in and away from the page,
 * the notification ask, the status chip that changes, and the look of the
 * frames that show the bottom bar.
 */

import { announce, installAnnouncer } from "@cplieger/ui/announce";
import { flashChip } from "@cplieger/ui/chip";
import { enhanceCombobox } from "@cplieger/ui/combobox";
import { createHeaderStatus, type StatusModel, type StatusWork } from "@cplieger/ui/header-status";
import { askNotifications } from "@cplieger/ui/notifications";
import { enhanceShortcuts } from "@cplieger/ui/shortcuts";
import { enhanceTabs } from "@cplieger/ui/tabs";
import {
  closeToasts,
  toast,
  type ToastHandle,
  type ToastKind,
  type ToastOptions,
} from "@cplieger/ui/toast";

installAnnouncer();

// The header's search button and Ctrl K take the reader to the page's
// search, the jump field; ? lists the key.
const jump = document.getElementById("jump-in");
const navKeys = document.getElementById("nav-keys");
if (jump !== null) {
  const search = (): void => {
    jump.focus();
  };
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-demo-search]")) {
    button.addEventListener("click", search);
  }
  if (navKeys instanceof HTMLDialogElement) {
    enhanceShortcuts(
      [{ keys: "Mod+K", label: "Search the library", group: "Anywhere", run: search }],
      {
        list: navKeys,
      },
    );
  }
}

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-status-demo]")) {
  const card = button.closest(".card");
  const pill = card?.querySelector<HTMLButtonElement>("button.cp-header-status");
  const panel = card?.querySelector<HTMLElement>(".cp-status-panel");
  if (pill === null || pill === undefined || panel === null || panel === undefined) {
    continue;
  }
  const minutes = (n: number): number => Date.now() - n * 60_000;
  const quiet: StatusModel = {
    conditions: [],
    work: [],
    next: "Next full check at 03:00",
    recent: [{ id: "answered", words: "Sonarr and Radarr answered", at: minutes(2) }],
  };
  const scan = (id: string, title: string, value: number, max: number): StatusWork => ({
    id,
    title,
    value,
    max,
  });
  // The module turns a lost stream offline after `offlineAfter`; at 0 the
  // Offline step shows at once.
  const status = createHeaderStatus({ button: pill, panel }, { offlineAfter: 0 });
  const steps: (() => void)[] = [
    () => {
      status.update(quiet);
      status.connection("live");
    },
    () => {
      status.update({
        ...quiet,
        work: [
          scan("sonarr", "Scanning Sonarr", 12, 40),
          scan("radarr", "Scanning Radarr", 3, 25),
          scan("full", "Full check", 3, 8),
        ],
      });
    },
    () => {
      status.update({
        ...quiet,
        conditions: [
          {
            id: "nyaa",
            level: "warning",
            title: "The Nyaa indexer is slow",
            reasons: ["Its answers take 8 seconds"],
            since: minutes(10),
          },
        ],
      });
    },
    () => {
      status.update({
        ...quiet,
        conditions: [
          {
            id: "sonarr",
            level: "problem",
            title: "Sonarr rejected the API key",
            reasons: ["It answers 401 Unauthorized"],
            since: minutes(30),
          },
          {
            id: "seadex",
            level: "problem",
            title: "SeaDex is not answering",
            since: minutes(5),
          },
        ],
        work: [scan("full", "Full check", 3, 8)],
      });
    },
    () => {
      status.connection("lost");
    },
  ];
  steps[0]?.();
  let at = 0;
  button.addEventListener("click", () => {
    at = (at + 1) % steps.length;
    steps[at]?.();
  });
}

for (const row of document.querySelectorAll<HTMLElement>("[data-jump]")) {
  const input = row.querySelector<HTMLInputElement>("input");
  const popup = document.getElementById(row.dataset["jump"] ?? "");
  if (input === null || popup === null) {
    continue;
  }
  const listbox = popup.querySelector<HTMLElement>('[role="listbox"]');
  const empty = popup.querySelector<HTMLElement>(".cp-empty");
  if (listbox === null || empty === null) {
    continue;
  }
  const options = [...listbox.querySelectorAll<HTMLElement>('[role="option"]')];
  const matches = (): HTMLElement[] => options.filter((o) => !o.hidden);
  const open = (option: HTMLElement): void => {
    input.value = option.querySelector("strong")?.textContent ?? "";
    toast({ kind: "info", title: `Opened ${input.value}` });
  };
  const combobox = enhanceCombobox(input, listbox, {
    popup,
    empty,
    anchor: row,
    autoActivate: true,
    settle: 500,
    onQuery: (text) => {
      const q = text.trim().toLowerCase();
      for (const o of options) {
        o.hidden = q !== "" && !o.textContent.toLowerCase().includes(q);
      }
      empty.textContent = `No entry matches “${text.trim()}”`;
    },
    onAccept: open,
    onSettle: () => {
      const n = matches().length;
      // The combobox says the no-match line itself as it shows.
      if (n > 0) {
        announce(n > 1 ? `${String(n)} entries` : "1 entry");
      }
    },
  });
  row.querySelector("[data-jump-go]")?.addEventListener("click", () => {
    const first = matches()[0];
    if (first !== undefined && input.value.trim() !== "") {
      open(first);
      return;
    }
    input.focus();
    combobox.refresh();
  });
}

// data-tabs="manual" marks panels that load once chosen: each choice loads
// its panel again, as an app that fetches it would.
const load = (tab: HTMLElement, panel: HTMLElement | null): void => {
  if (panel === null) {
    return;
  }
  panel.setAttribute("aria-busy", "true");
  panel.textContent = "Loading…";
  setTimeout(() => {
    panel.removeAttribute("aria-busy");
    panel.textContent = `${tab.textContent.trim()}: loaded when selected.`;
  }, 500);
};
for (const list of document.querySelectorAll<HTMLElement>(".cp-tabs[data-tabs]")) {
  enhanceTabs(
    list,
    list.dataset["tabs"] === "manual" ? { activation: "manual", onSelect: load } : {},
  );
}

for (const mode of document.querySelectorAll<HTMLElement>("[data-accordion-mode]")) {
  const accordion = document.getElementById(mode.dataset["accordionMode"] ?? "");
  if (accordion === null) {
    continue;
  }
  const sections = [...accordion.querySelectorAll("details")];
  const group = sections[0]?.getAttribute("name") ?? accordion.id;
  mode.addEventListener("change", (e) => {
    const one = e.target instanceof HTMLInputElement && e.target.value === "one";
    for (const d of sections) {
      d.name = one ? group : "";
    }
  });
}

const PRESETS: Record<ToastKind, ToastOptions> = {
  info: { title: "The next check starts at 14:30" },
  success: { kind: "success", title: "Saved", body: "The next check uses the new interval." },
  warning: {
    kind: "warning",
    title: "AniList is slow to answer",
    body: "Verdicts may be up to an hour old.",
  },
  danger: {
    kind: "danger",
    title: "Sonarr refused the API key",
    body: "Paste a new key in Settings, then Sources.",
  },
};
const isKind = (k: string | undefined): k is ToastKind =>
  k !== undefined && Object.hasOwn(PRESETS, k);
for (const button of document.querySelectorAll<HTMLElement>("[data-toast-kind]")) {
  button.addEventListener("click", () => {
    const kind = button.dataset["toastKind"];
    if (isKind(kind)) {
      toast(PRESETS[kind]);
    }
  });
}
document.querySelector("[data-toast-undo]")?.addEventListener("click", () => {
  toast({
    kind: "success",
    title: "3 entries removed",
    actions: [{ label: "Undo", run: () => toast({ title: "3 entries restored" }) }],
  });
});
document.querySelector("[data-toast-sticky]")?.addEventListener("click", () => {
  toast({
    kind: "warning",
    title: "Radarr is offline",
    body: "Changes wait until it answers again.",
    sticky: true,
  });
});
document.querySelector("[data-toast-busy]")?.addEventListener("click", () => {
  let done = 0;
  const working = (): ToastOptions => ({
    title: `Checking ${String(done)} of 412 entries…`,
    busy: true,
    actions: [
      { label: "Open", keep: true, run: () => announce("Opening the check") },
      { label: "Cancel", run: () => clearInterval(tick) },
    ],
  });
  const check = toast(working());
  const tick = setInterval(() => {
    done = Math.min(412, done + 103);
    if (done < 412) {
      check.update(working());
      return;
    }
    clearInterval(tick);
    check.update({
      kind: "success",
      title: "Check finished",
      body: "33 entries have a better release.",
    });
  }, 600);
});

// The demo reaches the browser only while its Browser notifications switch is on.
const delivered = (): "browser-or-page" | "page" =>
  document.querySelector<HTMLInputElement>("[data-notify-ask]")?.checked === true
    ? "browser-or-page"
    : "page";
const finished = (title: string, body: string): ToastOptions => ({
  kind: "success",
  title,
  body,
  subject: "check",
  surface: delivered(),
  open: () => announce("Opening the check"),
});
// The demo's browser notification, so turning the switch off takes it back.
// A raise that fell back to the page by then stays: the person sees it there.
let raised: ToastHandle | undefined;
const keep = (handle: ToastHandle): void => {
  raised = handle.shown === "browser" ? handle : undefined;
};
document.querySelector("[data-toast-away]")?.addEventListener("click", () => {
  setTimeout(() => {
    keep(toast(finished("Check finished", "33 entries have a better release.")));
  }, 5000);
});
document.querySelector("[data-toast-again]")?.addEventListener("click", () => {
  keep(toast(finished("Check finished again", "34 entries have a better release.")));
});
document.querySelector("[data-toast-close]")?.addEventListener("click", () => {
  raised = undefined;
  void closeToasts("check");
});

// A browser asks for notifications on an HTTPS page alone, and the gallery is
// served over HTTP from this machine, so its page reads as one.
if (location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname)) {
  Object.defineProperty(globalThis, "origin", {
    value: location.origin.replace(/^http:/, "https:"),
    configurable: true,
  });
}

const NOTIFY_HINTS = {
  granted: "Toasts reach this browser while you are away from the page.",
  denied: "This browser blocks notifications from this page. Allow them in its site settings.",
  default: "The browser gave no answer. Turn this on to ask again.",
  unsupported: "This browser cannot show notifications.",
  insecure: "Notifications need a secure page: open this one over HTTPS.",
} as const;
const notify = document.querySelector<HTMLInputElement>("[data-notify-ask]");
const notifyHelp = document.getElementById("t-notify-help");
if (notify !== null && notifyHelp !== null) {
  let presses = 0;
  notify.addEventListener("click", (event) => {
    const press = ++presses;
    if (!notify.checked) {
      if (raised?.shown === "browser") {
        raised.dismiss();
      }
      raised = undefined;
    }
    if (notify.checked) {
      void askNotifications(event).then((answer) => {
        if (press !== presses) {
          return;
        }
        notify.checked = answer === "granted";
        notifyHelp.textContent = NOTIFY_HINTS[answer];
        if (answer !== "granted") {
          announce(NOTIFY_HINTS[answer]);
        }
      });
    }
  });
}

const CHIP_STATES = [
  { tone: "success", icon: "check", word: "Up" },
  { tone: "warning", icon: "clock", word: "Slow" },
  { tone: "danger", icon: "x", word: "Down" },
] as const;

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-chip-next]")) {
  const chip = button.closest(".card")?.querySelector<HTMLElement>("[data-chip-demo]");
  const icon = chip?.querySelector<HTMLElement>(".cp-icon");
  const word = icon?.nextElementSibling;
  if (!chip || !icon || !word) {
    continue;
  }
  let at = 0;
  button.addEventListener("click", () => {
    at = (at + 1) % CHIP_STATES.length;
    const next = CHIP_STATES[at] ?? CHIP_STATES[0];
    chip.dataset["tone"] = next.tone;
    icon.dataset["cpIcon"] = next.icon;
    word.textContent = next.word;
    flashChip(chip);
    announce(next.word);
  });
}
