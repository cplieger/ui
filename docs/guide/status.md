# Status

How a screen says what it is doing and what went wrong, while it loads, when something needs saying, and in the header's status. Each element's page holds its markup and API: [header-status](../navigation/header-status.md), [announce](../feedback/announce.md), [attention](../feedback/attention.md), [batch-report](../feedback/batch-report.md), [chip](../feedback/chip.md), [jobs](../feedback/jobs.md), [loader](../feedback/loader.md), [loading-region](../feedback/loading-region.md), [notifications](../feedback/notifications.md), [outcome](../feedback/outcome.md), [proposal](../feedback/proposal.md), [skeleton](../feedback/skeleton.md) and [toast](../feedback/toast.md). The [inventory](inventory.md#status) lists the classes.

## Loading

Every region that loads data has four designed states, for loading, empty, error and full. Pick the loading state by what is coming:

| Situation | Show |
| --- | --- |
| The first load of content whose shape is known, such as a table or a list | a skeleton in that shape (`.cp-skeleton`) |
| An action on one control, such as Save or Retry | `spinner-arc` in the control beside its label, with `aria-busy="true"` on it |
| Work with known steps, such as a check of 8 sources | a progress bar (`.cp-progress`) and the step in words, such as "3 of 8" |
| A job that moves through named stages, such as a grab that is found, sent, downloading and imported | a step track (`.cp-track`), in a table row its compact form (`.cp-track-compact`). When the job stops reporting, the track is kept grey with the time it was last known (`data-kept` and `.cp-kept`) |
| Work with no known length, such as a full check that the server accepted | a status line that names the work, the time it started and its latest progress, with Cancel when the work can stop |
| A request with no answer by its own deadline | the error state, with what to try next |

- Show a skeleton through `skeletonTiming(paint, { showDelayMs: 200, minVisibleMs: 400 })` from `@cplieger/ui/skeleton`. A fast answer never flashes a skeleton, and a shown one stays long enough to read.
- Each request has its own deadline, set by the app for that operation. Background work the server accepted is a job, not a pending request. It keeps running past any request deadline, and it moves to the app's activity history when the person leaves the screen.
- Mark the loading region `aria-busy="true"` while it loads, and set `aria-busy="false"` once it settles into empty, error or full. Announce the outcome, such as "12 results" or "Check failed", through `@cplieger/ui/announce`, whose regions are on the page before the load starts.
- A busy button keeps its label and reads as work in progress with an ellipsis, such as "Saving…".
- Empty says what belongs here and offers the one action that fills it (`.cp-empty`). Error says what broke and what to do next, in a notice where the region would be. It never apologises and never stays vague.
- No optimistic writes. A change shows as pending on what sent it, a busy button or a muted row, until the server answers and the re-read brings the change back, so the screen never shows an outcome the server refused. A failure keeps what the person entered and says what to try next. A destructive action asks first or offers an Undo.

**A known amount.** Work with known steps is a native `<progress>` in a `.cp-progress`, with the step in words beside it. The page sets the bar's `value` and the words as the work moves, and adds `data-state="done"` with the last step. A known value never shows without its words: the accessibility gate fails a `.cp-progress` whose bar has a `value` and nothing beside it. A run that starts over is a new `<progress>`.

```html
<span class="cp-progress">
  <progress max="8" value="3" aria-label="Checking sources"></progress>
  <span>3 of 8</span>
</span>
```

**An item's own work.** An item that runs work of its own, such as an upload, a send or a check, says where that work is in a `.cp-state` with `data-cp-state`, which holds only its word: `busy`, such as "Uploading…", `done`, such as "Uploaded", or `failed`, such as "Not uploaded". The stylesheet draws the spinner, the check or the cross. In a list row the state sits in the row's end and a failure's reason is the row's second line. A state that is its line's own content, such as a test's answer beside its button, holds the whole sentence. A failed item that can run again has one action, Retry, a small `.cp-button` whose accessible name adds the item, such as "Retry Frieren.S01E05.en.ass", run through [confirm](../buttons/confirm.md) with `done: false`. A failure that would fail the same way again, such as a file over the size limit or a format the app cannot write, is final: the item shows its reason and no Retry. An upload's row is [file](../forms/file.md)'s `uploadFile`, which runs these steps.

**An act on another system.** When the app sends an act to another system, such as a re-run to GitHub, and the answer is lost, the app keeps a record of the act. It refuses the same act on the same object until that system shows it or the app's bound passes. The screen never calls the act unknown. Its place shows a waiting line in the busy tone from that record, in every tab and after a reload, and a refused press shows that line again with no failure. Past the bound, a neutral line offers the act again in its own words, such as "Re-run again". [outcome](../feedback/outcome.md) runs it.

```html
<div class="cp-list-row" tabindex="-1" role="group" aria-labelledby="up-5-name up-5-state">
  <span class="cp-icon" data-cp-icon="file-text" aria-hidden="true"></span>
  <span class="cp-cell-stack">
    <span class="cp-mono" id="up-5-name">Frieren.S01E05.en.ass</span>
    <small>The server did not answer.</small>
  </span>
  <span data-part="end"><span class="cp-state" data-cp-state="failed" id="up-5-state">Not uploaded</span></span>
  <button class="cp-button" data-size="sm" type="button" aria-label="Retry Frieren.S01E05.en.ass">
    <span class="cp-icon" data-cp-icon="refresh-cw" aria-hidden="true"></span>
    <span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span>
    <span class="cp-roll">Retry</span>
  </button>
</div>
```

1. Retry turns busy while the work runs again, and the state and its reason stay until the answer comes, so the item never shows two spinners.
2. When the work is done, the state turns `done` and Retry leaves. If Retry had focus, focus the item before removing Retry, so focus never falls to the page. The item carries `tabindex="-1"` so it can take focus, and `role="group"` named by its name and its state (`aria-labelledby`), so a screen reader says which item it is and how its work ended as focus lands. A name with no break point, such as a file's, wraps inside the row, and the state and Retry wrap under it when the row is too narrow for the three.
3. When it fails again, the reason changes to the new one and Retry is back at rest.
4. Announce the outcome through `@cplieger/ui/announce`, assertively for a failure of what the person just did.

A field's error stays a `.cp-field-error` under its field.

## Notifications

| Situation | Use | Stays |
| --- | --- | --- |
| A problem with one region, such as a source that failed to answer | a notice where the region is | until the problem ends |
| A condition of one screen, such as a rate limit on the source it lists | a notice at the top of `.cp-main` | until the condition ends |
| A condition that stops the person's work on every screen, such as an update that needs a reload, or a lost connection in an app with no header status | a `.cp-notice` with `data-variant="banner"` at the top of `.cp-main`, with its one action and no dismiss | until the condition ends |
| A lost connection in an app with a header status | the status's offline state alone, with its way to retry in the status's panel | until the connection is back |
| A confirmation on the control the person pressed, such as Saved on Save or Copied on Copy | the control itself, through [confirm](../buttons/confirm.md) or [copy](../forms/copy.md). Copy announces its word, and a confirm's outcome is yours to announce | 1.6 seconds |
| A short confirmation of the person's own action, such as "Source added", whose result stays visible on the screen or in the history | a toast | 7 seconds, paused while hovered or focused |
| A confirmation whose result is not visible anywhere else | a toast | until dismissed |
| A failure of the person's own action | a toast, with Retry when it can be retried | until dismissed |
| The outcome of background work, such as a finished check | the app's activity history (one `.cp-list[data-divider="timeline"]`, a heading item per day), and a toast only when the person started it | in the history |

- Show each toast with `toast()` from `@cplieger/ui/toast`. A passing toast stays 7 seconds, and a danger toast or a toast with an action, such as Undo, stays until dismissed on its own.
- A toast raised for a person who is away from the page, such as the end of an export they started and then left, can show as a browser notification instead, with the same words and click target, through its `surface` option on [toast](../feedback/toast.md#away-from-the-page). It shows on one surface: the page while they are looking, the browser notification while they are away. A page with a service worker hands a click on that notification back to the page through [worker](../core/worker.md).
- The browser's permission for those notifications is asked through [notifications](../feedback/notifications.md), only from the person's press on the control that turns this device's browser notifications on, or on an offer beside work they will wait on, and never again after a refusal. The app says each answer in its own words.
- Toasts are said through the announcer, confirmations politely and danger toasts assertively, so use a danger toast (`kind: "danger"`) only for a failure of what the person just did. A working toast is said as it starts and at its outcome, never at each count. A failure of background work, such as a refresh, is a notice, announced politely.
- A notice that appears announces through `@cplieger/ui/announce`, politely, and only one that blocks the person's current task uses `role="alert"`.
- A switch that saves at once says it by itself: its new state is the confirmation, with no toast. When the server refuses, it goes back and a toast says why.
- One message per event. A problem shown in a notice is not also a toast.
- The count of what needs the person, such as the header status's problems, shows outside the page through [attention](../feedback/attention.md): first in the tab's title, as the installed app's icon badge and as a variant of the tab icon. That badge is the one the OS draws on the installed app's icon, not a badge in the header, so the header status keeps no badge to clear.

## Header status

The header status is one pill and the panel it opens, kept by [header-status](../navigation/header-status.md) from the app's own model.

1. The pill says whether the app needs the person and whether work runs, worst first: offline, a problem (it needs the person), a warning (degraded, and usually ends by itself), working, then "All good". It counts the worst level only. "All good", never "OK", which reads as a confirm on a button.
2. A condition the app flags urgent, because it reaches every screen (it stops the app doing its job, leaves it open, or changes it at the next restart), takes the pill's words by name unless a worse level holds, comes first in its level in the panel, and stands as the every-screen banner in its level's tone, first among the page's banners. Urgent is how far a condition reaches, never how bad it is: an urgent warning stays a warning.
3. The panel lists the work a person can start, every condition with where it is fixed, the running work with its Cancel, the lasting notices, the last five events, and a link to the app's history page at its foot. While the work that a start began runs and can be stopped, that work's Cancel stands in its place, with a spinner, and once it has stopped the start is back. Other running work has its Cancel on its row. A start that cannot run now says why under it and stays focusable, and one the server refuses shows the refusal the same way.
4. A lost stream reads "Reconnecting…" for 10 seconds before the pill turns offline, and the rows in the panel then say what time they are from.
5. There is no notification pane: no second panel, no read or unread state and no badge to clear. The history lives on each app's own page, which the panel's foot links to, so a pane would repeat it with a read state on top. That changes when an app has events addressed to one person that they need to sort through, which would be an element of its own beside the status.
