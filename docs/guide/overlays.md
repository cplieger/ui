# Overlays

Which overlay a task takes, and how each behaves. Each element's page holds its markup and API: [anchor](../overlays/anchor.md), [ask](../overlays/ask.md), [dialog](../overlays/dialog.md), [menu](../overlays/menu.md), [palette](../overlays/palette.md), [panel](../overlays/panel.md), [popconfirm](../overlays/popconfirm.md), [select-panel](../overlays/select-panel.md), [shortcuts](../overlays/shortcuts.md) and [tooltip](../overlays/tooltip.md). The [inventory](inventory.md#overlays) lists the classes.

## Which overlay for the job

The overlay follows what the content belongs to, as the [layouts guide](layouts.md#which-region-holds-what) gives each region:

- Controls and facts that belong to the button that opens them are a popover by that button. A panel of them, such as the header status's panel or a message's read receipt, is a `.cp-popover[data-variant="panel"]` from [panel](../overlays/panel.md), and the [header status](../navigation/header-status.md) writes its own. It does not trap focus, so the page stays in reach.
- A list of actions on one thing, such as a row's actions, is a [menu](../overlays/menu.md). A choice of several from a list too long to scan, such as an entry's labels, is a [select panel](../overlays/select-panel.md).
- A task that stops the screen until it is done or dropped, such as a confirmation or a form of its own, is a modal [dialog](../overlays/dialog.md). A review of what a batch action will take before it runs, such as which groups of a selection to delete, is a confirmation dialog with `choices` from [ask](../overlays/ask.md), which counts by group on its button.
- The rail's filters below 60rem are a sheet, a `.cp-dialog` with `data-variant="sheet"` at the inline end. A list's open entry is a [list-detail](../layout/list-detail.md)'s detail, which docks beside the list or opens as its own sheet in a narrow box.
- Jumping to one entry by typing its name is a [combobox](../forms/combobox.md) on a search field in the page, its options entries with a cover. An app with many places and actions adds a [command palette](../overlays/palette.md), a dialog near the top of the window that runs on the same combobox.
- A short name or hint for a control is a [tooltip](../overlays/tooltip.md), and a short removal with no list and no input asks by its button in a [popconfirm](../overlays/popconfirm.md).

## Dialogs and sheets

A dialog is the last answer, after inline editing and disclosure. When one is needed:

- Make it a native `<dialog class="cp-dialog">` opened with `commandfor` or `showModal()`, as [dialog](../overlays/dialog.md) describes. The modal dialog makes the page inert, closes on Escape and returns focus to the control that opened it.
- Move focus by what the dialog holds. A form focuses its first field. A confirmation focuses its least destructive action. A dialog of content to read focuses its heading.
- A destructive confirmation names the action and its object on its button, such as "Delete 3 subtitles", and uses `data-tone="danger"` on it.
- Pick the question by what it holds. A short removal with no list and no input asks next to its button, in a [popconfirm](../overlays/popconfirm.md). Anything else asks in a confirmation dialog: [ask](../overlays/ask.md) from script, with `tone`, `focus`, an `input` or the `choices` of groups it takes, or a `.cp-dialog[data-variant="confirm"]` written in the page. A confirmation with groups chooses none for the person and counts by group on its button. [confirm](../buttons/confirm.md) asks nothing: it is the button's busy and done cycle.

A sheet is a `.cp-dialog` marked `data-variant="sheet"`, with the same header, body and footer. It opens at the inline end at full height, and across the whole window in the compact tier. The filter sheet is the standard one:

1. Below 60rem, a Filters button in the page toolbar opens the rail's filters in a sheet. Its label carries the count of active filters, such as "Filters, 2", and while any filter is active, a "Clear filters" button sits beside it. Both carry `.cp-rail-toggle`, which marks a toolbar control that serves the rail once it is gone: the stylesheet shows them only below 60rem, where the rail is hidden.
2. The head holds the title "Filters" and a Close button.
3. A sheet with one group of filters whose results come back fast applies each change at once and writes the URL. Its foot holds "Clear all" and "Done", and Close and Escape keep the changes.
4. A sheet with several groups, or whose results are slow, stages the changes. Its foot holds "Clear all" and "Show 41 results", which applies them as one URL entry and closes the sheet. Each change of the count is also said politely through `@cplieger/ui/announce`, such as "41 results", so a screen reader hears it without leaving the choice. Close and Escape discard what was staged.
5. A filter set too long for a sheet is a page of its own, with Back returning to the list.
