# Upgrading

The first part lists the changes an app makes when it moves to a newer dev tag, one section per change, newest first. The release note of the dev tag that shipped each change links its section. An app moving its pin reads every section linked from the release notes after its pin, and runs each row's check.

Each change gives its old and new spelling, why it changed, and what to search for and where. It then says what code left alone does, the apps it affects, one check to see on screen and the page templates it changed. The last part, Moving from the earlier subpaths, maps each subpath earlier releases carried to its replacement.

## Element fixes: toast, dialog, lists, forms and outcome

### An outcome's button sits in a `.cp-outcome`

- **Before and now.** The button `enhanceOutcome` wires sat directly in its `td[data-col="actions"]`, and a press replaced it with a `.cp-outcome` holding the result. The button now sits in a `<span class="cp-outcome">`, the cell's content in every state. The result, Retry and the failure's sentence settle inside that span.
- **Why.** Retry and every result are laid out in the span from the start, hidden, so the cell keeps one width through every state and no column beside it moves.
- **Search for.** `enhanceOutcome` in TypeScript and JavaScript, and the button it wires in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) or the script that builds the row. Also search tests and CSS for `td[data-col="actions"] > button`.
- **Left alone.** `enhanceOutcome` throws a `TypeError` that names the wrapper. The button is never wired, and the page's script after the call does not run.
- **Apps affected.** None known. No app calls `enhanceOutcome` yet.
- **Check.** Press Download in a table. The button turns busy, then a link to the result shows in its place, and the column beside it does not move.
- **Page templates.** Any template that writes a row action `enhanceOutcome` wires.

### A toast's `"error"` kind is `"danger"`

- **Before and now.** `toast({ kind: "error" })` and `handle.update({ kind: "error" })` raised the failing toast, and `ToastKind` was `"info" | "success" | "warning" | "error"`. The kind is now `"danger"`, and the toast carries `data-kind="danger"`.
- **Why.** Every other element names this tone `danger`, and a danger toast now leads with `circle-x` as every danger does.
- **Search for.** `kind: "error"` and `ToastKind` in TypeScript and JavaScript where an app calls `toast` or `update`, tests included, and `data-kind="error"` in CSS or a `querySelector` string that styles or finds a toast. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) builds a toast.
- **Left alone.** A typed call with `"error"` fails to compile. In JavaScript the toast draws in the neutral tone with no glyph, passes after 7 seconds instead of staying, and is said politely instead of assertively.
- **Apps affected.** grelot: the sign-out failure toast in `internal/webui/static-src/src/shell.ts` (`kind: "error"` to `"danger"`).
- **Check.** Make a save fail. Its toast shows the red `circle-x`, stays until dismissed, and its words are written to the assertive region.
- **Page templates.** None changed.

### A timeline event's summary holds only its words

- **Before and now.** The summary of a `<details>` in a `.cp-list[data-variant="timeline"]` event held a `chevron-right` `.cp-icon` span before its words. It now holds only its words, and the stylesheet draws its chevron in the inline disclosure look, as for any `<details>`.
- **Why.** A timeline event, a state history and every other inline `<details>` now share one look, one chevron and one press area.
- **Search for.** `<summary>` holding `data-cp-icon="chevron-right"` inside a `data-variant="timeline"` list, in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), TypeScript and JavaScript that build the row, and tests that find that span.
- **Left alone.** The summary draws two chevrons: the stylesheet's, which turns down as it opens, and the old span, which no longer turns.
- **Apps affected.** None known.
- **Check.** Open an event's "What changed" in a timeline. One chevron shows before the words, and it turns down as the section opens.
- **Page templates.** Any template that writes a timeline event with a `<details>`.

### Clear and remove buttons get their icon span from the script

