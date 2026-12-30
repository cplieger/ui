/**
 * mouse.ts — notes on the root that a mouse or a trackpad is in use where the
 * browser calls a finger the main pointer, as an iPad with a keyboard does, so
 * the controls take the mouse's sizes and their hover until a finger is used.
 * @module
 * @internal
 */

const ATTR = "data-cp-mouse";
/** A tap's click comes after its pointer has left. The sizes change only then,
 *  or the click would land beside what was tapped. */
const AFTER_TAP = 300;

/** Follows the pointer in use; the returned function forgets it. */
export function followMouse(): () => void {
  const root = document.documentElement;
  const finger = matchMedia("(pointer: coarse)");
  const life = new AbortController();
  const heard = { capture: true, passive: true, signal: life.signal };
  let timer: ReturnType<typeof setTimeout> | undefined;
  addEventListener(
    "pointermove",
    ({ pointerType }) => {
      if (pointerType === "mouse" && finger.matches) {
        clearTimeout(timer);
        root.toggleAttribute(ATTR, true);
      }
    },
    heard,
  );
  const lifted = ({ pointerType }: PointerEvent): void => {
    if (pointerType === "touch" && root.hasAttribute(ATTR)) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        root.removeAttribute(ATTR);
      }, AFTER_TAP);
    }
  };
  addEventListener("pointerup", lifted, heard);
  addEventListener("pointercancel", lifted, heard);
  return () => {
    life.abort();
    clearTimeout(timer);
    root.removeAttribute(ATTR);
  };
}
