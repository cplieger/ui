/**
 * mouse.ts — notes on the root that a mouse or a trackpad is in use where the
 * browser calls a finger the main pointer, as an iPad with a keyboard does, so
 * the controls take the mouse's sizes and their hover until a finger is used.
 * @module
 * @internal
 */

const ATTR = "data-cp-mouse";
/** How long the sizes wait after a press, in ms. A click comes after its
 *  pointer has left, and would land beside what was pressed. */
const AFTER_PRESS = 300;
/** Before the finger's sizes, longer: a finger taps again at the same place. */
const AFTER_TAP = 1000;

/** Follows the pointer in use; the returned function forgets it. */
export function followMouse(): () => void {
  const root = document.documentElement;
  const finger = matchMedia("(pointer: coarse)");
  const life = new AbortController();
  const heard = { capture: true, passive: true, signal: life.signal };
  /** The pointers that are down. Nothing moves under them. */
  const down = new Set<number>();
  let isMouse = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = (): void => {
    if (down.size === 0 && timer === undefined) {
      root.toggleAttribute(ATTR, isMouse && finger.matches);
    }
  };
  const settleLater = (): void => {
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        timer = undefined;
        settle();
      },
      isMouse ? AFTER_PRESS : AFTER_TAP,
    );
  };
  const lifted = ({ pointerId }: PointerEvent): void => {
    down.delete(pointerId);
    settleLater();
  };
  addEventListener(
    "pointermove",
    ({ pointerType }) => {
      if (pointerType === "mouse" && !isMouse) {
        isMouse = true;
        settle();
      }
    },
    heard,
  );
  addEventListener(
    "pointerdown",
    ({ pointerId, pointerType }) => {
      down.add(pointerId);
      isMouse = pointerType === "mouse";
    },
    heard,
  );
  addEventListener("pointerup", lifted, heard);
  addEventListener("pointercancel", lifted, heard);
  // A window that is left in mid-press may never see its pointerup.
  addEventListener(
    "blur",
    () => {
      down.clear();
      settleLater();
    },
    { signal: life.signal },
  );
  finger.addEventListener("change", settle, { signal: life.signal });
  return () => {
    life.abort();
    clearTimeout(timer);
    root.removeAttribute(ATTR);
  };
}