- **Before and now.** The stylesheet drew the cross of a search field's clear button, and of a chip's remove in tokens and active filters. `enhanceSearch`, `enhanceTokens` and `enhanceActiveFilters` now give each empty button its `x` `.cp-icon` span, which the icon list draws. The rules' + and × work the same way: `enhanceRules` gives each one, made by it or written by the page, its `plus` or `x` span.
- **Unnamed busy and Copy spans.** The stylesheet no longer draws a load-more busy span or a code block Copy's spans that have no `data-cp-icon`. `enhanceLoadMore` names its busy span `spinner-arc`, and `renderMarkdown` writes `copy` and `check` on the Copy spans it makes.
- **Why.** These buttons now draw their glyph as every other icon button does, so the glyph follows the icon size, its tone and forced colours like the rest.
- **Search for.** `.cp-search`, `.cp-token`, `.cp-active-filters` and `.cp-rules`, and a `data-part="busy"` or `.cp-copy` icon span with no `data-cp-icon`. Look in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and in TypeScript or JavaScript that builds them, where the page never calls that element's `enhance` function.
- **Left alone.** A page that calls the element's `enhance` function sees no change. One that writes the markup and never calls it shows those buttons empty. Markdown rendered before the upgrade and kept as HTML, such as a cached message body, keeps its unnamed Copy spans, and `enhanceCopy` does not name them. Render it again, or give the first span `data-cp-icon="copy"` and the `data-part="done"` one `data-cp-icon="check"`.
- **Apps affected.** None known. grelot's draft uses none of these elements, nor rules, load-more or markdown.
- **Check.** Type in a search field. The clear button shows its cross, and pressing it empties the field.
- **Page templates.** None changed.

### A toast is no live region

- **Before and now.** A toast was a `role="status"` element, or `role="alert"` for an error, so it was read as it appeared. It now has no role, and its title and body are written through [announce](feedback/announce.md). Its lead is a `.cp-icon` span with `data-cp-icon` (`circle-x` for danger), and Dismiss holds an `x` `.cp-icon` span. When a focused toast leaves, focus moves to a button of the toast beside it, else to the control it came from, else to the open modal dialog or the page's `main`.
- **Why.** Some browser and screen reader pairs miss a live region inserted already holding its words, and the announcer's regions are in the page before the words arrive.
- **Search for.** `getByRole("status")`, `getByRole("alert")`, `[role="status"]` and `[role="alert"]` in tests and `querySelector` strings that find a toast, and `.cp-toast-lead` or `.cp-toast-close` in CSS that draws their glyphs. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) builds a toast.
- **Left alone.** A test that finds the visible toast by its role finds nothing. Find it by `.cp-toast` and its words, and find what is spoken in the announcer's region. A page's own glyph rule on the lead or on Dismiss draws a second glyph.
- **Apps affected.** grelot's draft raises toasts and finds none by role.
- **Check.** Raise a toast and press its Dismiss with the keyboard. The toast slides out, and focus lands on the toast below it, or on the control that raised it.
- **Page templates.** None changed.

### A dialog's close keeps the result the standard gives

- **Before and now.** Escape closed a `.cp-dialog` with `returnValue` `"cancel"`, and a close command with `""`, where the engine played no exit in CSS. Each close now keeps the standard's result. Escape, a press outside and a close command with no `value` keep the `returnValue` the dialog had.
- **Vetoes.** A page's `submit` listener or a `command` listener on the dialog that calls `preventDefault()` keeps it open. A `request-close` command is held and guarded as Escape is. A dialog marked `data-cp-own-close` leaves each close request to its own `cancel` listener.
- **Why.** Every engine now gives the result a dialog closed by the engine itself gives, and keeps an app's own veto as the engine keeps it.
- **Search for.** `returnValue` and `"cancel"` in TypeScript and JavaScript that reads a `.cp-dialog`'s result, and a `close` listener that reads the dialog's state in the same task as `closeDialog()`, tests included. No Go template names them.
- **Left alone.** A dialog reopened after a confirmed close and then dismissed with Escape reads the earlier result, such as `"sent"`, and acts on it again. Reset `returnValue` to `""` after each close, and act only on an explicit result.
- **Apps affected.** grelot's draft resets its new-message dialog's `returnValue` after each close already.
- **Check.** Send a message from a dialog, open it again and press Escape. The dialog closes and nothing is sent.
- **Page templates.** None changed.

### A dialog closes at once where the browser cannot animate its exit

- **Before and now.** In Firefox and Safari, `closeDialog()` and the closes `installDialogs()` runs played the dialog's exit in script and closed it once the exit ended. Each now closes the dialog in the same task. The exit plays only where the stylesheet can animate a dialog out of the top layer, as in Chromium.
- **Why.** The scripted exit kept a closing dialog open and modal for up to 280 ms, so focus, the inert page and a reopen in that time each needed their own handling. Firefox and Safari get the exit back once they support `overlay`.
- **Search for.** Code or tests that read the `data-cp-leaving` attribute on a `.cp-dialog`. No Go template names it.
- **Left alone.** A test that waits for the `close` event still passes, since the event now comes sooner.
- **Apps affected.** None known. No app reads the leaving mark.
- **Check.** In Firefox, open a dialog and press Escape. It closes at once and focus returns to the control that opened it.
- **Page templates.** None changed.

