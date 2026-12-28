# menu

`@cplieger/ui/menu`

The [menu button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/) over a native popover. The button opens a `role="menu"` popover by `popovertarget`, and the popover closes on Escape and on a press outside, returning focus to the button. The [overlays guide](../guide/overlays.md) says when to use it.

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

enhanceMenu(menu, { onSelect: (item, opener) => run(item, opener), signal: page.signal });
```

- `enhanceMenu` is called once per menu, however many buttons open it. Every element whose `popovertarget` or `commandfor` names the menu is an opener, including rows added later, so one menu can serve every row of a list. The menu sits by the opener pressed, and only that opener reads as expanded.
- The menu opens with focus on its first item, and ArrowDown and ArrowUp on an opener open it at the first or the last item. Choosing an item and Escape give focus back to the opener, even in Safari, where a click focuses no button. A menu a script opened with no `source` gives it back to what had focus as it opened, inside a shadow root too, and its `onSelect` gets a null opener.
- The arrow keys wrap through the items, Home and End go to the ends, and typed letters jump to the item they start. The same letter again steps through the items it starts.
- A `menuitem` that is chosen closes the menu and calls `onSelect(item, opener)`. A `menuitemcheckbox` toggles its `aria-checked`, and a `menuitemradio` checks itself and unchecks the others in its `role="group"`. Both keep the menu open and then call `onSelect`. `opener` is the button that opened the menu, so a menu every row shares runs a choice for the row it was opened from. It is null for a menu a script opened, unless the script named one of its openers, as in `menu.showPopover({ source: button })`, which then owns the menu as a press would.
- `onOpen(opener)` runs with the button pressed before the menu shows, so the host can fill it or set each item's `hidden` for that row. The menu is one element, so a flag one row set stays until the next `onOpen` writes it: set every item both ways, `hidden` true where the row disallows it and false where it allows it.
- An item with `aria-disabled="true"` takes focus but cannot be chosen.
- A `popover="manual"` menu closes on Escape and on a press outside it and its openers, as an automatic popover does by itself.
- A menu, its openers and its context zone work in a same-origin frame's document as in the page's.
- Aborting `signal` removes the listeners and the openers' ARIA, and closes the menu if this call opened it. The menu joins the ids an opener's `aria-controls` already holds, and only its id leaves.

## A row's primary beside its menu

A row whose item has one decision to press at once, such as Merge or Re-run, and several lesser ones gives that one `data-part="primary"` beside its ⋯ button, which comes last: a worded small `.cp-button` (a `button`, or an `a[href]` such as Open on GitHub with `rel="external"`) or a `.cp-split`, whose caret menu holds Merge as. Every other action is in the menu. A `div.cp-list-row` holds the pair as its direct children, or a table row's `td[data-col="actions"] > .cp-toolbar`.

```html
<li><div class="cp-list-row">
  <span class="cp-cell-stack"><a href="/pull/482">Fix the subtitle offset</a><small>#482</small></span>
  <div class="cp-split" data-part="primary">
    <button class="cp-button" data-size="sm" type="button" aria-label="Merge #482">Merge</button>
    <button class="cp-button" data-size="sm" type="button" popovertarget="merge-as" aria-label="Merge as, #482">…</button>
  </div>
  <button class="cp-button" data-variant="quiet" data-size="sm" type="button" popovertarget="more" aria-label="More for #482">…</button>
