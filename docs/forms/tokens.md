# tokens

`@cplieger/ui/tokens`

A field that holds chosen values as chips, such as search terms, languages or tags. Enter or a comma adds the typed words, and the words it refuses, a value already there or one past a limit, stay in the field. With suggestions, the list narrows as you type, and Enter or a press takes an option. Left or Backspace from the field reaches the chips, where Left and Right move and Backspace or Delete removes one. The [forms guide](../guide/forms.md) says when to use it.

```html
<div class="cp-field">
  <label class="cp-label" for="langs">Subtitle languages, in order</label>
  <div class="cp-tokens">
    <span class="cp-token" data-value="English"><span>English</span><button type="button" aria-label="Remove English"></button></span>
    <input id="langs" type="text" placeholder="Add a language">
  </div>
  <ul class="cp-popover cp-listbox" id="langs-list" aria-label="Languages">
    <li class="cp-list-row" role="option">French<small>fr</small></li>
    <li class="cp-list-row" role="option">German<small>de</small></li>
  </ul>
</div>
```

```ts
import { createTokenLimit, enhanceTokens } from "@cplieger/ui/tokens";

const langs = enhanceTokens(box, { suggestions: list, max: 3, name: "lang", onChange: save, signal: page.signal });
langs.values; // ["English"]

const tags = createTokenLimit(32);
for (const picker of pickers) enhanceTokens(picker, { limit: tags, signal: page.signal });
```

- A chip in the markup is a `.cp-token` with `data-value`, its words and an empty remove `<button>`, which the field gives its `x` icon span unless it holds a `.cp-icon` already. The field names each remove button, by default "Remove English", and keeps it out of the tab order, since the arrow keys reach it.
- A value already there, in any case, shakes instead of doubling, or rings once under reduced motion, and is said as its chip writes it, by default "French is already chosen". Enter, a typed comma, a paste and a drop all take the field's words the same way: they split at each comma, and a pasted or dropped line break counts as one. The parts refused stay in the field, each followed by a comma, so the next word starts a part of its own. A caret edit tries them again only when it brings a comma or Enter, so editing one never adds it half typed. A paste or a drop tries the whole field at once. Each change is said once through [announce](../feedback/announce.md), its parts in order and the limit's words last, such as `dub added; seasonal is already chosen` or "French removed", and `onChange` gets the values in order.
- `max` sets a limit. At the limit the field turns read-only and `aria-disabled="true"`, never disabled, so focus on it is never lost and Backspace still reaches the chips, even while the field holds words it refused. `note`, or a `.cp-help` made after the field, says "3 chosen, the most allowed." and describes the field.
- The box is one field box: its input's `aria-invalid`, `data-tone="warning"` and `disabled` give it a field's error, warning and disabled looks. A disabled field keeps its chips in the muted ink, so what it holds can be read, and each chip's Remove carries `aria-disabled="true"` while it is: a press, Backspace or Delete on one does nothing.
- `limit` shares one limit across several fields, such as three tag pickers that fill one setting of at most 32 tags. `createTokenLimit(32)` makes it, and each field takes it as `limit`. A value counts once, whichever fields hold it, and `limit.size` is the count. A field whose `signal` aborts leaves the count.
- At the shared limit a field still takes a value another field holds, since that adds nothing to the count, and its note says "32 chosen, the most allowed. You can still add one chosen in another field." A field turns read-only only once it holds every value counted.
- `name` gives each chip a hidden input of that name, so a form sends the values. The form's reset puts back the chips the field started with, quietly, and [form](form.md#unsaved-changes)'s `guardChanges` counts the field as one change against them.
- `suggestions` is a listbox that [combobox](combobox.md) drives. The field hides the options that are chosen, that do not match the typed text or that a limit leaves no room for, puts the matches in the [forms guide's match order](../guide/forms.md#a-form), those that start with the text first, and opens the list as it takes focus. Your order comes back as the text is cleared and when `signal` aborts. An option's value is its `data-value`, or else its text before any element, such as the words before a `<small>`.
- `textOf(value)` says what a value is called on its chip and in what is said, where that is not the value itself, such as a repository's name for its number.
- `allowNew` lets typed words become a value of their own. It is on without suggestions and off with them. With both, the last option offers to add the typed words, such as `Add “winter”`, whenever they match no option exactly. Enter with no option active takes the field's words as it does with no suggestions.
- Typed words that differ only in upper and lower case are one value. Where only what is listed can be chosen, every option is a value of its own, so `Main` and `main` stand beside each other.
- An input method's own Enter, such as the one that confirms Japanese, Chinese or Korean typing, adds nothing, Safari's after the composition ends included.
- A search field's glass is a `.cp-icon` first in the field. While results load, a `.cp-loader` with `data-size="ui"` takes its place at its size, so the chips and the words do not move.
- Under a finger each remove button's target is 44px square. The rows of chips, the chips beside each other and the field's edge sit far enough apart that no target covers another, and one line stays one control tall.
- A box with no `<input>` of its own throws a `TypeError`, `enhanceTokens: the field has no <input>`, before the field writes anything.
- A `full` or `limited` that throws is reported to the page as an uncaught error, and its default takes its place, so every field on a shared limit still rewrites.
- `words` gives other words for `remove`, `added`, `removed`, `already`, `addNew`, `full` and `limited`.
- `add(value)` adds a value as a press would, and returns false when it is empty, already there or past a limit. `remove(value)` removes one.
- `signal` removes the listeners, the note's id from `aria-describedby`, and a note the field made, and gives the input back the read-only state, `aria-disabled` and placeholder it was served with. The ids the page put there stay, and so do the chips, each with its Remove and hidden input. A `signal` that has already aborted writes nothing, and its `add()` takes nothing.
- A second `enhanceTokens` on the same box ends the first, as its `signal` would, and takes the chips it finds as they are.
