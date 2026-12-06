# Upgrading

The first part lists the changes an app makes when it moves to a newer dev tag, one section per change, newest first. The release note of the dev tag that shipped each change links its section. An app moving its pin reads every section linked from the release notes after its pin, and runs each row's check.

Each change gives its old and new spelling, why it changed, and what to search for and where. It then says what code left alone does, the apps it affects, one check to see on screen and the page templates it changed. The last part, Moving from the earlier subpaths, maps each subpath earlier releases carried to its replacement.

## removeAnchorName takes out only the names addAnchorName added

### `removeAnchorName` leaves an element's own names

- **Before and now.** `removeAnchorName(el, name)` took `name` out of the element's inline `anchor-name` whoever wrote it. Now it takes out only a name `addAnchorName` added to the element, or to the element a `cloneNode` copy was made from. A name the element declared itself stays.
- **Why.** A control that declared `--tip` itself lost it when a tooltip added and removed the same name, and an inline `inherit` turned into a list no engine accepts.
- **Search for.** `removeAnchorName(` called on an element your code never passed to `addAnchorName`, in TypeScript and JavaScript. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** Such a call now leaves the declaration as it is: write the declaration you want with `el.style.setProperty("anchor-name", …)` instead.
- **Apps affected.** Apps that call `removeAnchorName` themselves; none of the apps does today.
- **Check.** Give a button `style="anchor-name: --tip"`, rest the mouse on it until its tip shows, then move away: the button's `anchor-name` is still `--tip`.
- **Page templates.** None changed.

## The stylesheet sizes controls from the primary pointer, with no script

### `@cplieger/ui/pointer` and `@cplieger/ui/pointer/follow` are gone

- **Before and now.** `applyPointerTier` in the pre-paint script and `installPointerTier` at startup wrote `data-pointer="fine"` or `"coarse"` on `<html>`, and the stylesheet sized controls from that attribute. Now the stylesheet reads the `(pointer: coarse)` media query, which the browser keeps up to date, and the two subpaths, the two functions, their option types and the `data-pointer` attribute are gone.
- **Why.** The browser already reports the primary pointer and updates the query when it changes, so the two scripts, their storage key and their listeners only repeated it.
- **Search for.** `@cplieger/ui/pointer`, `applyPointerTier`, `installPointerTier`, `PointerTierOptions` and `PointerTierFollowOptions` in TypeScript and JavaScript; `data-pointer` and `dataset.pointer` in TypeScript, JavaScript, CSS and tests; and `@cplieger/ui/pointer` in a bundler's allow list for the pre-paint script. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** An import of either subpath fails to resolve: delete the import and the call. A `data-pointer` an app still writes changes nothing, and app CSS keyed on it no longer matches: key it on `@media (pointer: coarse)` instead. A test that set `data-pointer` to measure the coarse sizes runs in a browser context with a touchscreen (Playwright's `hasTouch`) instead.
- **Apps affected.** Every app whose pre-paint script calls `applyPointerTier` or whose startup calls `installPointerTier`.
- **Check.** On a phone, open any screen: buttons and rows are 44px tall. On a desktop with a mouse, the same screen shows 32px buttons.
- **Page templates.** None changed.

## A tip toggles at the browser's click for a tap

### `installTooltips` toggles a tip at a tap's `click`

- **Before and now.** A finger's or a pen's tap on a `data-cp-tip-toggle` element or an `aria-disabled="true"` control toggled its tip as the finger lifted within 15px of where it pressed. Now it toggles at the `click` the browser makes for that press, on the toggle the press began on.
- **Why.** The hand-made lift took presses the browser does not count as a tap: a lift over the next control, a long press that opened a menu, a pen's barrel button, a press joined by a pen, and one during which Escape or the Tab key moved on.
- **Search for.** Tests that dispatch a touch or pen `pointerdown` and `pointerup` and expect a tip to show, in TypeScript and JavaScript. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** A dispatched `pointerup` with no browser `click` now toggles nothing: drive the test with a real touchscreen tap (Playwright's `page.touchscreen.tap` in a context with `hasTouch`).
- **Apps affected.** Every app that calls `installTooltips` and tests a tap.
- **Check.** On a phone, tap an info glyph: its tip shows; tap it again: the tip hides. Press and hold it until the menu opens, then lift: no tip shows.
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
