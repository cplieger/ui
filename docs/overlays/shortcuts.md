# shortcuts

`@cplieger/ui/shortcuts`

A page's keyboard shortcuts, declared once. One map names every key with what it does, the group it is listed under and its action. The layer answers those keys across the page, and `?` opens the `.cp-keys` list drawn from the same map, so the list and the keys cannot disagree. The [overlays guide](../guide/overlays.md) says when to use it.

```html
<dialog class="cp-dialog" id="keys" aria-labelledby="keys-title" closedby="any">
  <div data-part="frame">
    <header><h2 id="keys-title">Keyboard shortcuts</h2><button class="cp-button" data-variant="quiet" type="button" commandfor="keys" command="close" aria-label="Close"><span class="cp-icon" data-cp-icon="x" aria-hidden="true"></span></button></header>
    <div class="cp-dialog-body"><div class="cp-keys"><p>Release tracker 3.0.0</p></div></div>
  </div>
</dialog>
```

```ts
import { enhanceRovingFocus } from "@cplieger/ui/roving-focus";
import { enhanceShortcuts } from "@cplieger/ui/shortcuts";

const rows = enhanceRovingFocus(library, { items: "a", orientation: "vertical", signal: page.signal });
const shortcuts = enhanceShortcuts(
  [
    { keys: "/", label: "Jump to an entry", group: "Anywhere", run: () => jump.open() },
    { keys: "Mod+K", label: "Command palette", group: "Anywhere", run: () => palette.open() },
    { keys: "g o", label: "Go to the overview", group: "Go to", run: () => go("/") },
    { keys: "j", label: "Next row", group: "Library", run: () => rows.move(1) },
    { keys: "k", label: "Previous row", group: "Library", run: () => rows.move(-1) },
    { keys: "x", label: "Select the row", group: "Library", run: () => select(rows.current()) },
  ],
  { list: dialog, enabled: settings.shortcuts, signal: page.signal },
);
shortcuts.setEnabled(false); // the person turned single keys off
```

## The map

Each entry is `{ keys, label, group, run, control? }`.

- `keys` is one key, two plain keys pressed in turn (`"g o"`), or a key held with `Ctrl`, `Alt`, `Shift`, `Meta` or `Mod` joined by `+` (`"Mod+K"`). One key is any one character (`"/"`, `"j"`, `"𐐀"`), a named key as `KeyboardEvent.key` names it (Escape, Enter, Tab, Backspace, Delete, Insert, Home, End, PageUp, PageDown, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, F1 to F24), or `"Space"` for the space bar. `Mod` is Command on a Mac and Ctrl elsewhere, and the list shows it so. A press answers only when it holds exactly the modifiers its entry names: `Mod+K` runs on Ctrl+K off a Mac and on Command+K on one, never on Ctrl+Command+K. Since a map runs on both, `Mod` collides with the same key under Ctrl or Meta. On a Mac, outside a field that takes text, an `Alt` letter or digit is matched by its key's place, since Option types another character there (Option+K types "˚"). The place is that letter's place on a US keyboard, so on another layout the key can carry another label: on a French keyboard, `Alt+Q` runs on the key labelled A. A name that is not one of these, such as `"space"`, `"Esc"` or `"ab"`, throws. Tab and Shift+Tab move focus, so a key of Tab with no Ctrl, Alt, Meta or Mod throws.
- Shift joins only a letter or a named key. A typed character such as `?` carries its own Shift, so `"Shift+/"` throws: write `"?"`, and `"Ctrl+?"` for Ctrl with it. A letter answers in either case unless the map also names it with Shift: beside `"Shift+N"`, `"n"` answers only without Shift, and `"Shift+N"` answers only with it, in either key of a sequence too. A single letter beside a sequence that starts with its Shift form follows the same rule: beside `"Shift+G l"`, `"g"` runs on g without Shift, and Shift+G starts the sequence.
- A sequence's two keys take no Ctrl, Alt, Meta or Mod (`"g Ctrl+K"` throws), so the silences and the off switch below cover it as they cover a single key.
- The second key of a sequence counts within one second of the first, and a held key's repeat neither starts nor ends one. The first key does nothing alone, so a key cannot both start a sequence and stand alone.
- `label` is what the list says the key does, and `group` the heading it is listed under. Groups come in the order the map first names them.
- `run(event)` runs on the key, whose own action is prevented.
- `control` returns the control the key stands for, such as the Hand on button for `h`, and is read at each press. While that control has `aria-disabled="true"`, the key runs nothing and focuses the control, so its reason shows and a screen reader says it, as [A control that cannot act now](../guide/buttons.md#a-control-that-cannot-act-now) says. When it returns `null`, the key runs.
- The layer adds `?` to the first group, "This list", which opens the list. A key given twice (`"j"` and `"J"`, or `"Mod+K"` and `"Ctrl+K"`), a key the layer cannot read, or a list dialog with no `.cp-keys` throws a `TypeError`.

## When a key answers

- Never while a modal dialog is open or focus is in an open popover: an overlay keeps its own keys, Escape among them.
- A key with no Ctrl, Alt or Meta stays silent while focus is where a letter types or picks: an `input` that takes text, a `textarea`, a `select`, a `[contenteditable]`, a `role="textbox"`, `searchbox` or `combobox`, an open menu or a listbox, which use letters for type-ahead, or a `<video>` or `<audio>` with `controls`, whose player takes Space and the arrow keys. It stays silent during an input method's composition too.
- A key a focused control acts on itself is left to it. Space is left to a control it presses, such as a button, a checkbox or a tab. Enter is left to a link, a button, a `summary`, an `input`, or an element whose role is `button`, `link`, `tab`, `option` or a `menuitem` role. The arrows, Home, End, PageUp and PageDown are left to a range or a radio.
- A character Option types on a Mac, or AltGr types, is left to a field that takes text, and so is an input method's own key (`keyCode` 229 too, which WebKit sends after composition ends). Either drops a pending sequence's first key.
- A key a focused element already handled, by preventing its default, is left to it.

## The off switch

`enabled` (default true) and `setEnabled(on)` turn every key with no Ctrl, Alt or Meta on or off, `?` among them, as WCAG 2.1.4 asks. Keys with a modifier keep working. The list is redrawn to show only the keys that answer. The app keeps the person's choice in its own setting, such as a `.cp-switch` named "Keyboard shortcuts".

## Moving between rows

`j`, `k` and `x` act on a list through its [roving focus](../core/roving-focus.md): `move(1)` and `move(-1)` move as its arrows do, and `current()` is the row Tab enters at, which a focus on a control in a row, such as its checkbox, makes that row. The layer adds no row mover of its own.

## The list

`list` is the `<dialog>` holding the `.cp-keys` element. Its `<section>` children are replaced, a `<section>` per group, each an `h3.cp-label` over a `<dl>` of what a key does and its `<kbd>` caps. A combination is one `<kbd>` holding a `<kbd>` per key, and a sequence two caps with `words.then` ("then") between them. Any other child, such as a last `<p>` with the build version, stays after them. `open()` opens it from elsewhere, such as an account menu's Keyboard shortcuts item. `words.list` names the `?` row ("This list"). `signal` removes the listener.
