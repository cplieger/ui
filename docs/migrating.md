# Upgrading

The first part lists the changes an app makes when it moves to a newer dev tag, one section per change, newest first. The release note of the dev tag that shipped each change links its section. An app moving its pin reads every section linked from the release notes after its pin, and runs each row's check.

Each change gives its old and new spelling, why it changed, and what to search for and where. It then says what code left alone does, the apps it affects, one check to see on screen and the page templates it changed. The last part, Moving from the earlier subpaths, maps each subpath earlier releases carried to its replacement.

## The sign-in screen's temporary-password check

### `looksLikeTemporaryPassword` is required on the access module

- **Before and now.** `SignInAccess.looksLikeTemporaryPassword?(value)` was optional, and the sign-in screen skipped its check when the access module lacked it. It is now `looksLikeTemporaryPassword(value): boolean`, required.
- **Why.** Over plain HTTP, when `state()` answers `temporary_password_https_only`, the screen checks each password with it before sending, so an admin's temporary password never crosses in clear. An access module without it let that password be sent.
- **Search for.** `mountSignIn`, `SignInAccess` and `looksLikeTemporaryPassword` in TypeScript and JavaScript, test doubles included, wherever an app builds its own `access` object for `mountSignIn`. An app that passes `import * as access` from `@cplieger/access` has the function already. `@cplieger/access` exports it from 1.0.0-dev.18, the release this package pins. The gallery's access adapter, in gallery/wire/account.ts, has it already. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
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
