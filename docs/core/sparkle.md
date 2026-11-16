# sparkle

`@cplieger/ui/sparkle`

A few small stars that leave an element's centre, spin and fade, for a rare moment of delight such as a finished setup or a hidden surprise. Each star moves only by `transform` and `opacity`, so the compositor draws it, and leaves the page once it fades. Under a finger the stars start past the fingertip and fly up and to the sides, where the hand does not hide them. Under reduced motion nothing plays.

```ts
import { sparkle } from "@cplieger/ui/sparkle";

done.addEventListener("click", () => {
  sparkle(done);
});
```

- `sparkle(target, { count, reach, scale, duration })` throws `count` stars (8 by default) from `target`'s centre, in the harmony colours in turn. `reach` is how far a star flies in pixels before its random extra (22, or 44 under a finger), `scale` sizes every star (1), and `duration` is how long a star flies in milliseconds before its random extra (700).
- Each star is a `span.cp-sparkle` with `aria-hidden="true"`, placed in the modal dialog or open popover that holds `target`, since the top layer covers the body, and otherwise on `document.body`. It starts at `target`'s centre either way, a dialog's own scale and offset included. Its place is set through the CSSOM, which a strict content policy allows.
- Keep it rare: once at the end of a long task, never on every press.

[wordmark](../navigation/wordmark.md) throws stars when its mark flips.
