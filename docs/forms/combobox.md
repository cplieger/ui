# combobox

`@cplieger/ui/combobox`

The [combobox with a list popup](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) over a text field and a listbox you fill: the one filtered-list engine, which the [select panel](../overlays/select-panel.md) and the [command palette](../overlays/palette.md) run on too. Focus stays in the field while the arrow keys move through the options, and Enter or a press accepts one, or checks it in a choice of several. You decide which options show, or let it filter them by their words, and what accepting one does. The popup shows while it holds a visible option, or a line saying nothing matches. The [forms guide](../guide/forms.md) says when to use it.

```html
<label class="cp-label" for="jump">Jump to an entry</label>
<input class="cp-input" id="jump" type="text">
<ul class="cp-popover cp-listbox" id="jump-list" aria-label="Entries"></ul>
```

```ts
import { enhanceCombobox } from "@cplieger/ui/combobox";

enhanceCombobox(input, list, {
  onQuery: (text) => list.replaceChildren(...matches(text).map(optionRow)), // each row role="option"
  onAccept: (option) => openEntry(option.dataset.value),
  onText: (text) => showResults(text),
  onSettle: (text) => history.replaceState(null, "", `?q=${encodeURIComponent(text)}`),
  signal: page.signal,
});
```

- `filter` hides each option whose words do not hold the field's text, matched without case and anywhere in them, with each run of spaces as one: its text with `true`, or the words a function you pass reads from each option, as the palette leaves out an action's keys. It puts the options left in the [forms guide's match order](../guide/forms.md#a-form) inside their group, so with `autoActivate` Enter takes one that starts with the text, and puts your order back as the text is cleared and when `signal` aborts. A row you add while the order is changed follows the row it follows in the listbox. Off by default.
- `onQuery(text)` runs on each edit, after `filter` and before the options are read. Show, hide or render the listbox's `role="option"` rows there, the matches that start with the typed text first, in the [forms guide's match order](../guide/forms.md#a-form). An option that is hidden or inside a hidden group is out of the list. One with `aria-disabled="true"` shows, but the keys and a press skip it.
- After you replace the rows, or show and hide them, anywhere but in `onQuery`, as when a server's results arrive, call `refresh()`. Until then, Enter on the active option takes nothing once its row is gone or hidden, as a press on it would, so a value the list no longer shows never reaches `onAccept`.
- `onAccept(option)` runs after Enter on the active option or a press on one. The popup has closed, unless `multiple`. Call `refresh()` to run `onQuery` again and show the options, as a field that takes several values does.
- `multiple` makes it a choice of several: each option's `aria-selected` says whether it is checked, the listbox is `aria-multiselectable`, Enter or a press checks or unchecks the option and the popup stays, and Enter with no active option does nothing, so it never submits the field's form.
- `onText(text)` takes Enter with no active option. Without it, Enter does what the field does alone, such as submitting its form.
- A key an input method sends, such as the Enter that confirms Japanese, Chinese or Korean typing, is left to it, Safari's after the composition ends included: the list's keys skip it.
- `onSettle(text)` runs once typing has paused for `settle` ms (250 by default), for work too costly for each keystroke.
- `autoActivate` makes the first option active as typing changes the options, so Enter takes the best match. Given a function, it decides from the field's text, as [tokens](tokens.md) does so that only the part being typed is matched. `openOnFocus` shows the options as the field takes focus, and at a press on it later. Both are off by default.
- `clearOnEscape: false` keeps the text when Escape is pressed while the popup is closed, for a field whose own code takes back what was typed.
- The listbox becomes a manual popover placed under `anchor`, the field by default, as its implicit anchor, and takes its look from `.cp-popover.cp-listbox`. Keep it beside the field, so it stays inside any dialog that holds the field. In a window too short for the whole list on either side of the field, such as a phone held sideways or a page zoomed to 400%, the list shrinks into the room under the field, or over it when less than 6rem is left under, and scrolls. It never leaves the window or covers the field.
- `inline` keeps the listbox in place and shown, as in a [command palette](../overlays/palette.md): it is no popover, the field stays expanded, `autoActivate` makes the first option active even with no text, and Escape is left to what holds the field, such as its dialog.
- `popup` and `empty` show a line in place of the options while the typed text matches none. `popup` is the `.cp-popover.cp-listbox` that becomes the popover in the listbox's place, holding the listbox and `empty`, a `<p class="cp-empty" hidden>` whose words you write, one muted line at an option's height and inset. Its words are said to a screen reader through [announce](../feedback/announce.md) as it shows, on a page that called `installAnnouncer()`, since focus stays in the field. Without `empty`, the popup closes when no option is left.
- The listbox takes no Tab stop, since focus belongs in the field, and keeps its scrollbar's room as typing shows and hides the scrollbar, so the options never change width.
- `signal` removes the listeners and the field's combobox attributes, and closes the popup. The listbox joins the ids the field's `aria-controls` already holds, and only its id leaves. A second call on the same field replaces the first, and a call under an aborted `signal` writes nothing. Once its call is replaced or its `signal` aborts, the `refresh()` and `close()` it returned do nothing.

## An option's end word

An option is the [popup option row](../overlays/menu.md#the-option-row). A muted word at its end, in a `<small>`, marks an option that can still be chosen, such as a recipient who is away. The word is part of the option's name, so a screen reader hears "@otto Dormant". An option that cannot be chosen takes `aria-disabled="true"` instead, and the keys pass it.

```html
<li class="cp-list-row" role="option">@otto<small>Dormant</small></li>
```

## Options with a cover

An option that starts with a [`.cp-cover`](../guide/inventory.md) is drawn as an entry: its cover flush with the row's start, as wide as a list row's cover (`--cp-cover-row-w`) at its 2:3 shape, its title in a `<strong>` over a line of facts in a `<small>`, and the list running edge to edge. The covers stack with square corners and no gap between them, and the list's own two corners round the first and last. Give an `<img>` in the cover `alt=""`, since the title names the entry.

```html
<label class="cp-label" for="jump">Search the library</label>
<div class="cp-input-row" id="jump-row">
  <div class="cp-search"><input class="cp-input" id="jump" type="text" placeholder="Title, year or group"><button class="cp-button" data-variant="quiet" type="button" aria-label="Clear"></button></div>
  <button class="cp-button" type="button">Search</button>
</div>
<div class="cp-popover cp-listbox" id="jump-popup">
  <ul id="jump-list" aria-label="Entries">
    <li class="cp-list-row" role="option"><span class="cp-cover"><img src="frieren.webp" alt=""></span><strong>Frieren</strong><small>2023 · TV</small></li>
  </ul>
  <p class="cp-empty" hidden></p>
</div>
```

```ts
enhanceCombobox(input, list, {
  popup,
  empty,
  anchor: row,
  autoActivate: true,
  onQuery: (text) => {
    filter(text);
    empty.textContent = `No entry matches “${text.trim()}”`;
  },
  onAccept: (option) => openEntry(option),
  onSettle: () => {
    if (count() > 0) announce(`${String(count())} entries`);
  },
});
```

## Keys

| Key | Popup closed | Popup open |
| --- | --- | --- |
| Down | open with the first option active | the next option, wrapping |
| Up | open with the last option active | the previous option, wrapping, or the last with none active |
| Alt+Down | open with no option active | nothing |
| Alt+Up | nothing | close, keeping the text |
| Enter | `onText`, or else the field's own | accept the active option, or else `onText`. With `multiple`, check or uncheck it, or nothing. Nothing happens when the active option's row is gone or hidden |
| Escape | clear the text, or let it pass when the field is empty | close, keeping the text |
| Tab | the field's own | close, and move focus on |

The field carries `role="combobox"`, `aria-autocomplete="list"`, `aria-controls`, `aria-expanded` and `aria-activedescendant`, and the active option `data-cp-active` and, unless `multiple`, `aria-selected="true"`. A press on the list keeps focus in the field. The popup closes as focus leaves the field and its list. It says only its no-match line itself. The screen reader reads the active option, and a count of results is yours to [announce](../feedback/announce.md).
