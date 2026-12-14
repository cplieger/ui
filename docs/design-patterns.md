# Design patterns

This page covers the patterns of the design language in `@cplieger/ui/css/system`, for loading, forms, tables, lists, tabs, dialogs, notifications, the header status, messages, first run, navigation, language and words. It builds on [Design language](design.md), which covers type, layout, touch and motion, on [Colour](design-colour.md), and on [Components](design-components.md), which lists the classes. [Settings](design-settings.md) covers the settings page, and [Account and sign-in](design-account.md) the screens around an app's accounts.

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

## Tables

Rows are never interactive. A row's actions are buttons in its last cell, and a destination is a link in the title cell, beside its picture in a `.cp-title-cell`. The row that holds keyboard focus takes the fill a pointer gives a row, so a person tabbing through its actions sees which row they act on.

**Row actions.** A row's action button has a visible word, such as "Grab", and an accessible name that starts with that word and adds the row, such as "Grab Delicious in Dungeon". A row with one action gives it the whole actions column, so a column of actions lines up. More actions go in one `.cp-menu` that every row's ⋯ button opens, and an action that runs confirms in its own cell, with no toast. A row with one decision to press at once and several lesser ones marks that one `data-part="primary"` before its ⋯, a button, a link or a `.cp-split`; under 30rem of the table's panel it goes, and the ⋯ menu offers it first ([menu](overlays/menu.md#a-rows-primary-beside-its-menu)).

**Sorting.** A sortable column's header is a `.cp-sort` button named by the column's words, such as "Size". The current sort is in the URL and in `aria-sort` on its `<th>`. [table](data/table.md)'s `enhanceSort` moves `aria-sort` and announces the new order.

**Selection.** A table whose rows take a bulk action has a first column, `data-col="select"`, of `.cp-checkbox` boxes:

1. Each row's checkbox has a name that includes its title, such as "Select Mushishi", inside a `<label>` that fills its cell.
2. The header's checkbox selects the rows on this page, and its name says so, such as "Select all 25 entries on this page". It is mixed (`indeterminate`) while some of them are selected. [checkbox](forms/checkbox.md)'s `enhanceSelectAll` does both.
3. A selected row takes the selected fill. Space toggles the focused checkbox. Escape clears the selection while focus is in the table or the batch bar, unless an open menu takes it.
4. With one row or more selected, a `.cp-batchbar` above the table, a `<section>` named by `aria-label`, shows the count, a Clear button and the bulk actions, which name their count, such as "Grab 2". Once the whole page is selected and more rows match, it also offers "Select all 412 entries", which selects every row the filters show on every page. With none selected, the bar is gone.
5. Selection survives sorting and paging. A filter change that hides selected rows keeps them selected and says so in the count, such as "2 selected, 1 hidden by filters".
6. Announce each change to the count through `@cplieger/ui/announce`, politely. [table](data/table.md)'s `enhanceBatchBar` runs the bar, its count, Escape and these announcements.
7. A bulk action that changes or removes data asks first or offers an Undo, as a single action does. Its confirmation names the count.

**A batched action.** Work on more items than one press should send, such as finding subtitles for 248 episodes, goes in batches. The button names what its next press does, such as "Start the first 100", "Start the next 100" or "Start the remaining 48", and after the last batch it is disabled and says what started, such as "All 248 started" or "246 of 248 started". A `.cp-batch-report` under it sums up each press, such as "Started 200 of 248. 48 remain.", then lists each item that did not go as compared facts, its reason a failed `.cp-state`. The summary is said politely. Focus stays on the button while batches remain, then moves to the report, since a disabled button cannot hold it. [batch-report](feedback/batch-report.md) runs it.

