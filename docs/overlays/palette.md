# palette

`@cplieger/ui/palette`

A command palette, for an app with many places and actions: a dialog near the top of the window with its search field focused, typing narrows its list of actions, the arrow keys move through them while focus stays in the field, and Enter or a press runs one. It is a `<dialog class="cp-dialog cp-palette">` over an inline [combobox](../forms/combobox.md). The [overlays guide](../guide/overlays.md) says when to use it.

```html
<button class="cp-button" type="button" commandfor="palette" command="show-modal">Open, or press <kbd>Ctrl</kbd> <kbd>K</kbd></button>
<dialog class="cp-dialog cp-palette" id="palette" aria-label="Command palette" closedby="any">
  <div class="cp-palette-field">
    <span class="cp-icon" data-cp-icon="search" aria-hidden="true"></span>
    <input type="text" aria-label="Search actions and pages" placeholder="Search actions and pages">
  </div>
  <ul role="listbox" aria-label="Actions">
    <li class="cp-list-row" role="option" data-value="library"><span class="cp-icon" data-cp-icon="library" aria-hidden="true"></span><span>Go to the library</span><kbd>G L</kbd></li>
    <li class="cp-list-row" role="option" data-value="settings"><span class="cp-icon" data-cp-icon="settings" aria-hidden="true"></span><span>Open settings</span><kbd>,</kbd></li>
  </ul>
  <p class="cp-empty" hidden>No action matches.</p>
</dialog>
```

```ts
import { installDialogs } from "@cplieger/ui/dialog";
import { enhancePalette } from "@cplieger/ui/palette";
import { enhanceShortcuts } from "@cplieger/ui/shortcuts";

installDialogs({ signal: page.signal });
const palette = enhancePalette(dialog, { onRun: (option) => run(option.dataset.value), signal: page.signal });
enhanceShortcuts([{ keys: "Mod+K", label: "Command palette", group: "Anywhere", run: () => palette.open() }], { list, signal: page.signal });
```

- `onRun(option)` runs after Enter on the active action or a press on one, as the palette closes. Focus goes back to where it was before the palette opened.
- Typing shows the actions whose words hold the text, ignoring case and the keys a `<kbd>` names, in the [forms guide's match order](../guide/forms.md#a-form): those that start with the text first, then those where a later word does. The first action shown is active, so Enter runs the best match. The list is back in your order once the palette closes.
- While no action matches, the `p.cp-empty` shows, one muted line where the first action would be, and its words are said to a screen reader through [announce](../feedback/announce.md).
- `open()` opens it, from the page's [shortcuts](shortcuts.md) map for Ctrl+K, or Command+K on a Mac, or from a menu's item.
- Each open starts with the field empty and every action shown. Escape and, with `closedby="any"`, a press outside close it.
- While the field holds focus its whole row takes the focus ring, drawn inside the palette's edge, beside the ring on the action the arrows reach: one marks where typing goes, the other where Enter goes. Both are `Highlight` in forced colours.
- The list is at most 20rem tall and scrolls. In a short window, at 400% zoom or a phone held sideways, it shrinks to the room under the field, so every action stays in reach.
- A dialog with no `<input>` or no `role="listbox"` throws a `TypeError`. `signal` removes the listeners.

The keys at an action's end are muted words, as in a [menu](menu.md). A list of every shortcut is the `.cp-keys` list in a dialog, drawn by [shortcuts](shortcuts.md) from the keys the page answers.
