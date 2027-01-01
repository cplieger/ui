# outcome

`@cplieger/ui/outcome`

An action whose result is worth keeping in view, such as Download in a table of releases. The button turns busy while the action runs, then its cell holds the result in the success tone: its words, a link to what it made when there is one, and Undo when the app can take the action back. Or it holds the failure above Retry, or alone when it is final. When the app sent the act to another system and has not yet seen it land, the cell holds a waiting line instead until there is evidence, and never reads as unknown. Focus moves with it, so it never drops to the page. The cell keeps one width through every state, so no column beside it moves. The [status guide](../guide/status.md) says when to use it.

The subpath imports `parseInstant` from `@cplieger/httpwire` and the button cycle from `@cplieger/reactive/dom`, both optional peers of ui, so install them beside ui: reactive at 3.0.0-dev.11 or later.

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
    <a href="/releases/arid-04"><span class="cp-icon" data-cp-icon="circle-check" aria-hidden="true"></span>Downloaded · Pinned</a>
    <button class="cp-button" type="button" … inert>…<span class="cp-roll">Download</span></button>
    <button class="cp-button" data-size="sm" type="button" inert>…<span class="cp-roll">Retry</span></button>
  </span>
</td>

<td data-col="actions">
  <span class="cp-outcome">
    <span class="cp-state" data-cp-state="failed" id="cp-outcome-state-1">The provider timed out.</span>
    <button class="cp-button" type="button" … inert>…<span class="cp-roll">Download</span></button>
    <button class="cp-button" data-size="sm" type="button" aria-describedby="cp-outcome-state-1">…<span class="cp-roll">Retry</span></button>
  </span>
</td>
```

## An action that can be taken back

A row action such as Mute or Add triage can be undone. `run` resolves with `undo`, and the cell offers a quiet Undo under the result's words, in the button's place. Words with no `href` are plain text in the success tone:

```ts
enhanceOutcome(button, {
  run: (signal) =>
    api.mute(pull, { signal }).then(() => ({
      words: "Muted until a new push",
      undo: (undoSignal) => api.unmute(pull, { signal: undoSignal }),
    })),
  words: { busy: "Muting…" },
  signal: view.signal,
});
```

```html
<td data-col="actions">
  <span class="cp-outcome">
    <span class="cp-state" data-cp-state="done" id="cp-outcome-state-4">Muted until a new push</span>
    <button class="cp-button" type="button" … inert>…<span class="cp-roll">Mute</span></button>
    <button class="cp-button" data-size="sm" type="button" inert>…<span class="cp-roll">Retry</span></button>
    <button class="cp-button" data-size="sm" type="button" data-variant="quiet" aria-describedby="cp-outcome-state-4">…<span class="cp-roll">Undo</span></button>
  </span>
</td>
```

Undo runs `undo` through its own busy cycle, "Undoing…". Once it resolves, the cell is back at rest with the action's button on show, as `rest` leaves it. A rejection shows its sentence above Undo, in the danger tone, and Undo is offered again. A result with `href` links its words above Undo the same way, and keeps the link above a failed undo's sentence, since the act still holds. The app's own `succeed` takes `undo` too, such as for a row its record shows muted.

## An act still on its way

Some acts go to another system, such as a re-run sent to GitHub, and the answer can be lost on the way back. The app then keeps a record of the act and refuses the same act on the same object until that system shows it or the app's bound passes. The cell shows that record as a waiting line, in the act's own place, in every tab and after a reload, before anyone presses. The app draws it from its own record, through the read and the change feed it already has, with the handle `enhanceOutcome` answers, and gives the cell its one read of the record as `check`:

```ts
const draw = (act: RunAct | undefined): void => {
  if (act?.state === "sent") {
    outcome.wait({ act: "Re-run", by: act.byYou ? "you" : act.by, since: act.since, waitingFor: "GitHub to show it", nextCheck: act.nextCheck, boundEnds: act.boundEnds, overdue: act.overdue });
  } else if (act?.state === "seen") {
    outcome.succeed({ href: act.url, words: `Re-run · run ${act.number}` });
  } else if (act?.state === "failed") {
    outcome.fail(new Error(act.reason));
  } else {
    outcome.rest();
  }
};

