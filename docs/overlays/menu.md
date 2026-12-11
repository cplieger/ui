# menu

`@cplieger/ui/menu`

The [menu button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/) over a native popover. The button opens a `role="menu"` popover by `popovertarget`, and the popover closes on Escape and on a press outside, returning focus to the button.

```html
<button class="cp-button" type="button" popovertarget="sort">Sort</button>
<div class="cp-popover cp-menu" popover id="sort" role="menu">
  <div class="cp-list-heading" aria-hidden="true">Sort by</div>
  <div role="group" aria-label="Sort by">
    <button class="cp-list-row" role="menuitemradio" aria-checked="true" type="button">Name</button>
    <button class="cp-list-row" role="menuitemradio" aria-checked="false" type="button">Added</button>
  </div>
  <hr>
  <button class="cp-list-row" role="menuitemcheckbox" aria-checked="false" type="button"><span class="cp-checkbox" aria-hidden="true"></span>Show posters</button>
  <button class="cp-list-row" role="menuitem" type="button" data-tone="danger">Clear filters</button>
</div>
```

```ts
import { enhanceMenu } from "@cplieger/ui/menu";

enhanceMenu(menu, { onSelect: (item) => run(item), signal: page.signal });
```

- `enhanceMenu` is called once per menu, however many buttons open it. Every element whose `popovertarget` or `commandfor` names the menu is an opener, including rows added later, so one menu can serve every row of a list. The menu sits by the opener pressed, and only that opener reads as expanded.
- The menu opens with focus on its first item, and ArrowDown and ArrowUp on an opener open it at the first or the last item. Choosing an item and Escape give focus back to the opener, even in Safari, where a click focuses no button.
- The arrow keys wrap through the items, Home and End go to the ends, and typed letters jump to the item they start. The same letter again steps through the items it starts.
- A `menuitem` that is chosen closes the menu and calls `onSelect`. A `menuitemcheckbox` toggles its `aria-checked`, and a `menuitemradio` checks itself and unchecks the others in its `role="group"`. Both keep the menu open and then call `onSelect`.
- An item with `aria-disabled="true"` takes focus but cannot be chosen.
- A `popover="manual"` menu closes on Escape and on a press outside it and its openers, as an automatic popover does by itself.
- Aborting `signal` removes the listeners and the openers' ARIA, and closes the menu if this call opened it.

## The option row

A menu's items and the options of a [combobox](../forms/combobox.md), a [select panel](select-panel.md) and a [palette](palette.md) are [list rows](../data/list-row.md) with their role: each `[role^="menuitem"]` and `[role="option"]` carries `class="cp-list-row"`. The popup is the list, and it sets the list's sizes of a control row:

- The lead, optional: a `.cp-icon` in the muted ink, a `span.cp-checkbox` with `aria-hidden="true"` for a `menuitemcheckbox` or a select panel option, drawn from the row's `aria-checked` or `aria-selected` as the form's checkbox is, or in a combobox a `.cp-cover`.
- The words: the item's name.
- The end, optional, pushed to the row's end: the keys that run it in a `<kbd>`, a muted `<small>` such as a language code, a count or "Dormant", or a quiet `.cp-badge` for a word that should stand out, such as "suggested". Its text is part of the option's name, so give the row an `aria-label` when the end needs words of its own, as "French, fr".
- The height: a control row's, `--cp-control-h-sm` at the fine tier and 44px under a finger or `data-targets="larger"`.
- The gap: `--cp-option-gap`, 2px, between rows at both pointer tiers, so the reached option and the one under a pointer never touch. A combobox's options led by a cover are the one exception: their covers stack as one strip, with no gap. It is a gap in the list's grid, not a margin, so a row's hit area stays its height. A menu's `<hr>` keeps 4px on each side, the gap included.
- A group's heading is a `div.cp-list-heading` with `aria-hidden="true"` before a `role="group"` that its own `aria-label` names, so the menu owns only items, groups and separators. A line that names no group, such as "Signed in as cplieger", is the same hidden heading, and its words join the menu's `aria-label` ("Account, signed in as cplieger").
- The option the keys reach, where Enter goes, takes the selected wash in `--cp-accent-12` ink and the focus ring drawn inside its edge, so a scrolling list never clips it: the menu item with keyboard focus, the combobox's or palette's active option (`aria-selected`), and the select panel's (`data-cp-active`, since its `aria-selected` means checked). Only that option is washed: a checked item shows its box or its tick. The ring holds 3:1 against the wash and the popup in both themes, and is `Highlight` in forced colours. A menu opened by a click focuses its first item with the wash alone, until a key moves focus. An option under a mouse takes the list row's hover wash, with no ring, because the ring marks where the keyboard is.
- `aria-disabled="true"` draws the row in the disabled ink, and `data-tone="danger"` on a menu item in the danger ink.

```html
<a class="cp-list-row" role="menuitem" href="/report?kind=season">Wrong season mapping<span class="cp-badge" data-variant="quiet">suggested</span></a>
```

## Context menu

`enhanceContextMenu(zone, menu, { onOpen, onSelect, hold, signal })` opens a `popover="manual"` menu at the pointer on a right click inside `zone`, or on a finger held still for `hold` ms (500 by default). `onOpen` gets the element pressed, so the menu can be filled for that row. A press outside or Escape closes it. The hold selects no text and opens no browser menu, and the lift that ends it clicks nothing. The call marks `zone` with `data-cp-context`, so at the coarse tier the stylesheet turns off text selection and iOS's link callout there, the root included. At the fine tier it still selects. Aborting `signal` removes the mark.

One `popover="manual"` menu can take both calls, so a row's ⋯ button and a right click on the row open the same menu. The menu keeps one set of item listeners, so a key moves once and a check toggles once, and the call that opened it last closes it and gets `onSelect`.
