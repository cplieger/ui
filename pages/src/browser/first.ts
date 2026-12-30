/**
 * first.ts — the page before its app is there. It shows that something comes,
 * and when a script or the stylesheet does not come, it says so and offers
 * another try. The words stand in the shell, which `shell.ts` writes. This
 * script runs before all others and imports none of them.
 * @module
 */

/** A start that is faster than this shows nothing. */
const QUIET_MS = 300;
/** After this long somebody may want to try again without waiting any more. */
const LONG_MS = 10_000;
/** How long the app has to come in spite of an error, which may be that of an
 *  extension of the browser. */
const GRACE_MS = 1000;

const FONT = "system-ui, sans-serif";
/** A button that a finger hits. */
const BUTTON = { minBlockSize: "2.75rem", paddingInline: "1rem", font: "inherit" };

type Reason = "script" | "style" | "error";

/** Watches over the start in `doc` until `signal` ends. */
export function watchStart(doc: Document, signal?: AbortSignal): void {
  const win = doc.defaultView;
  if (win === null) {
    return;
  }
  const life = new AbortController();
  const until = signal === undefined ? life.signal : AbortSignal.any([signal, life.signal]);
  let why: Reason | undefined;
  const partOf = (id: string): HTMLElement | null => doc.getElementById(id);
  /** An app that has only set up an empty box may still stop with an error. */
  const isIn = (): boolean => (partOf("app")?.textContent ?? "").trim() !== "";
  const isOurs = (url: string): boolean => URL.canParse(url) && new URL(url).origin === win.origin;
  // The theme's script has set it, and a home says it in the shell.
  const themed = ({ style }: HTMLElement): void => {
    style.colorScheme = doc.documentElement.getAttribute("data-theme") ?? "light dark";
  };
  /** Calls `run` once the whole shell is read. `DOMContentLoaded` would come only
   *  after the app's own script. */
  const whenRead = (run: () => void): void => {
    if (doc.readyState === "loading") {
      doc.addEventListener("readystatechange", run, { once: true });
    } else {
      run();
    }
  };
  const after = (ms: number, run: () => void): void => {
    const timer = win.setTimeout(run, ms);
    until.addEventListener("abort", () => {
      win.clearTimeout(timer);
    });
  };
  const boxOf = (): HTMLDialogElement | undefined => {
    const box = partOf("app-failed");
    return box instanceof win.HTMLDialogElement ? box : undefined;
  };

  const tell = (): void => {
    const box = boxOf();
    if (box === undefined || box.open) {
      return;
    }
    partOf("app-loading")?.remove();
    // No stylesheet may be there, so the page has only the browser's own.
    themed(box);
    Object.assign(box.style, {
      maxInlineSize: "min(34rem, 100vw - 2rem)",
      boxSizing: "border-box",
      padding: "1.5rem",
      border: "1px solid GrayText",
      borderRadius: "0.75rem",
      fontFamily: FONT,
      lineHeight: "1.5",
      overflowWrap: "anywhere",
    });
    for (const line of box.querySelectorAll<HTMLElement>("[data-why]")) {
      line.hidden = line.dataset["why"] !== why;
    }
    const title = box.querySelector("h1");
    if (title !== null) {
      Object.assign(title.style, { margin: "0", fontSize: "1.25rem" });
    }
    box.showModal();
  };
  const fail = (reason: Reason): void => {
    if (why === undefined) {
      why = reason;
      whenRead(tell);
    }
  };
  const doubt = (): void => {
    after(GRACE_MS, () => {
      if (!isIn()) {
        fail("error");
      }
    });
  };

  win.addEventListener(
    "error",
    ({ target }) => {
      if (target instanceof win.HTMLLinkElement) {
        // An icon or a font ahead that is missing stops nothing.
        if (target.rel === "stylesheet" && isOurs(target.href)) {
          fail("style");
        }
      } else if (target instanceof win.HTMLScriptElement) {
        // Without the theme's script the app is there all the same.
        if (target.type === "module" && isOurs(target.src)) {
          fail("script");
        }
      } else if (target === win) {
        doubt();
      }
    },
    { capture: true, signal: until },
  );
  win.addEventListener("unhandledrejection", doubt, { signal: until });

  whenRead(() => {
    const app = partOf("app");
    const loading = partOf("app-loading");
    if (app === null || loading === null || until.aborted) {
      return;
    }
    const again = loading.querySelector("button");
    for (const button of [again, boxOf()?.querySelector("button")]) {
      if (button) {
        Object.assign(button.style, BUTTON);
        button.addEventListener("click", () => {
          win.location.reload();
        });
      }
    }
    after(QUIET_MS, () => {
      themed(loading);
      Object.assign(loading.style, {
        position: "fixed",
        inset: "0",
        display: "grid",
        placeContent: "center",
        justifyItems: "center",
        gap: "0.5rem",
        color: "CanvasText",
        fontFamily: FONT,
      });
      loading.hidden = false;
    });
    after(LONG_MS, () => {
      if (again !== null) {
        again.hidden = false;
      }
    });
    const seen = new win.MutationObserver(() => {
      if (!isIn()) {
        return;
      }
      seen.disconnect();
      loading.remove();
      // It came in spite of what went wrong, but nothing is in its place without a stylesheet.
      if (why !== "style") {
        boxOf()?.close();
      }
      // The stylesheet may still fail, which `load` waits for.
      if (doc.readyState === "complete") {
        life.abort();
      } else {
        win.addEventListener(
          "load",
          () => {
            life.abort();
          },
          { once: true, signal: until },
        );
      }
    });
    seen.observe(app, { childList: true, subtree: true, characterData: true });
    until.addEventListener("abort", () => {
      seen.disconnect();
    });
  });
}