const outcome = enhanceOutcome(button, {
  run: (signal) => api.rerun(run.id, { signal }).then((seen) => ({ href: seen.url, words: `Re-run · run ${seen.number}` })),
  mayHaveRun: (reason) => api.mayHaveRun(reason),
  check: (signal) => api.runAct(run.id, { signal }).then(draw),
  words: { busy: "Re-running…", again: "Re-run again", checking: "Checking whether the re-run was sent" },
  signal: view.signal,
});

// On load, and on each change of the run's record the feed brings.
draw(record.act);
// The feed reconnected: its catch-up may hold nothing, so read once.
feed.addEventListener("reconnect", () => {
  outcome.check();
});
```

**A lost answer in the tab that pressed.** The press's own answer can be lost too: no answer came, or the server answered `outcome_unknown`. The act may be on its way or may never have left, so the cell shows "Checking whether it was sent", or the app's `checking` words, never a time it was sent, and runs `check` once. The answer draws the record: the waiting line once the app's record holds the act, or the button again with `rest` when it holds none, as when a press was made while the host restarted or the laptop was offline. The app decides which answers mean the act may have run, with `mayHaveRun`. Without it, or for a failure it answers false for, such as for a Download the app keeps no record of, the cell shows the failure above Retry.

**One read, never a poll.** The cell runs `check` after a press that may have run or was refused, once when a `wait`'s `boundEnds`, or a refusal's `Retry-After`, passes while its line is on show, and when the app calls `check()`, such as on the feed's reconnect. Each move of the cell ends the read under way. The read at a bound's end offers the act again only when the record it draws is `overdue`, so the app's record turns overdue at its bound, or the app draws a record whose `boundEnds` has passed as overdue. A read that rejects leaves the line neutral, `Couldn't check whether it was sent`, above a Check status control that reads once more.

**A record newer than the press wins.** Once the app moves the cell, the press under way ends and its answer is dropped. A run the feed showed before the press timed out keeps its link. The one exception is a refusal for the act on show, by its `detail.since`: it still says the press was not sent.

**Waiting.** The line is a `.cp-state` in the busy tone, with its spinner, in the button's place. Every control is held, `inert` and hidden, never shown disabled. It says what was pressed, by whom and when, what the app waits to see, and when it checks next:

```html
<td data-col="actions">
  <span class="cp-outcome">
    <span class="cp-state" data-cp-state="busy" id="cp-outcome-state-1" tabindex="-1">Re-run sent at 2:02 PM by you. Waiting for GitHub to show it · next check 2:04 PM</span>
    <button class="cp-button" type="button" … inert>…<span class="cp-roll">Re-run</span></button>
    <button class="cp-button" data-size="sm" type="button" inert>…<span class="cp-roll">Re-run again</span></button>
    <button class="cp-button" data-size="sm" type="button" inert>…<span class="cp-roll">Retry</span></button>
  </span>
</td>
```

**A press that was not sent again.** When a press is refused because the act's first press is still on its way, the server's 409 `action_unresolved` problem with `detail.since` and a `Retry-After`, the cell shows the same waiting line in its not-sent words, such as "Not sent again: the first press, at 2:02 PM, is still on its way · can be sent again after 2:32 PM", where the second time is the end of the app's bound, from `Retry-After`. Once a `wait` has named the act and what the app waits for, the line names them too, with the first press's time from the refusal or else from that `wait`, and that `wait`'s next check while it is still ahead: "Not sent again: Re-run from 2:02 PM is still on its way. Waiting for GitHub to show it · next check 2:04 PM". A later `wait` for the same act, as the record catches up, keeps the not-sent line and gives it those facts. It is said politely, with no danger tone and no failure. `enhanceOutcome` reads it from what `run` rejects with, or what the app passes to `fail`: any object whose `code` is `"action_unresolved"`, such as a failed `@cplieger/reactive/fetch` client result, so an app writes no case of its own. A press in another tab is refused this way when the feed has not reached it yet.

