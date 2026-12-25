# choice

`@cplieger/ui/choice`

A radio's own field, such as "Every [30] minutes", live only while its radio is chosen. The [forms guide](../guide/forms.md) says when to use it.

```html
<fieldset class="cp-choices">
  <legend class="cp-label">Run checks</legend>
  <div class="cp-list-row">
    <input class="cp-radio" type="radio" name="cadence" id="every" checked aria-labelledby="every-l minutes every-u">
    <span data-part="field">
      <label id="every-l" for="every">Every</label>
      <input class="cp-input" id="minutes" type="number" min="5" value="30" aria-label="Minutes between checks">
      <label id="every-u" for="every">minutes</label>
    </span>
  </div>
  <label class="cp-list-row"><input class="cp-radio" type="radio" name="cadence"><span class="cp-cell-stack"><span>Only when triggered</span><small>From the webhook or the Run button</small></span></label>
</fieldset>
```

```ts
import { enhanceChoiceFields } from "@cplieger/ui/choice";

enhanceChoiceFields(fieldset, { signal: page.signal });
```

- While its radio is not chosen, the field leaves the tab order and carries `aria-disabled="true"`. It is never `disabled`, because a focused field that turns disabled drops focus to the page.
- Each choice is a list row, as in [list-row](../data/list-row.md): a `label.cp-list-row` led by its radio, or, for the radio with a field, a `div.cp-list-row` holding the radio, then `span[data-part="field"]` with the field and its words. `enhanceChoiceFields` finds each field's radio in its `.cp-list-row`.
- The row holds a field, so it is no `<label>`: its words are labels of its radio, so a press on "Every" or "minutes" chooses it, and only they and the field show a pointer.
- Focusing the field, by a press on it, chooses its radio and fires `input` and `change` on the radio, as a press of the radio would.
- `enhanceChoiceFields` returns `sync`, which marks the fields again. Call it after adding choices, since otherwise a new field is marked at the group's next change.
- `signal` removes the listeners and the state written on the fields.
