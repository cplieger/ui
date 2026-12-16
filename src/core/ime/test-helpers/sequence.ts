/** Sends what WebKit sends as an input method confirms its candidate with
 *  `key` in `target`: a composing keydown, compositionend, then the key's
 *  own keydown with `isComposing` false and `keyCode` 229. Returns that
 *  last keydown. */
export function imeKey(
  target: EventTarget,
  key: string,
  init: KeyboardEventInit = {},
): KeyboardEvent {
  const base = { key, bubbles: true, composed: true, cancelable: true, ...init };
  target.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  target.dispatchEvent(new KeyboardEvent("keydown", { ...base, isComposing: true }));
  target.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "ラ" }));
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- WebKit's only IME mark.
  const last = new KeyboardEvent("keydown", { ...base, keyCode: 229 });
  target.dispatchEvent(last);
  return last;
}
