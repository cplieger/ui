# date-range

`@cplieger/ui/date-range`

Two native date fields with the quick ranges people use most. A quick range fills both dates, typing a date clears the quick range, and an end before the start is an error on the end. The platform's own calendar does the picking. The [forms guide](../guide/forms.md) says when to use it.

```html
<fieldset class="cp-choices">
  <legend class="cp-label">Activity between</legend>
  <div class="cp-segmented" role="radiogroup" aria-label="Quick ranges">
    <label><input type="radio" name="range" value="1">Today</label>
    <label><input type="radio" name="range" value="7" checked>7 days</label>
    <label><input type="radio" name="range" value="all">Any time</label>
  </div>
  <div class="cp-form">
    <div class="cp-field"><label class="cp-label" for="from">From</label><input class="cp-input" id="from" type="date"></div>
    <div class="cp-field"><label class="cp-label" for="to">To</label><input class="cp-input" id="to" type="date"></div>
  </div>
</fieldset>
```

```ts
import { enhanceDateRange } from "@cplieger/ui/date-range";

enhanceDateRange(fieldset, { earliest: firstActivity, signal: page.signal });
```

- The first `<input type="date">` is the start and the second the end. A quick range is a radio valued by the days it spans up to today, so `"7"` is the last seven days with today, or `"all"`. With `earliest`, the first day the app has data for, `"all"` fills the range from that day to today, so the fields always show what the range covers. Without it, `"all"` leaves both dates empty, which a native date field shows as a blank box on some platforms, so pass `earliest` when the app knows it.
- A checked quick range fills the dates as the range starts. A change of either date unchecks every quick range.
- An end before the start marks the end field as [form](form.md)'s `reportErrors` does, with `order` as its words, by default "The end comes before the start." A hidden `.cp-field-error` in the markup, its `id` the end field's followed by `-error`, keeps its icon. The range clears only its own error, and `reportErrors` leaves it.
- Every change reaches your code as the fields' and the radios' own `change` events. A quick range the person picks fires `input` and `change` on both dates too. The fill as the range starts fires none.
- A range with fewer than two date fields throws a `TypeError` before it writes anything. A second call on the same range replaces the first.
- `today()` gives the day the quick ranges end on, by default the clock's. `signal` removes the listener.
