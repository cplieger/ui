# turn

`@cplieger/ui/turn`

A button whose icon acts out its word, such as Refresh. Its icon turns once per press, speeding up and slowing down. While work runs, it keeps turning, five turns at most so it stops moving within 5 seconds, and finishes the turn in progress when the button comes to rest, so the icon always rests upright. The work runs through the same cycle as a [confirm](confirm.md) button, `withAsyncFeedback` from `@cplieger/reactive/dom`, with no done state: the button stays enabled and focused, reads `data-async-status="pending"` from the press, and turns `busy`, with `aria-busy="true"`, once the work has run 150ms, held at least 400ms once shown. A fast answer plays its one turn and marks nothing busy. Under reduced motion the icon pulses instead, twice at most, and rests at full opacity while the button stays busy. The [buttons guide](../guide/buttons.md) says when to use it.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

```ts
import { turn, turnWhile } from "@cplieger/ui/turn";

button.addEventListener("click", () => {
  // A press while it turns would start a second refresh.
  if (button.hasAttribute("data-async-status")) {
    return;
  }
  turnWhile(button, api.refresh()).catch(showError);
});
```

- `turn(button, { by })` plays one turn of the button's `.cp-icon`. A turn already playing keeps going. `by` is the share of a full turn, 1 by default; a part turn lands on a spring. A settings cog with six teeth takes `{ by: 1 / 6 }` and rests looking as it started.
- `turnWhile(button, work)` turns the icon of `button`, an `HTMLButtonElement`, for 4.5 seconds at most, through the cycle above, then settles as `work` does, after any busy hold of its own run. A failure puts the button back at rest at once and rejects with the work's reason. A call on a button already pending or busy leaves its turn and busy mark to the run that holds them, and settles as its own work does: one busy stretch keeps one turn or pulse, so it still stops moving within 5 seconds.
