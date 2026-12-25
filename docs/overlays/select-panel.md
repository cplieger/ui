# select-panel

`@cplieger/ui/select-panel`

A choice of several from a list too long to scan, such as the labels on an entry. A `.cp-popover.cp-select-panel[data-variant="panel"]`, a [panel](panel.md)'s box at a popup's 8px inset, holds a `<form>` with a field that filters the options, a `role="listbox"` of options to check, and the button that applies the choice. It opens by its button's `popovertarget` and closes on Escape and on a press outside by itself. The [overlays guide](../guide/overlays.md) says when to use it.

```html
<button class="cp-button" type="button" popovertarget="labels">Labels</button>
<div class="cp-popover cp-select-panel" data-variant="panel" popover id="labels" role="dialog" aria-label="Labels">
  <form>
    <input class="cp-input" type="text" aria-label="Filter labels" placeholder="Filter labels">
    <ul role="listbox" aria-label="Labels">
      <li class="cp-list-row" role="option" aria-selected="false"><span class="cp-checkbox" aria-hidden="true"></span>Watch next</li>
      <li class="cp-list-row" role="option" aria-selected="true"><span class="cp-checkbox" aria-hidden="true"></span>Rewatch</li>
    </ul>
    <p class="cp-empty" hidden>No label matches.</p>
    <div class="cp-cluster"><button class="cp-button" data-variant="primary" data-size="sm" type="submit">Apply</button></div>
  </form>
</div>
```

```ts
import { enhanceSelectPanel } from "@cplieger/ui/select-panel";

enhanceSelectPanel(panel, { onApply: (chosen) => saveLabels(chosen), signal: page.signal });
```

- As the panel opens, its field is cleared and takes focus, and the first option is active.
- The list is an inline [combobox](../forms/combobox.md) of several (`multiple`), so its keys, its filter and its no-match line are the combobox's and the palette's. Typing shows only the options whose words hold the text, those that start with it first, and the panel puts your order back as it closes, so `onApply` takes the checked options in it. A `p.cp-empty`, if there is one, shows while none does, one muted line at an option's height and inset, and its words are said to a screen reader through [announce](../feedback/announce.md) on a page that called `installAnnouncer()`, since focus stays in the field.
- Up and Down move the active option, wrapping, while focus stays in the field, and the active option has `data-cp-active`. Enter checks or unchecks the active option, and a press checks or unchecks the one pressed. An option with `aria-disabled="true"` shows but is skipped.
- The form's one submit button applies the choice: `onApply` runs with the checked options in their order, once the panel has closed and focus is back on its button. Enter in the field never applies.
- Closing it any other way, by Escape or a press outside, puts back the choice it opened with.
- The field becomes a `combobox` that controls the listbox, which becomes `aria-multiselectable`, and an option is checked by its `aria-selected`. Each option is a `.cp-list-row` led by a `span.cp-checkbox` with `aria-hidden="true"`, which the stylesheet draws from the option's `aria-selected` as a form's checkbox, and a checked option takes no wash: only the active one does.
- A panel with no `<form>`, no `<input>` or no `role="listbox"` throws a `TypeError`.
- `signal` removes the listeners and the active option.
