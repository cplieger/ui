# textarea

`@cplieger/ui/textarea`

A text area in body leading that grows with its text from 2.2 controls tall up to ten lines, then scrolls. It counts its characters, or what you measure instead, against a limit when it has one. The stylesheet sizes a `textarea.cp-input` to its content where the engine supports `field-sizing`, and the script does it elsewhere. The [forms guide](../guide/forms.md) says when to use it.

```html
<div class="cp-field">
  <label class="cp-label" for="note">Note for this release</label>
  <textarea class="cp-input" id="note"></textarea>
  <span class="cp-textarea-count" id="note-count"></span>
</div>
```

```ts
import { enhanceTextarea, utf8Length } from "@cplieger/ui/textarea";

enhanceTextarea(note, { max: 140, count: noteCount, signal: page.signal });

// A message body against a server's 64 KiB limit, its count shown only near it.
enhanceTextarea(body, {
  max: 65536,
  measure: utf8Length,
  count: bodyCount,
  words: (n, m = 0) => (n > m * 0.9 ? `${(n / 1024).toFixed(1)} of ${(m / 1024).toFixed(0)}\u00a0KiB` : ""),
  submitOnModEnter: true,
  signal: page.signal,
});
```

- `count` shows the count, by default "52 / 140" with `max` and "52" without, and describes the area through `aria-describedby`. `words(length, max)` gives other words, with `max` undefined when there is no limit.
- `measure(text)` gives what the count and the limit count, by default the text's length as `maxlength` counts it. `utf8Length`, from the same module, counts the text's UTF-8 bytes without encoding it. A form sends each line break as CR and LF, where `utf8Length` counts one byte.
- A `words` or `measure` that throws is reported to the page as an uncaught error, and its default takes its place, so the count, the limit's mark and the height still follow the text.
- `submitOnModEnter` sends the area's form on Ctrl+Enter, or Command+Enter on a Mac, through its first submit button, as Enter does in a field. Enter alone still breaks the line. A disabled first submit button sends nothing, and neither does an input method's own Ctrl+Enter, Safari's after the composition ends included.
- Past `max`, the area carries `aria-invalid="true"` and the count turns red with `data-cp-over`. Both clear once the text is back within the limit, and nothing the person typed is cut. An `aria-invalid` the form's own checks set stays until those checks clear it.
- After its form's reset, once no listener cancelled it, the count, the limit's mark and, where the script sizes the area, its height follow the text the reset put back: the markup's text, or the one `guardChanges`' `saved()` made the default.
- `signal` removes the listeners, the count's id from `aria-describedby`, the limit's `aria-invalid` and `data-cp-over`, and the height the script gave the area. The ids the page put there, and an `aria-invalid` the form's own checks set, stay.
- A second `enhanceTextarea` on the same area ends the first, as its `signal` would, and counts anew.
