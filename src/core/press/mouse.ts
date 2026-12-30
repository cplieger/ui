/**
 * mouse.ts — notes on the root that a mouse or a trackpad is in use where the
 * browser calls a finger the main pointer, as an iPad with a keyboard does, so
 * the controls take the mouse's sizes and their hover until a finger is used.
 * @module
 * @internal
 */

const ATTR = "data-cp-mouse";
/** A click comes after its pointer has left. The sizes change only then, or it
 *  would land beside what was pressed. */
const AFTER_PRESS = 300;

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
  const lifted = ({ pointerId }: PointerEvent): void => {
    down.delete(pointerId);
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      settle();
    }, AFTER_PRESS);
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
  return () => {
    life.abort();
    clearTimeout(timer);
    root.removeAttribute(ATTR);
  };
}
