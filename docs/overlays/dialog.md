# dialog

`@cplieger/ui/dialog`

A dialog is a native `<dialog class="cp-dialog">`. A button opens it with `commandfor` and `command="show-modal"`, and a `<form method="dialog">` or `command="close"` closes it. The modal dialog itself moves focus in, makes the page inert, closes on Escape and returns focus to the button that opened it, and the stylesheet stops the page scrolling under it. The [overlays guide](../guide/overlays.md) says when to use it.

```html
<button class="cp-button" type="button" commandfor="rename" command="show-modal">Rename</button>
<dialog class="cp-dialog" id="rename" aria-labelledby="rename-title" data-keep-typed>
  <form id="rename-form">
    <header><h2 id="rename-title">Rename the instance</h2></header>
    <div class="cp-dialog-body">
      <div class="cp-field"><label class="cp-label" for="rename-name">Name</label><input class="cp-input" id="rename-name" type="text"></div>
    </div>
    <footer>
      <button class="cp-button" type="button" commandfor="rename" command="close">Cancel</button>
      <button class="cp-button" data-variant="primary" type="submit">Save</button>
    </footer>
  </form>
</dialog>
```

The primary is the form's one submit button and every other button is `type="button"`, so Enter in a field runs the primary. A `<button>` with no `type` submits, and Enter submits through the form's first submit button, so a Cancel before the primary without a `type` would take Enter in place of the primary, and in a `<form method="dialog">` close the dialog and drop what was typed. The work runs in the form's `submit` listener, which calls `preventDefault()` and closes the dialog with `closeDialog()` once the work succeeds. A `<form method="dialog">` closes the dialog before any work can show an answer in it, so keep it for a dialog whose buttons only choose, such as a confirmation. A `submit` listener that calls `preventDefault()` keeps a `<form method="dialog">` open, in every engine.

Use a `<form>` when the dialog submits, and a `<div data-part="frame">` when it does not, such as a secret shown once or a list of shortcuts: the frame lays out the header, body and footer as the form does, and a script's `form.submit()` has no form to close the dialog through. Its buttons are `type="button"`, and a close comes from `command="close"` or `closeDialog()`.

```ts
// save is enhanceConfirm(saveButton, …) from @cplieger/ui/confirm, with the markup its page shows.
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (await save.run(() => api.rename(nameField.value))) {
    closeDialog(dialog, "saved");
  }
});
```

```ts
import { closeDialog, installDialogs } from "@cplieger/ui/dialog";

installDialogs({ signal: page.signal }); // at startup
closeDialog(dialog, "saved"); // from your code; it closes at once and ends the opening
```

`installDialogs()` adds what some engines lack:

