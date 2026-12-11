# Settings

This page covers the settings page every app has. It builds on [Design patterns](design-patterns.md), whose rules for forms, errors and words apply here too, and on [Components](design-components.md) for the classes.

![A settings page in the light theme: the categories beside the open one with a dot for its unsaved changes, setting rows with fields, a saved API key and a checkbox, and the bar that holds two unsaved changes](images/system-settings-light.png)

## The page

1. The page heads with the `<h1>` "Settings". Its categories are a plain control [list](data/list-row.md) of `a.cp-list-row` links in a `.cp-settings-nav`, beside the open category in a `.cp-settings`. A category with unsaved changes holds a `.cp-dot` in its end, with ", unsaved changes" for a screen reader. Below 48rem the links become a select labelled "Category" above the open category, whose changed categories read "Checks, unsaved changes". Each category is its own route, and the app marks the open category's link `aria-current="page"`. A page of sections linked by fragment, such as the gallery's, leaves it unset. There [settings](layout/settings.md) marks the section in view with `aria-current="location"`, as its page describes. The script also makes the select and writes the dots. Without script the links stay, in a row that scrolls sideways.
2. Each category has its own address and its own `<h2>`. Opening Settings, `/settings`, opens the first category the app has. [App conventions](app-conventions.md#settings-categories) names the addresses and the shared categories in their order.
3. A category holds its settings in groups, each a `<section>` with a heading over a `.cp-panel` of `.cp-setting` rows.
4. A row holds the label and its `.cp-help` at the start and the control at the end. A wide control, such as a text field or a list, wraps under the words.
5. Fields sit in a `.cp-form`, so none is wider than what it holds.

## Saving

A category saves in one of two ways, never both:

- **At once**, for a preference that is safe to change and easy to change back, such as the theme, notifications or density. The control's new state is the confirmation, with no toast. A change the server refuses goes back, and a danger toast says why, with Retry.
- **With Save**, for settings that are checked together, need a restart, or reach other people or services, such as connections, providers or access policy. While any change waits, a `.cp-savebar` at the bottom of the form names the count, such as "3 unsaved changes", with "Discard" and the primary "Save changes". A category with waiting changes carries a dot in the list. Leaving with changes asks first, through [form](forms/form.md#unsaved-changes)'s `guardChanges`, whose `within` accepts every category's address and Settings' own, so moving between categories keeps the changes and their dots, and only a link out of Settings asks. Errors follow the [form rules](design-patterns.md#forms), with the summary and each field's error. The guard decides what waits, from each field's saved value as its default, and [settings](layout/settings.md) paints the bar, its count and the dots from it. After a save, the saved values become the defaults, so Discard, the count and the dots start from them.

An error the summary lists names its category before its field, such as "Security: Session length", and its link opens that category first. An error with no field of its own, such as two sources sharing one address, is listed under its category's link, and an error about the whole document, such as a newer copy saved elsewhere, is a banner `.cp-notice`, as [form](forms/form.md) describes.

When the settings change on another device while the person edits, a warning `.cp-notice` says so, such as "These settings changed on another device while you were editing.", with "Load the latest and keep my changes": it takes the newer values, keeps every field the person changed, and notes under a field changed on both sides what was saved elsewhere.

A save says what it did or when it takes effect, such as "Saved. 6 copies changed." or "Saved. Applies after a restart."

While any saved change waits for a restart, a warning `.cp-notice` with reasons sits at the top of the settings: its head, such as "2 saved changes wait for a restart", one line per change saying what happens and in which direction, such as "Authentication turns off at the next restart.", and a foot with the way to restart. It blocks nothing and leaves once the app has restarted.

## Controls

- A `.cp-switch`, a native checkbox with `role="switch"`, is for an on or off that takes effect at once. Its label names the setting and stays the same in both states. In a category with Save, the same on or off is a `.cp-checkbox`, since a switch reads as already applied.
- A `.cp-segmented` choice is for two to four short options, such as System, Light and Dark. More, or longer, options take a `.cp-select`.
- A number with a unit names the unit in its label or its help, such as "Check every (minutes)".
- A small count with a short range, such as parallel checks from 1 to 8, is a `.cp-stepper` from [stepper](forms/stepper.md).
- A radio that needs a value of its own, such as "Every 30 minutes", is a `div.cp-list-row` holding its radio and a `span[data-part="field"]`, as [choice](forms/choice.md) describes.
- A setting this page cannot change, because a file on the host the app documents or an administrator sets it, shows its value in a `.cp-set-elsewhere` line where the control would be, with a neutral `.cp-chip` naming where it is set, such as "from config.yaml", and one sentence of help on how to change it, such as "Changes only at startup: edit config.yaml and restart the server." It is never a disabled control, so its value stays readable and selectable.
- A stored secret, such as an API key, shows its state, "Saved", "Not set" or "Saved, but it cannot be read", and "Replace". Replace opens an empty field with a Show button inside it, in a `.cp-input-wrap`, and "Keep saved value" puts the saved one back. A secret that may be empty offers "Clear" too. A save sends nothing for a kept secret and the field's path in `clear` for a cleared one. [secret](forms/secret.md) drives the state, Replace, Keep saved value, Clear and the Show button.
- Several values from a fixed set, such as the subtitle formats to ignore, follow [Several from a fixed set](design-patterns.md#forms): a few, or a longer set in named groups such as text, picture and broadcast formats, are checkboxes in a `.cp-choices` with "Reset to default" at the end of the legend's line.
- A service the app reaches gets "Test connection" from [`@cplieger/ui/connection-test`](forms/connection-test.md), which marks the field at fault.

## Appearance

- The theme is a `.cp-segmented` choice of System, Light and Dark, each led by its icon, `monitor`, `sun` and `moon`, saved at once through [`@cplieger/ui/theme`](core/theme.md). The System label says what the system shows now, such as "System (now dark)", which `onSystemChange` keeps true. The change runs through [`viewTransition`](core/view-transition.md) with `from` the chosen segment, so the new look grows from it.
- An accent the person picks, where an app offers one, is a `.cp-segmented` with `data-variant="icons"`: each segment holds a `.cp-swatch` with `data-tone="accent"`, whose `--cp-tone-h` and `--cp-tone-c` the app sets through the CSSOM, and its name in `.cp-visually-hidden` words and a tooltip. Each hue and chroma pair passes the [seed rules](design-colour.md#seeds): inside the envelope, and about 30 degrees from every status hue, so no accent reads as danger or success. The choice sets `--cp-accent-h` and `--cp-accent-c` at once.
- The header may carry a theme toggle, a `.cp-toggle` with `data-kind="theme"` from [toggle](buttons/toggle.md), named "Dark theme" and pressed while the theme is dark, so one press switches between light and dark. System stays a choice on this page.

## Words

- Category names are nouns, such as "Connections", "Languages" and "Security".
- A label names the setting, never "Enable" or "Disable" in front of it. Help says the effect or the format, in one sentence.
