# roll

`@cplieger/ui/roll`

Words or a number that change by sliding. The old line slides out, the new one slides in, and the window's width glides to the new line's. Words roll up on a spring and fade as they pass. A number rolls up one line, eases out and does not fade. Its travel is rounded to whole pixels, so its digits come to rest sharp. It rolls down when you pass `{ down: true }`, as a shrinking number should. Under reduced motion the two lines cross-fade in place over `--cp-dur-short`. The [motion guide](../guide/motion.md) says when to use it.

```html
<span class="cp-roll">Grab</span>
<span class="cp-roll" data-kind="number">100%</span>
```

```ts
import { roll } from "@cplieger/ui/roll";

roll(words, "Grabbed");
roll(zoom, "110%");
roll(zoom, "100%", { down: true });
```

- `roll(host, text, { down })` rolls a `.cp-roll` to `text`. A roll that starts while another runs takes over from the line that one was rolling to, so two lines never show side by side. The line sliding out leaves the accessible name at once, so a button holding the window is named by its new words.
- `rollText(host)` returns the text the window shows or is rolling to.
- `measureRoll(host, text)` returns the width `text` would take in the window, in pixels, at its laid-out size, so a button scaled by its press measures as it rests.

[confirm](../buttons/confirm.md) rolls its button's words with it.