**After the bound.** Once the app's bound passes with nothing seen, the app sets `overdue`. The line turns neutral, in the idle tone with no glyph, and says the first press may still take effect. The act is offered again below the line, worded as the act itself, and described by the line: the control `words.again` names, such as "Re-run again", or without it the act's own button, such as "Re-run". A press is sent once more as a new act:

```html
<td data-col="actions">
  <span class="cp-outcome">
    <span class="cp-state" data-cp-state="idle" id="cp-outcome-state-1">Re-run sent at 2:02 PM by you. Not shown yet, and it may still take effect.</span>
    <button class="cp-button" type="button" … inert>…<span class="cp-roll">Re-run</span></button>
    <button class="cp-button" data-size="sm" type="button" aria-describedby="cp-outcome-state-1">…<span class="cp-roll">Re-run again</span></button>
    <button class="cp-button" data-size="sm" type="button" inert>…<span class="cp-roll">Retry</span></button>
  </span>
</td>
```

**Evidence.** When the app's record shows the act landed or failed, `succeed` or `fail` replaces the line with the settled states above: the result, or the failure above Retry.

The same `.cp-outcome` works wherever the act sits. In a detail panel, it sits where the act's button would, and the line wraps inside the button's width, so the panel's other actions keep their places:

```html
<section class="cp-panel" aria-labelledby="run-412-h">
  <h2 id="run-412-h">CI on dev, run 412</h2>
  <dl class="cp-facts">…</dl>
  <div class="cp-toolbar">
    <span class="cp-outcome">
      <span class="cp-state" data-cp-state="busy" id="cp-outcome-state-2" tabindex="-1">Re-run sent at 2:02 PM by Ana. Waiting for GitHub to show it · next check 2:04 PM</span>
      <button class="cp-button" type="button" … inert>…<span class="cp-roll">Re-run</span></button>
      …
    </span>
    <a class="cp-button" data-variant="quiet" href="https://github.com/owner/repo/actions/runs/412">Open on GitHub</a>
  </div>
</section>
```

In a batch bar, it holds a bulk action, and the facts name the act on the selection, such as `{ act: "Re-run of 3 runs", by: "you", since, waitingFor: "GitHub to show them" }`. Pass the bar's `sync` as `onRest`, so the action is relabelled for the selection each time its cycle ends. On each change of the selection, in the bar's `onChange`, the app calls `wait` while the act on it is still on its way, and `rest` when the selection holds none. That move ends a press under way, so the next press sends the rows its label names. Each row's own outcome, where it has one, still shows its act:

```html
<section class="cp-batchbar" aria-label="Selected runs">
  <span class="cp-batch-count">3 selected</span>
  <button class="cp-button" data-size="sm" type="button" data-batch-clear>Clear</button>
  <span class="cp-outcome">
    <span class="cp-state" data-cp-state="busy" id="cp-outcome-state-3" tabindex="-1">Re-run of 3 runs sent at 2:02 PM by you. Waiting for GitHub to show them · next check 2:04 PM</span>
    <button class="cp-button" data-variant="primary" data-size="sm" type="button" data-batch-action="Re-run" inert>…<span class="cp-roll">Re-run 3</span></button>
    …
  </span>
</section>
```

## API

