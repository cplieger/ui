# Upgrading

The first part lists the changes an app makes when it moves to a newer dev tag, one section per change, newest first. The release note of the dev tag that shipped each change links its section. An app moving its pin reads every section linked from the release notes after its pin, and runs each row's check.

Each change gives its old and new spelling, why it changed, and what to search for and where. It then says what code left alone does, the apps it affects, one check to see on screen and the page templates it changed. The last part, Moving from the earlier subpaths, maps each subpath earlier releases carried to its replacement.

## A question answers only through its answer button

### `ask()` stays open for a cancelled or buttonless submission

- **Before and now.** `ask()` closed its question as answered on any submission of its form. It now answers only when the submission comes from its enabled answer button, no earlier `submit` listener called `preventDefault()`, and, with `choices`, at least one group is chosen. Any other submission leaves the question open.
- **Why.** A capture listener that cancelled a destructive confirmation, or a host's `form.requestSubmit()` with no group chosen, still answered yes.
- **Search for.** `requestSubmit` and `submit()` in TypeScript and JavaScript, end-to-end tests included, where code answers an `ask()` question by submitting its form. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** Code that answers a question with `form.requestSubmit()` and no submitter leaves it open, and its promise unsettled. Press the answer button instead, or call `form.requestSubmit(button)` with it.
- **Apps affected.** None known. No app's source submits an `ask()` form.
- **Check.** On the gallery's Overlays page, ask a danger question, add a capture `submit` listener on the document that calls `preventDefault()`, and press the answer. The question stays open.
- **Page templates.** None changed.

## A dialog form closes as the browser does

### `installDialogs()` no longer closes a `<form method="dialog">` itself

- **Before and now.** In Firefox and Safari, `installDialogs()` took over each submission of a `<form method="dialog">` in a `.cp-dialog` and closed the dialog through `closeDialog()`, with its exit animation. It now leaves the submission to the browser, which closes the dialog at once there, as Chromium's CSS exit still animates it. Escape and a `command="close"` button keep the exit everywhere, and so does `ask()`.
- **Why.** The take-over could close a dialog that a later `submit` listener had cancelled, sent no form whose submit button set `formmethod`, and lost the `value` of an `<input type="submit">`.
- **Search for.** `method="dialog"` in HTML and Go templates (`*.html`, `*.gohtml`, `*.tmpl`, `*.go`), and `method = "dialog"` in TypeScript and JavaScript, wherever the form sits in a `.cp-dialog` and the app wants the exit in Firefox and Safari. No CSS or `querySelector` string changes.
- **Left alone.** Such a form still closes its dialog with the submitter's value, at once in Firefox and Safari, with no exit. To keep the exit, its `submit` listener calls `preventDefault()` and then `closeDialog(dialog, value)`.
- **Apps affected.** None known. No app's dev branch installs the dialog fill-ins yet.
- **Check.** In Firefox, open the gallery's Overlays page, open a dialog whose footer button submits its form, and press it. The dialog closes at once, and a `submit` listener that calls `preventDefault()` keeps it open.
- **Page templates.** None changed.

## A username with a character that cannot be used says so

### The username's `disallowed_character` words

- **Before and now.** `auth_username_invalid.disallowed_character` said "Usernames have no spaces." It now says "This username contains a character that cannot be used."
- **Why.** Access refuses a username with `disallowed_character` for any character its username rules exclude, a zero-width joiner among them, so a username with no spaces got a correction that did not apply.
- **Search for.** `Usernames have no spaces` and `auth_username_invalid.disallowed_character` in TypeScript and JavaScript tests, end-to-end tests and an app's own `AccountWords`. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An app test that expects "Usernames have no spaces." on the sign-in, setup, invite or new-account username fails. An app that overrides the word keeps its own text.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** On the sign-in page, sign in as a username the server refuses with `disallowed_character`, such as one with a space. The username field says "This username contains a character that cannot be used."
- **Page templates.** None changed.

## A secret shows when its time does not read

### Three words for a secret with no time

- **Before and now.** `users.temporaryGive(name, until)`, `users.temporaryDormant(name, provider, origin, until)` and `users.inviteLine(until)` still take `until: string`. `defaultAccountWords` has three new words for an answer whose time does not read: `users.temporaryGiveUntimed(name)`, `users.temporaryDormantUntimed(name, provider, origin)` and `users.inviteLineUntimed`, which say "It works once." with no time.
- **Why.** When a temporary password, an invite link or a rotated key's answer carries a time that is no RFC 3339 date-time, the write has already issued the secret. The screen now shows the secret once and leaves the time out, where it used to throw and lose it. The dated words keep their string, so an override that formats `until` still works.
- **Search for.** `AccountWords` in TypeScript, where an app keeps a complete translation, which adds the three new words. Search for `users.temporaryGive`, `users.temporaryDormant` and `users.inviteLine` in TypeScript and JavaScript, where an app overrides them, to translate the matching new word too. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A complete `AccountWords` without the three words fails to compile. An app that overrides a dated word and not its new word shows the English default when the time does not read. Every answer with a readable time words as before.
- **Apps affected.** None known. No app mounts the account screens yet, and `@cplieger/access` checks each time before it answers.
- **Check.** On Users, choose Issue a temporary password… on a row and press Issue. The dialog shows the password and "It works once, until" a time.
- **Page templates.** None changed.