### The list-detail sheet closes through `onDismiss` on every close request

- **Before and now.** In its sheet, the detail ran `onDismiss` on Close, Escape, a press outside and the browser's own close. It now also runs it on a close command and on a dialog form in the detail, and keeps the sheet open until the route calls `show(null)`. The sheet starts `installDialogs()` for its own life.
- **Why.** Every way the reader leaves the sheet now goes through the route, so a route that refuses, such as an unsaved-changes "Keep editing", is asked each time.
- **Search for.** `enhanceListDetail` and its `onDismiss` in TypeScript and JavaScript, and a `command="close"` button or a `method="dialog"` form inside the detail, in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and the script that builds it.
- **Left alone.** An `onDismiss` that never calls `show(null)` leaves the sheet open on a close command or a dialog form too.
- **Apps affected.** grelot's draft uses list-detail with an `onDismiss` that calls its route.
- **Check.** On a phone, open an entry and press its Close. The sheet slides away and the address goes back to the list.
- **Page templates.** None changed.

### List feet and feed heads are full-width rows

- **Before and now.** `.cp-list-foot` and `.cp-feed-head` held a small button, centred, or at the start edge after groups or a table. The foot or head is now a row of its own that is the one button. It spans the list and is one control tall for the pointer tier. Its words are centred, it takes a row's fill under a mouse, and a line divides it from the rows. The foot sets its button's size, so `data-size="sm"` and a quiet variant on it change nothing. The header status's Show all link drops `data-size="sm"`.
- **Why.** The action that continues a list reads as part of the list and gets a whole row's press area.
- **Search for.** `cp-list-foot` and `cp-feed-head` in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), the TypeScript or JavaScript that builds them, CSS that sizes or places their button, and tests that measure it.
- **Left alone.** The foot draws as the new row, whatever its button's `data-size`. A page rule that centres, narrows or pads the button fights the row.
- **Apps affected.** grelot's draft: the message list's foot, the history's foot and the conversation's head.
- **Check.** Scroll to the end of a list with older items. Show older spans the list under a line, and its whole row takes the press.
- **Page templates.** Any template that writes a list foot or a feed head.

### Stylesheet names that went

- **Before and now.** `data/load-more/load-more.css` is gone. `data-cp-load-more` stays on the button, and the script names its busy span `spinner-arc`. `--cp-timeline-turn` and `--cp-state-history-turn` are gone, since the timeline and state history summaries take the inline disclosure look. A context panel's summary draws its chevron in `::before`, ordered to its end, not in `::after`. An inline `<details>` summary is now as tall as the minimum press area in layout, not only in its hit area.
- **Why.** Every `<details>` shares one chevron and one press area, and each icon is drawn by the icon list.
- **Search for.** `load-more.css`, `--cp-timeline-turn`, `--cp-state-history-turn` and `.cp-context-panel > summary::after` in CSS, and an import of `load-more.css` in a bundle. Look also for a page rule or a measurement that assumes an inline summary one line tall.
- **Left alone.** An import of `load-more.css` fails to resolve. A rule on the removed properties or on the panel's `::after` does nothing, and an inline summary pushes what follows it down to the press height.
- **Apps affected.** None known. grelot's draft names none of them in its CSS.
- **Check.** Open and shut a context panel below its docking width. One chevron sits at the summary's end and turns as it opens.
- **Page templates.** None changed.

### Forms, focus and motion behave differently

- **Before and now.** These change what a person sees or hears, with no markup to change.
  - A `.cp-search` keeps 10em of room for typed text beside its glass and clear button, or the whole row when narrower, so in a wrapping row what follows it wraps under it.
  - Tokens take a paste and a drop as they take Enter and a comma, split at each comma and line break. The words they refuse stay in the field. A value already there is said with the new `already` words, by default "{value} is already chosen".
  - Rules say a removed rule with the new `ruleRemoved` words, by default "Rule {when} removed".
  - Copy makes its `<code>` a tab stop only while it overflows, and gives back the `tabindex`, `role` and name the page set.
  - An upload row is a `role="group"` named by its file and its state, and takes focus when its Retry leaves.
  - Roving focus makes the row of a pressed or focused control, such as its checkbox, the one Tab returns to.
  - A `.cp-stepper-value` keeps its visible value as its name. The page gives its tip, such as `data-cp-tip="Reset to 100%"`.
  - An outcome's new `retryable` option defaults to true, so every failure keeps Retry, as before.
  - A roll's width glides over a fixed 300ms, the approved glide, not over `--cp-dur-long`.
