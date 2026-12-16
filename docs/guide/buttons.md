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
- A control that cannot act now keeps its place and its focus and says why, as [A control that cannot act now](#a-control-that-cannot-act-now) says.
- A busy button keeps its label and reads as work in progress with an ellipsis, such as "Saving…", as [Loading](status.md#loading) says.
- An icon-only button keeps its words as its accessible name and in a tooltip, through `data-cp-tip`, as the [icons guide](icons.md) says.

## A control that cannot act now

A control the person may not use now, for their role, a sign-in that is too old, a rate limit, a cooldown or an action that needs HTTPS, stays where it is and says why before the press.

- It keeps its focus, with `aria-disabled="true"`, never `disabled`, so Tab still reaches it and a screen reader says it is unavailable, then why.
- Its reason is one sentence that says what would make it usable, such as "Only the task's owner hands it on." or "Sign in again to change sign-in methods.". It sits in a `small` line under the control, which the control's `aria-describedby` names. Where a toolbar or a row has no room for the line, as for an icon-only button, the reason is the control's `data-cp-tip` alone, which focus, a mouse's rest and a tap show, and which describes the control too. Never both, which a screen reader would read twice. A reason that holds for a whole screen is a notice over it instead.
- [press](../core/press.md) keeps a click, a middle click, Enter and Space on it from the control's own action and from the app's handlers, Enter in a form's field included while the form's submit button is the control. A [shortcut](../overlays/shortcuts.md) for the same action names it as its `control`, so its key runs nothing and focuses the control, where its reason shows.
- Once it can act, the app removes `aria-disabled` and the reason's line together, and the next press acts.
- The server still decides. An action it refuses shows the refusal under the control in the same way.
- `disabled` takes a control out of the keys. It is only for a control in a part the person has turned off, such as the fields of a `fieldset` behind a switch, whose words beside it say how to turn the part on.