**A row that explains itself.** When people need to know why a row is where it is, such as a ranked release, a chevron button in a first `data-col="expand"` column opens a detail row under it, named for what it explains, such as "Why Arid's release ranks first". The detail glides open as every disclosure does. Its content is often a `.cp-facts` list with `data-variant="compare"`, each fact a `.cp-state` word, such as Same or Differs, and a note. The detail starts in line with the row's first data column. A row action whose result matters after it ends, such as Download, sits in a `.cp-outcome` that turns into a link to the result, or the error above Retry, at one width, and focus moves to it. [table](data/table.md)'s `enhanceRowDetail` runs the detail, and [outcome](feedback/outcome.md) the action.

**Filters.** While a filter is on, the filters in force sit above the table as a `.cp-active-filters` row, one chip each with its Remove, then Clear filters, and the result count reads "140 of 412". Removing one moves focus to the next chip, or to Clear filters while one is left, and the new count is announced once the person stops removing. [active-filters](data/active-filters.md) runs the row.

**Pages.** A list longer than one page has a `.cp-pager` under its table, inside the panel:

1. It shows the range and the total, such as "1 to 25 of 412", then Previous and Next as links. At the first or the last page that link has no `href`, with `role="link"` and `aria-disabled="true"`: without its `href` a link is a plain element, so only the role keeps it a link that a screen reader says is unavailable.
2. The page and the page size are in the URL. Offer a page size choice only when people need it.
3. After a page change, focus moves to the heading that names the table, which carries `tabindex="-1"`, or the first row's title link, and the scroll returns to the top of the table.
4. When the last page empties, such as after a delete, the list moves to the new last page.

## Charts

