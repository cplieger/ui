# confirm

`@cplieger/ui/confirm`

A button that confirms its own action in place. While the work runs it turns busy, with the spinner and its busy words. Then it turns green, a check draws and its words roll to the done words. After a moment it returns to rest by itself. Save, Grab and a confirmed Delete all use this cycle, and a danger button stays red as it confirms. The [buttons guide](../guide/buttons.md) says when to use it.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

## Markup

```html
<button class="cp-button" data-variant="primary" type="button" id="save">
  <span class="cp-icon" data-cp-icon="save" aria-hidden="true"></span>
  <span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span>
  <span class="cp-icon" data-cp-icon="check" data-part="done" aria-hidden="true"></span>
  <span class="cp-roll">Save changes</span>
</button>
```

Build the three icons with `createIcons` from `@cplieger/ui/icons`, the busy and done ones after the button's own. The stylesheet shows the one that matches the button's state, and hides an icon only for a face that follows it.

## Script

```ts
import { enhanceConfirm } from "@cplieger/ui/confirm";

const save = enhanceConfirm(button, { busy: "Saving…", done: "Saved", signal: page.signal });
button.addEventListener("click", async () => {
  try {
    if ((await save.run(() => api.saveSettings(form))) && !page.signal.aborted) {
      announce("Settings saved");
    }
  } catch (err) {
    showError(err);
  }
});
```

- `run(work)` runs `work` through `withAsyncFeedback` from `@cplieger/reactive/dom`, the cycle every app's buttons share, so `@cplieger/ui/confirm` needs `@cplieger/reactive` installed. The button stays enabled and keeps focus throughout.
- `run(work)` resolves `true` once `work` succeeded, after any busy hold. It resolves `false`, without calling `work`, while the button is pending or busy or after `signal` aborts, so one request goes at a time. Work handed to it then is dropped, never queued: a second control that must always act, such as a Retry beside it, starts its request itself and checks the `false`.
- A run during the done state ends it and starts at once, so a press while "Saved" shows saves the change made since.
- When `work` rejects, the button returns to rest at once and the rejection passes through. Show the error with a notice or a toast.
- The button carries `data-async-status`: `pending` from the press, `busy` once the work has run 150ms, held at least 400ms once shown so it never flashes, `success` for 1.6 seconds, and none at rest. `aria-busy="true"` is set exactly while it is `busy`. Work that ends within 150ms shows no busy state. These numbers are reactive's `ASYNC_TIMING`, the same for every button.
- The button returns to the words it had when it was pressed, so a label such as "Grab 3" that follows a selection comes back right.
- `setRest(text)` gives the button new words to rest on, such as "Retry" after work that failed or "Show the last 3" after a page loaded. At rest it rolls to them at once. During a run it rests on them when the run ends.
- The words change in sight but are not announced. Announce the outcome yourself.
- A second `enhanceConfirm` on the same button ends the first, as its `signal` would, so the first handle's `run` resolves `false` from then on.
- A run under way when its call ends, by `signal` or by a second call, still settles as its work did: `true` once the work succeeds, or the work's rejection, while the button is already back at rest and shows no done state. Read `signal.aborted` to tell such an end apart, as the example does.

| Option | Default | What it does |
| --- | --- | --- |
| `busy`, `done` | | The words while the work runs and once it is done. `done: false` is for a button whose success replaces it, such as Create in a dialog that then shows what it made: busy, then straight back to rest. |
| `width` | see below | `"glide"` follows each word's width. `"fixed"` is as wide as its widest state, icon and words, from the moment it is enhanced, and shows each state's content centred in it, so nothing beside it moves at any frame of a cycle, under reduced motion too, and its words only roll up and down. |
| `onRest` | none | Runs each time the button is back at rest after a run, done, failed or ended by `signal`, such as for a save bar that leaves then. A run started during the done state goes on without a rest, so `onRest` waits for it. |
| `signal` | none | Aborting it puts the button back at rest at once, a busy hold included, and takes back its `data-cp-confirm` and a fixed button's hidden cell; later runs resolve `false`. A `signal` that has already aborted writes nothing. |

The width defaults to `"fixed"` inside a `.cp-split`, so the caret never moves, and in a table's `data-col="actions"` cell, so the other columns never move. [load-more](../data/load-more.md) asks for it too, and it is `"glide"` elsewhere. A fixed button lays every state's icon and words in one hidden cell across it, and the browser sizes the button from that cell, so a web font that loads late, zoom and text spacing change its width with no script measuring. Its width is one exact value in every state, so nothing beside it moves even by a fraction of a pixel, and its words stay on one line. Change a fixed button's rest words through `setRest`, or before a press: its hidden cell takes the words on the button at each press. A rule that shows a fixed button's icon alone, such as a narrow table's row action, hides its words with `> .cp-roll { display: none; }`, which hides its hidden cell too, so the button then holds its icon's width through every state.

In a split button, the action grows over its caret while it works, and the split turns green as one shape. See the [inventory](../guide/inventory.md#buttons).
