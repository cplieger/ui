/**
 * settings.ts — the gallery's wiring for the forms page's file fields, the
 * upload dialog, Add a source, the pair rows, Reset to default, the
 * settings categories with their unsaved changes, the errors across them,
 * the settings page's form, and its appearance's theme and accent, on the
 * library's modules.
 */

import { enhanceConfirm } from "@cplieger/ui/confirm";
import { enhanceFiles, uploadFile, type UploadResult } from "@cplieger/ui/file";
import {
  clearError,
  guardChanges,
  reportErrors,
  showError,
  type Control,
  type FreshValues,
  type ReportedError,
} from "@cplieger/ui/form";
import { enhanceSettings } from "@cplieger/ui/settings";
import { createTheme, type ThemeChoice } from "@cplieger/ui/theme";
import { toast } from "@cplieger/ui/toast";
import { viewTransition } from "@cplieger/ui/view-transition";

// The gallery's made-up server: every second upload fails once, so the card
// shows Retry.
let sent = 0;
const failing = new Set<File>();
const send = (file: File, signal: AbortSignal): Promise<UploadResult> =>
  new Promise((done) => {
    if (sent++ % 2 === 1) {
      failing.add(file);
    }
    const timer = setTimeout(() => {
      done(
        failing.delete(file) ? { ok: false, message: "The server did not answer." } : { ok: true },
      );
    }, 1500);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
    });
  });

// A file field names its list by data-files and its limit by data-max-size.
// In a dialog, Upload with no file says so on the field, and a dialog's
// data-upload names the list its files upload into, in subflux's words.
for (const input of document.querySelectorAll<HTMLInputElement>("input[type='file'][data-files]")) {
  const list = document.getElementById(input.dataset["files"] ?? "");
  const form = input.form;
  const uploads = document.getElementById(
    form?.closest<HTMLElement>("[data-upload]")?.dataset["upload"] ?? "",
  );
  const files = enhanceFiles(input, {
    ...(list === null ? {} : { list }),
    ...(uploads === null
      ? {}
      : { words: { tooBig: (max) => `Files over ${max} can't be uploaded.` } }),
    maxSize: Number(input.dataset["maxSize"] ?? Infinity),
  });
  const summary = form?.querySelector<HTMLElement>("[data-summary]");
  if (form === null || summary === null || summary === undefined) {
    continue;
  }
  form.addEventListener("submit", (e) => {
    if (files.files.length === 0) {
      e.preventDefault();
      reportErrors(form, [{ field: input, message: "Choose a file to upload." }], {
        summary,
        heading: (n) => `${String(n)} fields need a fix`,
      });
      return;
    }
    if (uploads !== null) {
      for (const file of files.files) {
        uploadFile(uploads, file, send);
      }
    }
  });
}

// Add a source runs the gallery's own checks; the library shows what they
// find, and typed values stay.
const source = document.getElementById("f-summary");
const sourceForm = source?.closest("form");
if (source !== null && sourceForm !== null && sourceForm !== undefined) {
  sourceForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const errors = [...sourceForm.querySelectorAll<Control>("[aria-required='true']")]
      .filter(
        (f) => f.value.trim() === "" || (f.type === "url" && !/^https?:\/\/\S+/.test(f.value)),
      )
      .map((field) => ({
        field,
        message:
          field.type === "url"
            ? "Enter the address, starting with http:// or https://."
            : "Paste the key from Sonarr.",
      }));
    reportErrors(sourceForm, errors, {
      summary: source,
      heading: (n) => `${String(n)} fields need a fix before this saves`,
    });
    if (errors.length === 0) {
      toast({ kind: "success", title: "Source added" });
    }
  });
}

// A path must start with /, said once the field is left.
for (const box of document.querySelectorAll<HTMLElement>("[data-pairs]")) {
  box.addEventListener("focusout", (e) => {
    const f = e.target;
    if (!(f instanceof HTMLInputElement)) {
      return;
    }
    if (f.value.trim() !== "" && !f.value.startsWith("/")) {
      showError(f, "Start with /");
    } else {
      clearError(f);
    }
  });
}

