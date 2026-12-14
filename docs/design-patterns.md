# Design patterns

This page covers the patterns of the design language in `@cplieger/ui/css/system` for loading, forms, tabs, dialogs, notifications, the header status and navigation. It builds on [Design language](design.md), which covers type, layout, touch and motion, on [Colour](design-colour.md), and on the [inventory](guide/inventory.md), which lists the classes. The guides cover [lists and tables](guide/lists.md), [layouts and settings](guide/layouts.md), [charts](guide/charts.md), [text](guide/text.md) and the [account screens](guide/screens.md).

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

**An item's own work.** An item that runs work of its own, such as an upload, a send or a check, says where that work is in a `.cp-state` with `data-cp-state`, which holds only its word: `busy`, such as "Uploading…", `done`, such as "Uploaded", or `failed`, such as "Not uploaded". The stylesheet draws the spinner, the check or the cross. In a list row the state sits in the row's end and a failure's reason is the row's second line. A state that is its line's own content, such as a test's answer beside its button, holds the whole sentence. A failed item that can run again has one action, Retry, a small `.cp-button` whose accessible name adds the item, such as "Retry Frieren.S01E05.en.ass", run through [confirm](buttons/confirm.md) with `done: false`. A failure that would fail the same way again, such as a file over the size limit or a format the app cannot write, is final: the item shows its reason and no Retry. An upload's row is [file](forms/file.md)'s `uploadFile`, which runs these steps.

**An act on another system.** When the app sends an act to another system, such as a re-run to GitHub, and the answer is lost, the app keeps a record of the act. It refuses the same act on the same object until that system shows it or the app's bound passes. The screen never calls the act unknown. Its place shows a waiting line in the busy tone from that record, in every tab and after a reload, and a refused press shows that line again with no failure. Past the bound, a neutral line offers the act again in its own words, such as "Re-run again". [outcome](feedback/outcome.md) runs it.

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

## Forms

A form never loses what the person typed, and every error is text that says how to fix it. [form](forms/form.md) shows and clears the errors as steps 4 to 6 ask, from the app's own checks.