- **Why.** Each fixes a gap found in the element's review: a field too narrow to type in, a refusal lost, a stop with no name, a focus lost, a step out of time.
- **Search for.** `words:` in `enhanceTokens` or `enhanceRules`, where an app gives its own words. Tests that count tab stops in a `.cp-code` or a list, and tests that read an upload row's name. A `.cp-stepper-value` with no `data-cp-tip`, and CSS that sets `--cp-dur-long` for a `.cp-roll`.
- **Left alone.** A localized app says the English default for the two new words until it passes its own. A `.cp-stepper-value` with no tip has no description. A `--cp-dur-long` override no longer times a roll's width. The rest needs nothing.
- **Apps affected.** None known. grelot's draft uses roll but sets no duration for it, and uses none of the others.
- **Check.** Paste "dub, seasonal" into a tokens field and press Enter. Two chips are added, and the field is empty.
- **Page templates.** None changed.

## The page's keyboard shortcuts

### The palette's `key` option is removed

- **Before and now.** `enhancePalette(dialog, { onRun, key })` opened the palette on Ctrl+K, or Command+K on a Mac, through its own page-wide key listener, with `key` naming the letter or `null` for none. The option and the listener are gone: the palette opens only from `palette.open()`. Ctrl+K is now an entry in the page's [shortcuts](overlays/shortcuts.md) map, `{ keys: "Mod+K", label: "Command palette", group: "Anywhere", run: () => palette.open() }`.
- **Why.** One layer answers every key on the page, so the `?` list drawn from the map names every key the page answers, the palette's among them, and the off switch for single keys reaches them all.
- **Search for.** `enhancePalette` and `key:` in its options, in TypeScript, JavaScript, tests and gallery examples. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** An options object literal with `key` fails to compile. In JavaScript the option is ignored, and Ctrl+K or Command+K does nothing until the page's shortcuts map has the `Mod+K` entry.
- **Apps affected.** None known. No app imports `@cplieger/ui/palette` yet.
- **Check.** Press Ctrl+K, or Command+K on a Mac, on a page with a palette. The palette opens with its field focused, and `?` lists "Command palette" with its keys under "Anywhere".
- **Page templates.** None changed.

### Busy motion rests within 5 seconds