// Reset to default checks the fieldset's boxes its data-reset names, firing
// input and change for each box it changes, as a press would.
for (const reset of document.querySelectorAll<HTMLButtonElement>("button[data-reset]")) {
  const defaults = new Set((reset.dataset["reset"] ?? "").split(" "));
  reset.addEventListener("click", () => {
    for (const box of reset
      .closest("fieldset")
      ?.querySelectorAll<HTMLInputElement>("input[type='checkbox']") ?? []) {
      const on = defaults.has(box.value);
      if (box.checked !== on) {
        box.checked = on;
        box.dispatchEvent(new Event("input", { bubbles: true }));
        box.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  });
}

// The categories show one at a time, as an app's router would: a press on a
// link shows its section before the press returns, which reportErrors needs
// to open a category.
for (const box of document.querySelectorAll<HTMLElement>("[data-categories]")) {
  const links = [...box.querySelectorAll<HTMLAnchorElement>(".cp-settings-nav a[href^='#']")];
  for (const link of links) {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      for (const other of links) {
        const section = document.getElementById(other.hash.slice(1));
        if (section !== null) {
          section.hidden = other !== link;
        }
        if (other === link) {
          other.setAttribute("aria-current", "page");
        } else {
          other.removeAttribute("aria-current");
        }
      }
    });
  }
}

const across = document.getElementById("se-form");
if (across instanceof HTMLFormElement) {
  enhanceSettings(across);
  const field = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;
  across.addEventListener("submit", (e) => {
    e.preventDefault();
    const errors: ReportedError[] = [];
    if (e.submitter?.hasAttribute("data-elsewhere") === true) {
      errors.push({
        message:
          "These settings changed on another device while you were editing. Load the latest, then save again.",
      });
    }
    if (field("se-name").value.trim() === "") {
      errors.push({ field: field("se-name"), message: "Enter the name shown on your sessions." });
    }
    if (field("se-sonarr").value.trim() === field("se-radarr").value.trim()) {
      errors.push({
        section: document.getElementById("se-sources") as HTMLElement,
        message: "Sonarr and Radarr use one address.",
      });
    }
    if (Number(field("se-every").value) < 5) {
      errors.push({ field: field("se-every"), message: "Enter 5 minutes or more." });
    }
    reportErrors(across, errors, {
      summary: document.getElementById("se-summary") as HTMLElement,
      notice: document.getElementById("se-notice") as HTMLElement,
      heading: (n) =>
        n === 1
          ? "1 error to fix before this saves"
          : `${String(n)} errors to fix before this saves`,
    });
    if (errors.length === 0) {
      toast({ kind: "success", title: "Settings saved" });
    }
  });
}

const unsaved = document.getElementById("sc-form");
if (unsaved instanceof HTMLFormElement) {
  const settings = enhanceSettings(unsaved);
  const guard = guardChanges(unsaved, {
    words: { question: "Leave without saving?" },
    onChange: settings.paint,
  });
  settings.paint(guard.changes());
  // What the made-up server answers it saved: the form as it was sent.
  const values = (): FreshValues =>
    Object.fromEntries(
      [...unsaved.querySelectorAll<HTMLInputElement>("input[name]")].map((i) => [
        i.name,
        i.type === "checkbox" ? i.checked : i.value,
      ]),
    );
  const button = unsaved.querySelector<HTMLButtonElement>('button[type="submit"]');
  const save = button === null ? null : enhanceConfirm(button, { busy: "Saving…", done: "Saved" });
  unsaved.addEventListener("submit", (e) => {
    e.preventDefault();
    const sent = values();
    void save?.run(async () => {
      await new Promise((r) => setTimeout(r, 900));
      guard.saved(sent);
    });
  });
  const notice = document.getElementById("sc-notice");
  const load = (): void => {
    const kept = guard.rebase({ every: "60" });
    if (notice !== null) {
      notice.hidden = true;
    }
    toast({
      kind: "success",
      title: "Loaded the latest",
      ...(kept === 0 ? {} : { body: "Your changes are still here." }),
    });
  };
  notice?.querySelector("[data-rebase]")?.addEventListener("click", load);
  document.querySelector('[data-elsewhere="sc-form"]')?.addEventListener("click", () => {
    if (guard.count === 0) {
      load();
    } else if (notice !== null) {
      notice.hidden = false;
    }
  });
}

