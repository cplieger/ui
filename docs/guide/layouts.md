# Layouts

Where things go on a screen: which region holds what, the settings page, and the states an app shows before it has data. Each layout's page holds its markup: [app-frame](../layout/app-frame.md), [heading-row](../layout/heading-row.md), [list-detail](../layout/list-detail.md), [splitter](../layout/splitter.md) and [settings](../layout/settings.md). [Design language](../design.md#space-and-layout) gives the width tiers, and the [inventory](inventory.md#layouts) lists the classes.

## Which region holds what

Every screen of an app is one `.cp-app` frame, and each region holds one kind of thing:

| Region | Holds |
| --- | --- |
| `.cp-header` | in every app in this order: the app's mark, at most four destinations, each an icon and its word, then at the end the [header status](../navigation/header-status.md), the theme toggle, the settings as a cog and the account button, the last three an icon alone. Settings is no destination, and the search of a list stands at the top of that list's own page |
| `.cp-rail` | the filters of the list in the work area. Below 60rem they move into a sheet behind a Filters button, as [Dialogs and sheets](overlays.md#dialogs-and-sheets) describes |
| `.cp-main` | the screen's work, in this order: its `.cp-crumbs`, its `.cp-heading-row` with the `<h1>`, its line of facts and the screen's toolbar, then the content. A banner for a condition that stops work on every screen, and a notice for a condition of this screen, sit at its top |
| `.cp-status` | one line of facts about the whole screen, such as when its data is from, then the about line of the product's version and links at its end |
| a `.cp-list-detail`'s detail | the open entry of the list beside it, docked once the box is 52rem wide and in a full-height sheet under that, its address in the URL |
| a `.cp-popover` | controls and facts that belong to the button that opens them, such as the header status's panel, a select panel or a row's menu |
| a `.cp-dialog` | a task that stops the screen until it is done or dropped, such as a confirmation, and as a sheet the rail's filters below 60rem |

A section of the work area that holds its own heading and content is a part of a `.cp-grid[data-min="wide"]`, and a side column beside the rest, such as an item's facts, is a `.cp-side-main`. Two panes the person sizes, such as a sidebar beside the work or a panel docked under it, are parted by a `.cp-splitter` handle, which [splitter](../layout/splitter.md) moves.

## Settings

![A settings page in the light theme: the categories beside the open one with a dot for its unsaved changes, setting rows with fields, a saved API key and a checkbox, and the bar that holds two unsaved changes](../images/system-settings-light.png)

### The page

1. The page heads with the `<h1>` "Settings". Its categories are a plain control [list](../data/list-row.md) of `a.cp-list-row` links in a `.cp-settings-nav`, beside the open category in a `.cp-settings`. A category with unsaved changes holds a `.cp-dot` in its end, with ", unsaved changes" for a screen reader. Below 48rem the links become a select labelled "Category" above the open category, whose changed categories read "Checks, unsaved changes". Each category is its own route, and the app marks the open category's link `aria-current="page"`. A page of sections linked by fragment, such as the gallery's, leaves it unset. There [settings](../layout/settings.md) marks the section in view with `aria-current="location"`, as its page describes. The script also makes the select and writes the dots. Without script the links stay, in a row that scrolls sideways. The page that [`settings`](../layout/settings.md) draws from a list of sections does this by itself: in a narrow box its sections fold up under the name of the open one, and one section stands alone.
2. Each category has its own address and its own `<h2>`. Opening Settings, `/settings`, opens the first category the app has. [App conventions](../app-conventions.md#settings-categories) names the addresses and the shared categories in their order.
3. A category holds its settings in groups, each a `<section>` with a heading over a `.cp-panel` of `.cp-setting` rows.
4. A row holds the label at the start and the control at the end. What explains a setting stands behind an [info glyph](../overlays/tooltip.md) beside its label, and only what a person has to know before they change it is a `.cp-help` line under it. A wide control, such as a text field or a list, wraps under the words.
5. Fields sit in a `.cp-form`, so none is wider than what it holds.

### Saving

A category saves in one of two ways, never both:

- **At once**, for a preference that is safe to change and easy to change back, such as the theme, notifications or density. The control's new state is the confirmation, with no toast. A change the server refuses goes back, and a danger toast says why, with Retry.
- **With Save**, for settings that are checked together, need a restart, or reach other people or services, such as connections, providers or access policy. While any change waits, a `.cp-savebar` at the bottom of the form names the count, such as "3 unsaved changes", with "Discard" and the primary "Save changes". A category with waiting changes carries a dot in the list. Leaving with changes asks first, through [form](../forms/form.md#unsaved-changes)'s `guardChanges`, whose `within` accepts every category's address and Settings' own, so moving between categories keeps the changes and their dots, and only a link out of Settings asks. Errors follow the [form rules](forms.md#a-form), with the summary and each field's error. The guard decides what waits, from each field's saved value as its default, and [settings](../layout/settings.md) paints the bar, its count and the dots from it. After a save, the saved values become the defaults, so Discard, the count and the dots start from them.

An error the summary lists names its category before its field, such as "Security: Session length", and its link opens that category first. An error with no field of its own, such as two sources sharing one address, is listed under its category's link, and an error about the whole document, such as a newer copy saved elsewhere, is a banner `.cp-notice`, as [form](../forms/form.md) describes.

When the settings change on another device while the person edits, a warning `.cp-notice` says so, such as "These settings changed on another device while you were editing.", with "Load the latest and keep my changes": it takes the newer values, keeps every field the person changed, and notes under a field changed on both sides what was saved elsewhere.

A save says what it did or when it takes effect, such as "Saved. 6 copies changed." or "Saved. Applies after a restart."

While any saved change waits for a restart, a warning `.cp-notice` with reasons sits at the top of the settings: its head, such as "2 saved changes wait for a restart", one line per change saying what happens and in which direction, such as "Authentication turns off at the next restart.", and a foot with the way to restart. It blocks nothing and leaves once the app has restarted.

### Appearance

- The theme is a `.cp-segmented` choice of System, Light and Dark, each led by its icon, `monitor`, `sun` and `moon`, saved at once through [`@cplieger/ui/theme`](../core/theme.md). The System label says what the system shows now, such as "System (now dark)", which `onSystemChange` keeps true. The change runs through [`viewTransition`](../core/view-transition.md) with `from` the chosen segment, so the new look grows from it.
- An accent the person picks, where an app offers one, is a `.cp-segmented` with `data-variant="icons"`: each segment holds a `.cp-swatch` with `data-tone="accent"`, whose `--cp-tone-h` and `--cp-tone-c` the app sets through the CSSOM, and its name in `.cp-visually-hidden` words and a tooltip. Each hue and chroma pair passes the [seed rules](../design-colour.md#seeds): inside the envelope, and about 30 degrees from every status hue, so no accent reads as danger or success. The choice sets `--cp-accent-h` and `--cp-accent-c` at once.
- The header may carry a theme toggle, a `.cp-toggle` with `data-kind="theme"` from [toggle](../buttons/toggle.md), named "Dark theme" and pressed while the theme is dark, so one press switches between light and dark. System stays a choice on this page.

### Words

- Category names are nouns, such as "Connections", "Languages" and "Security".
- A label names the setting, never "Enable" or "Disable" in front of it. Help says the effect or the format, in one sentence.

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