- `enhanceOutcome(button, opts)` wires `button`, which holds a `.cp-roll` with its words and its `spinner-arc` busy span and sits in a `.cp-outcome`, and answers its `Outcome`. It throws a `TypeError` without the `.cp-roll`, or when its parent is not a `.cp-outcome`, as when it sits directly in its cell. That error names the wrapper. The button may be enhanced before its `.cp-outcome` is in its cell. A second call on the same button ends the first, as its `signal` would, and lays the cell out anew.
- `OutcomeOptions` = `{ run, words, retryable?, mayHaveRun?, check?, onRest?, signal? }`.
  - `run(signal)` runs the action and resolves with an `OutcomeResult`. A rejection is the failure, or the not-sent line when it carries `code: "action_unresolved"`.
  - `words` = `{ busy, said?, failed?, failedSaid?, retry?, waiting?, overdue?, notSent?, again?, checking?, unchecked?, check?, undo?, undoing?, undoFailed? }`. A word function that throws is reported to the page as an uncaught error, and its default takes its place, so the cell still settles.
    - `busy` is the button's words while the action runs, such as "Downloading…", and is required.
    - `said(result)` is said politely once the action succeeded, by default the result's words.
    - `failed(reason)` is the failure's sentence, by default the message of the `Error` `run` rejected with, else "The action failed.".
    - `failedSaid(reason)` is said assertively once the action failed, by default the failure's sentence.
    - `retry` is Retry's words, by default "Retry".
    - `waiting(facts)` is the waiting line, by default "{act} sent at {since} by {by}. Waiting for {waitingFor} · next check {nextCheck}", without the next check when `nextCheck` is absent.
    - `overdue(facts)` is the line after the bound, by default "{act} sent at {since} by {by}. Not shown yet, and it may still take effect."
    - `notSent(refused)` is the line for a refused press, by default "Not sent again: the first press, at {since}, is still on its way · can be sent again after {boundEnds}", without either time it lacks. Once a `wait` gave the facts, it reads "Not sent again: {act} from {since} is still on its way. Waiting for {waitingFor} · next check {nextCheck} · can be sent again after {boundEnds}", without a next check that has passed.
    - `again` is the act offered after the bound, such as "Re-run again", by default the button itself. The control is laid out from the start, with the button's icon, only when it is set.
    - `checking` is the line while the cell checks whether a press that may have run was sent, by default "Checking whether it was sent".
    - `unchecked` is that line once `check` failed, by default `Couldn't check whether it was sent`.
    - `check` is the words of the control that runs `check` again, by default "Check status". The control is laid out from the start only when `check` is set.
    - `undo` is Undo's words, such as "Unmute", by default "Undo". The control is laid out, `inert` and hidden, by the first result that carries `undo`.
    - `undoing` is Undo's words while it runs, by default "Undoing…".
    - `undoFailed(reason)` is the sentence for an undo that failed, shown above Undo and said assertively, by default the message of the `Error` `undo` rejected with, else `Couldn't undo. The action still holds.`.
  - `retryable(reason)` says whether Retry may follow what `run` rejected with, by default true. A failure it answers `false` for is final, such as a job that failed and spent the handle it ran on: running it again could not succeed, so the person starts over elsewhere, such as by searching again. A `retryable` that throws is reported to the page, and Retry is offered.
  - `mayHaveRun(reason)` says whether what `run` rejected with means the act may have been sent, such as no answer or `outcome_unknown`, by default false. The cell then shows the checking line and runs `check`, never the failure. A `mayHaveRun` that throws is reported to the page, and the failure is shown.
  - `check(signal)` is the app's one read of its record of the act, which it draws on the handle, `rest` for no record. Its signal aborts when the cell next moves.
  - `onRest()` runs each time a control is back at rest after a run, such as a batch bar's `sync`.
  - `signal` ends the wiring and any action under way, which then writes nothing, and takes back what the cell made: its line, its link and every control besides the button, which is on show again. A `signal` that has already aborted writes nothing.
- `Outcome` = `{ wait, rest, succeed, fail, check }`, the cell moved by the app from its own record of the act. Each move ends a press under way and drops its answer, since the record owns the cell from then on, except a refusal for the act on its way on show. After `signal` ends, a call does nothing.
  - `wait(facts)` shows the waiting line, or the line after the bound when `facts.overdue` is true. A not-sent line on show stays, with these facts, for the same act. It throws Intl's `RangeError` for an invalid date its default words write, and then changes nothing, a press under way included.
  - `rest()` puts the act back at rest: the line or the link leaves, the button is on show, and nothing is said.
  - `succeed(result)` shows the result, as a press's success does.
  - `fail(reason)` shows the failure as a press's does, or the not-sent line for an `action_unresolved` reason.
  - `check()` runs `check` while an act on its way is on show, and otherwise does nothing.