1. Each control has a visible `<label>`, with `.cp-help` under it when a format or a source needs saying. A search field in a toolbar is the one exception. It may go without a label when its placeholder starts with "Search" and names what it searches, such as "Search titles…", and its accessible name is the same words.
2. A field the submit needs carries `aria-required="true"` and shows the word "Required." as its `.cp-help` line, or, when the field already has help, `<span class="cp-required">(Required)</span>` inside its label, such as "API key (Required)". Those two are the only marks: the gallery's form check counts nothing else, and needs the mark visible, uncut and unclipped, with a closed `details`, dialog or popover around the field opened first. A sighted person then sees what is needed before submitting ([WCAG 2.2 SC 3.3.2](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions)), and `aria-required` tells assistive technology the same. Never use `required`: an empty `required` field is invalid before anything is typed, and Firefox and WebKit then call it an invalid entry. The submit's own check finds what is missing.
3. Validate a field when it loses focus and when the form submits, never on every keystroke. Keep submit enabled, so a submit shows what is missing.
4. A field with an error gets `aria-invalid="true"` and a `.cp-field-error` under it, with a `circle-x` icon and a sentence that names the fix, such as "Enter 5 minutes or more". Tie the error to the field with `aria-describedby`.
5. On a submit with one error, focus its field. With two or more, show a danger notice at the top of the form that lists each field as a link to it. Head it with the count, such as "2 settings need a fix before they save", give it `tabindex="-1"` and focus it. [form](forms/form.md) names it by that heading.
6. Clear a field's error as soon as its value is valid. Never clear what the person typed.
7. While the form saves, the submit button is busy, and the fields stay as they are.
8. A form with unsaved changes asks before a navigation or a close that would discard them. [form](forms/form.md#unsaved-changes)'s `guardChanges` counts the changes, asks, and takes in values saved elsewhere while keeping the person's.

**A value set elsewhere.** A value the page shows but cannot change, because a file on the host the app documents or an administrator sets it, is a `.cp-set-elsewhere` line where its control would be: the value as text, a neutral `.cp-chip` naming where it is set, such as "from config.yaml", and one sentence of help on how to change it. It is never a disabled control, which would hide the value from some readers and say nothing about why. A secret is never one: it is a [secret](forms/secret.md) field.

**Several from a fixed set.** The set's size picks the shape. A few values, up to about seven, are checkboxes in a `.cp-choices` fieldset, all in view under a legend that names the set. A longer set that falls into named groups of a few each, such as eleven subtitle formats as text, picture and broadcast, stays checkboxes: each group is a `.cp-choices` fieldset of its own inside the set's, its legend naming the group in a quieter line, so every value stays in view and a screen reader hears the group with each box. Values that filter a list are `.cp-filter-chip` buttons, or checkbox rows in a rail. A set too long to scan, or a long one with no groups, such as the labels on an entry, is the [select panel](overlays/select-panel.md). When the app has a default set, a quiet small "Reset to default" button sits at the end of the legend's line, described by the legend, and checks the default set again, each box it changes firing `input` and `change` as a press would.

**One from a fixed set.** The set's size picks the shape here too. A few values, up to about six, are radios, all in view: `.cp-radio` rows in a `.cp-choices` fieldset when a value needs words or a help line, or a `.cp-segmented` when each is a word or an icon, such as a theme. About 7 to 15 values are a native `<select>` in a `.cp-select`, which each platform opens in its own picker. A [combobox](forms/combobox.md) is only for a set long enough that typing finds a value faster than reading, such as languages or people, and never for one short enough to read whole. A choice of a few where one of them takes a pick from a long set, such as "nobody, the people named, or everyone", is radios, the long pick in that radio's own field, as [choice](forms/choice.md) describes.

**Match order in a searched list.** Where typing narrows a list, as in a combobox's `onQuery`, a select panel, a palette or tokens, the matches that start with the typed text come first, then those where a later word starts with it, then those that hold it inside a word. Each group keeps the list's own order, and case never counts. With `autoActivate`, Enter then takes a value that starts with what was typed.

![Fields with an error under one of them, and an error summary with a link to the field](images/system-parts-light.png)

## Tabs

Tabs follow the WAI-ARIA tabs pattern:

1. The `.cp-tabs` container is `role="tablist"` with an `aria-label`. Each `.cp-tab` is `role="tab"` with an `id`, `aria-controls` naming its panel, and `aria-selected`. Each panel is `role="tabpanel"` with `aria-labelledby` naming its tab, and the panels of the other tabs are `hidden`.
2. The tablist is one Tab stop, the selected tab. [tabs](navigation/tabs.md) moves focus between tabs with the arrow keys, Home and End, and slides the pill under the selected one.
3. Moving focus selects the tab when its panel is already loaded. When a panel loads on demand, Enter or Space selects it instead.
4. The selected tab is in the URL.
5. When each tab is its own address, the tabs are links in a `<nav class="cp-tabs">` with an `aria-label`, and the current one carries `aria-current="page"`. They look like the tabs above and need no script.

Tabs and the segmented control share one look, the sliding pill, and differ in what they do. Tabs switch the view: the panel or the page under them changes and the choice is a place, in the URL. A `.cp-segmented` sets a value, such as the theme or a chart's range, and is a field of its form. A list's List and Grid view is a value of the list, so it is a `.cp-segmented` with `data-variant="icons"`.

## Dialogs and sheets

A dialog is the last answer, after inline editing and disclosure. When one is needed:

- Make it a native `<dialog class="cp-dialog">` opened with `commandfor` or `showModal()`, as [dialog](overlays/dialog.md) describes. The modal dialog makes the page inert, closes on Escape and returns focus to the control that opened it.
- Move focus by what the dialog holds. A form focuses its first field. A confirmation focuses its least destructive action. A dialog of content to read focuses its heading.
- A destructive confirmation names the action and its object on its button, such as "Delete 3 subtitles", and uses `data-tone="danger"` on it.
- Pick the question by what it holds. A short removal with no list and no input asks next to its button, in a [popconfirm](overlays/popconfirm.md). Anything else asks in a confirmation dialog: [ask](overlays/ask.md) from script, with `tone`, `focus`, an `input` or the `choices` of groups it takes, or a `.cp-dialog[data-variant="confirm"]` written in the page. A confirmation with groups chooses none for the person and counts by group on its button. [confirm](buttons/confirm.md) asks nothing: it is the button's busy and done cycle.

A sheet is a `.cp-dialog` marked `data-variant="sheet"`, with the same header, body and footer. It opens at the inline end at full height, and across the whole window in the compact tier. The filter sheet is the standard one:

1. Below 60rem, a Filters button in the page toolbar opens the rail's filters in a sheet. Its label carries the count of active filters, such as "Filters, 2", and while any filter is active, a "Clear filters" button sits beside it. Both carry `.cp-rail-toggle`, which marks a toolbar control that serves the rail once it is gone: the stylesheet shows them only below 60rem, where the rail is hidden.
2. The head holds the title "Filters" and a Close button.
3. A sheet with one group of filters whose results come back fast applies each change at once and writes the URL. Its foot holds "Clear all" and "Done", and Close and Escape keep the changes.
4. A sheet with several groups, or whose results are slow, stages the changes. Its foot holds "Clear all" and "Show 41 results", which applies them as one URL entry and closes the sheet. Each change of the count is also said politely through `@cplieger/ui/announce`, such as "41 results", so a screen reader hears it without leaving the choice. Close and Escape discard what was staged.
5. A filter set too long for a sheet is a page of its own, with Back returning to the list.

## Notifications

| Situation | Use | Stays |
| --- | --- | --- |
| A problem with one region, such as a source that failed to answer | a notice where the region is | until the problem ends |
| A condition of one screen, such as a rate limit on the source it lists | a notice at the top of `.cp-main` | until the condition ends |
| A condition that stops the person's work on every screen, such as an update that needs a reload, or a lost connection in an app with no header status | a `.cp-notice` with `data-variant="banner"` at the top of `.cp-main`, with its one action and no dismiss | until the condition ends |
| A lost connection in an app with a header status | the status's offline state alone, with its way to retry in the status's panel | until the connection is back |
| A confirmation on the control the person pressed, such as Saved on Save or Copied on Copy | the control itself, through [confirm](buttons/confirm.md) or [copy](forms/copy.md). Copy announces its word, and a confirm's outcome is yours to announce | 1.6 seconds |
| A short confirmation of the person's own action, such as "Source added", whose result stays visible on the screen or in the history | a toast | 7 seconds, paused while hovered or focused |
| A confirmation whose result is not visible anywhere else | a toast | until dismissed |
| A failure of the person's own action | a toast, with Retry when it can be retried | until dismissed |
| The outcome of background work, such as a finished check | the app's activity history (one `.cp-list[data-divider="timeline"]`, a heading item per day), and a toast only when the person started it | in the history |

- Show each toast with `toast()` from `@cplieger/ui/toast`. A passing toast stays 7 seconds, and a danger toast or a toast with an action, such as Undo, stays until dismissed on its own.
- Toasts are said through the announcer, confirmations politely and danger toasts assertively, so use a danger toast (`kind: "danger"`) only for a failure of what the person just did. A working toast is said as it starts and at its outcome, never at each count. A failure of background work, such as a refresh, is a notice, announced politely.
- A notice that appears announces through `@cplieger/ui/announce`, politely, and only one that blocks the person's current task uses `role="alert"`.
- One message per event. A problem shown in a notice is not also a toast.

## Header status

The header status is one pill and the panel it opens, kept by [header-status](navigation/header-status.md) from the app's own model.

1. The pill says whether the app needs the person and whether work runs, worst first: offline, a problem (it needs the person), a warning (degraded, and usually ends by itself), working, then "All good". It counts the worst level only. "All good", never "OK", which reads as a confirm on a button.
2. A condition the app flags urgent, because it reaches every screen (it stops the app doing its job, leaves it open, or changes it at the next restart), takes the pill's words by name unless a worse level holds, comes first in its level in the panel, and stands as the every-screen banner in its level's tone, first among the page's banners. Urgent is how far a condition reaches, never how bad it is: an urgent warning stays a warning.
3. The panel lists the work a person can start, every condition with where it is fixed, the running work with its Stop, the lasting notices, the last five events, and a link to the app's history page at its foot. Stopping is on the running row: a start never turns into Cancel. A start that cannot run now says why under it and stays focusable, and one the server refuses shows the refusal the same way.
4. A lost stream reads "Reconnecting…" for 10 seconds before the pill turns offline, and the rows in the panel then say what time they are from.
5. There is no notification pane: no second panel, no read or unread state and no badge to clear. The history lives on each app's own page, which the panel's foot links to, so a pane would repeat it with a read state on top. That changes when an app has events addressed to one person that they need to sort through, which would be an element of its own beside the status.

## Navigation and the URL

- The URL is the state. Filters, sort, search, the open tab, the page of a list and an open sheet each live in the path or the query, so a link, a refresh and Back reopen the same view.
- A navigation pushes a history entry, and a change while typing replaces the current one, so Back does not walk through every keystroke.
- Back and Forward restore the view, its scroll position and the focus they left.
- A [list-detail](layout/list-detail.md)'s open entry is in the address at every width, as its path or its fragment, such as `/messages/42` or `#c-internal`. A load on it opens that entry, docked or in its sheet, and its row is current once the list has it. An entry pressed or linked to while none is shown adds a history entry. One pressed or linked to while another is shown replaces the current entry, since the detail is one panel whose content changes, so Back from it returns to what was there before the detail opened. Close, Escape and a press outside leave the entry: one Back when the entry before it showed the list, otherwise a navigation to the list's address, never a jump over several entries. A press on the entry already open only moves focus to its heading. A route that keeps its own state in `history.state`, such as an entry's scroll, adds its keys beside the app's others, never replacing the object.
- A route change moves focus to the new screen's `<h1>` and sets `<title>` to the screen's name.
- A link to something that is gone, or a query value the app does not know, opens the nearest valid view with a notice that says what was dropped.
- A destination is a link (`<a href>`), so a middle click, a new tab and a copied address all work. A button is for an action on this screen.
- A link that leaves the app, to another service or site, carries `rel="external"` and says where it goes in its words, such as "AniList" with ", opens AniList" in a `.cp-visually-hidden` span. As a pill, an `a.cp-filter-chip`, the stylesheet then draws the external mark in place of the chevron.
- A destination that shows only its icon, from 40rem to 60rem, keeps its word as its accessible name through `.cp-nav-label`, which the stylesheet hides from sight only, and a tooltip with the same word. Under 40rem the header's destinations move to a bar at the window's foot, each an icon over its word.
- The header holds four destinations at most, so each keeps its word on one line in the bar under 40rem. Others go in a menu or on a screen of their own.
- The current destination carries `aria-current="page"`, or `"true"` when the screen sits inside it, as an item sits inside its library.
- A screen opens with its `.cp-crumbs`, then a `.cp-heading-row` holding the `<h1>` with its `.cp-meta` line of facts under it, and the screen's `.cp-toolbar` at its end.

**The product's own links.** What the product is, rather than what the screen shows, has one place on every screen: the about line, a `.cp-meta` marked `data-part="about"`. In the app frame it is the status line's last part, which the stylesheet sets at the line's end, and on a gate page it is the one line under the panel, centred. It holds the version first, then the links to the source repository, the licence and the docs, each a link that leaves the app as above. The links keep the line's muted ink until a pointer or the keyboard reaches them, then take the accent, and each keeps the hit area's height.

```html
<footer class="cp-status">
  <span>Data as of <time datetime="2026-11-14T14:02">14:02</time></span>
  <span class="cp-meta" data-part="about">
    <span>Version 3.0.0</span>
    <a href="https://github.com/example/release-tracker" rel="external">Source<span class="cp-visually-hidden">, opens GitHub</span></a>
    <a href="https://github.com/example/release-tracker/blob/main/LICENSE" rel="external">Licence<span class="cp-visually-hidden">, opens GitHub</span></a>
  </span>
</footer>
```

**A page that does not exist.** An address that matches no route opens the not-found page: the app's frame with a `.cp-empty` marked `data-variant="page"` in `.cp-main`. It holds the `telescope` glyph, an `<h1>` that says the page does not exist, one sentence on why the address may be wrong, and a link to the app's start page. The stylesheet draws the glyph with no script. An address that matches a route but names an item the app does not hold, such as an entry the server answers it does not know, is not this page: it stays that item's screen, with its breadcrumbs, and shows a plain `.cp-empty` where the item would be, which says the item is not there, such as "This entry is not in your library", and links to the list it belongs to.

```html
<main class="cp-main" id="main" tabindex="-1">
  <section class="cp-empty" data-variant="page" aria-labelledby="not-found-title">
    <span class="cp-icon" data-cp-icon="telescope" aria-hidden="true"></span>
    <h1 id="not-found-title" tabindex="-1">This page does not exist</h1>
    <p>The address may be old, or the item was removed.</p>
    <a class="cp-button" data-variant="primary" href="/">Go to the start</a>
  </section>
</main>
```