- A press that starts and ends outside a dialog marked `closedby="any"` closes it in an engine without `closedby`, as Safari is today.
- A dialog marked `data-keep-typed` closes on a press outside, and shakes instead while it holds changes the person typed, saying "Your changes are still here. Save them, or cancel to drop them." to a screen reader. Under reduced motion it dims once in place of the shake. Give it no `closedby`: the engine's own light dismiss closes it whatever it holds. Escape and Cancel still close it, unless [form](../forms/form.md#unsaved-changes)'s `guardChanges` guards a form in it: then they ask first, such as "Discard this message?", and on the answer the changes are dropped before the dialog closes. On a dialog `@cplieger/reactive/router` binds with a `confirmLeave`, the router asks instead, as [form](../forms/form.md#unsaved-changes) says. With several guarded forms, it asks about each one holding a change and closes once every one may go. A question belongs to the opening that asked: when the page closes the dialog before the answer, the question goes away, dropping nothing, and a reopened dialog asks afresh on its next close.
- Each close the library runs closes the dialog in the task that asks for it, and the stylesheet plays the exit where the browser animates a dialog out of the top layer (`overlay`), as Chromium does: a dialog fades as it shrinks, on a phone it slides back down, and a sheet slides back to its edge. Firefox and Safari close the dialog with no exit until they support `overlay`. Call `closeDialog()` rather than `dialog.close()` from your own code, so a guard's question is taken down with the opening. A dialog form is any submit whose method is `dialog`, read as the engine reads it: the submit button's `formmethod` first, then the form's `method`. The page's own `submit` listeners run first, so one that changes the method or the button's `value` gets what it set. A page's own `submit` listener that calls `preventDefault()`, on the form or delegated up to the window, keeps the dialog open, as the engine does. So does a `command` listener on the dialog that calls it for a close or `request-close` command. A listener that stops a close command or a dialog form without preventing it leaves the close to the engine. The engine then asks no question and plays no exit. Each close keeps the result the standard gives: a dialog form closes with its submit button's or submit input's `value` attribute, or with an image button's point pressed, counted from its picture's top left corner (`"0,0"` from the keyboard or with no `src`), and keeps `returnValue` when the button has no `value`; Escape, a press outside and a close command with no `value` keep it too; a close or `request-close` command with a `value` closes with it; a script's `dialog.requestClose(value)` closes with `value`, except on a dialog whose guard holds a change and that no such router binds: there it asks first and then closes keeping `returnValue`, since the `cancel` event does not carry the value, so a page that needs its value closes with `closeDialog(dialog, value)` once it has saved. On a dialog that router binds, the router closes it with `dialog.close()`, so `returnValue` stays as it was after `requestClose(value)` or a close or `request-close` command with a `value`, whether or not a change waits. A page that reopens a dialog and reads its `returnValue` on close resets it to `""` after each close.
- A dialog whose own script decides whether a close request closes it, such as a detail sheet that closes only when the app's route does, carries `data-cp-own-close`. Escape, a press outside, a close command, a `request-close` command and a dialog form's submit are each left to its own `cancel` listener, which calls `preventDefault()` and then `closeDialog()` once it closes it; with no listener preventing it, the dialog closes as any other. On a dialog without the mark, a `cancel` listener hears Escape, a press outside and a `request-close` command, as the platform sends them, and not a close command or a dialog form. A hold or a guard on either still refuses or asks first, and the listener does not hear a close they refused; a hold still lets a close command or a dialog form through to it.
- It measures the page's scrollbar, so the stylesheet pads the page by that width while a modal dialog stops it scrolling, and nothing shifts.

`holdDialog(dialog, held, { say, signal })` keeps a dialog open while `held()` returns true: Escape, a press outside and a close request, such as a `request-close` command, shake it instead, and say `say`, if given, to a screen reader, as for a secret shown once that has not been copied, which [secret](../forms/secret.md)'s `shownOnce` does. A close the person chooses, a `command="close"` button or the form's submit, still closes it. A key a field inside takes for itself, such as Escape closing a combobox's list, stays the field's.

Every call shares one set of listeners, which stays until every caller's `signal` has aborted. They listen at the document, so a dialog opened before the first call is heard too. A dialog inside a shadow root is not supported, as [Principles](../principles.md#the-platform-first) says. `data-variant="confirm"` and `"sheet"` give the confirmation and the sheet, as the [inventory](../guide/inventory.md#overlays) describes. A confirmation's icon takes the dialog's `data-tone`: a removal's `data-tone="danger"` paints it red, and with no tone it is muted ink. That tone is the whole dialog's, so a part inside it that takes a tone and has none of its own, such as a chip, a notice or a second primary button, turns red too: give it its own `data-tone` to keep its colour. A dialog opened with `show()` or the `open` attribute rather than `showModal()` is drawn in place, as a page that shows a dialog's look without opening one draws it: in the page's flow at its variant's width, or its box's when narrower, with no entrance and every corner rounded, on a phone too. A sheet drawn in place also takes its content's height and is outlined on every side, with no slide. A dialog drawn in place closes at once, with no exit: through `closeDialog()` in every engine, and through `dialog.close()` or a `<form method="dialog">` once `installDialogs()` has run. A dialog or confirmation drawn in place keeps its cap of the window's height less 4rem, its body scrolling, while a sheet drawn in place shows its whole content. A confirmation that asks which groups its action takes, such as which files to delete, lists them in a `<fieldset class="cp-choices">` under its words, chooses none for the person, and its primary names what the choice takes. [ask](ask.md)'s `choices` builds it from script, counting by group and keeping the primary disabled until a group is chosen.

The header, the body and the footer each keep their own row, so a dialog with no header, such as every [ask](ask.md) question, still scrolls its body between the top and a whole footer when the window is short, at 400% zoom or on a phone held sideways. The body keeps 12px of scroll padding, so a field that Tab reaches comes into view with its focus ring.
