# copy

`@cplieger/ui/copy`

A Copy button that says Copied only for a write that happened. The clipboard exists only in a secure context and can still refuse, as on an app served over plain http on a LAN address. Then the text is selected and a hint names the platform's own copy keys. The [forms guide](../guide/forms.md) says when to use it.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

```html
<div class="cp-field">
  <span class="cp-label" id="key-l">API key, shown once</span>
  <div class="cp-code" role="group" aria-labelledby="key-l">
    <code id="key">cpk_9a1f43b2e07d4c55a8</code>
    <button class="cp-button cp-copy" type="button">
      <span class="cp-icon" data-cp-icon="copy" aria-hidden="true"></span>
      <span class="cp-icon" data-cp-icon="check" data-part="done" aria-hidden="true"></span>Copy
    </button>
  </div>
</div>
```

```ts
import { enhanceCopy } from "@cplieger/ui/copy";

enhanceCopy(button, { source: keyElement, signal: page.signal });
enhanceCopy(feedButton, { text: () => feed.url, copied: "Feed address copied", signal: page.signal });
```

- The `<code>` scrolls a value longer than its box. When it is the `.cp-code`'s own `source`, `enhanceCopy` makes it a stop for the arrow keys only while it overflows, with `tabindex="0"` and `role="region"`. It is named by its own `aria-labelledby` or `aria-label`, else by the box's, so name the box. It follows a change to the box's name. The three start on, so a page can focus the text before its first layout. A value that fits is no stop once focus is off it, and a `tabindex` or `role` the page gave the `<code>` comes back, as it does when the `signal` aborts. A name of its own comes back with the `signal`, or at once when the `<code>` has a role. [table](../data/table.md#scroll-panel)'s `enhanceScrollRegion` is the same watch.
- Under a finger, Copy's target reaches 44px past the box's border.
- Give `source`, the element whose text is copied and selected when the write is refused, `text`, or both. With neither, `enhanceCopy` throws a `TypeError`. With `text` alone, a refused write puts the text in the hint and selects it there.
- `onCopy` runs after a written copy, so a page can tell whether a secret was copied.
- A written copy sets `data-async-status="success"` for 1.6 seconds. The button turns green and fades back as a [confirm](../buttons/confirm.md) button does, the check, which follows the copy drawing in the button, draws in its place, and its word stays Copy. `copied`, by default "Copied", is said through [announce](../feedback/announce.md).
- A refused write selects `source` and shows the hint for 6 seconds, by default "Selected. Press Ctrl+C to copy.", naming the Command key on a Mac. `selected(keys)` gives other words. The hint is `hint`, or a `.cp-help` made after the button's `.cp-code`, or after the button when it is in none.
- `signal` removes the listener and a hint `enhanceCopy` made.