- `OutcomeResult` = `{ words, href?, undo? }`. `words` is what the action did, such as "Downloaded · Pinned". `href` is the address that links those words to what it made, without which they are plain text in the success tone. So they are with an address that [`gate`](../content/link.md) refuses, such as one from another server that holds code. `undo(signal)` takes the action back and adds Undo. Its signal aborts with the module's.
- `OutcomeWait` = `{ act, by, since, waitingFor, nextCheck?, boundEnds?, overdue? }`: what was pressed, such as "Re-run", who pressed it, such as "you", when, as a `Date`, what the app waits to see, such as "GitHub to show it", when it checks next, when its bound ends, and whether the bound has passed. Two waits with the same act, by and since are the same act. Times are written as the short time today, else with the day.
- `OutcomeUnresolved` = `{ reason, since?, boundEnds? }`, what `notSent` gets: the refusal, the first press's time from its `detail.since`, an RFC 3339 instant read by `@cplieger/httpwire`'s `parseInstant`, and when the block ends, now plus its `retryAfterMs`. A value that does not read as a time, `parseInstant`'s refusals included, is left out.

## Behaviour

- A press runs the action through [confirm](../buttons/confirm.md)'s cycle with `done: false` and its `"fixed"` width: the button turns busy, carries `aria-busy` and stays focusable. A second press while it runs does nothing.
- Enhancing adds Retry, and the act offered again when `words.again` is set, to the `.cp-outcome`, `inert` and hidden. The cell is as wide as the widest of its controls, at rest and busy, from the start.
- A success shows the link at the cell's end, and every control goes `inert` and hidden. The link's words wrap inside the cell's width, centred in a press area at least as tall as the button's. Words with no `href` are a `.cp-state[data-cp-state="done"]` in the same place. A result with `undo` puts its words above Undo, which takes the button's place. A press on Undo ends with the button alone, or with its failure's sentence above Undo.
- A failure shows a `.cp-state[data-cp-state="failed"]` with the sentence above Retry, both at the cell's end, and the button goes `inert` and hidden. The sentence wraps inside the cell's width, so the row may grow taller while it shows, and no column moves. Retry runs the same action through the same cycle: a success replaces the failure with the link, and a second failure puts its sentence in place of the first.
- A final failure shows its sentence alone, in the button's place at the cell's end, and the button and Retry go `inert` and hidden, so the cell keeps its width. Nothing in the cell runs the action again.
- The checking, waiting and not-sent lines show alone in the button's place, like a final failure, and wrap the same way. The line after the bound sits above the act offered again, which runs the same action through the same cycle, and a failed check's line above Check status. `rest` returns the cell to the button alone.
- Focus moves to the link, to Retry, Check status, Undo or the act offered again, or to a line shown alone (`tabindex="-1"`, out of the tab order) when it was in the cell before the change, or was on the page after a press. A reader who moved on keeps their place, and a line the app draws on load takes no focus.

## Accessibility

- Each result is said through [announce](announce.md), a failure assertively, since it answers what the person just did. When focus moves onto a line shown alone, or onto a control described by the line, or onto the link with its own words, that focus move says it instead, so it is said once.
- The checking, waiting, not-sent and after-bound lines are each said politely once, when that line appears for an act. A `wait` for another act, such as a batch bar's new selection, is said too. A later `wait` for the same act and line, such as a next check that moved, changes the words silently.
- Retry, Check status and the act offered again are described by the line above them, set before focus moves, so a screen reader names why they are there. The cell adds and removes only the line's id in `aria-describedby`, so the app's own descriptions stay.
- The failed state is a word after its glyph in the danger tone, so colour is never the only signal. The waiting line's words say what is happening, and the spinner only marks it. No state reads "Unknown".
