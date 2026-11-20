/**
 * busy.ts — acts on a screen while a confirm button's shown busy state still
 * holds an answer, for the tests that check nothing else is sent then.
 */

/** What the page read just before `act` ran. */
export interface During<T> {
  readonly state: string | null;
  readonly seen: T;
}

/**
 * Releases a held call in the task `control` turns busy, then one task later
 * reads `read()` and runs `act`. The busy state's minimum hold runs from the
 * moment it shows, and a press's round trip can outlast it on a loaded host,
 * so a fixed wait after the press is no proof the hold still runs. Call it
 * before the press; resolves with the control's state and what `read` saw.
 */
export function whileBusy<T>(
  control: Element,
  release: () => void,
  read: () => T,
  act: () => void,
): Promise<During<T>> {
  return new Promise((resolve) => {
    const turned = new MutationObserver(() => {
      if (control.getAttribute("data-cp-state") !== "busy") {
        return;
      }
      turned.disconnect();
      release();
      const tick = new MessageChannel();
      tick.port1.onmessage = () => {
        tick.port1.close();
        const at = { state: control.getAttribute("data-cp-state"), seen: read() };
        act();
        resolve(at);
      };
      tick.port2.postMessage(0);
    });
    turned.observe(control, { attributeFilter: ["data-cp-state"] });
  });
}