- **Before and now.** A `.cp-loader` turned, a refreshing region's top line ran, and `turnWhile()`'s icon turned for as long as the work ran. Now the loader turns twice and rests as the square it started as, the region's line runs four times and rests at the region's right end, and `turnWhile()` turns the icon five times at most. Under reduced motion each pulses twice and rests at full opacity. `aria-busy` and the words beside a loader still say the work runs until it ends.
- **Why.** Motion that starts by itself and runs past 5 seconds needs a pause control ([WCAG 2.2.2](https://www.w3.org/TR/WCAG22/#pause-stop-hide)), and a busy indicator has none.
- **Search for.** `cp-loader`, `data-cp-load` and `turnWhile` in TypeScript, JavaScript, HTML, tests, gallery examples and the Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), wherever a load can outlast 5 seconds. A test that waits for the loader's animation to keep running, or reads its `animation-iteration-count`, changes too.
- **Left alone.** Nothing fails. A load longer than 5 seconds shows a still loader, a still line or a still icon for its rest, so a loader with no words beside it reads only through its `role="progressbar"` and its label.
- **Apps affected.** None known. No app shows these yet.
- **Check.** Start a load that takes 10 seconds beside a loader with words. The shapes stop by 5 seconds, square and upright, and the words stay until the load ends.
- **Page templates.** None changed.

## The account screens on @cplieger/access 1.0.0-dev.20

The account screens and their shape types follow `@cplieger/access` 1.0.0-dev.20 and later. Its own steps are in access's `docs/migrating.md`, "Upgrading to v1.0.0-dev.20".

### The `provider` option is removed

- **Before and now.** `mountSignIn`, `mountInvite`, `mountSecurity`, `mountUsers` and `mountAccessSettings` took `provider`, the single sign-on provider's name, and `StateResponse` had `oidc: boolean`. The option is gone, and `StateResponse` has `oidc_provider?: string` in place of `oidc`. Each of these screens names the provider from `state().oidc_provider`, and says "single sign-on" when it is absent. The provider's button shows when `oidc_provider` is present and `https_required` does not list `oidc`. `stepUp` and `mountSecurityLog` lose `provider` too. They read no `state()` themselves, so they take `state`, the app's `state()` answer, and name the provider from its `oidc_provider`.
- **Why.** The server now names its provider in `state()`, on any transport, so a name passed beside it could disagree with the one the server uses.
- **Search for.** `provider:` in the options of those seven calls, and `oidc:` in a `state()` answer an app or its test double builds, in TypeScript, JavaScript, tests and gallery examples. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An options object literal with `provider` fails to compile, and so does a typed `state()` answer with `oidc`. In JavaScript, the screen ignores `provider` and names the server's provider, and `stepUp` or `mountSecurityLog` with no `state` says "single sign-on". A test double that answers `oidc: true` and no `oidc_provider` gets no single sign-on button and "single sign-on" in every sentence that names the provider.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open the sign-in page over HTTPS on an app whose single sign-on provider is named Authelia. The button reads "Continue with Authelia". Over plain HTTP, where `https_required` lists `oidc`, the button is absent.
- **Page templates.** None changed.

### `loginPasskeyBegin` takes no argument

- **Before and now.** `loginPasskeyBegin({ mediation })` took the mediation of the passkey sign-in, and is now `loginPasskeyBegin()`. One begin serves the passkey dialog and the username's autofill, and the page chooses the mediation when it calls the browser. The screens call `access.signInWithPasskey(client, { mediation })`, which does not change.
- **Why.** `@cplieger/access` 1.0.0-dev.20 removed the begin's `mediation` query.
- **Search for.** `loginPasskeyBegin` in TypeScript and JavaScript, in a test double of the access client an app passes as `client`, and in an app's own calls. No CSS, `querySelector` string or Go template names it.
- **Left alone.** A call that still passes `{ mediation }` fails to compile against `@cplieger/access` 1.0.0-dev.20. In JavaScript the argument is ignored, and the server answers the same ceremony for both.
- **Apps affected.** None known.
- **Check.** On the sign-in page, focus the username field and pick a passkey from the browser's autofill list. It signs in, and so does Sign in with a passkey.
- **Page templates.** None changed.

### Each passkey begin answers its own dictionary

- **Before and now.** Each begin answered `CeremonyResponse`, whose `public_key` was `{ publicKey, mediation? }`. It now answers `CeremonyResponse<D>`, whose `public_key` is the bare dictionary its route answers: `PublicKeyCredentialRequestOptionsJSON` for `loginPasskeyBegin`, `loginSecondPasskeyBegin` and `stepUpPasskeyBegin`, and `PublicKeyCredentialCreationOptionsJSON` for `setupPasskeyBegin`, `loginSetPasskeyBegin`, `pendingPasskeyBegin`, `registerPasskeyBegin` and `passkeyRegisterBegin`.
- **Why.** The server sends WebAuthn's own dictionaries with no wrapper, and the client checks that each begin answers the kind its route makes.
- **Search for.** Those eight begins, `CeremonyResponse`, `public_key` and `publicKey` in a test double of the access client, in TypeScript and JavaScript tests. No CSS, `querySelector` string or Go template names them.
- **Left alone.** A test double whose begin answers `{ ceremony }` alone, or a `public_key` holding `{ publicKey }`, fails to compile where it is typed as the access client. In JavaScript, the ceremony it starts fails, and the screen shows "The passkey request did not finish. Try again, or sign in another way."
- **Apps affected.** None known.
- **Check.** On Account and security, choose Add passkey… and finish the browser's prompt. The new passkey is listed. Then sign out and sign in with it.
- **Page templates.** None changed.

## The sign-in screen's temporary-password check

### `looksLikeTemporaryPassword` is required on the access module

- **Before and now.** `SignInAccess.looksLikeTemporaryPassword?(value)` was optional, and the sign-in screen skipped its check when the access module lacked it. It is now `looksLikeTemporaryPassword(value): boolean`, required.
- **Why.** Over plain HTTP, when `state()` answers `temporary_password_https_only`, the screen checks each password with it before sending, so an admin's temporary password never crosses in clear. An access module without it let that password be sent.
- **Search for.** `mountSignIn`, `SignInAccess` and `looksLikeTemporaryPassword` in TypeScript and JavaScript, test doubles included, wherever an app builds its own `access` object for `mountSignIn`. An app that passes `import * as access` from `@cplieger/access` has the function already. `@cplieger/access` exports it from 1.0.0-dev.18 on. The gallery's access adapter, in gallery/wire/account.ts, has it already. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** An adapter typed as `SignInAccess` fails to compile with the property missing. One written in JavaScript, or cast past the type, still compiles. Over plain HTTP with `temporary_password_https_only`, its Sign in is held with `aria-disabled="true"` and the form sends nothing. Under it, "Needs HTTPS." gives the reason, and "Open {app} over HTTPS" links the app's HTTPS address when it has one. Every other sign-in draws as before.
- **Apps affected.** None known. No app mounts the sign-in screen yet, and the access module itself has the function.
- **Check.** Open the sign-in page over plain HTTP on an app that allows a password sign-in there and requires a second factor. Sign in is enabled with no "Needs HTTPS." under it, and pressing it with an admin's temporary password shows "This looks like a temporary password, which works only…" and sends nothing.
- **Page templates.** None changed.

## Moving from the earlier subpaths

`@cplieger/ui` is the cplieger design language and the components built on it. Its earlier releases also carried a general foundation for signals, DOM rendering, requests and actions, and a set of widgets built on that foundation. The foundation now lives in `@cplieger/reactive`, and each widget has a replacement here, often the browser's own element. This part is for code that imports one of them.

### The foundation

| Earlier import | Import from |
| --- | --- |
| `@cplieger/ui`, `@cplieger/ui/signal`, `@cplieger/ui/dom` | `@cplieger/reactive`, `@cplieger/reactive/signal`, `@cplieger/reactive/dom` |
| `@cplieger/ui/fetch` | `@cplieger/reactive/fetch` |
| `@cplieger/ui/actions`, `@cplieger/ui/actions/testing` | `@cplieger/reactive/actions`, `@cplieger/reactive/actions/testing` |
| `@cplieger/ui/css` | `@cplieger/ui/css/system`, which styles every component itself |

The components here need no foundation. Each takes an `AbortSignal` for its lifetime, so an app on `@cplieger/reactive` passes its owner's `signal`.

### The widgets

| Earlier subpath | Replacement |
| --- | --- |
| `dialog`, `modal`, `focus-trap` | A native `<dialog class="cp-dialog">` opened with `commandfor` or `showModal()`. The modal dialog moves focus in, makes the page inert and returns focus. [dialog](overlays/dialog.md) adds a press outside, the keep-typed shake and the exit animation where an engine lacks them, and the stylesheet stops the page scrolling. |
| `ask` | [ask](overlays/ask.md), with the same `ask(message, options)` call over a `.cp-dialog`. `variant: "destructive"` is `tone: "danger"`, which also puts focus on declining. |
| `popover`, `popup` | A native `popover` opened by `popovertarget`, placed by CSS anchor positioning in `.cp-popover`, which closes on Escape and on a press outside by itself. [anchor](overlays/anchor.md) names each opener and panel pair and opens a panel at a point. A menu is [menu](overlays/menu.md). |
| `tooltip` | [tooltip](overlays/tooltip.md): `data-cp-tip` on the control and `installTooltips()` once. |
| `toast` | [toast](feedback/toast.md): `toast({ kind, title, body, actions })`, returning `{ dismiss, update }`. |
| `announce` | [announce](feedback/announce.md): `installAnnouncer()` once, then `announce(message, politeness)`, which reaches any open modal dialog. |
| `disclosure` | A native `<details>`, with a shared `name` for one at a time, and [disclosure](navigation/disclosure.md) for the height glide in every engine. |
| `roving-focus` | [roving-focus](core/roving-focus.md): `enhanceRovingFocus(group, options)`. |
| `connection-test` | [connection-test](forms/connection-test.md): `enhanceConnectionTest(button, status, options)`. |
| `stepper` | `.cp-steps`, an `<ol>` of steps with `data-state` and `aria-current="step"`, styled by the stylesheet with no script. `@cplieger/ui/stepper` is now [stepper](forms/stepper.md), a number between a minus and a plus, with no `createStepper`. |
| `transition` | CSS transitions and `@starting-style`, which every component here uses. |
| `theme`, `skeleton`, `view-transition` | The same modules: [theme](core/theme.md), [skeleton](feedback/skeleton.md) and [view-transition](core/view-transition.md). |

Each replacement is a function you call with an element, or one install at startup, and none of them does anything as it loads.