// The settings page's form: Save stops at an empty display name, else plays
// its busy and done words and takes what it sent as saved; a save on another
// device loads at once, or after the notice's press while a change waits.
const page = document.getElementById("st-form");
if (page instanceof HTMLFormElement) {
  const settings = enhanceSettings(page);
  const guard = guardChanges(page, {
    words: { question: "Leave without saving?" },
    onChange: settings.paint,
  });
  settings.paint(guard.changes());
  const name = document.getElementById("st-name") as HTMLInputElement;
  const summary = document.getElementById("st-summary") as HTMLElement;
  const button = page.querySelector<HTMLButtonElement>('button[type="submit"]');
  const save = button === null ? null : enhanceConfirm(button, { busy: "Saving…", done: "Saved" });
  page.addEventListener("submit", (e) => {
    e.preventDefault();
    const errors =
      name.value.trim() === ""
        ? [{ field: name, message: "Enter a name: it shows on your sessions." }]
        : [];
    reportErrors(page, errors, {
      summary,
      heading: (n) =>
        n === 1 ? "1 setting needs a fix before this saves" : `${String(n)} settings need a fix`,
    });
    if (errors.length > 0) {
      return;
    }
    // What the made-up server answers it saved: the form as it was sent.
    const sent: Record<string, string | boolean> = {};
    for (const f of page.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "input[name], select[name]",
    )) {
      if (f instanceof HTMLSelectElement || (f.type !== "checkbox" && f.type !== "radio")) {
        sent[f.name] = f.value;
      } else if (f.type === "checkbox") {
        sent[f.name] = f.checked;
      } else if (f.checked) {
        sent[f.name] = f.value;
      }
    }
    void save?.run(async () => {
      await new Promise((r) => setTimeout(r, 900));
      guard.saved(sent);
    });
  });
  const notice = document.getElementById("st-elsewhere");
  const load = (): void => {
    const kept = guard.rebase({ interval: "6 hours" });
    if (notice !== null) {
      notice.hidden = true;
    }
    toast({
      kind: "success",
      title: "Loaded the latest",
      ...(kept === 0 ? {} : { body: "Your changes are still here." }),
    });
  };
  notice?.querySelector("[data-rebase]")?.addEventListener("click", load);
  document.querySelector('[data-elsewhere="st-form"]')?.addEventListener("click", () => {
    if (guard.count === 0) {
      load();
    } else if (notice !== null) {
      notice.hidden = false;
    }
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
  // The gallery's Hue control moves the accent off the choices, or onto one,
  // whose chroma comes with its hue.
  new MutationObserver(() => {
    const hue = root.style.getPropertyValue("--cp-accent-h").trim();
    const chosen = accents.querySelector<HTMLInputElement>("input:checked");
    if (hue !== "" && chosen?.value !== hue) {
      const match = [...accents.querySelectorAll<HTMLInputElement>("input")].find(
        (radio) => radio.value === hue,
      );
      pick(accents, match?.value ?? null);
      const chroma = match?.dataset["chroma"];
      if (chroma !== undefined && root.style.getPropertyValue("--cp-accent-c") !== chroma) {
        root.style.setProperty("--cp-accent-c", chroma);
      }
    }
  }).observe(root, { attributes: true, attributeFilter: ["style"] });
}
