/**
 * alive.ts: tells the app that somebody is there, so that they stay signed
 * in while they use the page and not a minute longer because of it. Only what
 * a person does counts: a press, a key, a finger or a wheel, or a reason of
 * the app's own, such as a film that plays.
 * @module
 */

const MINUTE = 60_000;
/** How long before the end the page says so. */
const WARN = 2 * MINUTE;

export interface Alive {
  /** Somebody opened the page, or signed in on it. */
  readonly begin: () => void;
  readonly stop: () => void;
  /** Whether somebody was at the page within the last minute. */
  readonly active: () => boolean;
  /** Runs `then` at once while somebody is there, else when they are back. */
  readonly whenActive: (then: () => void) => void;
}
export function watchAlive(o: {
  /** Says it. Gives when the sign-in ends if nobody does anything more. */
  readonly tell: () => Promise<string | undefined>;
  /** Asks when it ends, without saying anything: another page of the same
   *  person may have been used meanwhile. */
  readonly ask: () => Promise<string | undefined>;
  /** The app's own reasons. */
  readonly also: (() => boolean) | undefined;
  /** Shows that it ends soon, or takes that away again. */
  readonly warn: (ends: string | undefined) => void;
  /** It has ended. */
  readonly over: () => void;
}): Alive {
  let on = false;
  let acted = false;
  let told = -Infinity;
  let ends: number | undefined;
  let warned = false;
  let last = performance.now(); // when somebody did something: they opened the page
  let back: (() => void)[] = [];
  let next: ReturnType<typeof setTimeout> | undefined;
  let end: ReturnType<typeof setTimeout> | undefined;

  const plan = (iso: string | undefined): void => {
    clearTimeout(end);
    if (iso === undefined || !on) {
      return;
    }
    ends = Date.parse(iso);
    const left = ends - Date.now();
    if (left > WARN) {
      if (warned) {
        warned = false;
        o.warn(undefined);
      }
      end = setTimeout(() => void look(), left - WARN);
    } else {
      warned = true;
      o.warn(iso);
      end = setTimeout(o.over, Math.max(0, left) + 1000);
    }
  };
  const look = async (): Promise<void> => {
    plan(await o.ask());
  };
  const tick = (): void => {
    if (!on || (!acted && o.also?.() !== true)) {
      return;
    }
    const wait = warned ? 0 : told + MINUTE - performance.now();
    if (wait > 0) {
      next ??= setTimeout(() => {
        next = undefined;
        tick();
      }, wait);
      return;
    }
    acted = false;
    told = performance.now();
    void o.tell().then(plan);
  };
  for (const kind of ["pointerdown", "keydown", "wheel", "touchmove"]) {
    document.addEventListener(
      kind,
      (e) => {
        if (e.isTrusted) {
          acted = true;
          last = performance.now();
          for (const then of back.splice(0)) {
            then();
          }
          tick();
        }
      },
      { capture: true, passive: true },
    );
  }
  if (o.also !== undefined) {
    setInterval(tick, MINUTE);
  }
  // A page in the background may have slept through all of it.
  document.addEventListener("visibilitychange", () => {
    if (on && ends !== undefined && document.visibilityState === "visible") {
      void look();
    }
  });
  const active = (): boolean => performance.now() - last < MINUTE || o.also?.() === true;
  return {
    active,
    whenActive: (then) => {
      if (active()) {
        then();
      } else {
        back.push(then);
      }
    },
    begin: () => {
      on = true;
      last = performance.now();
      acted = true;
      told = -Infinity;
      tick();
    },
    stop: () => {
      on = false;
      ends = undefined;
      back = []; // for whoever comes next it means nothing
      warned = false;
      clearTimeout(end);
      o.warn(undefined);
    },
  };
}
