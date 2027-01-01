# account

`@cplieger/ui/account`

The account screens of an app built on [`@cplieger/access`](https://github.com/cplieger/access): sign-in, first setup, invites, registration, step-up, Account and security, the security log, the users list and the access settings, each with the states and words the [screens guide](../guide/screens.md) describes. A screen fills an element the app gives it, using DOM calls and `textContent` only, so a strict content policy accepts its markup. It is drawn by the classes in `css/system.css`, its glyphs from the [icon list](../foundations/icons.md#with-no-script).

The subpath runs on three packages, all optional peers of ui, so install them beside ui: `@cplieger/access` at 1.0.0-dev.107 or later, `@cplieger/httpwire` at 1.0.0-dev.112 or later for its `parseInstant`, and `@cplieger/reactive` at 3.0.0-dev.21 or later for the button cycle.

```ts
import { createAuthClient } from "@cplieger/access";
import { defineAction } from "@cplieger/reactive/actions";
import { createFetch } from "@cplieger/reactive/fetch";
import { accountRunner, mountSignIn, trustedDevice } from "@cplieger/ui/account";

const trusted = trustedDevice();
const client = createAuthClient({
  fetch: createFetch({ redirect: "error" }),
  prefix: "/api/auth",
  oidcPrefix: "/api/auth/oidc",
  trustedDevice: trusted.is,
});

mountSignIn(document.getElementById("sign-in-panel"), {
  client,
  trusted,
  app: "Release tracker",
  run: accountRunner(defineAction),
  recoveryHint: "Forgot your password? On the server, release-tracker admin reset-password sets a new one.",
  signal: page.signal,
});
```

The screens call `@cplieger/access`'s own functions on the client the app passes, and every answer has that package's types, such as `StateResponse` and `UserView`. The server decides what a screen offers: `state()` names the ways to sign in, `me()` a person's methods and the ways in its `step_up`, and `rights()` what people and keys may do in the app.

## Screens

| Function | Fills | Returns |
| --- | --- | --- |
| `mountSignIn(panel, options)` | the gate page's `.cp-panel`: the sign-in form and its methods, the second step, linking a single sign-on identity | nothing |
| `mountSetup(region, options)` | the first account's setup, with the setup token, then the passkey offer | nothing |
| `mountInvite(panel, options)` | accepting an invite, by password or single sign-on | nothing |
| `mountRegister(panel, options)` | a person creating their own account, by password or passkey, while `state()` reads a registration mode other than `"off"` | nothing |
| `mountSecurity(region, options)` | Account and security: who is signed in, the profile, the sign-in methods, the sessions, the API keys for a person who may make them or has some, and the security log for one who may manage people | `{ refresh(), refreshLog() }` |
| `mountSecurityLog(region, options)` | the security log on its own, such as an admin's log page | `{ refresh(), show(search) }` |
| `mountUsers(region, options)` | the admin's users, waiting invites and every API key | `{ refresh(), show(search) }` |
| `mountAccessSettings(region, options)` | the single sign-on mode, checked by whoever may manage people, set by an owner | `{ refresh() }` |
| `stepUp(action, options)` | runs `action`, asking "Confirm it is you" when the server wants a recent sign-in, then runs it once more. `action` gets a signal that aborts at the host's `signal` or the dialog's close event, and work a runner holds past that abort is the host's. An ok answer `action` returns after a dialog close still comes back as `done`, so a new secret still shows | `{ kind: "done", result }`, `"cancelled"`, `"redirecting"` or `"failed"` with its `words` |
| `sendConfirmed(send, options)` | the `send` of a ready page, such as [backups](backups.md): it asks as `stepUp` does and takes the same options. When the person cancels, the page gets the server's refusal | a `send` |

A gate screen fills the panel of the [gate page](../guide/screens.md#the-gate-page), and the line under the panel is the app's own markup. When the browser's Back button brings a gate page back from the back/forward cache, its screen begins anew: it reads the state again, draws an empty form and says no arrival twice. The token of an invite or setup link stays in the page's memory for that, never in the address. The app's own script does not run again then. Each screen installs the dialogs, the announcer and the tooltips it uses.

## Options every screen takes

- `client`, as above, and `app`, the app's name, for words such as "Set up Release tracker" and "Open Release tracker over HTTPS".
- No provider option: every sentence that names the single sign-on provider, such as "Continue with Authelia", reads its name from `state().oidc_provider`, and says "single sign-on" when the answer has none. On the sign-in and invite screens the provider's button shows when `oidc_provider` is present. `stepUp` and `mountSecurityLog` read no `state()` themselves, so they take `state`, the app's `state()` answer, and name the provider from it. `stepUp` offers the ways `me()` lists in `methods.step_up`, whatever `state` holds. The screens that open them pass their own.
- `words`, any of the screen's words, the words for each answer's code and reason included (below).
- `run`, the runner each write goes through, as [What the screens trust](#what-the-screens-trust) describes. Default: the call runs as it is.
- `parts`, the route groups the app mounts. Default: every part. A part left out is absent from every screen, never a disabled control: `"password"`, `"passkeys"`, `"single-sign-on"`, `"pending-link"`, `"second-factor"`, `"temporary-password"`, `"profile"`, `"sessions"`, `"session-rename"`, `"browsers"`, `"activity"`, `"keys"`, `"key-rotate"`, `"key-rights"`, `"key-pause"`, `"security-log"`, `"invites"`, `"admin-keys"` and `"admin-temporary-password"`. A pending sign-in step offers only the methods of mounted parts (`"password"` and `"passkeys"` for a `set_credential` step, `"second-factor"` for an authenticator app or recovery code), and setup draws its form only with `"password"`, and the passkey offer after it only with `"passkeys"`. Setup without `"password"` says "This page cannot create the first account. Ask the app's admin." The answers of `state()` and `me()` turn a mounted part off at run time. A page that [cannot run a passkey](../guide/screens.md#a-page-that-cannot-run-a-passkey) offers none, whatever the parts and answers allow.
- `signal`, which ends the screen: its listeners, timers and requests.
- `navigate`, which opens an address. Default `location.assign`.
- Account and security and Users hold the action a single sign-on step-up interrupts in `@cplieger/access`'s `continuation`, and on the return say "Identity confirmed." with a "Continue: {action}" button that reopens its question or form, empty. `stepUp` takes `redirect`, a canonical path on this origin of at most 480 bytes, with no query, fragment, control byte, encoded separator or dot segment (default: this page's path), and `resume`, a JSON value it holds the same way for the host to read with `continuation.take(location.search)`.
- `search`, the query the screen reads. Default `location.search`.
- On the screens a single sign-on step-up returns to (Account and security, Users and Access settings), a step-up that failed at the provider comes back with `auth_error`, which the screen words and removes from the address.
- On the signed-in screens, `onSignedOut({ reason })`, which runs when the session is gone (`"session-ended"`), when it ended because its cookie came from two places (`"old-cookie"`), or when the person signed this device out (`"signed-out"`). Default: navigate to `signInPath`, "/sign-in" by default, with `arrived` saying why, which the sign-in screen reads for its first notice.

## A trusted device

`trustedDevice()` holds the box "This is a trusted device". Its `is` goes to `createAuthClient` as `trustedDevice`, so the client asks it before each call that signs somebody in or goes to the provider. The object itself goes to `mountSignIn`, `mountSetup`, `mountInvite` and `mountRegister` as `trusted`, and each draws the box once, below its fields and above its buttons, for every way in it offers. A screen that gets no `trusted` draws no box. The box starts off each time a screen is mounted, and stays as the person set it through a refused password and every further step. When a sign-in at the provider comes back without having worked, the box is as the person left it.

Under the box stand the two times a sign-in lasts after its last use: "You stay signed in for 7 days after your last use. Without it: 30 minutes, and it ends when the browser closes." These are `@cplieger/access`'s defaults. An app that sets others passes them in seconds, as in `trustedDevice({ trusted: 14 * 86_400, other: 3_600 })`, with the values its server uses. The box names each time exactly, in the largest unit that fits, such as "90 seconds".

On the screen that links a provider's identity, the box stands with the sign-in to an existing account. The other ways there keep what the person chose before they went to the provider.

## The app's own place

Each option below fits a screen into an app that already has its own layout and words:

- `mountSetup(region, { heading: false })` puts setup inside a step of the app's own setup, under the step's `<h1>`. `offerPasskey` returns whether to offer a passkey after a password setup, such as when the passkey's relying party matches this page.
- `recoveryHint` is the sign-in panel's last line, a string or a node, or `false` to leave it out.
- `words` takes a sentence for any code or reason.
- `mountSecurity(region, { level: 3 })` heads each section with an `<h3>`, under an `<h2>` of the app's own on its `/account` page. Account and security is a person's own, so it stays on `/account` and never goes in Settings, as [App conventions](../app-conventions.md#settings-categories) says.
- What a person, an invite or a key may do comes from the server. The forms draw one checkbox for each of `rights()`, with its label, its sentence and, where the app marks it, "Whoever has this can in effect do everything this app can." At least one must be checked. A person gives only what they have themselves, and only an owner gives or takes `users`: every other box is disabled and says why. A new API key starts with `view` checked, where the app has it and the person too. "All of these", above two or more boxes that can be changed, checks them all. An app that lists none gets no boxes.
- `keyNote(made, key)` returns the app's line under a key's new secret, with `made` `"create"` or `"rotate"`: a string as a muted line, a node as it is, or `undefined` for none. A `keyNote` that throws leaves the line out and the secret still shows. Use it to say where the secret goes. `keysCreatedElsewhere: { words, href }` puts the app's line and link in place of "Create API key…", for a person who may not make keys here.
- `refresh()` on Account and security reads the account, its sessions, its keys and the log again and redraws them. The display name's field takes the stored name, unless it holds an edit, which stays and keeps the stored name as its default. A read that answers while a save runs waits for the save, and a save that succeeds reads again, so an older read never draws over the saved name.
- `refreshLog()` on Account and security, and `refresh()` on the security log, read the page shown again from the same bound, so the app refreshes it when it likes. When the page shown is the log's newest end, they say how many entries were written since it was read. On any other page they say nothing, since the size limit's pruning shifts older entries in. A call made while the log is reading waits for that read and then reads once, however many calls came meanwhile.
- `mountSecurity(…).open("password")` and `open("passkeys")` put the focus on the button that changes the password or adds a passkey, for `/account/password`, `/account/passkeys` and `/account/passkeys/new`, where a password manager sends a person.
- When reads overlap, each screen draws only the answer of the one it started last. A failed read leaves what is drawn under its notice and never lets an older answer draw, and the next read that succeeds takes the notice away. A write whose answer got lost, or came from a server in front of the app, may have been done all the same, so its section is read again under the notice. An answer of `auth_right_required` says the person's permission was taken away meanwhile: what needed it leaves the page at once, its controls included, and the notice stays to say why. A key the server made is then in the list, where the person can revoke it. Until a read succeeds, rotating the same key again warns that the secret from the last rotation stops working at once. A redraw puts focus back on the control that had it, a table's scrolling panel at the same scroll, or on the section's heading when that control is gone. Focus outside the screen stays where it is. A screen that draws from more than one read, such as the sign-in methods from `me()` and `passkeys()`, or Users from `state()`, `me()`, the people and the invites, draws only when every one of them succeeded. Account and security's first read is the one exception: when `passkeys()` is refused, it draws the sign-in methods from `me()` with no passkeys listed, under the refusal's notice and its Retry. A sign-in, setup or invite step that sends the person back to the form (a timed-out sign-in, an account waiting for approval, Start again) leaves nothing of the step behind when the read of the form is refused: the notice says why the step ended, then the refusal, and its Retry draws the form with the first sentence. Sending the person back ends the step: an answer the step was still waiting for (a code, a passkey, the authenticator key) draws nothing over the form when it arrives. A recovery code it carries still shows in its dialog, since that answer is its one showing, and a sign-in it completed is still taken, so the app's sign-in finish runs, since the server already made the session (and, for setup and an invite, spent the token or the invite). The same holds on the sign-in form: a passkey picked from the username's autofill that signs in after the password was sent still signs the person in, once. Once one way has signed the person in, the screen hands on once: no form on it sends again, no read runs, a rate limit's wait ends without saying it is over, and an answer still out (the password's next step, a passkey's miss, a code, the passkey offer after setup, the provider's address, a new account for the identity) draws nothing. That holds from the answer itself, while the browser is still keeping the password. While a name is open in Rename…, a read leaves its table as it is and the table is read again when the field closes, so the typed name and focus stay. Rename… on a name already open goes back to its field. A refused rename keeps its field open, and its Retry sends the typed name again. On a signed-in screen, `accounts_unavailable` reads "The app cannot do this right now. Try again in a few seconds." On every screen, a body access could not read, `bad_body`, reads "The app could not read what was sent. Check for unusual characters, then try again.", on the field that sent it where the screen marks one, such as a new password after a temporary one, else in a notice. A field holding a lone surrogate, such as one pasted from a broken source, is sent as it is and draws this answer. A request access refused for carrying an API key beside the browser's sign-in, `auth_mixed_credentials`, reads "A script on this page sent an API key along with your sign-in, so the app refused it. Ask the app's admin." in a notice, never on a field.
- Every instant a screen compares or shows, such as a key's expiry or a log entry's time, is read as an RFC 3339 date-time by `@cplieger/httpwire`'s `parseInstant`, nine fraction digits included, never through `Date.parse`. A `<time>`'s `datetime` is the instant in UTC with at most three fraction digits, as HTML requires. When the UTC year falls outside 1 to 9999, it keeps the wire's own offset if that spells year 1 or later, else it takes the smallest offset that reaches year 1, so `0000-12-31T23:30:00Z` is `0001-01-01T00:00:00.000+00:30`. An instant no offset up to 23:59 brings to year 1 shows as plain text.
- No account form submits itself: each one stops the browser's own submission for as long as it exists, so a form still shown after `signal` ends never sends its fields in the address. Each is a `method="dialog"` form, so a host calling its `submit()`, which skips the `submit` event, makes no native submission either. A request the host's own script sends from the form, such as a `formdata` listener posting its fields, is the host's and outside this promise. Firefox fires `formdata` for that call.
- `accountRunner(defineAction)` makes a runner from `@cplieger/reactive/actions`' `defineAction`: each write is an action under its name in `accountActions`, defined once with `sensitive: true` on first use, so the action log never holds a password, a code or a secret. Make one runner per page.
- The Help line under the sign-in panel is the app's own markup.

## What the screens trust

The screens trust the app that mounts them: its runner, its client and that client's answers, and its own scripts on the page. They hold four promises of their own:

- No credential leaves a page over plain HTTP. `@cplieger/access`'s client refuses each call there before it sends anything, `state()` included, and the screens draw that refusal, and the server's own `auth_https_required`, as "This app needs HTTPS."
- No credential call follows a redirect, when the app's fetch instance is made with `redirect: "error"` (`@cplieger/reactive` 2.5.0-dev.2 or later), as above: the screens reach access only through the client the app passes. A refused redirect reads "The app sent this request to another address, so it was not sent on. Ask the app's admin."
- No typed secret stays in the page. Every field for a password, a setup token or a one-time code is emptied once its screen or dialog is done, when either ends, and when the person leaves the page, for the provider too. What the browser saves of a password is taken before.
- A secret the server issued is never lost unseen. An ok answer of a write that issues one, such as a new or rotated key, an invite link or a recovery code, shows in its dialog, even when the dialog or screen that asked for it has closed.

Each flow, a dialog or form that starts a write, has one abort signal, aborted at the dialog's close event or at the screen's `signal`. A write whose signal aborted before the runner calls its work sends nothing. A runner runs the work it is handed or rejects it, and work it holds past that abort is the app's. `state()` answers the access server's state, and the screens draw from that answer as it is. `stepUp` hands `withStepUp` an object of the calls it makes, each on the app's client: `me`, `stepUpPassword`, `stepUpCode`, `stepUpPasskeyBegin`, `stepUpPasskeyFinish` and `oidcStartStepUp`.

## Sign-in

Besides the options above, `mountSignIn` takes `username` to fill in, `next` (default: the `next` query value, and either is taken only when it is a path on this origin, else "/"), `arrived`, `heading: false`, `state` when the app already read it, `place`, the name of the page where a person links single sign-on (default "Security"), `linkReturn`, the page that mounts Account and security, where linking a pending identity comes back (a path as `mountSecurity`'s `redirect` takes it, else a `RangeError` at mount, and without it a sign-in there links nothing, so the screen says to sign in and then link the identity in `place`), `registerPath`, the registration screen's path, which the screen links as "Create an account" while `state()` reads `registration` `"open"` or `"approval"` (default "/register"), and `onSignedIn({ next, cloneWarning })` (default: navigate to `next`), which a sign-in that goes on to the provider to link an identity skips. `cloneWarning` is true when one of the person's passkeys may have been copied, for the page they land on to say so. A linking sign-in drops it, and the next sign-in says it again.

The screen reads `state()` and draws what it allows: the password form, a passkey as soon as somebody in the app has one (`passkey_login`), single sign-on in its mode, or, over plain HTTP, only "This app needs HTTPS." A return from single sign-on that no account uses shows "Link this identity" with the `pending-link` part. Under `sso: "only"`, with that part, "Recover with Authelia" under the recovery hint starts a recovery by single sign-on, whose return links the identity with the owner's temporary password. A password that needs a second step swaps the form for that step in the same panel. With the `temporary-password` part, "Use a temporary password" under the password field takes a temporary password from the app's owner.

An app wraps its pages in the server's `SecurePages`, so a browser that opens one over plain HTTP gets a page that says where to go, and none of these screens. In an app that does not, or at an `http://localhost` its server does not take as secure, each screen draws only "This app needs HTTPS.", with "Open Release tracker over HTTPS" when `state()` answered an `https_origin`. A call refused with `auth_https_required` ends the screen: its requests, the passkey autofill, its dialogs and its listeners stop, and only that refusal is drawn, with no Retry. `stepUp` hands such a refusal of the action back as its `result`.

`mountSetup` asks for the setup token only when `state()` reads `setup_token_required`, which access answers for each visitor, or once a setup is refused for want of it. In that case the screen reads the state again and adds the field, with everything the person typed kept. A form whose token field was left empty reads the state first, and drops the field when access has stopped asking for the token. `token: { command, value }` words the field: `command` is the whole host command that prints the token, such as `docker exec <container> <app> admin setup-token`, and the field's help shows it after "Run this on the app's host to print it:", the same at every address. The field starts with `value`, else the link's `#token=`. `onDone` runs once the account exists (default: navigate to "/"), and `onSetupComplete` when setup was already done (default: the sign-in page with "Setup is already done. Sign in."). `mountInvite` takes `token` (default: the link's `#token=`), `rightsFromProvider` when the app takes what each person may do from the identity provider, and `onSignedIn`. `mountRegister` takes `signInPath`, the sign-in screen it links under every state (default "/sign-in"), `heading: false`, and `onSignedIn` (default: navigate to "/"). A page that has asked for the token before, such as [setup](setup.md) for a look at the backups, gives it as `token.known`: it goes along without a field, until the server refuses it.

## Account and security

`mountSecurity` also takes `rpId`, the app's passkey relying party ID (default: a passkey is usable here when this page's host is its `rp_id` or under it), `redirect`, where linking single sign-on and a single sign-on step-up come back (by default this page's path, and otherwise a canonical path on this origin of at most 480 bytes, with no query, fragment, control byte, encoded separator or dot segment, else a `RangeError` at mount), and `log: { kinds, everyone }`, which words the app's own log kinds and, with `everyone`, shows every entry in place of the viewer's own.

Every write runs through `stepUp`, so a refusal asking for a recent sign-in opens "Confirm it is you" with the action's own sentence, such as "Revoking an API key needs a recent sign-in.", and a write that needs none costs nothing. A new secret or recovery code shows once in a dialog, held with [secret](../forms/secret.md)'s `shownOnce`.

A display name, a key label, a session label or a passkey name is sent as typed: access maps it as an RFC 8266 nickname, and its refusal, such as one too long once mapped, shows on the field. The screen shows the name the server stored. A display name, a session label or a passkey name is cleared by saving it empty, and so is one the server maps to empty. A key label is required: an empty field is refused before sending. A passkey with no name reads "Unnamed passkey". A name the server refuses with `disallowed_character` says that some characters, such as emoji made of several symbols, cannot be used in a name.

Rotate… calls `client.rotateKey(id)`: the key keeps its id, label, permissions and expiry, and only its secret changes. Permissions… calls `client.setKeyRights(id, { rights })`, and Pause and Resume call `client.pauseKey(id)` and `client.resumeKey(id)`. Leave out the `"key-rights"` or `"key-pause"` part when your server skips those routes.

## Security log

`mountSecurityLog` takes `user`, to show only one account's entries with no account filter, `viewer`, the signed-in person's id so their entries read "You", `level`, `limit`, `kinds`, and `onQuery(params, replace)`. `limit` is the entries a page holds, 50 by default and at most 499, and a value that is not finite throws a `RangeError` at mount. Each read asks for one entry more to learn whether a next page exists. A page with a bound also asks beside it for one entry past its other side, since the log's size limit may have removed every older one and an address may name a bound past the newest. The view lives in the address: `order=oldest`, `kind`, `user`, `by_key` (what one API key did), and `before` or `after` a `seq` below 2^53 - 1 (a larger one reads as no bound). Newest first, a page at the log's newest end is the first page, and the address drops its bound. By default `onQuery` writes it with `history.pushState`, or `replaceState` for an address the screen corrects (one that named no page, or a newest-first page at the newest end), keeping every other parameter, and the screen follows `popstate`. An app that routes itself passes `onQuery` and calls `show(search)` when the address changes.

`kinds` maps a kind to its words, a string or a function of the entry, read before the library's own words for access's kinds.

## Users and access settings

`mountUsers` takes `level` (the invites and keys sections take the next), `redirect`, as `mountSecurity` reads it, `invitePath`, the app's invite page, which reads the link's `#token=` (default "/invite", and a path the `gate` of [`@cplieger/ui/link`](../content/link.md) refuses against this page, or one that leads off this page's origin, throws a `RangeError` at mount and before each invite is issued), `onQuery(params, replace)` for the key filter `?key=<id>`, which shows the people added through that API key, as the log does, and `breakGlass`, the owner IDs the app's `Service.BreakGlass` answered: each listed owner's row says it has no sign-in while the proxy is down, and a listed owner viewing the list reads how to get one. It draws nothing that needs a second person in an app with one account.

`mountAccessSettings` draws for a person who may manage people: the single sign-on mode, checked through `adminSSOReadiness` with no step-up. While `state()` names no provider, the screen also checks the current mode once it draws: when single sign-on is not set up, it says so under the mode from the start. Only an owner applies it, through `adminApplySSO` behind a recent sign-in. Anybody else sees the check with no Apply. "Authenticator app" and "Require a second factor" are the app's own settings, saved by its own form. Their words and the two refusals are in `defaultAccountWords`:

```html
<div class="cp-setting">
  <div>
    <label class="cp-label" for="totp">Authenticator app</label>
    <span class="cp-help">People can add an authenticator app for a code at sign-in. Turned off, each person's app is kept and works again once it is back on.</span>
  </div>
  <input class="cp-switch" id="totp" name="totp" type="checkbox" role="switch">
</div>
<div class="cp-setting">
  <div>
    <label class="cp-label" for="require-second-factor">Require a second factor</label>
    <span class="cp-help">Everyone who signs in with a password also needs an authenticator app or a passkey.</span>
    <span class="cp-help">Turning it on signs out at once everyone who signed in with a password alone, and may sign out people who came by single sign-on before an update. Turning it off again signs none of them back in. This app asks for no second factor at single sign-on: whether its provider does is set there.</span>
    <span class="cp-field-error" id="require-second-factor-error" hidden></span>
  </div>
  <input class="cp-switch" id="require-second-factor" name="require_second_factor" type="checkbox" role="switch">
</div>
```

The second line, `settings.requireSecondFactorEnds`, says what turning the rule on, and off again, does to the sessions already signed in. The app shows `settings.noWayToEnrol` on the field when its save would leave no second factor to set up, and `auth_second_factor_required.enable_without_second_factor` when the server refuses it because the owner holds none.

## Words

`defaultAccountWords` holds every word, and `wordsOf(overrides)` puts an app's on top. A word with a varying part is a function, such as `` "keys.rotateQuestion": (label) => `Rotate ${label}?` ``. The keys group by screen: `address.*` for the field that asks for a mail address, `trusted.*`, `signIn.*`, `pending.*`, `setup.*`, `invite.*`, `link.*`, `stepUp.*`, `proof.*`, `plain.*`, `security.*`, `profile.*`, `methods.*`, `password.*`, `passkey.*` for a passkey ceremony's outcome, `passkeys.*`, `totp.*`, `recoveryCode.*`, `oidc.*`, `sessions.*`, `keys.*`, `shown.*`, `log.*`, `users.*`, `rights.*` for what a person or a key may do, `invites.*` and `settings.*`, and `table.scroll` names a table wider than its panel, the region that scrolls it, which stays a region while it holds focus. An answer's words are under its code, such as `rate_limited`, or its code and reason, such as `auth_code_invalid.code_reused`. The `AccountWords` type lists every key.

## What each write is called

`accountActions` lists the names a runner sees, one per write: the sign-in steps (`auth.sign_in`, `auth.sign_in_passkey`, `auth.sign_in_oidc`, `auth.sign_in_code`, `auth.sign_in_recovery_code`, `auth.sign_in_second_passkey`, `auth.sign_in_set_password`, `auth.sign_in_set_passkey`, `auth.enrol_totp`, `auth.enrol_passkey`), setup and invites (`auth.setup`, `auth.invite_accept`, `auth.invite_accept_oidc`), registration (`auth.register`, `auth.register_passkey`), linking (`auth.pending_create`, `auth.pending_link`, `auth.pending_link_admin`, `auth.pending_confirm`, `auth.oidc_recover`, and linking to an existing account starts `auth.oidc_link`), step-up (`auth.step_up`, `auth.step_up_code`), Account and security (`auth.profile_save`, `auth.password_set`, `auth.password_remove`, `auth.passkey_add`, `auth.passkey_rename`, `auth.passkey_remove`, `auth.totp_set_up`, `auth.totp_remove`, `auth.recovery_code_replace`, `auth.oidc_link`, `auth.oidc_unlink`, `auth.session_rename`, `auth.session_revoke`, `auth.sessions_revoke_others`, `auth.api_key_create`, `auth.api_key_rename`, `auth.api_key_revoke`, `auth.api_key_rotate`), and the admin's (`auth.admin_user_create`, `auth.admin_user_update`, `auth.admin_user_delete`, `auth.admin_owner`, `auth.admin_unlink_oidc`, `auth.admin_invite`, `auth.admin_key_revoke`, `auth.admin_sso_apply`). A read is never an action.