</div></li>
```

- Under 18rem of the list, or under 30rem of a table's flush `.cp-panel`, the primary is hidden and leaves the tab order. A primary away from rest, its [confirm](../buttons/confirm.md) cycle busy or done (`data-async-status` on it or a button in it), shows at every width, so a run chosen from the menu draws where the person sees it. A list whose rows hold a primary is that size container, `cp-actions`, sized as if empty, so in a shrink-to-fit host such as a popover it asks for 24rem, or the window less 2rem. A list with no primary is no container.
- The app writes nothing in the menu for it. Opened from a row that hides its primary, by its ⋯ button, the arrow keys or [the context menu](#context-menu), the menu draws first an item standing for it, then an `hr`, and takes them away when it closes. A row that shows its primary gets no copy, so a wide row never offers it twice.
- A button primary's item is a `button.cp-list-row[role="menuitem"]`, a link's an `a.cp-list-row[role="menuitem"]` with its `href`, `rel` and `target`. A split gives its main button's item, then an `hr` and a `role="group"` named as its caret menu, holding an item for each of that menu's items left shown after its `onOpen` ran with that row's caret. With none left, or a caret menu `enhanceMenu` never enhanced, the main button's item stands alone. Each item takes its source's name and lead glyph, and `aria-disabled="true"` while its source is disabled.
- Choosing a copied button or split item presses its source in that row, the row's primary or the caret menu's item, before `onSelect` hears the copy, so the app's one handler on the row's own controls runs for that row. For a split item the row's caret becomes the caret menu's opener first, so the caret menu's `onSelect` hears `(item, caret)` for that row. A copied link follows its `href`.
- One ⋯ menu and one caret menu serve every row, at either width. An action that is also an ordinary ⋯ item, such as Merge on someone else's pull request whose primary is Open on GitHub, stays where the app wrote it, once.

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

`enhanceContextMenu(zone, menu, { touch, onOpen, onSelect, hold, decline, signal })` opens a `popover="manual"` menu inside `zone`. It opens at the pointer on a right click, a pen's barrel button or a Control-click, at the pressed element's box on the menu key, and on a touch as `touch` says. Under `"hold"`, a pen's long press opens it too. `onOpen` gets the element pressed, so the menu can be filled for that row, and `onSelect` gets it as its opener. The menu draws the pressed row's hidden primary first, as above. A press outside or Escape closes it.

```ts
import { enhanceContextMenu } from "@cplieger/ui/menu";

enhanceContextMenu(list, menu, { touch: "hold", onSelect: (item, row) => run(item, row), signal: page.signal });
enhanceContextMenu(output, menu, { touch: "release", decline: (press) => claimed(press.pointerId), signal: page.signal });
```

`touch` is required, `"hold"` or `"release"`. A call without it, or with another value, throws a `TypeError` and binds nothing, so a zone of selectable text never falls through to the row gesture.

- `"hold"` is for a list of rows. A finger held still for `hold` ms (500 by default) opens the menu while it is down, or the browser's touch `contextmenu` does if it comes first, as Android's does at 400 ms. A pen held still opens it where the browser sends a long press for it, as Chromium does. The hold selects no text and opens no browser menu. The call marks `zone` with `data-cp-context`, so at the coarse tier the stylesheet turns off text selection and iOS's callout there, the root included. A link keeps its callout and an editable field its selection. The stylesheet does not reach into a shadow tree, so a shadow tree in a `"hold"` zone restores them in its own stylesheet. It sets `-webkit-touch-callout: default` on its links and fields, and `-webkit-user-select: text` and `user-select: text` on its fields. At the fine tier it still selects. Aborting `signal` removes the mark.
- `"release"` is for a zone whose long press already means something: selecting a word, a link's preview, or lifting an item to drag it. There is no timer and no mark, and nothing cancels a selection. A long press's `contextmenu`, a finger's before the lift or a pen's, stays the browser's. The menu opens where the finger lifts, once all of these hold:
  - The press lasted strictly longer than `hold` ms.
  - It stayed still.
  - It was the only press in the zone and the only finger.
  - The browser's own menu, a scroll or a drag did not cancel it.
  - It left the document's selection where it was, inside an open shadow root too.
  - `decline` let it.

In both modes:

- A press that starts on a link (`:any-link`) or in an editable field (`:read-write`) is the browser's, inside an open shadow root too, so no menu opens. The browser's link or text menu shows for it. In a `"hold"` zone on iPhone and iPad, a shadow tree's link or field shows that menu only once the tree's own stylesheet restores it, as `"hold"` says.
- `decline(press)` is asked as the menu is about to open, at the `contextmenu`, the hold or the lift. A true answer leaves the press to the browser, so no menu opens and nothing is cancelled. `press` is a `ContextPress`. Its `target` is the element pressed, inside an open shadow root too. For a keyboard, `target` is the focused element. Its `x` and `y` are where the menu would open. Its `pointerType` is `"mouse"`, `"pen"`, `"touch"`, or `""` for a keyboard or assistive technology. Its `pointerId` is the pointer's id, or -1 for a keyboard.
- One press opens the menu once, whichever event comes first. A later `contextmenu` for the same press, as Windows sends at the lift, opens nothing. The click that ends a press that opened the menu clicks nothing, whatever the pointer.
- Still means at most `PRESS_SLOP_PX`, 10 CSS pixels, from where the press started on each axis, as `isStill(dx, dy)` answers. A host that tells a tap from a press in the same zone imports `isStill` and passes its longest tap as `hold`, so the two agree at both edges.

One `popover="manual"` menu can take both calls, so a row's ⋯ button and a right click on the row open the same menu. The menu keeps one set of item listeners, so a key moves once and a check toggles once, and the call that opened it last closes it and gets `onSelect`.
