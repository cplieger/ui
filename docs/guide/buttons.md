# Buttons

Which control acts, and how it shows its work. A button acts on this screen, and a destination is a link, as [Navigation and the URL](navigation.md#navigation-and-the-url) says. Each element's page holds its markup and API: [confirm](../buttons/confirm.md), [overflow](../buttons/overflow.md), [toggle](../buttons/toggle.md), [turn](../buttons/turn.md) and [press](../core/press.md). The [inventory](inventory.md#buttons) lists their classes.

## Which button

- An action is a `.cp-button`. Its words name the action, and a destructive one names its object too and takes `data-tone="danger"`, such as "Delete 3 subtitles".
- An action that shows its outcome on itself, such as Save, Grab or a confirmed Delete, is a [confirm](../buttons/confirm.md) button, which turns busy while the work runs, then done, then back to rest. It asks nothing. A question before the action is in the [overlays guide](overlays.md#dialogs-and-sheets).
- An action whose icon acts out its word, such as Refresh, is a [turn](../buttons/turn.md) button.
- An on and off, such as Pin, Favourite, Notify me or the theme, is a [toggle](../buttons/toggle.md).
- An action with a few variants, such as Grab and its other choices, is a `.cp-split`. Buttons that belong together are a `.cp-group`.
- A toolbar of quiet small buttons that must keep to one line is an [overflow](../buttons/overflow.md), whose More menu takes the buttons that do not fit.
- A filter turned on or off is a `.cp-filter-chip` button, and a link to a related page is an `a.cp-filter-chip`. A link to one of several views of the same page is a tab in a `nav.cp-tabs`.
- A control that cannot act now stays enabled where it can, and says why on press. A disabled one says why and how to enable it beside it, as [Accessibility](../accessibility.md) asks.
- A busy button keeps its label and reads as work in progress with an ellipsis, such as "Saving…", as [Loading](status.md#loading) says.
- An icon-only button keeps its words as its accessible name and in a tooltip, through `data-cp-tip`, as the [icons guide](icons.md) says.
