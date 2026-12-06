# outcome

`@cplieger/ui/outcome`

A row's action whose result is worth keeping in view, such as Download in a table of releases. The button turns busy while the action runs, then its cell holds the result: a link to what it made, in the success tone, or the failure above Retry, or alone when it is final. Focus moves with it, so it never drops to the page. The cell keeps one width through every state, so no column beside it moves.

The button sits in a `.cp-outcome`, the cell's content in every state:

```html
<td data-col="actions">
  <span class="cp-outcome">
    <button class="cp-button" data-size="sm" type="button" aria-label="Download [Arid] Frieren S01E04">
      <span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>
      <span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span><span class="cp-roll">Download</span>
    </button>
  </span>
</td>
```

```ts
import { enhanceOutcome } from "@cplieger/ui/outcome";

enhanceOutcome(button, {
  run: (signal) =>
    api.download(release, { signal }).then((file) => ({ href: file.url, words: "Downloaded · Pinned" })),
  words: {
    busy: "Downloading…",
    said: () => "Downloaded and pinned.",
    failedSaid: (reason) => `Download failed: ${reason instanceof Error ? reason.message : "try again."}`,
  },
  signal: view.signal,
});
```

Settled, the cell reads as below. The controls that are not on show stay in place, `inert` and hidden, so the cell keeps their width:

```html
<td data-col="actions">
  <span class="cp-outcome">
    <button class="cp-button" … inert>…<span class="cp-roll">Download</span></button>
    <button class="cp-button" data-size="sm" type="button" inert>…<span class="cp-roll">Retry</span></button>
    <a href="/releases/arid-04"><span class="cp-icon" data-cp-icon="circle-check" aria-hidden="true"></span>Downloaded · Pinned</a>
  </span>
</td>

<td data-col="actions">
  <span class="cp-outcome">
    <span class="cp-state" data-cp-state="failed" id="cp-outcome-failed-1">The provider timed out.</span>
    <button class="cp-button" … inert>…<span class="cp-roll">Download</span></button>
    <button class="cp-button" data-size="sm" type="button" aria-describedby="cp-outcome-failed-1">…<span class="cp-roll">Retry</span></button>
  </span>
</td>
```

## API

- `enhanceOutcome(button, opts)` wires `button`, which holds a `.cp-roll` with its words and its `spinner-arc` busy span and sits in a `.cp-outcome`. It throws a `TypeError` without the `.cp-roll`, or when its parent is not a `.cp-outcome`, as when it sits directly in its cell. That error names the wrapper. The button may be enhanced before its `.cp-outcome` is in its cell.
- `OutcomeOptions` = `{ run, words, retryable?, signal? }`.
  - `run(signal)` runs the action and resolves with `{ href, words }`, the link to the result and its words. A rejection is the failure.
  - `words` = `{ busy, said?, failed?, failedSaid?, retry? }`. A word function that throws is reported to the page as an uncaught error, and its default takes its place, so the cell still settles.
    - `busy` is the button's words while the action runs, such as "Downloading…", and is required.
    - `said(result)` is said politely once the action succeeded, by default the result's words.
    - `failed(reason)` is the failure's sentence, by default the message of the `Error` `run` rejected with, else "The action failed.".
    - `failedSaid(reason)` is said assertively once the action failed, by default the failure's sentence.
    - `retry` is Retry's words, by default "Retry".
  - `retryable(reason)` says whether Retry may follow what `run` rejected with, by default true. A failure it answers `false` for is final, such as a job that failed and spent the handle it ran on: running it again could not succeed, so the person starts over elsewhere, such as by searching again. A `retryable` that throws is reported to the page, and Retry is offered.
  - `signal` ends the wiring and any action under way, which then writes nothing.

## Behaviour

- A press runs the action through [confirm](../buttons/confirm.md)'s cycle with `done: false` and its `"fixed"` width: the button turns busy, carries `aria-busy` and stays focusable. A second press while it runs does nothing.
- Enhancing adds Retry to the `.cp-outcome`, `inert` and hidden. The cell is as wide as the widest of the button and Retry, at rest and busy, from the start.
- A success shows the link at the cell's end, and the button and Retry go `inert` and hidden. The link's words wrap inside the cell's width, centred in a press area at least as tall as the button's.
- A failure shows a `.cp-state[data-cp-state="failed"]` with the sentence above Retry, both at the cell's end, and the button goes `inert` and hidden. The sentence wraps inside the cell's width, so the row may grow taller while it shows, and no column moves. Retry runs the same action through the same cycle: a success replaces the failure with the link, and a second failure puts its sentence in place of the first.
- A final failure shows its sentence alone, in the button's place at the cell's end, and the button and Retry go `inert` and hidden, so the cell keeps its width. Nothing in the cell runs the action again.
- Focus moves to the link, to Retry, or to a final failure's sentence (`tabindex="-1"`, out of the tab order) when it was on the button, or had dropped to the page. A reader who moved on keeps their place.

## Accessibility

- Each result is said through [announce](announce.md), a failure assertively, since it answers what the person just did. A final failure that takes focus is said by that focus move instead, so it is said once.
- Retry is described by the failure's sentence, so a screen reader names why it is there.
- The failed state is a word after its glyph in the danger tone, so colour is never the only signal.
