/**
 * ime.ts — `isImeKey(e)`: whether a key belongs to an input method, such
 * as the Enter that confirms Japanese, Chinese or Korean typing, so a key
 * handler leaves it to the method.
 * @module
 * @internal
 */

/** True while an input method composes, and for the key that ends its
 *  composition. */
export function isImeKey(e: KeyboardEvent): boolean {
  // Safari 26.4 sends compositionend before the confirming key's keydown,
  // so isComposing is already false there and only keyCode 229 marks it
  // (https://bugs.webkit.org/show_bug.cgi?id=165004; 311717's fix was
  // reverted in 317127, and no WebKit bug tracks the order yet). It goes
  // once the floor reaches a Safari that orders compositionend after that
  // keydown by default; no test can drive an engine's input method, so that
  // is checked by typing with a Japanese input method in that Safari.
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- WebKit's only IME mark.
  return e.isComposing || e.keyCode === 229;
}
