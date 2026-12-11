/**
 * lifetime.ts — the lifetime rules every component shares. A component a
 * page installs once, such as the press or the tooltips, is one set of
 * listeners however many parts of the page install it, kept until every
 * caller's signal has aborted. A component on one element ends with the
 * signal it is given.
 * @module
 */

interface LifetimeOptions {
  /** Ends this call's hold. Default: none, held for the page's life. */
  readonly signal?: AbortSignal;
}

interface Shared<O> {
  /** Starts the listeners on the first call, and holds them until this
   *  call's signal aborts. A call whose signal has already aborted does
   *  nothing. The first call's other options hold. */
  install(options?: O & LifetimeOptions): void;
  /** Whether any call holds the listeners now. */
  readonly active: boolean;
}

/**
 * One page-wide install. `start` adds the listeners under the signal it is
 * given, which aborts once no call holds them, and cleans up on that abort.
 */
export function shared<O extends object = object>(
  start: (signal: AbortSignal, options: O) => void,
): Shared<O> {
  let holds = 0;
  let running: AbortController | null = null;
  return {
    install(options) {
      const signal = options?.signal;
      if (signal?.aborted === true) {
        return;
      }
      holds += 1;
      if (running === null) {
        running = new AbortController();
        start(running.signal, (options ?? {}) as O);
      }
      signal?.addEventListener(
        "abort",
        () => {
          holds -= 1;
          if (holds === 0) {
            running?.abort();
            running = null;
          }
        },
        { once: true },
      );
    },
    get active() {
      return running !== null;
    },
  };
}

interface Instances {
  /** Ends the live instance on `el`, if any, and returns the signal the new
   *  one runs under, which aborts with `signal` or with the next call's
   *  replace. `null` when `signal` has already aborted: nothing installs,
   *  and the live instance stays. */
  replace(el: Element, signal?: AbortSignal): AbortSignal | null;
}

/**
 * The record of a module whose second call on one element replaces the
 * first, one per module.
 */
export function instances(): Instances {
  const live = new WeakMap<Element, AbortController>();
  return {
    replace(el, signal) {
      if (signal?.aborted === true) {
        return null;
      }
      live.get(el)?.abort();
      const own = new AbortController();
      live.set(el, own);
      const ends = signal === undefined ? own.signal : AbortSignal.any([own.signal, signal]);
      ends.addEventListener(
        "abort",
        () => {
          if (live.get(el) === own) {
            live.delete(el);
          }
        },
        { once: true },
      );
      return ends;
    },
  };
}

/** Listener options that end with `signal`, which may be absent. */
export function until(signal: AbortSignal | undefined, capture = false): AddEventListenerOptions {
  return signal === undefined ? { capture } : { capture, signal };
}

/** Runs `fn` when `signal` aborts, or now if it already has. */
export function whenAborted(signal: AbortSignal | undefined, fn: () => void): void {
  if (signal?.aborted === true) {
    fn();
  } else {
    signal?.addEventListener("abort", fn, { once: true });
  }
}

// WebKit 27.2 can collect the page's FontFaceSet wrapper once no script
// holds it and make a new one, so the first caller pins it here. It goes once
// lifetime.test.ts's collection case passes in WebKit, many runs, without it.
let fontSet: FontFaceSet | undefined;

/**
 * Runs `run` once the page's fonts settle, after a load already running
 * and after each load that starts until `signal` aborts.
 */
export function afterFontLoads(run: () => void, signal?: AbortSignal): void {
  const fonts = (fontSet ??= document.fonts);
  let waiting = false;
  const settle = (): void => {
    if (waiting) {
      return;
    }
    waiting = true;
    void fonts.ready.then(() => {
      waiting = false;
      if (signal?.aborted !== true) {
        run();
      }
    });
  };
  // `loading` and `ready`, not `loadingdone`: WebKit 27.2 never fires it
  // (https://github.com/WebKit/WebKit/blob/a415d9ca9d2394db7ee277be71f8b29b02252f8f/Source/WebCore/css/FontFaceSet.cpp#L262-L282).
  // Once lifetime.test.ts's loadingdone case passes there, listen for that.
  fonts.addEventListener("loading", settle, until(signal));
  if (fonts.status === "loading") {
    settle();
  }
}

/** Whether the person asked for less motion. */
export function reducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}
