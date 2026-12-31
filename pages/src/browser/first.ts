/**
 * first.ts — the page before its app is there. It shows that something comes,
 * and when a script or the stylesheet does not come, it says so and offers
 * another try. The words stand in the shell, which `shell.ts` writes, and are
 * all there without this script. It runs before all others and imports none of
 * them.
 * @module
 */

/** A start that is faster than this shows nothing. */
const QUIET_MS = 300;
/** After this long somebody may want to try again without waiting any more. */
const LONG_MS = 10_000;
/** How long the app has to come, once all files are there, in spite of an error
 *  that may be somebody else's. */
const GRACE_MS = 1000;

type Reason = "script" | "style" | "error";

// The app's stylesheet may be the file that is missing. The server's content
// policy forbids a style in the page and allows one that a script makes.
const LOOK = `
#app-loading {
  position: fixed; inset: 0; display: grid; place-content: center; justify-items: center; gap: 0.5rem;
  background: Canvas; color: CanvasText;
}
#app-failed {
  box-sizing: border-box; max-inline-size: min(34rem, 100vw - 2rem); padding: 1.5rem;
  border: 1px solid GrayText; border-radius: 0.75rem; background: Canvas; color: CanvasText;
}
#app-loading, #app-failed { font: 1rem/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
#app-loading p { margin: 0; }
#app-failed h1 { margin: 0; font-size: 1.25rem; }
#app-loading a, #app-failed a {
  display: inline-grid; place-content: center; min-block-size: 2.75rem; padding-inline: 1rem;
  border: 1px solid ButtonBorder; border-radius: 0.5rem; background: ButtonFace; color: ButtonText;
  text-decoration: none;
}
`;
const NOT_YET = "#app-loading { display: none; }";
const NO_LINK = "#app-loading a { display: none; }";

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
  const isIn = (): boolean => {
    const app = partOf("app");
    return (
      app !== null &&
      (app.textContent.trim() !== "" ||
        app.querySelector("canvas, img, svg, button, input, textarea") !== null)
    );
  };
  const isOurs = (url: string): boolean => URL.canParse(url) && new URL(url).origin === win.origin;
  /** Adds a look, and answers what takes it away. */
  const dress = (css: string): (() => void) => {
    const sheet = new win.CSSStyleSheet();
    sheet.replaceSync(css);
    doc.adoptedStyleSheets.push(sheet);
    return () => {
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((one) => one !== sheet);
    };
  };
  const undress = dress(LOOK);
  const show = dress(NOT_YET);
  const showLink = dress(NO_LINK);

  /** Calls `run` once the whole shell is read. `DOMContentLoaded` would come only
   *  after the app's own script. */
  const whenRead = (run: () => void): void => {
    if (doc.readyState === "loading") {
      doc.addEventListener("readystatechange", run, { once: true });
    } else {
      run();
    }
  };
  const whenLoaded = (run: () => void): void => {
    if (doc.readyState === "complete") {
      run();
    } else {
      win.addEventListener("load", run, { once: true, signal: until });
    }
  };
  const after = (ms: number, run: () => void): void => {
    const timer = win.setTimeout(run, ms);
    until.addEventListener("abort", () => {
      win.clearTimeout(timer);
    });
  };
  /** The theme's script has set it by then, and a home says it in the shell. */
  const boxOf = (id: string): HTMLElement | null => {
    const box = partOf(id);
    if (box !== null) {
      box.style.colorScheme = doc.documentElement.getAttribute("data-theme") ?? "light dark";
    }
    return box;
  };
  const failedOf = (): HTMLDialogElement | undefined => {
    const box = boxOf("app-failed");
    return box instanceof win.HTMLDialogElement ? box : undefined;
  };

  const fail = (reason: Reason): void => {
    if (why !== undefined) {
      return;
    }
    why = reason;
    whenRead(() => {
      const box = failedOf();
      if (box !== undefined) {
        partOf("app-loading")?.remove();
        for (const line of box.querySelectorAll<HTMLElement>("[data-why]")) {
          line.hidden = line.dataset["why"] !== reason;
        }
        box.showModal();
      }
    });
  };
  const doubt = (): void => {
    whenLoaded(() => {
      after(GRACE_MS, () => {
        if (!isIn()) {
          fail("error");
        }
      });
    });
  };

  win.addEventListener(
    "error",
    (event) => {
      const { target } = event;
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
      } else if (target === win && (event.filename === "" || isOurs(event.filename))) {
        doubt();
      }
    },
    { capture: true, signal: until },
  );
  win.addEventListener("unhandledrejection", doubt, { signal: until });
  // The link of the shell alone would lose what stands behind the # of the address.
  doc.addEventListener(
    "click",
    (event) => {
      const link = event.target instanceof win.Element ? event.target.closest("a") : null;
      if (link !== null && link.closest("#app-loading, #app-failed") !== null) {
        event.preventDefault();
        win.location.reload();
      }
    },
    { signal: until },
  );

  after(QUIET_MS, () => {
    boxOf("app-loading");
    show();
  });
  after(LONG_MS, showLink);

  whenRead(() => {
    const app = partOf("app");
    if (app === null || until.aborted) {
      return;
    }
    partOf("app-loading")?.setAttribute("data-watched", "");
    const arrived = (): void => {
      if (!isIn()) {
        return;
      }
      seen.disconnect();
      partOf("app-loading")?.remove();
      // It came in spite of what went wrong, but nothing is in its place without a stylesheet.
      if (why !== "style") {
        failedOf()?.close();
      }
      // The stylesheet may still fail, which `load` waits for.
      whenLoaded(() => {
        if (why !== "style") {
          life.abort();
          undress();
        }
      });
    };
    const seen = new win.MutationObserver(arrived);
    seen.observe(app, { childList: true, subtree: true, characterData: true });
    until.addEventListener("abort", () => {
      seen.disconnect();
    });
    arrived();
  });
}
