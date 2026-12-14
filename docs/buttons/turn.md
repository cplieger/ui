# turn

`@cplieger/ui/turn`

A button whose icon acts out its word, such as Refresh. Its icon turns once per press, speeding up and slowing down. While work runs, it keeps turning, five turns at most so it stops moving within 5 seconds, and finishes the turn in progress when the work ends, so the icon always comes to rest upright. Once the work has run 150ms, as long as a [confirm](confirm.md) button waits before it turns busy, the button is marked busy until the work ends, so a fast answer plays its one turn and marks nothing. Under reduced motion the icon pulses instead, twice at most, and rests at full opacity while the button stays busy. The [buttons guide](../guide/buttons.md) says when to use it.

```ts
import { turn, turnWhile } from "@cplieger/ui/turn";

button.addEventListener("click", () => {
  void turnWhile(button, api.refresh());
});
```

- `turn(button, { by })` plays one turn of the button's `.cp-icon`. A turn already playing keeps going. `by` is the share of a full turn, 1 by default; a part turn lands on a spring. A settings cog with six teeth takes `{ by: 1 / 6 }` and rests looking as it started.
- `turnWhile(button, work)` turns the icon, for 4.5 seconds at most, and marks the button `aria-busy="true"` from 150ms into `work` until it settles, then resolves or rejects as `work` does. A later call on a busy button keeps its turn or pulse playing, so one busy stretch still stops moving within 5 seconds, and takes over its busy mark: an earlier call's settling leaves both to the latest.
