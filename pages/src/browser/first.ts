/**
 * first.ts — the page before its app is there. It shows that something comes,
 * and when a script or the stylesheet does not come, it says so and offers
 * another try. The words stand in the shell, which `shell.ts` writes. This
 * script runs before all others and imports none of them.
 * @module
 */

/** A start that is faster than this shows nothing. */
const QUIET_MS = 300;
/** How long the app has to come in spite of an error, which may be that of an
 *  extension of the browser. */
const GRACE_MS = 1000;

const FONT = "system-ui, sans-serif";

type Reason = "script" | "style" | "error";

/** Watches over the start in `doc` until `signal` ends. */
export function watchStart(doc: Document, signal?: AbortSignal): void {
  const win = doc.defaultView;
  if (win === null) {
    return;
  }
  const life = new AbortController();
  const until = signal === undefined ? life.signal : AbortSignal.any([signal, life.signal]);
  /** Ends the part that waits for the app. */
  const wait = new AbortController();
  const isIn = (): boolean => (doc.getElementById("app")?.childElementCount ?? 0) > 0;
  // The theme's script has set it, and a home says it in the shell.
  const themed = ({ style }: HTMLElement): void => {
    style.colorScheme = doc.documentElement.getAttribute("data-theme") ?? "light dark";
  };
  let why: Reason | undefined;

  const tell = (): void => {
    const box = doc.getElementById("app-failed");
    if (!(box instanceof win.HTMLDialogElement) || why === undefined) {
      return;
    }
    life.abort();
    wait.abort();
    doc.getElementById("app-loading")?.remove();
    // No stylesheet may be there, so the page has only the browser's own.
    themed(doc.documentElement);
    Object.assign(box.style, {
      maxInlineSize: "min(34rem, 100vw - 2rem)",
      boxSizing: "border-box",
      padding: "1.5rem",
      border: "1px solid GrayText",
      borderRadius: "0.75rem",
      fontFamily: FONT,
      lineHeight: "1.5",
    });
    for (const line of box.querySelectorAll<HTMLElement>("[data-why]")) {
      line.hidden = line.dataset["why"] !== why;
    }
    const title = box.querySelector("h1");
    if (title !== null) {
      Object.assign(title.style, { margin: "0", fontSize: "1.25rem" });
    }
    const again = box.querySelector("button");
    if (again !== null) {
      Object.assign(again.style, {
        minBlockSize: "2.75rem",
        paddingInline: "1rem",
        font: "inherit",
      });
      again.addEventListener("click", () => {
        win.location.reload();
      });
    }
    box.showModal();
  };
  const fail = (reason: Reason): void => {
    why ??= reason;
    whenRead(tell);
  };
  const doubt = (): void => {
    win.setTimeout(() => {
      if (!isIn() && !until.aborted) {
        fail("error");
      }
    }, GRACE_MS);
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

  win.addEventListener(
    "error",
    ({ target }) => {
      if (target instanceof win.HTMLLinkElement) {
        // An icon or a font ahead that is missing stops nothing.
        if (target.rel === "stylesheet") {
          fail("style");
        }
      } else if (target instanceof win.HTMLScriptElement) {
        // Without the theme's script the app is there all the same.
        if (target.type === "module") {
          fail("script");
        }
      } else if (target === win) {
        doubt();
      }
    },
    { capture: true, signal: until },
  );
  win.addEventListener("unhandledrejection", doubt, { signal: until });
  // The app may be there before its stylesheet has failed, which `load` waits for.
  win.addEventListener(
    "load",
    () => {
      if (isIn()) {
        life.abort();
      } else {
        wait.signal.addEventListener("abort", () => {
          life.abort();
        });
      }
    },
    { once: true, signal: until },
  );

  whenRead(() => {
    const app = doc.getElementById("app");
    const bar = doc.getElementById("app-loading");
    if (app === null || bar === null || until.aborted) {
      return;
    }
    const timer = win.setTimeout(() => {
      themed(bar);
      Object.assign(bar.style, {
        position: "fixed",
        inset: "0",
        display: "grid",
        placeContent: "center",
        justifyItems: "center",
        gap: "0.5rem",
        color: "CanvasText",
        fontFamily: FONT,
      });
      bar.hidden = false;
    }, QUIET_MS);
    const seen = new win.MutationObserver(() => {
      if (isIn()) {
        wait.abort();
      }
    });
    seen.observe(app, { childList: true });
    wait.signal.addEventListener("abort", () => {
      seen.disconnect();
      win.clearTimeout(timer);
      bar.remove();
    });
    until.addEventListener("abort", () => {
      wait.abort();
    });
  });
}
