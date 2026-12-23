# stepper

`@cplieger/ui/stepper`

A number between a minus and a plus. Each press steps the number field by its own `step`, within `min` and `max`, and the number rolls to its new value. The [forms guide](../guide/forms.md) says when to use it.

```html
<div class="cp-field">
  <span class="cp-label" id="checks-l">Parallel checks</span>
  <div class="cp-stepper" role="group" aria-labelledby="checks-l">
    <button class="cp-button" data-variant="quiet" type="button" data-step="-1" aria-label="Fewer" data-cp-tip="Fewer">…</button>
    <input type="number" min="1" max="8" value="3" aria-labelledby="checks-l">
    <button class="cp-button" data-variant="quiet" type="button" data-step="1" aria-label="More" data-cp-tip="More">…</button>
  </div>
</div>
```

```ts
import { enhanceStepper } from "@cplieger/ui/stepper";

enhanceStepper(stepper, { signal: page.signal });
```

- `data-step` says how many of the field's steps a press moves, negative for the minus.
- Each change fires `input` and `change` on the field, as typing would, and is said through [announce](../feedback/announce.md) when an announcer is installed.
- The button at an end the value cannot pass carries `aria-disabled="true"`, keeps its focus and does nothing. The marks follow typed values too.
- The bar is one field box: its field's `aria-invalid`, `data-tone="warning"` and `disabled` give it a field's error, warning and disabled looks. While the field is disabled, both buttons carry `aria-disabled="true"` and a press of one does nothing.
- The number rolls up as it grows and down as it shrinks, laid over the field. A keystroke ends the roll at once, and under reduced motion the value only changes.
- A `.cp-stepper` whose value is a `.cp-stepper-value` button, such as a zoom that resets on a press, takes the same look and leaves the steps to the app. That value keeps one width, set for "100%", so a shorter value sits centred and the plus never moves. Its name stays its visible value, and a tip says what a press does (`data-cp-tip="Reset to 100%"`), which [tooltip](../overlays/tooltip.md) gives as its description.
- Shift with Up or Down moves ten steps.
- The stepper is one bar, one control tall, and its minus, its number and its plus each fill that height, so under a finger each is at least 44px square. A bar too wide for its column, at 320px or under large text, wraps its parts onto a second row inside its edge.
- `signal` removes the listeners, the roll and the end marks.

## Signed steps of several sizes

The same bar holds a signed value in a text field between steps of several sizes, such as a sensor's calibration offset. A Reset sits beside the bar and names the field it resets through `aria-controls`.

```html
<div class="cp-field">
  <label class="cp-label" for="offset" id="offset-l">Calibration offset, in °C</label>
  <div class="cp-cluster" data-gap="tight">
    <div class="cp-stepper" role="group" aria-labelledby="offset-l">
      <button class="cp-button" data-variant="quiet" type="button" data-step="-10" data-cp-tip="Lower by 1 degree">−1 °C</button>
      <button class="cp-button" data-variant="quiet" type="button" data-step="-1" data-cp-tip="Lower by 0.1 degrees">−0.1 °C</button>
      <input id="offset" type="text" value="+1.25" inputmode="decimal" data-min="-20" data-max="20" data-step="0.1" aria-describedby="offset-help">
      <button class="cp-button" data-variant="quiet" type="button" data-step="1" data-cp-tip="Raise by 0.1 degrees">+0.1 °C</button>
      <button class="cp-button" data-variant="quiet" type="button" data-step="10" data-cp-tip="Raise by 1 degree">+1 °C</button>
    </div>
    <button class="cp-button" data-variant="quiet" type="button" data-reset="0" aria-controls="offset">Reset</button>
  </div>
  <span class="cp-help" id="offset-help">Up and Down move 0.1&nbsp;°C, with Shift 1&nbsp;°C.</span>
</div>
```

- The field is a text `<input>`, since a number field can show no "+". It takes its range and step from `data-min`, `data-max` and `data-step`, and Up and Down step it. It keeps one width, set for a value such as "−20.00".
- It shows a sign before the value at the step's or the markup's decimals, whichever is finer, with a true minus: "+1.25", "−1.25" or "0.00". `format(value)` gives another form. A typed value settles to that form within the range once the field changes, and text that is no number puts back the last value.
- A button marked `data-reset` whose `aria-controls` names the field's id sets the value to that attribute's value, or with no value back to the markup's value. The field needs its id for it.
- Give each button a tip that says what it does, such as `data-cp-tip="Lower by 1 degree"`, since "−1 °C" alone reads as "minus 1 °C". The tip describes the button, and its name stays its visible words, so speech input reaches it by what it shows.
