# range

`@cplieger/ui/range`

A slider in the accent, its track filled to the thumb, with its value at the end of its row and over the thumb while a pointer holds it or keys move it. The [forms guide](../guide/forms.md) says when to use it.

```html
<div class="cp-field">
  <label class="cp-label" for="seeders">Minimum seeders</label>
  <div class="cp-range-row">
    <input class="cp-range" id="seeders" type="range" min="0" max="50" value="12">
    <output for="seeders"></output>
  </div>
</div>
```

```ts
import { enhanceRange } from "@cplieger/ui/range";

enhanceRange(range, { output, format: (v) => `${v} seeders`, signal: page.signal });
```

- Each `input` sets the fill, writes `format(value)` into `output` and into the tip over the thumb. Without `format`, the value shows as it is.
- A screen reader hears the value once, from the slider: `format(value)` is its `aria-valuetext` where it differs from the number, such as "12 seeders", and `output`, a live region of its own, takes `aria-live="off"` so it does not say the value a second time. The tip is hidden from screen readers.
- After its form's reset, once no listener cancelled it, the fill, `output` and the tip show the value the reset put back: the markup's value, or the one `guardChanges`' `saved()` made the default.
- The tip shows while a pointer holds the thumb or the slider has keyboard focus, and follows the thumb, from the right in a right-to-left page. It is drawn as a [tooltip](../overlays/tooltip.md) is, dark and small, outlined in forced colours, and fades in and out over the same length.
- In a settings page's `.cp-setting` row, the `.cp-range-row` is at least 14rem wide, and wraps under the label when the row is narrower.
- A `.cp-range` outside a `.cp-range-row`, such as a video's seek bar, takes the fill and no tip.
- `signal` removes the listeners, the tip and the value text, and gives `output` back its own `aria-live`.