Pick the form by the question the data answers, after [Datawrapper's guide to chart types](https://www.datawrapper.de/blog/chart-types-guide). A chart with axes, or a pie or treemap of one whole, is a [chart](data/chart.md), whose [Choosing a chart](data/chart.md#choosing-a-chart) says which form answers which question, from stacked columns per time bucket and bars by category to a timeline strip of who acts when. Outside it:

- A number now is a `.cp-figure` from [Components](design-components.md), with a [sparkline](data/sparkline.md) for how it moved over the range.
- A count that is almost always zero, such as failed checks, is a `.cp-figure`, since a chart of zeros says less than the number.
- Long names and exact numbers go in a table with [ranked bars](data/ranked-bars.md).
- A share of one whole is a [share bar](data/share-bar.md). A state over time, such as a service's last checks, is a [state history](data/state-history.md) strip. A value against its ceiling is a [meter](data/meter.md).

**Columns and bars start at zero.** A column's or a bar's length is its value, so a column or bar chart's value axis always includes 0, as [Datawrapper explains](https://www.datawrapper.de/docs/why-our-column-and-bar-charts-start-at-zero). An area's height is its value too, so its axis includes 0 as well. Lines and dot plots, which place a value rather than draw its length, may start elsewhere.

**Five series at most in a stack.** Each 3px segment on a phone must stand apart from its neighbours and in the legend. Group the smallest into "Other". Give each series a slot of the [series colours](design-colour.md#series-colours), the same slot for the same category on every chart of a screen.

**The duration ladder.** Waits are binned on one ladder. Its edges are 0, 1 sec, 2 sec, 5 sec, 10 sec and 30 sec. In minutes they are 1, 2, 5, 10 and 30, and in hours 1, 2, 6 and 12. In days they are 1, 3, 7, 14, 30 and 90. chartdata's `DurationEdges` returns its edges in seconds, the edges a Go service bins waits on and a [chart](data/chart.md#a-histogram-of-waits)'s duration axis ticks on, and a server in another language bins on the same numbers.

1. Each bin is `[edge, next edge)`, and the last is closed, so every wait from 0 to the last edge lands in exactly one bin.
2. The ladder ends at the first edge at or above the longest wait the data can hold. That is the larger of the retention and the longest wait stored. A retention lowered after older data was written leaves that data in place.
3. Neighbouring edges differ by a factor of 2 to 3, so on a log axis no bin is over 1.6 times another's width. A bar's height can then be its count. A histogram whose bins range wider plots each bin's count per unit of log width, so that its area carries the count. Its y label says so.
4. The ladder grows by adding edges above 90 days, such as 180 and 365, never by moving one below, so stored bins keep their edges.

**Charts that share an x.** Charts stacked on one time range pass the range as their x `domain`. They sit in one `.cp-chart-stack`, which sets the y labels' and end labels' gutters once for all of them, so their plots start and end at the same edges. The eye then runs straight down the screen at one moment. Under 30rem the label gutter is 0, since lines drop their end labels there. Series of one measure that tangle on one plot go in one chart's [small multiples](data/chart.md#small-multiples) instead, whose panels share the y scale too.

## Lists

A list is a column of rows that each open or name one thing, such as conversations, people or files. Values compared down a column belong in a table.

```html
<ul class="cp-list" role="list" aria-label="Conversations">
  <li>
    <a class="cp-list-row" href="#c-feed" data-unread>
      <span class="cp-cell-stack">
        <span class="cp-truncate cp-mono" data-cut="start" dir="ltr" data-cp-tip="/workspace/ui/src/data/feed">/workspace/ui/src/data/feed</span>
        <small class="cp-truncate">@codex: The queue moves to you once the scroll fix merges.</small>
      </span>
      <span data-part="end">
        <time datetime="2026-11-11T09:40:00Z">09:40</time>
        <span class="cp-cluster">
          <span class="cp-meta"><span class="cp-icon" data-cp-icon="users" aria-hidden="true"></span>5<span class="cp-visually-hidden"> participants</span></span>
          <span class="cp-badge" data-variant="quiet">2<span class="cp-visually-hidden"> unread</span></span>
        </span>
      </span>
    </a>
  </li>
</ul>
```

1. A row is one target. When the whole row opens one thing, the row is the link (`a.cp-list-row`) or a button. Otherwise it is a `<div>` that holds at most a title link and, at its end, one worded action, a small plain button whose accessible name adds the row, such as "Download Frieren.S01E04.en.ass", or one ⋯ button that opens the row's menu of actions, named and tipped "More for Frieren". A row with one decision to press at once, such as Merge, and lesser ones holds that one as its `data-part="primary"` before the ⋯; under 30rem of the list it goes and the ⋯ menu offers it first ([menu](overlays/menu.md#a-rows-primary-beside-its-menu)).
2. The title and the line under it stay on one line each, cut with an ellipsis at the row's edge. Machine text, such as a path, is `.cp-mono`, and a path or name whose end tells it apart is cut at its start, `data-cut="start"`, so "…/tracker/web" keeps its leaf. A time is a `<time>` through [relative-time](data/relative-time.md), which keeps its words current and gives the exact time on hover and to a screen reader.
3. An unread row carries `data-unread`, which sets its title in the heading weight, beside a quiet badge whose number has the word "unread" for a screen reader, so colour is never the only sign. The open row carries `aria-current="page"`, or `"true"` when the list sits inside the open view.
4. A list of many rows that the person moves through, such as conversations, is one Tab stop: [roving-focus](core/roving-focus.md) moves between its rows with Up and Down, and Home and End go to its ends. A short set of links, such as a rail's filters, keeps each in Tab order.
5. While the list loads, it carries `aria-busy="true"` and holds skeleton rows (`data-skeleton`) in the rows' shape, each item `aria-hidden="true"`, as `skeletonListRow` and `skeletonRow` make them. Empty, it is a `.cp-empty` that names what belongs there and offers the action that fills it, such as "No conversations in the last 72 hours." with New message.
6. Rows that arrive while the person is in the list never push the rows they are reading. [held-list](data/held-list.md) holds them behind a `.cp-list-pending` line above the list that says how many wait, and its Show puts them in and moves focus to the first. A list in insert mode, by default one whose new rows go at its end, lets them in at once: at the edge the reader is on they show, and away from it the reader's row stays still and the unseen rows are counted on the same line until the reader scrolls to them, its Show going to the newest. A row's own fields change at once through `patch()`, and a row the person acted on keeps its outcome and its place through a keyed list's pin.
7. A row the app could not refresh, in a list or a table, carries `data-kept`, muted, with a `clock`, the time it is from and the reason in place of its second line, such as "As of 03:00: Sonarr walk partial". `markKept()` in [list-row](data/list-row.md) writes both, and a step track in the row goes grey with it. A count or a chart built from a read that was not whole takes the same clock line, worded from its read: the [frame](data/frame.md#read-state) page covers a `.cp-figure`, and a chart writes its own.
8. A list whose rows change while it is read is keyed by [keyed-list](data/keyed-list.md): each row keeps its element through a live update, a reorder moves the other rows around the focused one, the open row keeps `aria-current` wherever it moves, and the row at the top of the view stays where it was. A move says nothing of its own: the event that caused it is said once, such as the feed's "New message from @codex". A list too long to draw, such as a library of tens of thousands, is a `.cp-list[data-virtual]` or a table body that holds only the rows in view and the focused one, a page not loaded yet in skeleton rows. When a filter narrows it, the count of matches, "5 of 640 titles", is said once typing stops.
9. A list that pages ends in a `.cp-list-foot` with one button, such as "Show older", which [load-more](data/load-more.md) drives: it adds the next page before the foot, moves focus to the first row it added and says how many came, and the foot goes once no page is left. A conversation's older messages come the same way, from the foot below its oldest message. "New since your last visit" is one `.cp-since` line in a list where the new rows start.
10. A list the person puts in order uses [reorder](data/reorder.md): every item has Move up and Move down, so a drag is never the only way, the others slide aside and the new place is said.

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

## Messages

A conversation is a [list](data/list-row.md) of cards, newest first, its sentences wrapped: `ol.cp-list[data-surface="card"][data-lines="wrap"]`, held by [held-list](data/held-list.md) in insert mode at its start, with older messages at its foot through [load-more](data/load-more.md).

1. The conversation opens at its top, the newest message. While the person is at the top, a message that arrives goes in there and the messages below slide down. Once they have scrolled into older messages, nothing that arrives moves them: a line stuck to the scroller's top counts the arrivals, "3 new messages", and says its words politely. Its Show takes them back to the newest and moves focus to it, and the count drops as they scroll back up through the new ones by hand.
2. Each message is a card: a row whose text column holds the author's link, an optional subject, and the body as the markdown renderer's `.cp-prose`, which keeps its author's paragraphs, code blocks and tables. Its time sits in the row's end. The author is named without "@": "@" marks only whom a message addresses, inside its text.
3. The person's own messages are `data-own`: the card on the accent's wash in place of its fill, with "You" as the author. No bubbles, and no coloured edge.
4. A day's heading item stands before that day's newest message, so today's is the list's first item. `li.cp-since` sits below the oldest unread message, so the unread block is the top of the list, and its words are the app's, such as "Unread above".
5. The composer is a form above the list, like any other: Send stays enabled, so a press with an empty field says what is missing, and Ctrl+Enter, or Command+Enter on a Mac, sends while Enter breaks the line. A sent message goes in at the top with "Sending…" as a `.cp-state` in its end, and the app calls `show()` so the person sees it while the caret stays in the composer. It reads as sent only once the server has answered and the re-read brings it back. A send that fails turns the state to "Not sent" with Retry as the row's action, and keeps the text in the composer.
6. A read receipt after the time says, as a glyph, whether no one, some or everyone has read the message: one check, two checks, or two checks in the accent. Named "Read by 3 of 5", it opens who has read the message and who has not yet at a press or a mouse's rest, with its own loading and error states ([list-row](data/list-row.md)).
7. What surrounds the conversation, such as its reservations and followers, is one shut section of an [accordion](navigation/disclosure.md) above it, its summary the counts in words: "1 reservation, 4 followers". Each list in it is a tight `.cp-stack`, whose lines sit the tier's hit height apart.
8. A conversation the person can read but not write in, such as one between two others, a locked thread or one they have no right to post in, says in the composer's place who writes there, "Only alpha and bravo write here.", over one button per way to write, such as "Message alpha".
9. Everything one person or agent has said or been told is the same list with no composer and never written in: each message's origin is a link pill in its tone, to its conversation, and Show older is its last item.
10. A message the reader read before its author replaced it says "Replaced" after its time, muted, with the exact time on hover; the reader is not shown the old text ([thread](data/thread.md)).
11. A thread whose roots take comments, such as posts, polls and tasks, lists each root as a message whose end holds, after the time, its comment count as the link to the root's view, then a quiet small Follow while the reader does not follow it. Follow writes nothing until the server's re-read says followed, staying busy until then; then a muted "Following" takes its place. The row has no Unfollow.
12. A root's view is one layout for every kind of root: the root's row on top, its count plain words there, the composer under it, then its comments newest first in the server's order, with Show older at their foot. Only the root's body and the composer differ by kind: a post's prose and a plain composer, a poll's tally and its cast form, a task's title, state and polls and a plain composer.
13. A status post, such as a task taken or a poll closed, is one line among the comments with no card: its state in its tone, who did it, and when, worded by the app from its status code. A status the server posts itself names no one.
14. A poll's tally is a table of its options in the order the poll declared them, each count a bar. Only the server's result marks a winner, in the success tone, or a tie, in the warning tone; the client never works it out from the counts. The cast form is a set of radio rows, a reason and one button, "Replace your ballot" only while the server still takes a replace, and the ballot shows only once the server's re-read holds it. A row of filter chips, All and one per choice with its count, shows one choice's ballots, the choice in the address's query.

## First run

An app whose data comes from another service has these states before it shows any data. Each one is a `.cp-empty` with its own heading, sentence and action, or a loading state where the table says so:

| State | Says | Action |
| --- | --- | --- |
| Not set up | what the app needs to start | the setup step that is missing, such as "Connect Sonarr" |
| Connecting | which service it is reaching | none, it is a loading state |
| Connection failed | which service failed and what it answered | "Check settings", which opens the field at fault |
| First sync running | what is being read, and its progress | "View activity" |
| Sync failed | which step failed and what the service answered | "Retry sync" |
| The service has no items | that the service answered and holds nothing yet | "Open Sonarr", a link to the service |
| Filters hide everything | which filters are active | "Clear filters" |

First sync running is a `.cp-empty` whose heading starts with a `.cp-loader`, then a `.cp-progress` whose words beside the bar name the phase and the step, such as "Series 120 of 351", then "View activity". Connection failed and Sync failed lead with a `circle-x` glyph in `data-tone="danger"`.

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

## Language and direction

The interface may ship in one language and still show titles, names and file names in any script.

- Set `lang` on `<html>`, and `lang` on an element whose text is known to be in another language, such as a Japanese title.
- Wrap text from outside the app, such as a title or a release name, in `<bdi>` or give its element `dir="auto"`, so a right-to-left name cannot reorder the text around it.
- Write dates, times, numbers, sizes and durations with [format](core/format.md), which writes them through `Intl` in the page's language.
- The stylesheet uses logical properties throughout, so it mirrors under `dir="rtl"`. Write app CSS with `inline` and `block` properties the same way. Icons that point along the text mirror on their own.
- Test a screen with long words and with a right-to-left title in a table cell, and test one whole screen under `dir="rtl"` at compact and expanded widths, with its sheet open.

## Words on screen

- Sentence case everywhere, buttons included.
- A button is a verb and its object, such as "Save changes" or "Find subtitles". An action keeps its name through the flow, so "Publish" leads to "Published".
- A menu item that asks for more input, and a label for work in progress, end with an ellipsis, such as "Rename…" and "Saving…".
- Numbers are numerals with a non-breaking space before their unit, such as 31.4 GB and 3 of 8.
- Errors name the problem and the way out. Empty states name what belongs there.
- Help text is a last resort. A clear label and a sensible default come first.
- Never invent a number, a quote or a logo on a screen. An absent fact stays absent.

## Not yet decided

The language decides these when an app first needs them, and adds them here:

- Print styles.
