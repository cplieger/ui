# sparkle

`@cplieger/ui/sparkle`

A few small stars that leave an element's centre, spin and fade, for a rare moment of delight such as a finished setup or a hidden surprise. Each star moves only by `transform` and `opacity`, so the compositor draws it, and leaves the page once it fades. Under a finger the stars start past the fingertip and fly up and to the sides, where the hand does not hide them. Under reduced motion nothing plays. The [motion guide](../guide/motion.md) says when to use it.

```ts
import { sparkle } from "@cplieger/ui/sparkle";

done.addEventListener("click", () => {
  sparkle(done);
});
```

- `sparkle(target, { count, reach, scale, duration })` throws `count` stars (a whole number from 0 to 64, 8 by default) from `target`'s centre, in the harmony colours in turn. `reach` is how far a star flies in pixels before its random extra (22, or 44 under a finger), `scale` sizes every star (1), and `duration` is how long a star flies in milliseconds before its random extra (700, finite and not negative). A `count` or `duration` out of range throws a `RangeError` before any star is added, and a flight that cannot start takes its stars and holder back off the page.
- "Under a finger" is the coarse pointer kind, the one the stylesheet drops hover for, read at each call: the `data-pointer` the app states on `<html>` when it is `"coarse"` or `"fine"`, else `(pointer: coarse)`.
- Each star is a `span.cp-sparkle` with `aria-hidden="true"`, on `document.body`. When a modal dialog or an open popover holds `target`, the stars go instead in a `div.cp-sparkles` holder with `popover="manual"` and `aria-hidden="true"`, shown above it, since the top layer covers the body and a dialog clips what it holds; the holder covers the viewport, draws nothing and leaves once the last star fades. A star starts at `target`'s centre either way. Its place is set through the CSSOM, which a strict content policy allows.
- Keep it rare: once at the end of a long task, never on every press.

[wordmark](../navigation/wordmark.md) throws stars when its mark flips.