## Step-up's fresh sign-in checks for a temporary password

### `looksLikeTemporaryPassword` is required on `StepUpAccess`

- **Before and now.** `StepUpAccess` had `withStepUp` and `passkeySupport`. It now also has `looksLikeTemporaryPassword(value): boolean`, required, and so do `SecurityAccess`, which extends it, and the `access` of `mountUsers` and `mountAccessSettings`. `defaultAccountWords` has the new word `stepUp.signInPage`.
- **Why.** Over a plain session `stepUp` signs in again with a password. When `state` answers `temporary_password_https_only`, it now checks the password before sending it, so an admin's temporary password never crosses in clear, as on the sign-in screen.
- **Search for.** `stepUp`, `mountSecurity`, `mountUsers`, `mountAccessSettings`, `StepUpAccess` and `SecurityAccess` in TypeScript and JavaScript, test doubles included, wherever an app builds its own `access` object for them. An app that passes `import * as access` from `@cplieger/access` has the function already. Search for `AccountWords` where an app keeps a complete translation, which adds `stepUp.signInPage`. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An adapter typed as `StepUpAccess` or `SecurityAccess` fails to compile with the property missing, and so does a complete `AccountWords` without `stepUp.signInPage`. An adapter written in JavaScript, or cast past the type, still compiles. When a plain session needs a fresh sign-in and `state` answers `temporary_password_https_only`, its `stepUp` opens no sign-in form and answers `"failed"` with "Sign out, then sign in again on the sign-in page to do this." A `stepUp` call with no `state`, a `null` one or one without `secure`, `password_login` and `https_required`, answers the same way there, whatever the access module holds, and so does one whose host mounts no `password` part or whose `state` turns password sign-in off. A plain session whose `state` lists `password` in `https_required`, or turns password sign-in off with `temporary_password_https_only`, opens no sign-in form and answers `"failed"` with "Confirming it is you needs HTTPS. Open the app over HTTPS to do this." Where `state` lists `password` in `https_required` on a plain request, or lacks those fields, the step-up dialog offers no password either, and an access module that asks for one anyway gets no `stepUpPassword` call: `stepUp` answers `"failed"` with the same HTTPS words. Every other step-up runs as before.
- **Apps affected.** None known. No app mounts the account screens yet, and the access module itself has the function.
- **Check.** Over plain HTTP on an app with temporary passwords, sign in, wait until a write asks for a recent sign-in, and run one. "Sign in again to continue" opens. Typing an admin's temporary password and pressing Sign in shows "This looks like a temporary password, which works only…" and sends nothing.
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

- **Before and now.** `mountSignIn`, `mountInvite`, `mountSecurity`, `mountUsers` and `mountAccessSettings` took `provider`, the single sign-on provider's name, and `StateResponse` had `oidc: boolean`. The option is gone, and `StateResponse` has `oidc_provider?: string` in place of `oidc`. Each of these screens names the provider from `state().oidc_provider`, and says "single sign-on" when it is absent. On the sign-in and invite screens the provider's button shows when `oidc_provider` is present and `https_required` does not list `oidc`. `stepUp` and `mountSecurityLog` lose `provider` too. They read no `state()` themselves, so they take `state`, the app's `state()` answer, and name the provider from its `oidc_provider`. For its single sign-on button, `stepUp` takes only the provider's name from `state`: it offers single sign-on when `me()` answers `methods.oidc_linked` and `oidc_available`. Its fresh sign-in over plain HTTP reads more of `state`: `secure`, `https_required`, `password_login` and `temporary_password_https_only` decide whether it may send a password, as "`looksLikeTemporaryPassword` is required on `StepUpAccess`" above says, so an app passes its whole `state()` answer. `https_origin` decides nothing there: when present, it only names the app's HTTPS address in the warning about a temporary password.
- **Why.** The server now names its provider in `state()`, on any transport, so a name passed beside it could disagree with the one the server uses.
- **Search for.** `provider:` in the options of those seven calls, and `oidc:` in a `state()` answer an app or its test double builds, in TypeScript, JavaScript, tests and gallery examples. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An options object literal with `provider` fails to compile, and so does a typed `state()` answer with `oidc`. In JavaScript, the screen ignores `provider` and names the server's provider, and `stepUp` or `mountSecurityLog` with no `state` says "single sign-on". A test double that answers `oidc: true` and no `oidc_provider` gets no single sign-on button on the sign-in and invite screens, and "single sign-on" in every sentence that names the provider.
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
- **Left alone.** A test double whose begin answers `{ ceremony }` alone, or a `public_key` holding `{ publicKey }`, fails to compile where it is typed as the access client. In JavaScript, the ceremony it starts fails before the browser's prompt. Adding a passkey on Account and security shows "The passkey request did not finish. Try again, or sign in another way." A passkey sign-in shows "The server could not do this. Try again in a moment."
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
