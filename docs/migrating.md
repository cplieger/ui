# Upgrading

The first part lists the changes an app makes when it moves to a newer dev tag, one section per change, newest first. The release note of the dev tag that shipped each change links its section. An app moving its pin reads every section linked from the release notes after its pin, and runs each row's check. To see the steps between two pins, run `git diff <old tag>..<new tag> -- docs/migrating.md` in a clone of `cplieger/ui`, and do them oldest first.

Each change gives its old and new spelling, why it changed, and what to search for and where. It then says what code left alone does, the apps it affects, one check to see on screen and the page templates it changed. The last part, Moving from the earlier subpaths, maps each subpath earlier releases carried to its replacement.

## The new look: colours, type, corners and times

- **Before and now.** The values of the whole language changed, and no class, part or option did. The greys are warm in place of cool, and the page is a little darker, so a list stands out from it in white. The menu is a quiet grey, and the brand's colour is in the mark alone. Text is Hanken Grotesk in four sizes: 13, 14, 17 and 24px. Corners are 9, 14 and 12px in place of 4, 6 and 8. An accent can be as strong as the screen can show, and the ground under words in it has one depth in both themes, with white words.
- **Why.** The pieces were made one by one and looked puzzled together. The new values were drawn for whole pages first.
- **Search for and write instead.**
  - `--cp-ease-move`: write `--cp-ease-out`. `--cp-text-2xl` and `--cp-text-3xl`: write `--cp-text-xl`. The three are gone, as are `--cp-shell-dark-l`, `--cp-shell-dark-k`, `--cp-shell-ink-l` and `--cp-shell-ink-k`.
  - `--cp-accent` where you set it, on `:root` or on a part of a page: set `--cp-accent-fill` too. It is the ground of the main button, a tick and a count.
  - `--cp-neutral-h` and `--cp-neutral-c`: take your own out, unless the app needs a grey of its own.
  - `--cp-accent-h` without `--cp-accent-c`: set the chroma too. The default rose from 0.13 to 0.17, which is too strong for a hue from 55 to 125 or from 150 to 245. The [table](design-colour.md#contrast) has what each hue can take, and `system:sync` refuses more.
  - `--cp-shell-bg` and `--cp-shell-ink`, where the app keeps a menu in a colour of its own: set `--cp-shell-current` and `--cp-shell-hover` with them. They no longer follow.
  - A logo or words that you drew in white for the old menu: they would not show on the grey one. A logo in `currentcolor` takes the brand's colour.
  - A ground of your own for a part of the page: set `--cp-surface` beside `background`, and a panel in it has one line in place of the white ground. Where you set `--cp-surface-page`, set `--cp-surface-raised` too, or your panels are in ui's grey. Where you took the ground from a panel, a table or a figure on the page, give it a line, for it has none now.
  - `--cp-fill`, `--cp-fill-hover` and `--cp-line` used as a cover, such as under a head that stays while rows pass below it: write a surface. They let through what lies beneath.
  - `getComputedStyle(element).font` in a script: it is empty now, since every figure has the same width. Put it together from `fontWeight`, `fontSize` and `fontFamily`.
  - The font's files by name, `atkinson-hyperlegible-next`: they begin with `hanken-grotesk`.
- **Left alone.** A name that is gone takes its whole declaration with it: a transition or an animation with `--cp-ease-move` does not run, and text with `--cp-text-2xl` has the size around it.
- **Apps affected.** Every app.
- **Check.** Run your `system:sync` once more, for the browser's bar follows the menu now. Then look at each page in light and dark.

## A new password leaves API keys and invitations alone

- **Before and now.** "Change password…", "Set a password…" and "Temporary password…" had a box that ended the person's API keys and open invitations too, ticked at first. The box is gone, and they stay.
- **Why.** Changing a password takes a minute. A new API key means going through every script and app that has it. Whoever wants to end one does it in the list of API keys. Somebody who changes a password because another person knew it looks through the API keys and the open invitations too, since those made with the old password go on working. An admin ends those of somebody else under "Every API key", and their open invitations in the list of invitations.
- **Search for.** In your own words: `password.endToo`, `password.endWhy`, `password.opening` and `users.temporaryKeys`. Browser tests of yours that look for the box.
- **Write instead.** Nothing. This version works with every `@cplieger/access` from 1.0.0-dev.107 on. It tells the server to keep the keys, which the server would end otherwise.
- **Left alone.** TypeScript names a word that is gone.
- **Apps affected.** Every app that mounts "Account and security" or the users list.
- **Check.** Make an API key, change your password, and look at the list of API keys: it is still there.
- **Page templates.** None.

## The test helpers for a page in several tabs are gone

- **Before and now.** `@cplieger/ui/testing` had `openTabs`, `settle`, `heldRead`, `missFrame`, `expectRowsEqualFreshRead` and `recordFeed`. Now it has the checks of the design language alone.
- **Why.** They were made for the feed of `@cplieger/sse/feed`, which is gone. `@cplieger/httpwire/lists` took its place and tests its shared worker itself.
- **Search for.** The six names, and every import from `@cplieger/ui/testing` in tests and their helpers. The types of the six are gone too, such as `Tab`, `OpenTabs` and `FeedFrame`.
- **Write instead.** Nothing.
- **Left alone.** TypeScript names the missing export.
- **Apps affected.** None that we know.
- **Check.** None.
- **Page templates.** None.

## An address that is not for the web makes no link

- **Before and now.** `outcome`, `ask`, `thread`, the header status, `list`, `parts` and every `{ text, href }` wrote an address into a link as it came. Now they ask [`gate`](content/link.md) first. What it refuses is no link: the words stand there alone, and in the header status what is only a link is left out.
- **Why.** An address from another server can hold code, such as `javascript:`, and each app had to think of the check.
- **Search for.** In what you give these parts: an `href`, and what `go` of a list answers. In your own code: a `gate` in front of them.
- **Write instead.** An address on your own pages starts at the root, such as `/settings`, or is a query or a fragment. One with a `.` or `..` segment, such as `../settings`, is refused, as is any address with a backslash or with a user name before the host. A `gate` of your own in front of them can go.
- **Left alone.** It works, but for the addresses just named.
- **Apps affected.** None that we know.
- **Check.** Press a link in a list of yours. It leads where it did.

## A new API key can view at first, and one press gives it everything

- **Before and now.** In "Create an API key" nothing was ticked. Now the permission `view` is ticked when the app names it and the person has it. "All of these" above the permissions ticks every box that can be changed, also in "Permissions…" of a key. It shows when there are at least two. A key can end in 1 or 7 days too.
- **Why.** Most keys only read. A key that sets up the whole app took one press for each permission.
- **Search for.** Browser tests of your own that tick "View" in this form, or that take its first checkbox, which is now "All of these". In your own words: `keys.days`.
- **Write instead.** Leave the press on "View" out, since it now takes the tick away. Find a permission by its label. `keys.days` is called with 1 too, and `rights.every` is the new word for "All of these".
- **Left alone.** The form works. A test that ticks "View" makes a key without it, or reads "Choose at least one.". An app with words of its own reads "In 1 days" and "All of these".
- **Apps affected.** Every app whose "Account and security" makes API keys.
- **Check.** In an app with the permission `view`, press "Create API key…" as its owner: "View" is ticked.
- **Page templates.** None.

## The account screens show known browsers and a person's own activity

`@cplieger/ui/account` has three new parts: `"browsers"`, `"activity"` and `"admin-temporary-password"`, with which an admin gives a temporary password in the users list.

- **Before and now.** "Account and security" listed the sessions. Now the browsers the account knows, and on which nobody is signed in any more, stand below them with "Forget". Whoever may not read the security log has "What happened on your account" at the end. "Temporary password…" in the row of a person took a command on the server before. The sign-in page sends whoever has lost access to the app's admin in place of its owner.
- **Why.** The security standard of access asks for both lists on everybody's own page.
- **Search for.** `parts:` of `mountSecurity`, `mountUsers` and the other account screens, and faked clients in tests.
- **Write instead.** An app that names its `parts` adds the three. Mount `authBrowsers`, `authBrowserForget`, `authBrowsersForgetOthers`, `authActivity` and `authAdminTemporaryPassword` on the server. A faked client needs `browsers()` and `activity()`.
- **Left alone.** Where the server answers `not_found` for the two lists, the page is as before. An app that names no `parts` shows "Temporary password…", so it mounts that route.
- **Apps affected.** Every app that mounts "Account and security" or the users list.
- **Check.** Sign in on a second browser, sign out there, and look at your account: the browser reads "Signed out".
- **Page templates.** None.

## The account screens follow `@cplieger/access` 1.0.0-dev.107

`@cplieger/ui/account` needs `@cplieger/access` 1.0.0-dev.107 or later, on the server and in the page. Take both and this version of ui in one release: an older server gives an answer that the page cannot read. access's own [upgrade notes](https://github.com/cplieger/access/blob/dev/docs/migrating.md) say what your server changes. Its accounts start empty with this step.

- **Before and now.** A new password left a person's API keys as they were, unless the app said otherwise. Now "Change password…" and "Set a password…" have a box, "End my API keys and open invitations too", ticked at first, for whoever has API keys or may invite people. It is gone again, as the section above says. Somebody with a password and an authenticator app, and without a passkey or single sign-on, had to sign out to do what needs a full sign-in. Now they confirm with both in one form. The users list says "Away" beside somebody whom the login service lets in no more, with the reason. The security log has the kind "Let in no more". An invitation can be accepted with a passkey, in every app. Under the rule "Only an owner may use a password" the sign-in page leads with the passkey and single sign-on, and an invitation and a sign-up ask for no password.
- **Why.** Whoever knew the old password can have made an API key with it.
- **Search for.** In TypeScript and JavaScript: faked answers of `me()`, which need `step_up_with_code` in `methods`, and a fake that answers `me()` with somebody else to test a changed account. A `StepUpClient` of your own.
- **Write instead.** Add `step_up_with_code: false`. A changed account is `{ ok: false, code: "account_mismatch" }` from `me()`. `stepUpPassword` can get a `code` beside the password.
- **Left alone.** TypeScript names the missing member.
- **Apps affected.** Every app that mounts an account screen.
- **Check.** Change your password, and sign in with the new one.
- **Page templates.** None.

## The account screens follow `@cplieger/access` 1.0.0-dev.97

`@cplieger/ui/account` needs `@cplieger/access` 1.0.0-dev.97 or later, on the server and in the page. Take both and this version of ui in one release: with an older server the sign-in screen fails to read its state. access's own [upgrade notes](https://github.com/cplieger/access/blob/dev/docs/migrating.md) say what your server changes. Its accounts start empty with this step.

- **Before and now.** Passwords could be turned off for a whole app. Now the sign-in, invite and registration screens show the password form wherever the app mounts the part `"password"`. The users list showed under "Through API key" which API keys had last acted on a person, and an API key's link listed everybody it had changed. Now "Added by" shows who added or invited a person, and the link lists the people added through the API key. "Delete…" names whoever was added through the person and offers to delete them too. A locked password, authenticator app or recovery code says that it is turned off in other browsers, and how it comes back. Once somebody else has signed in on the browser, a screen of a signed-in person says so and offers "Reload", where it took over the other person's account. The security log names people who are deleted since, says what a renamed account was called, and has the kind "Browser forgotten". It has a filter "API key", which shows everything that one API key did. A person or an API key that is gone stands under "Added by" by the name it had. A single sign-on is not asked for a second factor any more, since that is its provider's to ask for, so the sentences about a missing multi-factor claim are gone. Whoever came through the provider is managed there: their own page has no password, passkey or authenticator app.
- **Why.** access took the switch for passwords away, since it could lock out every owner. It keeps who added whom, and a lock no longer reaches a browser the person has signed in on. The provider takes the place of the app's own sign-in, its second factor included.
- **Search for.** In TypeScript and JavaScript: `password_login`, `auth_password_login_disabled`, `key_lineage`, `adminDeleteUser`, and `trusted` or `untrusted` of a lock or a log entry, all in faked answers. In your own words: `signIn.passwordOff`, `pending.passwordOff`, `stepUp.passwordOff`, `methods.lockedLine`, `users.deleted`, `users.through`, `users.keyPath`, `users.reachedTitle`, `keys.reached`, `oidc.noSecondFactor`, `link.noSecondFactor`, `link.secondFactorApplied`, `settings.multiFactorUnset`, `settings.multiFactorClaim` and `auth_oidc_unavailable.oidc_multi_factor_unset`. A `StepUpClient` of your own. A fetch of your own for `createAuthClient` that sets `Account-Expect`. In end-to-end tests: "Turned off", "Through API key", "Users reached through", "People it reached" and "Show the people".
- **Write instead.** Drop the three words that end in `passwordOff` and the six about the second factor of a provider. Give a `StepUpClient` `prefix` and `request` in place of `me`. Leave the header `Account-Expect` out with reactive's `createFetch`: access's client names the account of each write in the option `expect`, and `createFetch` writes the header from it. A fetch of your own writes that option into `Account-Expect` itself, as a quoted string. `users.deletedPerson` and `keys.revokedParent` get the name as a second argument where the server has kept it. The second argument of `methods.lockedLine` is `"new-password"`, `"change"`, `"replace"` or `"server"` now. `users.deleted` gets how many more people went along as its second argument. Word `users.through` and `users.keyPath` for who added a person, and `users.reachedTitle`, `users.reachedNone`, `keys.reached` and `keys.reachedBy` for the people an API key added. A faked `me()` has a list of methods in `locks`, such as `["password"]`, a faked person `made_by`, and a faked client `adminDeleteUsers`, which answers `{ users, keys }`. An app that wants no password form leaves `"password"` out of `parts`.
- **Left alone.** TypeScript refuses the old names. In JavaScript a word of your own under an old key is ignored, and one for `users.through` stands over the new column with its old meaning.
- **Apps affected.** Every app that mounts an account screen.
- **Check.** Invite somebody, accept the invite in a private window, and read the users list again: "Added by" names you. The deletion of whoever invited others shows a box with their names.
- **Page templates.** None.

## The ready pages mark what nobody asked for

- **Before and now.** `send` of [needs](screens/needs.md), [tools](screens/tools.md) and [backups](screens/backups.md) got the same call for a press and for the reading of a timer. Now a call that nobody asked for has `passive: true`.
- **Why.** access ends a sign-in that nobody uses. A page that reads by itself every minute kept it alive for as long as the window was open.
- **Search for.** The `send` you give to `whatWaits`, `tools`, `mountBackups` and `backups`, in TypeScript and JavaScript.
- **Write instead.** Send the header `Wire-Passive: ?1` with a call that has `passive`. A fetch instance of `@cplieger/reactive/fetch` takes `passive: true`.
- **Left alone.** The open page keeps the sign-in alive as before.
- **Apps affected.** Every app with one of the three pages.
- **Check.** With the page open and nothing pressed, the requests of the network tab carry `Wire-Passive`.
- **Page templates.** None.

## What explains a field stands behind an "i", and work is cancelled

- **Before and now.** The `help` of a field, a group and a step that [form](forms/form.md) draws was a line in sight and could hold a link. Now it is plain text behind a small "i" beside the label, and a new `note` of a field is the line in sight. In [header-status](navigation/header-status.md), running work had "Stop" and waiting work "Cancel". Now both have "Cancel", which reads "Cancelling…", and `StatusWords` loses `stop`. [jobs](feedback/jobs.md) says "Cancelled" and "Cancelled by you at 12 of 40" by default. The shared address of an app's jobs is `/activity`, and `/activity/:id` for one of them. The [account pages](screens/account.md) have the "i" beside "Email address", beside the label of an API key and beside the way people sign in, and they say "API key" where they said "key", as in "Create API key" and "Revoke API key".
- **Why.** Every app says the same thing in the same words, and no sentence on a page explains the page.
- **Search for.** `help:` in the fields of a `form`, a `section` or the settings, in TypeScript and JavaScript. `stop:` in the `words` of `createHeaderStatus`. "Stop" in the button of your job rows (`data-part="stop"`), and "Stop" and "Stopping…" in end-to-end tests. A question before it whose `confirmLabel` is "Stop". "Create key", "Rotate key", "Revoke key", "Minted by" and "Through key" in end-to-end tests. The addresses `/jobs` and `/jobs/:id` of your pages.
- **Write instead.** `note` for what a person has to know before they save, `help` for the rest. `cancel` for the word of both, and "Cancel" in the rows' buttons. What declines the question reads "Keep it running" by itself. "Create API key", "Rotate API key", "Revoke API key", "Made with" and "Through API key". `/activity` and `/activity/:id`.
- **Left alone.** TypeScript refuses a `help` that is no text and the word `stop`. JavaScript ignores the word, and a `help` with a link shows as `[object Object]`.
- **Apps affected.** seadex-scout, subflux and forge-scout show running work in the header.
- **Check.** An "i" stands beside each label with a `help`, and a mouse, a finger and the keys open it. A folded group keeps its `help` above its fields.
- **Page templates.** None.

## A text says by itself that it is Markdown

- **Before and now.** `text(host, { markdown: true })` of `@cplieger/ui/parts` drew every text it was shown as Markdown. Now what it shows says so: `show({ is: { markdown: words } })` is drawn as Markdown, and `show({ is: words })` as it stands. The option is gone.
- **Why.** A page shows Markdown from its server and, where there is none, a sentence of its own. The sentence was read as Markdown too.
- **Search for.** `markdown: true` in a call of `text` from `@cplieger/ui/parts`, in TypeScript and JavaScript.
- **Write instead.** `{ markdown: words }` as `is`.
- **Left alone.** TypeScript refuses the option. JavaScript ignores it, and the text stands with its signs.
- **Apps affected.** None that we know of.
- **Check.** A text with `**bold**` in it is drawn in bold.

## The area chart in steps is gone

- **Before and now.** An `area` took `curve`, and with `"step"` it held each value until the next sample. Now an area is always drawn straight from sample to sample, and a spec with that field is refused, `curve: "linear"` too. A `line` keeps its `curve`.
- **Why.** It said the same as a histogram and was harder to read.
- **Search for.** `curve` or `"curve"` beside `mark: "area"`, in TypeScript, JavaScript, JSON and Go.
- **Write instead.** For counts per bucket take a `rect`. For a level that holds between changes take a `line` with `curve: "step"`. For an amount whose parts add up, and wherever it said `"linear"`, leave the field out.
- **Left alone.** TypeScript refuses the field. JavaScript throws when the chart is drawn, naming `mark.curve`.
- **Apps affected.** None that we know of.
- **Check.** Each area chart is drawn.
- **Page templates.** None.

## The account screens follow `@cplieger/access` 1.0.0-dev.78

`@cplieger/ui/account` needs `@cplieger/access` 1.0.0-dev.78 or later, on the server and in the page. Take both and this version of ui in one release: with an older server the sign-in screen fails to read its state. access's own [upgrade notes](https://github.com/cplieger/access/blob/dev/docs/migrating.md) say what your server changes, such as the route that gives a session another cookie.

- **Before and now.** Linking single sign-on was done once the provider sent the person back. Now Account and security asks first, and names the account. The passkey button showed wherever a passkey could be used. Now it shows once somebody in the app has one. A session that ended because its cookie came from two places now says so on the sign-in screen, with a new reason, `"old-cookie"`, in `onSignedOut` and as `arrived`. An API key can be paused, resumed and given other permissions, under the new parts `"key-pause"` and `"key-rights"`.
- **Why.** A browser can hold another person's sign-in at the provider, and a link to it would let that person in. A button that no passkey can answer only confuses.
- **Search for.** `onSignedOut`, `arrived=session-ended`, a test's `state()` answer, and `oidc.linkedTo` in your own words.
- **Write instead.** Where your app sends a person to the sign-in after a 401, send `arrived=old-cookie` when its reason is `old_cookie`. Add `passkey_login` to a faked `state()`, and `paused` and `paused_above` to a faked key. `oidc.linkedTo` gets the account's name as a second argument, which may be missing. An app that lists its `parts` adds the two new ones, and one whose server skips those routes lists its parts without them.
- **Left alone.** An app that ignores the new reason shows "Your session ended. Sign in to continue." after its own 401.
- **Apps affected.** Every app that mounts an account screen.
- **Check.** "Link" and the provider's name in Account and security comes back with a question that names the account, and nothing is linked before "Link".
- **Page templates.** None.

## The account screens run on the newest `@cplieger/access`

`@cplieger/ui/account` needs `@cplieger/access` 1.0.0-dev.69 or later, on the server and in the page. Take both and this version of ui in one release: each side refuses the other's older answers. access's own [upgrade notes](https://github.com/cplieger/access/blob/dev/docs/migrating.md) say what your server and your store change.

### The screens call access themselves, and its types are access's

- **Before and now.** Each screen took the access module as `access`, and ui had a shape of its own for its client and for each answer, such as `SignInClient` and `UserView`. Now the screens import `@cplieger/access`, an optional peer of ui, take `client`, the app's `AuthClient`, and ui exports none of those types.
- **Why.** ui's copies stood still while access changed its names, so a refusal such as "Too many attempts" showed as an unknown failure. A name that access changes is now a type error in ui.
- **Search for.** `access,` or `access:` in the options of any account screen or `stepUp`, a type parameter such as `mountSignIn<`, `secureTransport`, and any type import from `@cplieger/ui/account`, in TypeScript and JavaScript.
- **Write instead.** `npm install @cplieger/access@^1.0.0-dev.69`, and drop `access`. Import each answer's type from `@cplieger/access`: `MeResponse` for `MeView`, `SignedInResponse` for `SignedIn`, `PendingLinkResponse` for `PendingLinkView`, `SignInOutcome` for `PasswordAnswer`, `PasskeyEnrolmentOutcome` for `PendingPasskeyOutcome`, `PendingTOTPBeginResponse` for `TotpBegin`, `RightView` and `Right` for a key's scopes, `Settled` for `Result`, and the same name for the others. `AuthClient` takes the place of every `…Client` type. A test that faked the module mocks `@cplieger/access` in place of it.
- **Left alone.** TypeScript refuses `access` and the missing types. JavaScript ignores `access`, and the build fails to resolve `@cplieger/access` until it is installed.
- **Apps affected.** Every app that mounts an account screen.
- **Check.** Three wrong passwords and then the server's rate limit say "Too many attempts. Try again in 0:42.", with the wait counting down.
- **Page templates.** None.

### "This is a trusted device" on the screens that sign a person in

- **Before and now.** A sign-in lasted the same on every device. Now a person who checks "This is a trusted device" stays signed in for 7 days after the last use, and anybody else for 30 minutes and until the browser closes.
- **Why.** access has one time for each. Until an app offers the box, everybody has the 30 minutes.
- **Search for.** `createAuthClient(`, `mountSignIn(`, `mountSetup(`, `mountInvite(` and `mountRegister(`.
- **Write instead.** Make one `const trusted = trustedDevice()` from `@cplieger/ui/account`, give `trustedDevice: trusted.is` to `createAuthClient` and `trusted` to each of the four screens. Pass your two times in seconds when they are not access's, as in `trustedDevice({ trusted: 1_209_600, other: 3_600 })`.
- **Left alone.** No screen shows the box, and every sign-in ends after 30 minutes without use.
- **Apps affected.** Every app that mounts one of the four screens.
- **Check.** Signed in with the box checked, the person is still signed in after the browser was closed and opened again, and the Sessions list marks the device "Trusted device".
- **Page templates.** None.

### Permissions take the place of roles and scopes

- **Before and now.** A person was a user or an admin, and an app passed the scopes its keys could have as `scopes`. Now the forms for a person, an invite and a key draw one checkbox for each permission the server's `rights()` names, with its sentence.
- **Why.** The server's list is the one that counts, so an app writes it once, in access's `Config.Rights`.
- **Search for.** `scopes`, `KeyScopes`, `roleFromProvider`, and words that start with `users.role`, `invite.role` or name a level, such as `keys.noLevel`.
- **Write instead.** Delete `scopes`. `roleFromProvider` is `rightsFromProvider`. An app's own page that checked `role === "admin"` asks whether `me().user.rights` holds the permission it needs with `counts` true.
- **Left alone.** TypeScript refuses `scopes` and `roleFromProvider`. JavaScript ignores both.
- **Apps affected.** Every app with `mountSecurity`'s keys, `mountUsers` or an invite.
- **Check.** "Create key…" lists the app's permissions, and a key made with one of them is refused by a route that asks for another.
- **Page templates.** None.

### The words of an answer are under access's newest codes, and a name is a mail address

- **Before and now.** The keys of `AccountWords` had access's old codes. Now each is a code of access's list, alone or with a reason, and a test holds them to it. Every form that asks for the name a person signs in with has one label, "Email address". A name from before still signs in.
- **Why.** An app's own sentence for an answer shows only while its key is the code the server sends.
- **Search for.** The old keys in the `words` an app passes, and its own tests for "Username" or "username" on an account screen.
- **Write instead.** Rename each key:

| Old key | New key |
| --- | --- |
| `auth_rate_limited`, `auth_rate_limited.later` | `rate_limited`, `generic.later` |
| `auth_unavailable`, `auth_body_too_large`, `auth_unknown_scope` | `accounts_unavailable`, `body_too_large`, `auth_unknown_right` |
| `auth_registration_full` | `auth_registration_closed.full` |
| `auth_bad_request.` and a reason, `rename.tooLong`, `rename.empty`, `keys.labelEmpty` | `invalid_body.` and the reason, `invalid_body.label_too_long`, `invalid_body.label_empty` |
| `generic.malformed`, `generic.mixedCredentials` | `bad_body`, `auth_mixed_credentials` |
| `auth_forbidden.owner_role` | `auth_forbidden.owner_rights` |
| `auth_token_invalid`, `auth_token_invalid.invite` | `setup.tokenWrong`, `invite.gone` |
| `auth_forbidden.not_admitted`, for a return from the provider | `oidc.refused`. The old key stays for the other refusals |
| `auth_username_invalid` | `auth_username_invalid.` and the reason |
| `keys.signInAgain` | `generic.signInAgain` |
| `signIn.username`, `setup.username`, `users.username`, `link.username` | `address.label` |
| `signIn.usernameEmpty`, `setup.usernameEmpty`, `link.usernameEmpty` | `address.empty` |
| `setup.usernameHelp` | `address.help` |
| `password.newHelp`, `password.newEmpty`, `pending.newPasswordEmpty` | `setup.passwordHelp`, `setup.passwordEmpty` |
| `invite.role`, `users.role`, `users.roleOf`, `users.roleSynced` | `invite.rights`, `rights.title`, none, `users.rightsSynced` |

- **Left alone.** TypeScript refuses an old key in an object literal typed as `Partial<AccountWords>`. JavaScript ignores it, and ui's own sentence shows. These keys are gone with nothing in their place: `keys.level`, `keys.levelNeeded`, `keys.noLevel`, `keys.noScope`, `keys.permissions`, `keys.scopeNeeded`, `keys.scopes`, `passkey.untrusted`, `plain.reopen`, `signIn.temporaryHere`, `stepUp.cancel`, `stepUp.done`, `stepUp.https`, `stepUp.wrongOrLocked` and `users.inviteLineUntimed`.
- **Apps affected.** An app that passes `words` with one of these keys.
- **Check.** The app's own sentence shows for each answer it words.
- **Page templates.** None.

### The setup screen asks for the setup token only when access does

- **Before and now.** `mountSetup` drew the setup token's field whenever the app passed `token` or the link brought one. Now it draws the field when `state()` reads `setup_token_required`, which access answers for each visitor, and when a setup is refused for want of the token.
- **Why.** Once your server passes access's rule for local clients, somebody who opens the new app at home sets it up without a token.
- **Search for.** `mountSetup(`, and your own test that fills the field named `token`.
- **Write instead.** Keep `token: { command }`, which words the field's help. Delete a check of your own that decides whether to pass it.
- **Left alone.** The field shows to a visitor only when access asks for the token.
- **Apps affected.** Every app that mounts the setup screen.
- **Check.** With access's rule passed, a new app opened at `http://localhost` or by its home address in numbers shows no "Setup token", and one opened by a name shows it.
- **Page templates.** None.

### A sign-in, setup, invite or registration page begins anew when Back brings it back

- **Before and now.** Only the sign-in screen handled a page that the back/forward cache brought back, by loading its address again. The other three ignored every press on it. Now each of the four reads the state again and draws an empty form, and an invite or setup link's token stays in memory for it. Each empties its fields for passwords, tokens and codes when the person leaves the page.
- **Why.** A page the browser keeps holds the sign-in it handed on, and what was typed in it.
- **Search for.** `pageshow` beside an account screen, and a `navigate` option that expects the page's own address.
- **Write instead.** Nothing. If your page's script must run again on such a visit, listen to `pageshow` yourself and look at `persisted`.
- **Left alone.** `navigate` is no longer called with `location.href`.
- **Apps affected.** Every app that mounts one of the four screens.
- **Check.** Choose "Continue with Authelia", then press Back: the form is empty and signs in.
- **Page templates.** None.

### A page over plain HTTP is the server's

- **Before and now.** The screens drew "This app needs HTTPS." on every page that was not HTTPS, `http://localhost` included. Now the server's `SecurePages` answers a page opened over plain HTTP, and access's client refuses every call there. At `http://localhost` the screens work when the server takes that address as secure.
- **Why.** The rule stands in one place, and a developer can use the screens without a certificate.
- **Search for.** A page of your own for plain HTTP, `secureTransport` and `plain.reopen`.
- **Write instead.** Wrap the handler of your pages in access's `Handler.SecurePages`, and delete your own page for that case.
- **Left alone.** The screens still draw "This app needs HTTPS." when a call is refused for it, without the hint to open the link again.
- **Apps affected.** An app that serves its pages over plain HTTP.
- **Check.** `http://` and the app's address show one sentence and a link to the `https://` address.
- **Page templates.** None.

## `@cplieger/ui/notifications` asks the permission from the press, and `ask-on-press` keeps the deferred ask to two apps

- **Before and now.** ui asked for no permission, and each app that showed browser notifications wrote its own ask. Now `askNotifications(press)` from the new [`@cplieger/ui/notifications`](feedback/notifications.md) takes the press's `click` event. It asks only while that trusted click is being dispatched with the person's activation live. It never asks after a refusal. `askOnNextClick()` from the new [`@cplieger/ui/notifications-next-click`](feedback/notifications-next-click.md) asks once per device, on the next activated click after a browser-surface toast showed nowhere for want of the grant.
- **Why.** Each app's copy carried its own checks for an insecure page, a missing API and a past refusal. Two copies of the ask drifted, and only one checked the press's user activation. The rule that the permission is asked only from a press rested on review. An ask that takes its press never prompts when a timer calls it, and answers with the permission as it stands. The deferred ask lives in a subpath the new `ask-on-press` ESLint rule refuses.
- **Search for.** `Notification.requestPermission`, `requestPermission(`, `notify-ask`, `arm()`, `gesture()`, `installNotifyAskGesture`, `spendNotifyAsk` and `refusalHint`, in TypeScript, JavaScript and tests.
- **Write instead.** Call `askNotifications(event)` with the `click` event of the switch that turns this device's browser notifications on. Call it first in that handler, before any `await`. Both asks resolve with `"granted"`, `"denied"`, `"default"`, `"unsupported"` or `"insecure"`, and the app shows its own words for each answer. marotte and web-terminal-ui call `askOnNextClick()` from `@cplieger/ui/notifications-next-click` in place of their arm and gesture code, and delete that code and its tests. marotte's own prompt in its notification switch becomes `askNotifications(event)` with that switch's click event.
- **Left alone.** An app's own ask keeps working. An app that runs `ui.configs.recommended` now gets an error from the new ESLint rule [`@cplieger/ui/ask-on-press`](eslint/eslint.md) on each reference to `@cplieger/ui/notifications-next-click` that the rule lists. marotte and web-terminal-ui load no ui preset today. If they adopt one, they turn the rule off in their ESLint config, with a comment naming their exemption.
- **Apps affected.** None.
- **Check.** On the feedback page's Allow notifications card, turning Browser notifications on over HTTP turns it back off and says the page needs HTTPS.
- **Page templates.** None changed.

## A toast can show as a browser notification while the person is away

- **Before and now.** A toast showed in the page alone, and a press on it only dismissed it. An app that reached a person away from the page wrote its own notifier. Now `toast()` from [`@cplieger/ui/toast`](feedback/toast.md) takes `subject`, `once`, `surface`, `here` and `open`, can show as a browser notification, and its handle reads `shown`. `closeToasts(subjects)` closes those subjects' toasts and browser notifications, the worker's included, and `configureToasts({ looking, icon })` sets when the person is looking and the notification's icon. `toastClicked(event)` from the new [`@cplieger/ui/worker`](core/worker.md) hands a click on a registration notification back to the page.
- **Why.** Two copies drifted. One showed only through the `Notification` constructor, which Android refuses. One deduplicated by sequence and the other by notice id, and only one closed the worker's notifications. A toast and its browser notification are one message, so they are one element.
- **Search for.** `new Notification(`, `showNotification`, `getNotifications`, `notificationclick`, and a set or map of the notice ids or sequences already shown. Also `closeNotificationsFor`, `closeNotificationsExcept`, `closeRunAsksExcept`, `retract` and `forget`. Search TypeScript, JavaScript and tests.
- **Write instead.** Delete the notifier and its tests, and raise through `toast()`. web-terminal-ui raises `toast({ subject, once, surface: "browser-or-nothing", here, open })` and calls `configureToasts({ looking: "visible" })`. In marotte, the function handed to web-terminal-ui calls `toast(..., { surface: "browser-only" })`, and marotte's own notices raise with `surface: "browser-only"`. marotte calls `configureToasts({ looking: <its function>, icon: "/icon-192.png" })`, and `closeToasts` where it closed notifications. Its `sw.ts` calls `toastClicked(event)` first in its `notificationclick` handler, and returns when that answers true.
- **Left alone.** Every existing `toast()` call keeps `surface: "page"`, the default, and shows in the page as before. A toast without `open` looks and behaves as before. An app's own notifier keeps working beside it.
- **Apps affected.** None must change. marotte and web-terminal-ui move their notifiers to `toast()` when they adopt it, as Write instead says.
- **Check.** On the feedback page's Away from the page card, press Raise in 5 seconds, then Raise again, same subject. One toast stays, with the new words. A press on its title says "Opening the check" and closes it.
- **Page templates.** None changed.

## The account screens no longer advise another passkey

### `passkeys.second` is gone, and the last-method refusal names no method

- **Before and now.** A person whose one way in was a single passkey read "Add a second passkey in case you lose this one." under the Passkeys count on Account and security, worded by `AccountWords`' `passkeys.second`. Now the row's state cell shows the count alone, and the key is gone. A removal refused with `auth_last_method` read "Add a passkey or link single sign-on before you remove this.", even to a person who held a passkey. It now reads "Set up another way to sign in here before you remove this."
- **Why.** Whether to hold another passkey is the person's choice, and the screens no longer advise it.
- **Search for.** `passkeys.second` in the `words` an app passes to the account screens, in TypeScript and JavaScript, and "Add a second passkey" or "Add a passkey or link single sign-on" in the app's own tests.
- **Write instead.** Drop the key. Nothing replaces it. A test of the refusal expects the new sentence.
- **Left alone.** TypeScript refuses the key in an object literal typed as `Partial<AccountWords>`. JavaScript ignores it, and a test that expects either old sentence fails.
- **Apps affected.** None known: no local clone sets `passkeys.second` or tests either sentence.
- **Check.** Signed in with one passkey, no password and no single sign-on link, on a page that offers "Add a passkey", the Passkeys row's state cell reads "1 passkey" and nothing more.
- **Page templates.** None.

## The account screens read `Retry-After` as RFC 9110 defines it

### A `Retry-After` the RFC does not define no longer starts a countdown

- **Before and now.** On a refusal for too many attempts, the account screens read `Retry-After` as whole seconds or as any date `Date.parse` accepted, ISO 8601 included. Now they read it through `parseRetryAfter` from `@cplieger/reactive/fetch`: delay-seconds, or a date in one of the three forms RFC 9110 defines, the IMF-fixdate, RFC 850 and asctime. Any other value shows the notice's "Try again later" with no countdown and no held submit.
- **Why.** One reader of `Retry-After` for every app, by the RFC, in place of a copy that read dates by the engine's own rules.
- **Search for.** A server route behind the account screens that sets `Retry-After` to an ISO 8601 date, a date with a numeric zone, or a date with no time.
- **Write instead.** Send delay-seconds, such as `Retry-After: 42`, or an IMF-fixdate, such as `Retry-After: Wed, 16 Dec 2026 12:00:42 GMT`.
- **Left alone.** Each refusal for too many attempts shows "Try again later" and lets the person submit at once.
- **Apps affected.** None known: the servers of the apps by the same author send whole seconds.
- **Check.** Refused for too many attempts, the sign-in screen counts down from the server's wait and holds the submit until it ends.
- **Page templates.** None.

## Every button runs reactive's one busy, done and rest cycle

### Thirteen more subpaths need `@cplieger/reactive`

- **Before and now.** Only `@cplieger/ui/keyed-list` imported `@cplieger/reactive`. Now a confirm and a turn button run their work through `withAsyncFeedback` from `@cplieger/reactive/dom`, and Copy and the header's status time their moments from its `ASYNC_TIMING`, so every subpath that draws one of them imports it too: `@cplieger/ui/account`, `batch-report`, `confirm`, `copy`, `file`, `header-status`, `load-more`, `loading-region`, `markdown`, `outcome`, `proposal`, `thread` and `turn`. `@cplieger/reactive` 3.0.0-dev.11 or later stays an optional peer, so an app that imports any of these lists it in its own `dependencies`. None of them reaches `@cplieger/httpwire` through it.
- **Why.** Every app's buttons share one busy, done and rest cycle with one set of timings, kept in reactive beside the rest of its DOM helpers.
- **Search for.** Any of those fourteen subpaths, keyed-list included, in TypeScript and JavaScript, in an app whose `package.json` lists no `@cplieger/reactive` or one older than 3.0.0-dev.11.
- **Write instead.** `npm install @cplieger/reactive@^3.0.0-dev.11`, beside ui.
- **Left alone.** The app's build fails to resolve `@cplieger/reactive/dom`, naming the package, or, on an older reactive, its `withAsyncFeedback` or `ASYNC_TIMING` export.
- **Apps affected.** marotte, which imports `@cplieger/ui/markdown` and pins `@cplieger/reactive` 3.0.0-dev.7: it moves to 3.0.0-dev.11, whose own release note lists the `withAsyncFeedback` changes marotte's `async-button.ts` makes.
- **Check.** The app builds, `npm ls @cplieger/reactive` lists one copy at 3.0.0-dev.11 or later, and a code block's Copy says Copied.
- **Page templates.** None.

### `enhanceConfirm`'s `hold`, `busyDelay` and `busyMin` are gone

- **Before and now.** `enhanceConfirm` took `hold`, `busyDelay` and `busyMin`, 1600, 150 and 400 by default, to time one button's done and busy states. Now its run goes through `withAsyncFeedback` from `@cplieger/reactive/dom`, which times every button by reactive's `ASYNC_TIMING`, and the three options are gone. `run(work)` now resolves `true` once `work` succeeded even when `signal` aborted while `work` ran or the busy state held, where it resolved `false`. It still resolves `false`, without calling `work`, while the button is pending or busy or once `signal` has aborted.
- **Why.** One rule means one set of numbers: every app's buttons wait, hold and show done for the same times.
- **Search for.** `hold`, `busyDelay` and `busyMin` in an options object passed to `enhanceConfirm`, and a caller that reads `run`'s `false` as an abort, in TypeScript, JavaScript and tests.
- **Write instead.** Drop the three options, and pass `done: false` where `hold: 0` kept the done state from showing. A test that shortened the cycle runs on fake timers and advances by `ASYNC_TIMING.busyDelay`, `busyMin` and `successHold`, imported from `@cplieger/reactive/dom`. A caller that must tell an abort apart reads `signal.aborted`.
- **Left alone.** TypeScript refuses the options in an object literal. JavaScript ignores them, so the button takes the shared numbers, and a test waiting on its own shorter hold times out.
- **Apps affected.** None known: no local clone outside ui calls `enhanceConfirm`.
- **Check.** A confirm button whose work takes a second shows its busy words, then its done words for 1.6 seconds.
- **Page templates.** None.

### A button's run state is `data-async-status`, and its done state is `success`

- **Before and now.** A confirm button, and a Copy button once it copied, carried `data-cp-state`: `pending`, `busy` or `done`, and none at rest. Now they carry `data-async-status`: `pending`, `busy` or `success`, and none at rest. reactive's cycle writes it, Copy writes its `success` itself, and a turn button carries `pending` and `busy` while it turns. Every `.cp-button` and `.cp-split` rule in the stylesheet keys on it, as do a table's batch bar, a list's or table's primary beside its ⋯ menu and the loading region's Retry. `.cp-state`, `.cp-secret` and `.cp-proposal` keep their `data-cp-state`.
- **Why.** The cycle that writes a button's state is reactive's, which names it `data-async-status` in every app, so ui's stylesheet draws whatever runs it.
- **Search for.** `data-cp-state`, `[data-cp-state` and `dataset.cpState` on a `.cp-button`, a `.cp-split` or a button in one, and `"done"` compared with it, in CSS, TypeScript, JavaScript, tests and the Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`).
- **Write instead.** `data-async-status`, with `"success"` for `"done"`. In a confirm or Copy template, the icon at rest comes first and the `data-part="busy"` and `data-part="done"` icons after it, since a busy or done state hides only an icon its face follows.
- **Left alone.** An app's rule or check on a button's `data-cp-state` never matches: a style it adds to a busy or done button does not draw, and a check for a button mid-run finds every button at rest. A template with its busy or done icon before the icon at rest shows both icons in that state.
- **Apps affected.** None known: no local clone outside ui reads a button's `data-cp-state`.
- **Check.** A confirm button turns green with its check while done, and a split button's caret hides while its main button is busy.
- **Page templates.** None.

### `turnWhile` runs the cycle, and a second call leaves the busy mark to the first

- **Before and now.** `turnWhile(button, work)` took any `Element`, marked it `aria-busy="true"` from 150ms into `work` and settled when `work` did, and a later call on a busy button took over the busy mark, so only the latest call's settling cleared it. Now `button` is an `HTMLButtonElement` and the turn runs through `withAsyncFeedback` with no done state: the button reads `data-async-status="pending"` from the press and `busy`, with `aria-busy="true"`, once the work has run 150ms, held at least 400ms once shown. The call settles once its work has settled and any busy hold of its own run is over. A call on a button already pending or busy leaves the turn and the busy mark to the run that holds them and settles as its own work does, so the mark clears with the first run. `enhanceLoadingRegion`'s `load(from)` turns `from` only when it is a `<button>`.
- **Why.** A turn button waits, holds and rests by the same rule and numbers as every other button, and one run owns a button's busy state at a time.
- **Search for.** `turnWhile(` in TypeScript, JavaScript and tests: a first argument typed `Element` or `HTMLElement` or not a `<button>`, a second call that must keep a button busy until it settles, and a test that expects the call to settle as soon as its work does. Also `load(` on a loading region with a `from` that is not a `<button>`.
- **Write instead.** Pass the `<button>`, typed `HTMLButtonElement`. To keep a button busy across work that replaces earlier work, hand one `turnWhile` a promise that settles with the newest work, as `enhanceLoadingRegion` does. A load's `from` that should turn is a `<button>`.
- **Left alone.** TypeScript refuses a `button` that is not an `HTMLButtonElement`. A button's busy mark ends with its first run, and a call whose work ran past 150ms settles up to 400ms after its work.
- **Apps affected.** None known: no local clone outside ui calls `turnWhile` or `enhanceLoadingRegion`.
- **Check.** Press a Refresh whose work takes a second: the icon turns, the button reads `aria-busy="true"` from 150ms, and the icon finishes its turn upright when the work ends.
- **Page templates.** None.

## Fields act once on a key or a press

### A second `enhanceCombobox` on one field replaces the first

- **Before and now.** A second `enhanceCombobox` on the same field added a second set of listeners, so one Enter moved two active options and accepted twice, and a first call's `refresh()` could open the list after its signal had aborted. Now the second call ends the first, which closes its popup and removes the field's combobox attributes before the second writes them again, and the `refresh()` and `close()` a replaced or aborted call returned do nothing. `enhanceSelectPanel`, `enhancePalette` and `enhanceTokens` run on it, so a second of those on the same field replaces the first's list keys too.
- **Why.** A page that replaces a fragment on every live update enhances the same field again, and one Enter should accept one option.
- **Search for.** `enhanceCombobox(` in TypeScript and JavaScript, where two calls share one `<input>` and the code relied on the first staying live, or kept the first call's handle to call `refresh()` after a second call or after its signal aborted.
- **Write instead.** Keep the handle of the latest call and call `refresh()` on that one. A field that needs two behaviours on Enter takes them through one call's options.
- **Left alone.** One call per field works as before. After a second call, the first call's `onAccept`, `onQuery`, `onText` and `onSettle` no longer run, and its signal no longer ends the second.

### Enter takes only an option the combobox still offers

- **Before and now.** Enter accepted the option the keys had reached even after the host replaced or hid its row outside `onQuery`, as when a server's results arrive, so a value the list no longer showed reached `onAccept`. Now that Enter takes nothing: it clears the active option and goes neither to `onAccept` nor to `onText` or the form, as a press on the gone row would. The select panel, the palette and tokens run on combobox and do the same.
- **Why.** The person pressed Enter on a row they saw, and once it is gone the value under it is not theirs to commit.
- **Search for.** Code that changes a combobox's rows outside `onQuery`, such as in a fetch's callback, and does not call the handle's `refresh()` after.
- **Write instead.** Call `refresh()` on the handle `enhanceCombobox` returned after you replace, show or hide the rows. With `autoActivate` and typed text, it makes the first new row active, so Enter takes it.
- **Left alone.** Rows changed in `onQuery`, and Enter on an option still in the list, work as before.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/combobox`, `@cplieger/ui/select-panel`, `@cplieger/ui/palette` or `@cplieger/ui/tokens`.
- **Check.** Open a search field with suggestions, type, and press Enter on a suggestion. It is taken once.
- **Page templates.** None changed.

### A control with `aria-disabled="true"` takes no click, Enter or Space

- **Before and now.** `installPress()` drew no press on a control with `aria-disabled="true"`, but its click, Enter and Space still reached the control's action and the app's handlers, so a link still navigated, a box still checked and a form still submitted. Now, while `installPress()` holds its listeners, they stop in the document's capture phase: the control's action is prevented and no handler on it or above it runs. A shortcut entry takes a new `control` that names the control its key stands for. While that control has `aria-disabled="true"`, the key runs nothing and focuses it.
- **Why.** A control the person may not use now keeps its focus so it can say why, and every way of pressing it must then do nothing, rather than each handler checking the attribute.
- **Search for.** `aria-disabled` in markup, TypeScript and JavaScript, on a control whose click handler does something while the attribute is set, such as a Retry that counts presses or a handler that explains the refusal itself. Also `enhanceShortcuts(` entries whose `run` checks a control's `aria-disabled`.
- **Write instead.** Say the reason under the control or in its `data-cp-tip`, as the [buttons guide](guide/buttons.md#a-control-that-cannot-act-now) says, and remove `aria-disabled` once it can act. Listen on the document in the capture phase only for a press that must still be heard. A shortcut names the control as `control: () => button` in place of its own check.
- **Left alone.** A control without `aria-disabled="true"`, a field that takes text, and a page that does not call `installPress()`.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/press` or `@cplieger/ui/shortcuts`.
- **Check.** Press an unavailable control with a mouse, a finger, Enter and its shortcut. Nothing acts, its reason shows, and focus stays on it.
- **Page templates.** None changed.

### A filtered list puts the options that start with the typed text first

- **Before and now.** `enhanceCombobox` with `filter`, the select panel, the palette and tokens' suggestions hid the options that did not hold the typed text and left the rest in the listbox's order, so an option holding the text inside a word could sit above one that starts with it, and `autoActivate` made it active. Now the options left move into the [forms guide's match order](guide/forms.md#a-form) inside their group: those that start with the text, then those where a later word does, then the rest, each in the listbox's order, and a run of spaces counts as one. The listbox's own order comes back as the text is cleared, as the select panel and the palette close, and when the call's `signal` aborts.
- **Why.** The person typed the start of what they want, and Enter should take it.
- **Search for.** `enhanceCombobox(` with `filter`, and `enhanceSelectPanel(`, `enhancePalette(` and `enhanceTokens(` with `suggestions`, where code reads the options' order in the listbox while text is typed, or keeps an index into it.
- **Write instead.** Read an option's place from its own data, such as a `data-value`, never from its index in the listbox while the field holds text. A row added while the order is changed follows the row it follows in the listbox.
- **Left alone.** An empty field, the order of the options the select panel's `onApply` takes, and a combobox without `filter`, whose `onQuery` orders its own rows.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/combobox`, `@cplieger/ui/select-panel`, `@cplieger/ui/palette` or `@cplieger/ui/tokens`. A combobox that filters its rows in `onQuery` is left alone, and can pass `filter` with a function reading each row's words to take this order.
- **Check.** In the gallery's palette, type `se`. Open settings comes before Go to releases, and Enter runs it.
- **Page templates.** None changed.

### A second `enhanceTextarea` on one area replaces the first

- **Before and now.** A second `enhanceTextarea` on the same area added a second set of listeners, so Ctrl+Enter sent the form twice and the count was written twice per key. The first call's limit mark stayed: once the text was back within the limit, the area still read invalid. Now the second call ends the first, as its `signal` would, and counts anew. Aborting the `signal` now also takes back the limit's `aria-invalid` and the count's `data-cp-over`, and puts back the area's own inline height where the script sized it.
- **Why.** A page that replaces a fragment on every live update enhances the same area again, and one Ctrl+Enter should send once.
- **Search for.** `enhanceTextarea(` in TypeScript and JavaScript, where two calls share one `<textarea>` for two behaviours, such as one with `count` and one with `submitOnModEnter`. Also code that reads the area's `aria-invalid` after the call's `signal` aborted.
- **Write instead.** One call with every option the area needs.
- **Left alone.** One call per area works as before, and an `aria-invalid` the form's own checks set stays.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/textarea`.
- **Check.** Type past a message's limit, then delete back under it. The area stops reading invalid, and Ctrl+Enter sends the message once.
- **Page templates.** None changed.

### `enhanceTokens` writes nothing under a signal that has already aborted

- **Before and now.** `enhanceTokens` under a `signal` that had already aborted made its limit's note and put its id in the field's `aria-describedby`, gave each chip's Remove its glyph and `tabindex="-1"`, and gave each chip its hidden input. It now writes nothing, as its listeners never start.
- **Why.** A fragment the page has already left is enhanced under an aborted signal, and its markup should stay as the server wrote it.
- **Search for.** `enhanceTokens(` called with a signal that may have aborted, followed by code that reads the note, a chip's hidden input or its Remove's glyph.
- **Write instead.** Call it under a live signal.
- **Left alone.** A call under a live signal works as before.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/tokens`.
- **Check.** None by hand: an app calls it under the live page's signal.
- **Page templates.** None changed.

### `enhanceTokens`' `TypeError` begins with its name

- **Before and now.** A box with no `<input>` of its own threw a `TypeError` reading `enhanceTokens needs an <input> inside the field`. It now reads `enhanceTokens: the field has no <input>`, as the other modules' errors begin with the function's name.
- **Why.** A `TypeError` for bad markup names the module and the missing hook, so a page's error log says which template broke.
- **Search for.** In tests, a `toThrow` matcher on `enhanceTokens needs an <input>`.
- **Write instead.** Match `enhanceTokens: the field has no <input>`, or only the `TypeError`.
- **Left alone.** A box with its input works as before.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/tokens`.
- **Check.** None by hand.
- **Page templates.** None changed.

### A second `enhanceTokens` on one box replaces the first

- **Before and now.** A second `enhanceTokens` on the same box added a second set of listeners and a second note, so the field's description named two notes and the first call's `onChange` still ran for a chip removed with Backspace. Now the second call ends the first, as its `signal` would, and takes the chips it finds as they are. Aborting the `signal` now also gives the input back the read-only state, `aria-disabled` and placeholder it was served with, so a field at its limit takes typing again once the script lets go.
- **Why.** A page that replaces a fragment on every live update enhances the same box again, and one change should reach one `onChange`.
- **Search for.** `enhanceTokens(` in TypeScript and JavaScript, where two calls share one box, or the code relied on the first call's `onChange`, `add()` or `remove()` after a second call. Also code that reads the input's `readOnly` after the call's `signal` aborted.
- **Write instead.** Keep the handle of the latest call. A form's reset after a second call puts back the chips the second call found.
- **Left alone.** One call per box works as before. The chips stay on abort, each with its Remove and hidden input, so the form still sends them.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/tokens`.
- **Check.** Fill a tag field to its limit, then leave the screen and come back. The field shows its chips and takes one more only once one is removed.
- **Page templates.** None changed.

### `enhanceConfirm` writes nothing under a signal that has already aborted

- **Before and now.** `enhanceConfirm` under a `signal` that had already aborted set the button's `data-cp-confirm`, gave a fixed button its hidden cell of faces, and wrapped the words in their line. It now writes nothing, and its `run` resolves `false` as before.
- **Why.** A fragment the page has already left is enhanced under an aborted signal, and its markup should stay as the server wrote it.
- **Search for.** `enhanceConfirm(` called with a signal that may have aborted, followed by code that reads `data-cp-confirm` or the `[data-part="faces"]` cell.
- **Write instead.** Call it under a live signal.
- **Left alone.** A call under a live signal works as before.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/confirm`.
- **Check.** None by hand: an app calls it under the live page's signal.
- **Page templates.** None changed.

### A second `enhanceConfirm` on one button replaces the first

- **Before and now.** A second `enhanceConfirm` on the same button gave a fixed button a second hidden cell of faces, and both handles ran their cycles on the one button. Now the second call ends the first, as its `signal` would, so the first handle's `run` resolves `false`. Aborting the `signal` now also takes back the button's `data-cp-confirm` and a fixed button's hidden cell, besides putting it back at rest.
- **Why.** A page that replaces a fragment on every live update enhances the same button again, and one button runs one cycle at a time.
- **Search for.** `enhanceConfirm(` in TypeScript and JavaScript, where two calls share one button, or code that calls `run` on the first handle after a second call. Also code or CSS that reads `data-cp-confirm` after the call's `signal` aborted.
- **Write instead.** Keep the handle of the latest call.
- **Left alone.** One call per button works as before.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/confirm`.
- **Check.** Press Save twice in a row. The button turns busy, then "Saved", once for each press, at the same width.
- **Page templates.** None changed.

### `enhanceOutcome` writes nothing under a signal that has already aborted

- **Before and now.** `enhanceOutcome` under a `signal` that had already aborted laid out its Retry, its Check status and its act offered again in the cell, and set the button's `data-cp-confirm` and hidden cell. It now writes nothing, and its handle's calls do nothing, as they did.
- **Why.** A row the page has already left is enhanced under an aborted signal, and its cell should stay as the server wrote it.
- **Search for.** `enhanceOutcome(` called with a signal that may have aborted, followed by code that reads the cell's Retry.
- **Write instead.** Call it under a live signal.
- **Left alone.** A call under a live signal works as before.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/outcome`.
- **Check.** None by hand: an app calls it under the live page's signal.
- **Page templates.** None changed.

### A second `enhanceOutcome` on one button replaces the first

- **Before and now.** A second `enhanceOutcome` on the same button laid out a second Retry and a second set of controls in the cell, and one press ran both calls' `run`. Now the second call ends the first, as its `signal` would, and lays the cell out anew. The first handle's calls do nothing. Aborting the `signal` now also takes back what the cell made: its line, its link and every control besides the button, which is on show again.
- **Why.** A page that replaces a fragment on every live update enhances the same button again, and one press should run the action once.
- **Search for.** `enhanceOutcome(` in TypeScript and JavaScript, where two calls share one button, or code that moves the cell through the first handle after a second call. Also code that reads the cell's line or Retry after the call's `signal` aborted.
- **Write instead.** Keep the handle of the latest call, and move the cell through it from the app's record.
- **Left alone.** One call per button works as before.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/outcome`.
- **Check.** Press Download on a row, then let a live update redraw the table. The press runs once, and the cell holds one Retry when it fails.
- **Page templates.** None changed.

### A second `enhanceHeldList` on one list replaces the first

- **Before and now.** A second `enhanceHeldList` on the same list left the first running: its held rows and its offer stayed, and the second call read the first's `overflow-anchor: none` as the list's own, so ending it left the list's served anchoring lost. Now the second call ends the first, as its `signal` would: the first's offer goes, and a change through its handle runs at once.
- **Why.** A page that replaces a fragment on every live update enhances the same list again, and one list shows one offer.
- **Search for.** `enhanceHeldList(` in TypeScript and JavaScript, where two calls share one list, or code that sends changes through the first handle after a second call.
- **Write instead.** Keep the handle of the latest call and send every change through it.
- **Left alone.** One call per list works as before.
- **Apps affected.** None known. No app's default branch imports `@cplieger/ui/held-list`.
- **Check.** With a log open and scrolled, let new rows arrive, then let a live update redraw the screen. One "newer rows" offer shows.
- **Page templates.** None changed.

## A context menu takes a required `touch`, and leaves links and fields to the browser

- **Before and now.** `enhanceContextMenu(zone, menu, { onOpen, onSelect, hold, signal })` opened the menu on a right click and on a touch or a pen held still for `hold` ms. It cancelled every `contextmenu` in the zone, a link's and a field's included, and marked the zone `data-cp-context`. By its code it could open twice on one press in Chromium on Android, once at the browser's touch `contextmenu` and again at its own timer. Now `touch` is required. `"hold"` keeps that row gesture for a finger. `"release"` opens the menu at the lift of a still press strictly longer than `hold` that the browser did not take for a selection, a scroll or a drag. It sets no timer and no mark, and cancels no selection. A call without `touch`, or with another value, throws a `TypeError` and binds nothing. In both modes a press on a link or an editable field keeps the browser's menu, and the new `decline(press)` lets the host refuse a press, given as a `ContextPress`. One press opens the menu once, and the menu key opens it at the focused element's box. A pen opens it with its barrel button, and under `"hold"` also with a long press where the browser sends one, as Chromium does. `PRESS_SLOP_PX` and `isStill(dx, dy)` are the rule for a still press: at most 10 CSS pixels on each axis.
- **Why.** Some zones hold text a person selects or items a person drags, such as a terminal's output or a tab strip. Such a zone needs the browser's selection, its link menu and its long press kept, and a menu only for a press none of them took. Under the row gesture alone each such app wrote its own touch rule, lift-click swallow and `contextmenu` cancel beside the menu.
- **Search for.** `enhanceContextMenu(` in TypeScript, JavaScript and tests, and in a zone that will call it, the app's own long-press rule, the click it swallows after a menu, and its `contextmenu` cancel.
- **Write instead.** Add `touch: "hold"` to a list of rows and `touch: "release"` to a zone of selectable or draggable content. A press the app claims itself returns true from `decline`. A host that tells a tap from a press in the same zone imports `isStill` and passes its longest tap as `hold`, then deletes its own rule, swallow and cancel.
- **Left alone.** A call without `touch` throws a `TypeError`. A right click on a link or in a field shows the browser's menu where it showed the app's. A pen held still opens the menu only under `"hold"`, where the browser sends a long press for it.
- **Apps affected.** None known. No app outside ui calls `enhanceContextMenu` on its default branch.
- **Check.** On the overlays page's Context menu card, a right click on a row opens the menu once, and on a phone a finger held still on a row opens it once.
- **Page templates.** None changed.

## `@cplieger/ui/attention` shows a count outside the page, in place of an app's own title, badge and icon code

- **Before and now.** ui drew nothing outside the page, so an app that showed a count in the tab's title, on the installed app's badge or as a tab icon variant wrote that code itself. Now `createAttention(options)` from the new [`@cplieger/ui/attention`](feedback/attention.md) returns `{ report, resync }`: `report({ count, icon })` writes the mark `"(N) "` first in the title, the count to the badge as a number, and the icon variant to each `link[rel~="icon"]`, skipping `apple-touch-icon`. Badge writes within one task are one, and the badge is written again on `pageshow`, `focus`, a return to visible and `resync()`. `pagehide` puts the title and icons back and leaves the badge, and the signal's abort puts them back and clears it.
- **Why.** Two copies drifted: one wrote the badge again on the page's lifecycle and the other only when its caller asked, so an OS that dropped a write kept a stale badge. Both rewrote a `favicon` file name, which a webbundle app never serves, so ui rewrites no name and the app passes its own mapping.
- **Search for.** `setAppBadge`, `clearAppBadge`, a `"(N) "` title prefix written with `document.title`, an href rewrite of a `favicon-` name, and the module around them, such as `createAttention`, `browserAttentionSinks`, `iconVariantHref` and `titleMarkFor`, with its tests, in TypeScript, JavaScript and tests.
- **Write instead.** Delete the module and its tests, and make one `createAttention({ title?, icon?, signal })` per page, then call `report({ count, icon })` where the app rendered its count, and `resync()` where it re-asserted the badge itself. A host that owns `document.title` passes its own `title` writer, which gets the mark. An app that serves `favicon-<variant>` files passes its rewrite as `icon`, returning `null` for a link whose name does not start with `favicon`, as [Mapping the icon](feedback/attention.md#mapping-the-icon) shows.
- **Left alone.** An app's own title, badge and icon code keeps working as it did. Two writers on one page, the app's and ui's, write over each other.
- **Apps affected.** marotte: `createAttention` and `browserAttentionEnv` in `static-src/attention.ts` move to ui's, passing its `favicon-<variant>` rewrite as `icon`, and its cue and severity fold stays its own. web-terminal-ui: the rendering in `src/kernel/attention.ts` moves to ui's, passing its own `title` writer and its `favicon-<variant>` rewrite, once it depends on `@cplieger/ui`. Its tab cue fold stays its own.
- **Check.** On the navigation page's Outside the page card, Add one puts `"(1) "` first in the tab's title, the switch turns the tab icon to the variant, and Clear takes both away.
- **Page templates.** None changed.

## `@cplieger/ui/keyed-list` needs `@cplieger/reactive`

- **Before and now.** `@cplieger/ui/keyed-list` carried its own copy of the rule that keeps a reordered row's focus. Now it imports that rule from `@cplieger/reactive/dom`, and `@cplieger/reactive` 3.0.0-dev.6 or later is an optional peer of ui. npm does not install an optional peer, so an app that imports `@cplieger/ui/keyed-list` lists `@cplieger/reactive` in its own `dependencies`. A later change adds thirteen subpaths and a higher floor: [Thirteen more subpaths need `@cplieger/reactive`](#thirteen-more-subpaths-need-cpliegerreactive). A keyed list inside a shadow root now also keeps its focused row in place on a reorder.
- **Why.** reactive's keyed rendering and ui's keyed list keep focus through a reorder by the same rule, so one copy serves both, and a fix to it reaches both.
- **Search for.** `@cplieger/ui/keyed-list` in TypeScript and JavaScript, in an app whose `package.json` lists no `@cplieger/reactive`.
- **Write instead.** `npm install @cplieger/reactive@^3.0.0-dev.6`, beside ui.
- **Left alone.** The app's build fails to resolve `@cplieger/reactive/dom`, naming the package.
- **Apps affected.** None known: no local clone outside ui imports `@cplieger/ui/keyed-list`.
- **Check.** The app builds, and `npm ls @cplieger/reactive` lists one copy.
- **Page templates.** None.

## A series keeps its colour by its key, not its place in the frame

- **Before and now.** A series, a pie's slice or a treemap's group without a `slot` in `mark.keys` took its place in the frame plus 1, so when a live frame gained or lost a series, every series after it changed colour. Now a `slot` an entry names is its key's alone, the entries without one take the lowest slots left in the list's order, whether or not the frame holds their key, and a key no entry lists takes the lowest slot no entry and no series before it holds. `mark.keys` with more than nine entries, or two entries naming one `slot`, is a `RangeError` at the spec check, whatever the frame holds, outside a dot mark and a treemap's one level, whose parts may share a slot and number more than nine. A treemap's list is checked whenever its frame holds `groups`. `facets` now takes a required `by`, `"series"` or `"category"`, and a panel that does not hold the declared form is a `TypeError` naming `facets.by`. The form is no longer read from the frames, so a live grid that drops to one panel keeps its colours. Under `by: "series"` each panel draws alone, so its entries may share a slot and number more than nine. A key that finds no slot left on a refresh draws in the overflow colour, `--cp-series-overflow` (the muted ink), with the overflow swatch in the legend and its name in the summary through the new `overflow(names)` word, where a tenth series without a slot was a `RangeError`. A panel under `facets.by: "series"` still takes its entry's `slot` or 1.
- **Why.** A category keeps one colour across refreshes, such as a 5xx series that is absent until the first 5xx, so a reader never sees 4xx take 5xx's colour.
- **Search for.** `mark.keys` or `keys:` in chart specs, in TypeScript and JavaScript, whose entries are not in the frame's series order, list keys the frame may not hold, name a `slot` only for some keys, list more than nine keys, or give two keys one `slot`. Also every `facets:` object.
- **Write instead.** One entry per key the frame may send, at most nine, in the order their colours should be taken, with a `slot` only where a key must have a given colour and no slot named twice. Every `facets` gains `by: "series"` (a panel per series) or `by: "category"` (every panel the same series). An app that rewords the chart adds `overflow(names)` to its `words`.
- **Left alone.** A chart with no `mark.keys`, or whose entries list exactly the frame's keys in its order with no `slot` or a `slot` on each, draws as before. Otherwise a series may take another slot, and a series past the ninth slot left draws grey and is named in the summary.
- **Apps affected.** None known. No app outside ui draws a chart on its default branch.
- **Check.** The charts page draws every chart in its earlier colours.

## `@cplieger/ui/splitter` sizes two panes, in place of an app's own handle

- **Before and now.** ui had no handle between two panes, so an app that let the person size a sidebar or a docked panel wrote its own separator, its drag and its keys. Now `enhanceSplitter(handle, options)` from the new [`@cplieger/ui/splitter`](layout/splitter.md) makes the handle a focusable `role="separator"` with the primary pane's size and range, and `.cp-splitter` draws it. A drag starts after 8px of travel, so a tap commits nothing, and the handle carries `data-cp-dragging` from then until the release or the cancel. A held arrow key commits once, on its release or on blur. The arrows, Home and End move it, Enter closes and restores a pane when `collapse` is set, and a drag past a pane's minimum by `grace` closes it. The app keeps sizing the panes in `onMove` and storing the size in `onCommit`.
- **Why.** Two apps drew the same widget twice and disagreed on what a person notices: whether a tap stores a size, whether a held key writes one record per repeat, whether a lost pointer capture ends the drag, and which keys move it. Neither had Enter, which the [Window Splitter](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/) pattern lists.
- **Search for.** An app's own separator code in TypeScript, JavaScript and tests: `role="separator"` or `setAttribute("role", "separator")` with `aria-valuenow`, a `pointerdown` that resizes a pane, and the module around it, such as `attachSplitter` or `createSplitHandle`, with its tests.
- **Write instead.** Delete the module and its tests, put `aria-label` and `aria-controls` naming the primary pane on the handle, and call `enhanceSplitter` with the same limits, sizing and store:
  - `axis` and `direction` become `orientation` and `primary`: an x-axis handle that grows its pane rightwards is `orientation: "vertical", primary: "before"`, and a y-axis handle on the top edge of a panel docked at the bottom, which grows it upwards, is `orientation: "horizontal", primary: "after"`.
  - `measure` is `size`, `apply` is `onMove`, which clamps no more since the size arrives clamped, except past a `collapse` grace, where it can reach 0 or pass the maximum, and `commit` is `onCommit`. A guard in the commit that kept a tap from storing a size is gone. Keep only what the app itself decides, such as a size the window's clamp forced.
  - Grow and shrink keys and a Home and End switch are gone: the orientation's arrows, Home and End always move it, the way the arrow points. `step` is a number read at each press, and its default is the root font size.
  - A once-per-frame or every-move switch is gone: `onMove` runs at most once per animation frame. A host that throttles heavier work of its own, such as a terminal's resize, keeps that throttle in `onMove`.
  - `onDragStart` and `onDragEnd` that set a class to hold a transition still or block selection become a rule on `[data-cp-dragging]`, such as `.app:has(> .cp-splitter[data-cp-dragging]) .panel { transition: none; }`.
  - A call that rewrote the aria values, such as `syncAria(size)`, is `refresh()`, which reads `size()` itself.
  - A grace past a pane's minimum that closed it on release is `collapse: { grace, onCollapse }`, where `onCollapse(pane)` closes the pane and returns `true`, or returns `false` to refuse. A pane it dims while a release would close it reads `[data-cp-collapsing="primary"]` or `"secondary"` on the handle.
  - A handle the app draws itself leaves `.cp-splitter` off and keeps `touch-action: none` on the handle, or a touch drag pans the page and cancels. One drawn by ui takes it, in place of the app's own cursor, hit area and line.
- **Left alone.** An app's own handle keeps working as it did and keeps its own rules.
- **Apps affected.** marotte: the Shell panel's top edge and the sidebar's edge each move to `enhanceSplitter`. web-terminal-ui: its split handle keeps creating its element and painting its faces, and calls `enhanceSplitter` with `primary: "before"`, its limits from its minimum pane width, `collapse` with its grace and its close, and `valueText` saying the share in percent, once it depends on `@cplieger/ui`.
- **Check.** On the layouts page's Splitter card, a tap on the line moves nothing, a drag sizes the side, and Enter closes it and brings it back.
- **Page templates.** None changed.

## The design pages are an inventory and guides in `docs/guide/`

- **Before and now.** `docs/design-components.md` is `docs/guide/inventory.md`, which lists every element by group with its pages and guide. `docs/design-account.md` is `docs/guide/screens.md`. `docs/design-patterns.md` "Lists", "Tables" and "Messages" are `docs/guide/lists.md`. `docs/design-patterns.md` "First run" and `docs/design-settings.md` "The page", "Saving", "Appearance" and "Words" are `docs/guide/layouts.md`, which also says which region of a screen holds what. `docs/design-patterns.md` "Language and direction" and "Words on screen" are `docs/guide/text.md`. "Not yet decided" is the inventory's last section. `docs/data/chart.md` "Choosing a chart" and the picks of `docs/design-patterns.md` "Charts" are `docs/guide/charts.md`, and the charts' drawing rules (zero baselines, five series to a stack, the duration ladder, a shared x) are `chart.md`'s "Drawing rules", "The duration ladder" and "Charts together". `docs/design-patterns.md` "Forms" is `docs/guide/forms.md` "A form", and `docs/design-settings.md` "Controls" is its "Settings controls". `docs/design-patterns.md` "Loading", "Notifications" and "Header status" are `docs/guide/status.md`, and its "Navigation and the URL" and "Tabs" are `docs/guide/navigation.md`. "Dialogs and sheets" is `docs/guide/overlays.md`, which also says which overlay a task takes. `docs/design-patterns.md` and `docs/design-settings.md` are gone. The guides `buttons.md`, `motion.md`, `surfaces.md` and `icons.md` are new, and an element's page no longer states a pick of its own, such as confirm's list of the questions to ask before an action, now in the buttons and overlays guides.
- **Why.** One inventory names every element, and one guide per group says which element does which job, so an element's page holds only its reference.
- **Search for.** `design-components.md`, `design-account.md`, `design-patterns.md` with any anchor, `design-settings.md` and `chart.md#choosing-a-chart` in an app's design docs, comments and links.
- **Write instead.** The page named above, under `node_modules/@cplieger/ui/docs/guide/`.
- **Left alone.** A link to a moved page or section opens nothing or the page's top.
- **Apps affected.** None known. One comment in a grelot web UI test names `design-components.md` ".cp-figure", which is now the inventory's "Charts and figures".
- **Check.** None on screen: no markup or style changed.
- **Page templates.** None changed. `templates/README.md` links the new pages.

## A notice's foot is one line, and a loading region's sentence is in `[data-part="body"]`

- **Before and now.** A `<small>` in a `.cp-notice` drew two ways. After reasons, and as a loading region's remedy, it was a 13px line in the tone's ink. Anywhere else, such as a banner's "Last seen" line, it was the browser's smaller size inline in the words' ink. Now a `<small>` that is the notice's own child or its body's child is its foot, always one block line at `--cp-text-xs` in the tone's 11th step. A loading region's failure notice holds its sentence and remedy in `[data-part="body"]`, as every notice the library writes, where it was `[data-part="text"]`. The header status's urgent banner without reasons puts its title and its foot in `[data-part="body"]`, the foot under the title.
- **Why.** The line under a notice's words says what the person can do about it, and it was drawn at two sizes depending on which module wrote the notice.
- **Search for.** `[data-part="text"]` or `data-part='text'` next to `data-cp-load-notice` or `.cp-notice` in app CSS, TypeScript, JavaScript and tests. Also a `<small>` an app puts inline among a notice's words.
- **Write instead.** `[data-cp-load-notice] > [data-part="body"]`. A `<small>` in a notice only for its foot, last in its body.
- **Left alone.** A `[data-part="text"]` rule or query on a loading region's notice matches nothing. An inline `<small>` in a notice's words moves onto its own line.
- **Apps affected.** None known. No app outside ui writes a `.cp-notice`.
- **Check.** The navigation page's header status banner without reasons shows its "Seen" line under its title, at the size of the banner with reasons beside it.
- **Page templates.** None changed.

## Popovers sit on their implicit anchor, and the combobox is the one filtered list

- **Before and now.** `installAnchors()` named each opener and its popover as a pair on every press, writing `anchor-name` and `position-anchor` inline, and `anchorTo`, `anchorOf`, `addAnchorName` and `removeAnchorName` named pairs by hand. Now a popover sits on its implicit anchor, the button whose `popovertarget` or `commandfor` opened it or the `source` passed to `showPopover({ source })`, and the four functions are gone. `installAnchors()` only gives focus back to the opener in Safari, and the library's own popovers do that without it. The tooltip writes no `--cp-tip-anchor`. The select panel and the palette run on the combobox: `enhanceCombobox` gains `filter` and `multiple`, marks the option the keys reach `data-cp-active`, and says its `empty` line to a screen reader as it shows. Library ids now all read `cp-<stem>-<n>`, one counter for the page: an account screen's `cp-account-<part>-<n>`, a panel heading's `cp-panel-heading-<n>` and an option's `cp-option-<n>` where it was `<listbox id>-opt-<n>`.
- **Why.** Every engine anchors a popover to its invoker and gives focus back to it on its own, so the names and the hand-written focus returns were a second copy of the platform. The select panel copied the combobox's keys and the palette's filter, and the three popups drew their no-match line and active option each their own way.
- **Search for.** `anchorTo(`, `anchorOf(`, `addAnchorName(`, `removeAnchorName(`, `--cp-tip-anchor` and `--cp-anchor-` in TypeScript, JavaScript, CSS and tests. Also tests or CSS that read a combobox's or palette's active option as `aria-selected="true"`. Also an app's own announcement of a combobox's `empty` line. Also ids matched by pattern, such as `-opt-`.
- **Write instead.** `popover.showPopover({ source: button })` for a popover your code opens, and the `source` of its `beforetoggle` or `toggle` event for the button that opened it. `[role="option"][data-cp-active]` for the active option.
- **Left alone.** An import of the removed functions fails to build. A `--cp-tip-anchor` or `--cp-anchor-<n>` rule matches nothing. An app that also announces the `empty` line says it twice.
- **Apps affected.** None known. No app outside ui calls the removed functions or reads `--cp-tip-anchor`.
- **Check.** The overlays page's menus, select panel and popconfirm open by the button pressed and give focus back to it in Safari. A select panel's filter that matches nothing says its line.
- **Page templates.** None changed.

## A chart, a share bar and a state history draw one `.cp-legend`

- **Before and now.** A chart's legend row was a `div.cp-cluster` of spans, a share bar's a `ul.cp-share-legend` whose linked entries were `a.cp-chip`, and a state history's a `div` of muted words after round dots. Now all three are one `ul.cp-legend.cp-cluster` with `role="list"` of `li` entries, each a chip of its `.cp-swatch`, its words in a `<bdi>` and an optional value. A linked share entry is the link pill, an `a.cp-filter-chip` in its row's `data-series` or `data-tone`, ending in the link mark. A state history's legend shows a chip per state in its tone with a square swatch. A plain share entry is as tall as the link pill, 26px under a mouse.
- **Why.** Three legends built three ways looked and acted differently, and the share legend's link was a second link pill beside `a.cp-filter-chip`.
- **Search for.** `cp-share-legend` in app CSS, TypeScript, JavaScript, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and tests. Also tests that read a chart's or a state history's `[data-part="legend"]` children as `span` or `div`, or a share legend link as `a.cp-chip`.
- **Write instead.** `.cp-legend` for the list, `.cp-legend > li > .cp-chip` for a plain entry and `.cp-legend a.cp-filter-chip` for a linked one.
- **Left alone.** A `.cp-share-legend` rule matches nothing.
- **Apps affected.** None known. No app outside ui builds a share bar or a state history, or styles a chart's legend row.
- **Check.** The data page's share bar ends each linked entry in the link mark, and its state history's legend shows tone chips.
- **Page templates.** None changed.

## Every in-flow surface is one line, and `--cp-chart-surface` is `--cp-surface`

- **Before and now.** A panel, a boxed list and a scroll region were a line with no fill, while a figure tile, an accordion, a list-detail's detail pane and a gate's panel drew the line on a raised fill. Now every in-flow surface is the line alone, so the four show the surface they sit on, and a chart in one takes that surface. The property that names the surface under an element, `--cp-chart-surface`, is `--cp-surface`, and every library rule that paints a surface still sets it.
- **Why.** An in-flow surface separates from its neighbour by a fill step or one line, never both ([Shape and depth](design.md#shape-and-depth)), so a figure tile beside a panel read as a raised card beside a flat one. The property names the surface under anything drawn on it, a meter's tick and a sticky foot as well as a chart, so it lost its chart prefix.
- **Search for.** `--cp-chart-surface` in app CSS, TypeScript, JavaScript, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and tests. Also app CSS or tests that read a `.cp-figure`, `.cp-accordion`, `.cp-detail` or `.cp-gate > .cp-panel` as the raised fill.
- **Write instead.** `--cp-surface: var(--cp-surface-raised)` beside `background: var(--cp-surface-raised)` on a container of the app's own that paints a surface.
- **Left alone.** A `--cp-chart-surface` write sets nothing the library reads, so a chart in that container draws its halos and outlines in the surface around it.
- **Apps affected.** None known. No app reads or writes `--cp-chart-surface`. Every app with a figure tile, an accordion or a list-detail, by look only.
- **Check.** The data page's figure tiles sit on the page's colour inside their line, as the panel beside them does.
- **Page templates.** None changed.

## Every measuring bar is one drawing, and a step track's current step holds a `<progress>`

- **Before and now.** The bars stood at two heights, two corners and two track colours: a meter and ranked bars 8px with 2px corners, a progress bar 8px and a bare `<progress>` and a step track 6px, all three round, a progress bar on its tone's 4th step, and a step track's current step a gradient to `--cp-track-at`, a percentage the app wrote through the CSSOM, with the percentage in its hidden words. Now every measuring bar is 8px (`--cp-bar-h`) with 2px corners (`--cp-radius-bar`) on the neutral fill, its value square inside it, and the share bar keeps its 24px with the same corners. A step track's current step holds a native `<progress max value aria-label>` before its name, which draws its bar. On the steps and the track alike, the current step says its state by `aria-current="step"` alone and a step to come says ", to come". The steps' " (current step)" words are gone.
- **Why.** One bar drawing beside another on a screen reads as one element. The native progress fills from the line's start in either direction and a screen reader hears its value, with no style the app writes, and a screen reader heard "current step" twice on the steps.
- **Search for.** `--cp-track-at` and `data-track-at` in TypeScript, JavaScript, HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and tests. Also a hidden word holding a percentage in a `.cp-track` step. Also " (current step)" in a `.cp-steps` step. Also tests that read a step track's `::before` gradient or a bar's 6px height.
- **Write instead.** `<li data-state="current" aria-current="step"><progress max="100" value="42" aria-label="Downloading"></progress>Downloading</li>`, setting the progress's `value` as the job moves. A step to come: `Check<span class="cp-visually-hidden">, to come</span>`.
- **Left alone.** A `--cp-track-at` write paints nothing, so a current step with no `<progress>` draws an empty bar, and `checkDOM` and the `no-inline-style` rule report the write. A " (current step)" word is still read, twice with `aria-current`.
- **Apps affected.** seadex-scout: its v3 work writes `--cp-track-at` in `no-custom-ui` tests. No other local clone reads it.
- **Check.** The data page's Step track: the current step fills from the line's start, and its bar is as tall as the done steps' and a meter's.
- **Page templates.** `gate-steps.html`: the current step's " (current step)" word is gone and a step to come says ", to come".

## A control's hover and press are one wash of its own ink

- **Before and now.** Each control wrote its own hover fill: a plain button stepped to `--cp-fill-hover`, a quiet one took `--cp-wash-hover`, a link pill `--cp-fill`, a toned link pill and a share bar's legend link `--cp-tone-4`, a chip's remove button an accent tint and a notice's plain button `--cp-tone-2`. An icon-only button pressed by `--cp-fill-active`, and a filter chip had no hover. Now `press.css` lays `--cp-wash-hover` over whatever a button, filter chip, link pill, chip remove or legend link paints, as a `background-image` layer, and an icon-only button presses by `--cp-wash-active` the same way. A solid fill steps along its tone instead: a primary button and a split button's parts to `--cp-tone-10`, a pressed filter chip to `--cp-accent-hover`. The two washes are now the element's own ink (`currentcolor`) at 10% and 16%, no longer always `--cp-ink`. A hover shows at once, where the fill faded in over 90ms. `--cp-fill-active` is gone.
- **Why.** One layer draws the step for every control, so it holds on any fill or surface: a plain button's hover was 1.08:1 off its rest, a notice button's 1.01:1 in dark, and a link pill's 1.07:1 on the sunken surface.
- **Search for.** `--cp-fill-active` in CSS and tests. Also app rules that set `background` on `.cp-button:hover` or `.cp-filter-chip:hover`. Also tests that read a hovered or pressed control's `backgroundColor`. Also `--cp-wash-hover` or `--cp-wash-active` read on an element whose ink is not `--cp-ink`.
- **Write instead.** `--cp-wash-active` for a pressed fill. A hover of an app's own control: `background-image: linear-gradient(var(--cp-wash-hover) 0 0)`. A test reads `backgroundImage` for a hover or an icon-only press.
- **Left alone.** A rule reading `--cp-fill-active` paints nothing. An app's own hover `background` shorthand on a ui control still wins, and clears the wash.
- **Apps affected.** None known: no local clone outside ui reads `--cp-fill-active` or either wash.
- **Check.** Under a mouse, a plain button, a filter chip and the remove button of a chip each darken a step. A notice's Retry shows its hover in both themes.
- **Page templates.** None.

## `@cplieger/ui/disclosure` is gone: the stylesheet glides every `<details>`

- **Before and now.** `enhanceDisclosure()` glided a `<details>` in script, `groupDisclosures()` regrouped sections at run time and `glideShow()` glided an element in or out. A section gliding shut carried `data-cp-closing`, and a group was kept under `data-cp-group` in place of its `name`. Now the stylesheet glides every `<details>` with no call, on the medium length and the ease-out curve, a group is the native `name`, and the table's detail row and batch bar glide by `table.css` alone. Firefox 159 opens and shuts a section at once, and WebKit 27.2 shuts one at once.
- **Why.** One CSS glide moves every height on the motion tokens, so the three script glides, at 240, 240 and 220ms, and their group bookkeeping go.
- **Search for.** `@cplieger/ui/disclosure`, `enhanceDisclosure`, `groupDisclosures`, `glideShow`, `DisclosureOptions`, and `data-cp-closing` or `data-cp-group` on a `<details>`, in TypeScript, JavaScript, CSS and tests.
- **Write instead.** Nothing for a section: delete the call. To regroup sections, write their `name`, or an empty one to let each open on its own. To show or hide a bar, set its `hidden`. A rule or test reading `[data-cp-closing]` on a `<details>` reads `[open]`.
- **Left alone.** An import of `@cplieger/ui/disclosure` fails to resolve.
- **Apps affected.** None known: no local clone outside ui imports `@cplieger/ui/disclosure`.
- **Check.** Press a section's summary in Chromium: it glides open, and shut on a second press.
- **Page templates.** None.

## Every link a person did not write passes one gate, `@cplieger/ui/link`

### A markdown link with user info, an embedded control or a backslash renders as text

- **Before and now.** The markdown renderer deleted every C0 control in a destination, a tab or a newline included, read a backslash as a slash, so `\\host` and `https:\\host` linked to `https://host/`, and kept a user name or password, so `https://github.com@evil.example/` linked to evil.example. Now every `href` and `src` goes through `gate` from the new [`@cplieger/ui/link`](content/link.md), with `mailto: true`. Once its surrounding whitespace and C0 controls are trimmed, a destination holding a C0 or C1 control, a bidi control or a backslash anywhere, or an `@` before the host, an empty user info such as `https://@evil.example/` or `//:@evil.example/` included, is refused: a link's words render as plain text with no `href`, and an image gets no `src`.
- **Why.** The URL parser deletes a tab or newline and reads a backslash as a slash, so the host the browser opens can differ from the one a reader sees, and a user name before the host reads as that host. The same gate judges a link in markdown and one in code that renders none.
- **Search for.** Tests and fixtures that expect an `href` for a destination with `\\`, `https:\\`, a tab, a newline, a bidi control or an `@` before the host, and an app's own check on a URL before it becomes an `href`, such as a scheme regex, in TypeScript, JavaScript and tests.
- **Write instead.** A link written with `https://` and forward slashes. For a URL that does not come through markdown, `gate(url)` from `@cplieger/ui/link`, writing its answer's `url.href` into the attribute.
- **Left alone.** Such a link reads as its words in body text, and a test pinned to its old `href` fails.
- **Apps affected.** marotte, whose chat answers and document views render through the markdown renderer: such a link in an answer now reads as text. Its tests pin none of these shapes.
- **Check.** Render `[docs](https://github.com@evil.example/)` and `[docs](\\evil.example)`: both read as plain text with no link.
- **Page templates.** None.

### `mountUsers`' `invitePath` is judged by the gate

- **Before and now.** `mountUsers` threw a `RangeError` at mount for an `invitePath` that read as no URL, saying "is not a URL", or that led off this page's origin. Now it throws for every path `gate` refuses against this page, which adds a backslash, a control, a bidi control, an empty user info such as `//@app.example/invite` and a `.` or `..` segment, and every refusal says "is not a page of this app". A protocol-relative path such as `//app.example/invite` reads as `https:`, so it throws on a page served over plain HTTP and passes over HTTPS.
- **Why.** The invite link is a destination like any other, so the one gate judges it.
- **Search for.** An `invitePath` passed to `mountUsers`, and tests that read "is not a URL", in TypeScript, JavaScript and tests.
- **Write instead.** A path on this app with no `.` or `..` segment, such as `/invite`.
- **Left alone.** A path the gate refuses throws at mount, so the users screen does not draw.
- **Apps affected.** None known: no local clone outside ui passes `invitePath` or mounts the account screens.
- **Check.** Open Users and issue an invite: its link opens the app's invite page.
- **Page templates.** None.

### `https_origin` is judged by the gate

- **Before and now.** Over plain HTTP the account screens link "Open the app over HTTPS" to `state()`'s `https_origin` when it is a bare `https:` origin. An origin holding a backslash, a tab or a newline, such as `https:\\tracker.example`, was read through them and linked, and so was an empty user info, such as `https://@tracker.example`. Now both link nowhere. Two shapes the old check refused now link: `//tracker.example`, which the gate reads as `https:`, and an origin wrapped in Unicode whitespace such as U+00A0, which the gate trims. Both link to `https://tracker.example`.
- **Why.** A server's answer is a destination like any other, so the one gate judges it.
- **Search for.** The `https_origin` the app's server is configured with, and tests that set it.
- **Write instead.** The origin alone, `https://host` or `https://host:port`.
- **Left alone.** An `https_origin` the gate refuses draws "This app needs HTTPS." with no link.
- **Apps affected.** None known: no local clone outside ui mounts the account screens.
- **Check.** Open the sign-in page over plain HTTP: the "over HTTPS" link opens the app's HTTPS address.
- **Page templates.** None.

## A popconfirm and a select panel are panel popovers

- **Before and now.** A popconfirm was a `.cp-popover[data-variant="confirm"]` and a select panel a `.cp-popover.cp-select-panel`, each drawing its own box beside a panel's. Now both are a `.cp-popover[data-variant="panel"]`, the one popover of controls, with their class for what they change: `class="cp-popover cp-popconfirm" data-variant="panel"` and `class="cp-popover cp-select-panel" data-variant="panel"`. Their sizes and insets are the same. Like every panel, they now scroll inside `min(36rem, 100dvh - 5rem)` once taller than that.
- **Why.** One rule draws every popover of controls, its box, its closed state and its form's layout, so a confirmation or a select panel no longer leaves the window where a panel scrolls.
- **Search for.** `data-variant="confirm"` on a `.cp-popover`, and `cp-select-panel`, in HTML, TypeScript, JavaScript, tests and the Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`).
- **Write instead.** `<div class="cp-popover cp-popconfirm" data-variant="panel" popover>` for a popconfirm, and `data-variant="panel"` added to a select panel's `<div class="cp-popover cp-select-panel">`.
- **Left alone.** An old popconfirm is drawn as a plain popover: as wide as its words, at a menu's 4px inset, its question at the body size with a paragraph's margins. An old select panel keeps its inset but loses its width and its parts' gap.
- **Apps affected.** None known: no local clone outside ui writes a popconfirm or a select panel.
- **Check.** Press a button that opens a popconfirm: the question and its two answers sit in a 16rem box, and the box is gone once closed.
- **Page templates.** None.

## Every size is written by `bytes`

### `fileSize` is gone: a file field and the markdown cut line write sizes with `bytes`

- **Before and now.** `fileSize(n)` from `@cplieger/ui/file` wrote a size as "12 KB" or "4.2 MB", counting 1,024 bytes a kilobyte, in the browser's language, and the markdown renderer's cut line wrote its limit as "1 MB" by its own formatter. Now both write through [`bytes`](core/format.md) from `@cplieger/ui/format` in binary units and the page's language: a file row reads "12.0 KiB", the refusal "Files over 4.0 MiB cannot be added.", and the cut line "The text stops here, after its first 1.0 MiB." `bytes` itself now writes whole bytes in the locale's full word, "999 bytes" where it wrote "999 byte".
- **Why.** One writer names a size one way across the kit: the file field wrote "KB" where the markdown line wrote "kB" for the same 1,024 bytes, and neither followed the page's `lang`.
- **Search for.** `fileSize` in TypeScript, JavaScript and tests. Also tests or snapshots that read a file row's size, a file field's refusal or a `[data-cp-truncated]` line's text. Also a test of `bytes` under 1,000 bytes.
- **Write instead.** `bytes(n, "binary")` from `@cplieger/ui/format` for a size shown beside a file field, so it reads as the field's rows do.
- **Left alone.** An import of `fileSize` fails to resolve. A test pinned to "KB", "MB" or "999 byte" fails.
- **Apps affected.** None known: no local clone outside ui imports `fileSize` or `@cplieger/ui/format`, or reads the cut line's text.
- **Check.** Choose a file in a file field: its size reads "KiB" or "MiB" with one decimal.
- **Page templates.** None.

## A loader in a field takes `data-size="ui"`

- **Before and now.** A `.cp-loader` placed first in a `.cp-tokens` was shrunk to the glass's 18px by the field, and a busy toast's loader to 20px by the toast. One placed in a `.cp-search` kept its full 28px over the 18px glass. Now `data-size="ui"` on the loader sets it at a control's glyph size, 18px with a 14px shape, every layer included. The fields only place it, and a toast writes it on its own busy loader, which is now 18px like the toast's glyph.
- **Why.** One rule sizes the loader, so every place that holds one draws it the same, the trio and a random loader's layers too, which the token field's rule missed.
- **Search for.** `cp-loader` in HTML, TypeScript, JavaScript, tests and the Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) inside a `.cp-tokens` or `.cp-search`. Also `cp-loader-pulse` and `cp-load-pulse` in tests.
- **Write instead.** `<span class="cp-loader" data-size="ui" aria-hidden="true"><span></span></span>` in the field's glass place. A test that reads the reduced-motion pulse by name reads `cp-busy-pulse`, the one keyframe the loader and a refreshing region's line now play.
- **Left alone.** A loader in a token field without the attribute is 28px and pushes the words 10px. In a search field it overlaps the field's start.
- **Apps affected.** None known: no local clone outside ui writes `cp-loader`.
- **Check.** Type in a token field that loads results: the loader sits where the glass was, the same size, and the words do not move.
- **Page templates.** None.

## A confirmation's icon is red only when its question is dangerous

### A confirmation's icon takes the dialog's `data-tone`

- **Before and now.** A `.cp-dialog[data-variant="confirm"]` drew its leading icon in the danger red whatever it asked. Now the icon is muted ink, and takes the dialog's `data-tone` when it has one. [ask](overlays/ask.md) with `tone: "danger"` writes `data-tone="danger"` on its dialog.
- **Why.** A question that is not dangerous, such as applying an unchecked change, no longer leads with a red warning while its answer is the plain primary.
- **Search for.** `data-variant="confirm"` on a `<dialog>` in the app's page markup and templates.
- **Write instead.** Add `data-tone="danger"` to the `<dialog>` of a confirmation that removes something or cannot be undone, beside its answer button's. The tone reaches every part inside the dialog that takes one, so a chip, a notice or a second primary button in its body with no `data-tone` of its own turns red too: give it its own `data-tone` to keep its colour.
- **Left alone.** A page-written danger confirmation's icon turns muted ink. Its red answer button is unchanged. Questions asked through `ask()` need nothing.
- **Apps affected.** None known: no local clone outside ui writes a confirmation dialog in its markup.
- **Check.** Open a removal's confirmation: its icon is red. Open an unchecked change's: its icon is grey.
- **Page templates.** None.

## A conversation is a list of cards, and the feed and the context panel are gone

### `@cplieger/ui/feed` and every `.cp-feed` class are gone: a conversation is a card list, newest first

- **Before and now.** A conversation was `ol.cp-feed` of `li.cp-feed-entry` items, oldest at the top, run by `enhanceFeed`, with `.cp-feed-head` for Show older above it and `.cp-feed-foot` holding the jump button and the composer below it. Now it is `ol.cp-list[data-surface="card"][data-lines="wrap"]`, newest first, each message a `div.cp-list-row` in an `li`: a text column of the author's link, an optional subject and the body as the markdown renderer's `.cp-prose`, and the time in the row's end. A day is a `li > .cp-list-heading` item, Show older is the list's `li.cp-list-foot`, and the composer is a form above the list. `enhanceHeldList(list, { edge: "start", arrive: "insert" })` keeps the reader's place as messages arrive, its `show()` is the old `toNewest()`, and `enhanceLoadMore` on the foot adds older pages. A message still sending or not sent carries a `.cp-state` in its end, `data-cp-state="busy"` or `"failed"`, with Retry as the row's action, in place of the entry's `data-state="sending"` or `"failed"`. Authors are named without "@".
- **Why.** A message is a row with sentences, so it takes the list's card surface, its wrap lines, its arrivals and its paging, and the feed's own copy of each goes. Newest first puts the latest message where the conversation opens.
- **Search for.** `@cplieger/ui/feed`, `enhanceFeed`, `FeedOptions`, `toNewest`, `cp-feed` (which also finds `.cp-feed-entry`, `.cp-feed-text`, `.cp-feed-day`, `.cp-feed-readers`, `.cp-feed-foot`, `.cp-feed-jump` and `.cp-feed-head`) and `data-state="sending"` or `"failed"` on an entry, in TypeScript, JavaScript, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), CSS and tests.
- **Write instead.** The list above, its messages in newest-first order, each day's heading before that day's newest message and `li.cp-since` below the oldest unread one. `data-own` on the person's own rows, which draw on the accent's wash.
- **Left alone.** The import fails to resolve, and `.cp-feed` markup draws as an unstyled list.
- **Apps affected.** None known: no local clone outside ui imports `./feed` or writes `.cp-feed`.
- **Check.** Open a conversation: the newest message is at the top as a card. Scroll into older messages, post from another session, and a line at the top counts the arrival without moving what you read.
- **Page templates.** None.

### `@cplieger/ui/context-panel` and `.cp-context` are gone: what surrounds a conversation is an accordion of one above it

- **Before and now.** `enhanceContextPanel` docked a `.cp-context-panel` as a column beside `.cp-context-main` once the box was 44rem wide, and folded it above below that. Now its sections, such as reservations and followers, are one shut `details` in a `div.cp-accordion` above the conversation, its summary the counts in words, such as "1 reservation, 4 followers", and each list in it a tight `.cp-stack`.
- **Why.** The column took a third of the width from the thread on a laptop, and what it holds is read now and then, so it opens on demand at every width.
- **Search for.** `@cplieger/ui/context-panel`, `enhanceContextPanel`, `cp-context-panel`, `cp-context-main` and `class="cp-context"`, in the same files as above.
- **Write instead.** `<div class="cp-accordion"><details><summary>1 reservation, 4 followers</summary>…</details></div>` before the composer.
- **Left alone.** The import fails to resolve, and the panel's markup draws as plain blocks beside or above the thread.
- **Apps affected.** None known: no local clone outside ui imports `./context-panel`.
- **Check.** Open a conversation at full width: the thread takes the whole width, and the shut summary above it opens the reservations and followers.
- **Page templates.** None.

### A read receipt is a glyph button that opens its panel at a press or a mouse's rest

- **Before and now.** A message's receipt was a worded quiet button, "Read by 3 of 5", opening a `.cp-feed-readers` popover. Now it is `button.cp-button[data-variant="quiet"][data-size="sm"][data-part="read"][data-read]` after the time, named by `aria-label="Read by 3 of 5"`, holding one glyph: `check` for `data-read="none"`, `check-check` for `"some"`, and for `"all"` the `check-check` in a `[data-part="mark"]`, which a row's end draws at its icon size in the accent. It is the `popovertarget` of a `.cp-popover[data-variant="panel"]` that `enhancePanel(panel, { hover: true })` opens on a press or a mouse's rest. `enhancePanel` now returns focus to the opener on Escape from inside the panel and on Tab past its end, the header status's panel too, and every panel popover scrolls inside `min(36rem, 100dvh - 5rem)`, a cap that was the header status panel's own.
- **Why.** The words squeezed a message's body on a phone, and the glyph is the receipt people know from chat apps, with who read it one rest away.
- **Search for.** `Read by` in a message's markup, `cp-feed-readers`, `enhancePanel(` calls whose panel a test expects to keep focus after Escape, and an app's own `max-block-size` on a panel popover, in TypeScript, JavaScript, templates, CSS and tests.
- **Write instead.** The receipt button above, `check-check` from the stylesheet's glyphs, and `hover: true` where a rest should open the panel.
- **Left alone.** A worded button still opens its panel, and squeezes the body on a phone as before.
- **Apps affected.** None known: no local clone outside ui writes a receipt or calls `enhancePanel`.
- **Check.** Rest the mouse on a receipt: its panel opens with focus left where it was. Press Escape after a press-opened panel, and focus is back on the receipt.
- **Page templates.** None.

## Live lists fade rows in and out, and add pages only at their end

### `enhanceHeldList`'s `jump` is gone, and a list can insert arrivals at its start

- **Before and now.** `jump` gave the held list the host's own button as its offer in place of the `.cp-list-pending` line. Now the line is the one offer, drawn on the accent's wash as the batch bar is and stacked under it in one sticky region, and `show()` does what its Show does without moving focus. `arrive: "insert"` puts an arrival in at once at either edge, following the edge while the reader is at it and counting it while they are away. `patch(apply)` runs a change to rows already in the list at once, whatever is held. `change(apply)`'s `apply` now receives `leave(row)`, which fades a row the reader sees before removing it. An arrival slides the rows below it down and fades in under `data-cp-added`.
- **Why.** One offer line keeps every held list the same to read and to test, and insert mode gives a conversation or a log its arrivals in place.
- **Search for.** `jump:` in an `enhanceHeldList` call and a button the app hid and showed for it, in TypeScript and JavaScript, and tests that read that button.
- **Write instead.** No `jump`. Call `show()` where the app's own control took the reader to the new rows.
- **Left alone.** A `jump` option fails the type check, and the app's button never shows.
- **Apps affected.** None known: no local clone outside ui calls `enhanceHeldList`.
- **Check.** Scroll into a held list's older rows and let one arrive: the count line sticks to the scroller's edge, and Show takes you to the new row.
- **Page templates.** None.

### `enhanceLoadMore`'s `edge` and `LoadMoreEdge` are gone: a page is added only at the end

- **Before and now.** `edge: "start"` put a page before a list's first row or a table's first body, from a button in `.cp-feed-head`. Now a page always goes at the end, from a button in a list's `li.cp-list-foot` or in a `div.cp-list-foot` after a table's panel, and the button's `data-cp-load-more` attribute, which held the edge, is empty. A newest-first list, such as a conversation, takes its older pages at its foot.
- **Why.** Once a conversation runs newest first, every list's older rows are at its end, and the start edge had no caller left.
- **Search for.** `edge:` in an `enhanceLoadMore` call, `LoadMoreEdge`, `.cp-feed-head`, and tests that read the button's `data-cp-load-more` value, in TypeScript, JavaScript, templates and tests.
- **Write instead.** The button in the list's foot, and no `edge`. A "Show newer" button at a table's start has no replacement.
- **Left alone.** `edge` and `LoadMoreEdge` fail the type check.
- **Apps affected.** None known: no local clone outside ui passes `edge`.
- **Check.** Press Show older at a conversation's foot: the older messages come in above it, and focus moves to the first one added.
- **Page templates.** None.

### A keyed list's rows fade out when their key leaves, and a row the person acted on can be pinned

- **Before and now.** A row whose key an `update()` left out went at once. Now a row in view fades out marked `data-cp-leaving` and `inert`, and is gone once its fade ends. One out of view, or any while the list is `aria-busy="true"`, goes at once. `pin(key, true)` keeps a row the person acted on, such as one showing its outcome, at its place through every update that leaves its key out, and `length` counts pinned rows. The default count words follow the list's `lang`, such as "1.234 of 5.000 titles" under `lang="de"`, with "1 title" in the singular and a no-break space before the noun.
- **Why.** A row that vanishes between two reads looks like a glitch, and a row the person just merged should not vanish before they see its outcome.
- **Search for.** Tests that count a keyed list's rows right after an `update()`, and a count that a test reads with an ordinary space, in TypeScript and JavaScript.
- **Write instead.** Count live rows with `:not([data-cp-leaving])`.
- **Left alone.** A test that counts every child sees the fading row until its fade ends.
- **Apps affected.** None known: no local clone outside ui calls `enhanceKeyedList`.
- **Check.** Remove a title from a long list's source while it is in view: its row fades and the rows below close up.
- **Page templates.** None.

## A kept block, an outcome's undo and the markdown table

### `markKept` marks any block, and its words read "As of 14:02"

- **Before and now.** `markKept(row, { from, reason })` marked a list or table row, and its line read "Kept from 14:02: Sonarr walk partial". Now it marks a row or any block an app keeps showing after its source stopped: a `.cp-track`, a compact track, a `.cp-facts`, a `.cp-meter` or the element holding a group of them, and a `.cp-figure`. `reason` is optional, the line reads "As of 14:02: Sonarr walk partial", or "As of 14:02" with no reason, and `words(time, reason?)` gets an optional reason. A block's kept line is its next sibling, a figure's its last child, and a page's own line there is taken over.
- **Why.** A figure, a meter or a step track can be as stale as a row, and "As of" says when the shown value is from without claiming it was kept on purpose.
- **Search for.** `Kept from` in tests and words, a `words` function for `markKept` that expects a reason, and hand-written kept lines beside blocks, in TypeScript, JavaScript and templates.
- **Write instead.** `markKept(block, { from })`, or with a reason. Pass `words` to keep other words.
- **Left alone.** A test that reads "Kept from" fails, and a `words` function typed with a required reason fails the type check.
- **Apps affected.** None known: no local clone outside ui calls `markKept`.
- **Check.** Mark a figure kept: its number goes muted over "As of 14:02", or the app's own words.
- **Page templates.** None.

### `OutcomeResult.href` is optional, and `undo` takes a row action back

- **Before and now.** An outcome's result was always a link to what the action made. Now `href` is optional: words without it are a `.cp-state[data-cp-state="done"]` in the success tone. `undo(signal)` on the result adds a quiet Undo after the words, run through the cell's busy cycle, which brings the action's button back once it resolves. A rejection shows its sentence above Undo, offered again, under the result's link when it has one, by default `Couldn't undo. The action still holds.`. `OutcomeWords` gains `undo`, `undoing` and `undoFailed`, and the outcome's link is now the cell's first child.
- **Why.** A row action such as Mute makes nothing to link to, and the person should be able to take it back where they took it.
- **Search for.** Tests that find an outcome's link as the cell's last child, and `href: ""` or a dummy link passed for an action that made nothing, in TypeScript and JavaScript.
- **Write instead.** Leave out `href` where nothing was made. Pass `undo` where the app can take the action back.
- **Left alone.** Results with an `href` settle as before.
- **Apps affected.** None known: no local clone outside ui calls `enhanceOutcome`.
- **Check.** Run a row action that passes `undo`: its words show above a quiet Undo, and Undo brings the action's button back.
- **Page templates.** None.

### The markdown renderer writes `table.cp-table`, so a `.cp-prose table` rule no longer matches

- **Before and now.** A markdown table was a plain `table` styled by `.cp-prose`'s own table rules. Now it is a `table.cp-table` in its `.cp-table-scroll`, drawn as the data table is, with `data-col="num"` on a column of numbers alone (a figure grouped in threes with one decimal mark, never a version or an address). `data-align`, `data-cp-wrap` and `data-cp-line` are `.cp-table` rules, and `.cp-table` sets the UI leading. A table in `.cp-table-scroll` is as wide as its columns, with 4px block padding in its cells. `.cp-prose` blocks are at least 1em apart.
- **Why.** One table look everywhere, and a paragraph gap that meets the 2.5 times spacing Understanding 1.4.8 describes.
- **Search for.** `.cp-prose table`, `.cp-prose th` and `.cp-prose td` in the app's CSS, and tests that read a rendered table's class.
- **Write instead.** Style it as a `.cp-table`, or drop the rule.
- **Left alone.** The app's `.cp-prose table` rule no longer matches.
- **Apps affected.** None known: no local clone outside ui styles `.cp-prose table`.
- **Check.** Render a markdown table: its header is small and muted, its number columns end-aligned, as a data table's are.
- **Page templates.** None.

### A row's primary action beside its ⋯ menu, and `onSelect` hears the opener

- **Before and now.** `MenuOptions.onSelect(item)` heard the chosen item, and `onOpen` was `ContextMenuOptions`' own. Now `onSelect(item, opener)` hears the button that opened the menu too, `onOpen(opener)` is a `MenuOptions` field that `enhanceMenu` runs before the menu shows, and a row's `[data-part="primary"]` beside its ⋯, a button, a link or a `.cp-split`, is hidden under 30rem of a `.cp-list` (a container named `cp-actions`) or a table's flush panel, where the menu draws a copy of it first. A primary whose confirm cycle is busy or done shows at every width.
- **Why.** One menu serves every row, so it needs to know which row opened it, and a phone row keeps its title's width.
- **Search for.** Rows that hide their primary under a media query of their own, and one menu per row made only to know the row, in TypeScript, JavaScript and CSS.
- **Write instead.** `data-part="primary"` on the row's main action, and one shared menu whose `onSelect` reads `opener`.
- **Left alone.** `onSelect(item)` still works. A row without `data-part="primary"` keeps its action at every width.
- **Apps affected.** None known: no local clone outside ui calls `enhanceMenu`.
- **Check.** Narrow a list of pull requests under 30rem: Merge goes from the row, and the ⋯ menu's first item is "Merge #482".
- **Page templates.** None.

## Smaller list changes with nothing to write

### Settings categories, the list and detail wash, tight stacks and a figure's badges

- **Before and now.** Settings categories drop their own row overrides and draw as a rail's control rows: 26px, 44px under a finger, 8px in from the edge, 1px apart. List and detail paints no wash of its own: a `.cp-table` row whose link has `aria-current="true"` takes the selected wash anywhere, and a plain table no longer does. A `ul` or `ol` `.cp-stack[data-gap="tight"]` has gap 0, so the lines inside one fact sit closer than two facts, while a `div` one keeps 4px. A figure's `.cp-cluster` of badges spans the chevron's column, so two badges share one line.
- **Why.** Each was a second copy of a rule the base list already has.
- **Search for.** An app's own CSS on `.cp-settings-nav` category rows, a list and detail's selected row, or a tight stack's gap.
- **Left alone.** The app's rule still applies on top.
- **Apps affected.** None known.
- **Check.** Open a settings page: its categories read as a rail's rows.
- **Page templates.** None.

## The theme repaints the browser's bar, and the frame clears a notch

webbundle `v1.0.0-dev.45` writes the head block into every shell: two `theme-color` metas, one per colour scheme, and a viewport meta with `viewport-fit=cover`. These steps fit an app to that head block. A page without webbundle's two metas, such as a page built another way, needs only the safe-area step.

### `applyTheme` writes the `theme-color` metas

- **Before and now.** Nothing in ui wrote a `theme-color` meta. Now `applyTheme`, `themeInitSnippet`'s script and every apply of a `createTheme` controller repaint webbundle's two metas, the one with `media="(prefers-color-scheme: light)"` and the one with `media="(prefers-color-scheme: dark)"`: a pinned theme writes its colour into both, and `system` gives each meta its own. The build's colours are kept in each meta's `data-cp-colour`. A page with any other set of `theme-color` metas is left alone. [Theme](core/theme.md#the-theme-color-metas) gives the rules.
- **Why.** The browser paints its bar from the meta whose media matches the OS, so a page pinned to Dark on a light OS showed a light bar over a dark header.
- **Search for.** In TypeScript and JavaScript, an app script that writes `meta[name="theme-color"]`, such as marotte's `static-src/theme-color.ts` and its calls from the prepaint steps and the theme toggle. Delete it. A prepaint `<script>` placed before `<meta charset>` in a shell (`*.html`, `*.gohtml`, `*.tmpl`), which webbundle's metas follow. Move it after. No CSS or `querySelector` string outside such a script names the metas.
- **Left alone.** The app's script and ui both write the metas, and the last one to run wins, so the bar can show the other theme after a toggle or an OS change. A prepaint script before the metas repaints nothing until the controller first applies, so the first paint shows the OS's bar.
- **Apps affected.** marotte.
- **Check.** On a light OS, pick Dark: the browser's title bar or a phone's status bar turns dark at once, and turns light again with Light.
- **Page templates.** None changed.

### The app computes its shell colours with `cp-shell-colours`

- **Before and now.** An app on webbundle had no way to get its header and page colours as hex from ui, so it wrote them by hand or read ui's CSS with its own code. ui now ships the `cp-shell-colours` command, which computes them from the app's seeds file with the same maths that draws the CSS. Add `cp-shell-colours <seeds.css> <theme-color.gen.json>` to the app's `system:sync` script, commit the file it writes, run `cp-shell-colours --check <seeds.css> <theme-color.gen.json>` in CI, and decode the file into `webbundle.Config.ThemeColor` in the bundle program. [The shell colours outside CSS](design-colour.md#the-shell-colours-outside-css) gives the seeds rules and the exit codes, and [App conventions](app-conventions.md#shell-colours) the lines.
- **Why.** The colours depend on the app's own brand and neutral seeds, which ui's own build never sees, and a second copy of the colour maths drifts from ui's CSS on every ladder change.
- **Search for.** In Go, a bundle program that computes or hard-codes the theme colours, such as marotte's `cmd/bundle/themecolor.go`, and its tests. Delete them. In TypeScript and JavaScript, a build define that carries a theme colour, such as marotte's `__THEME_COLOR_DARK__` and `__THEME_COLOR_LIGHT__`. The app's seeds: every `--cp-brand-*`, `--cp-accent-*` and `--cp-neutral-*` declaration goes in the one seeds file, directly under `:root`, which the command refuses otherwise with the file and line.
- **Left alone.** From webbundle `v1.0.0-dev.45`, a build whose `Config.ThemeColor` holds a value that is not `#rrggbb` fails, naming the field. Without `--check` in CI, a seed changed without a sync leaves the bar a colour off the header.
- **Apps affected.** Every app on webbundle. None builds with webbundle yet. marotte deletes `cmd/bundle/themecolor.go` when it moves.
- **Check.** `cp-shell-colours --check` exits 0 in CI, and the browser's bar under Light and Dark matches the header beside it.
- **Page templates.** None changed.

### The frame spends the side safe areas

- **Before and now.** Only the bottom bar read the platform's inset, with `env(safe-area-inset-bottom)`. Now `--cp-safe-left`, `--cp-safe-right` and `--cp-safe-bottom` on `:root` carry the insets, and the header, main, the status line, the rail, the bottom bar, the gate page, the skip link, the toast stack, a modal sheet and, under 40rem, every modal dialog spend them. With no bottom bar, the settings save bar, a docked list-and-detail detail and a docked context panel keep clear of `--cp-safe-bottom`, and the page's `scroll-padding-block-end` is that inset, so a held list's end line and a feed's foot pinned on the page rest above it. A gutter takes the larger of itself and the inset. A fixed offset adds the inset. Each token is `0px` where the browser has no inset, so a desktop page draws as before. [App frame](layout/app-frame.md#the-safe-areas) gives the rules.
- **Why.** webbundle's viewport meta carries `viewport-fit=cover`, so a page draws under a phone's notch and home indicator, and without the tokens a notched phone in landscape would cover the header's first control and the toasts' edge.
- **Search for.** In CSS, `env(safe-area-inset-left`, `env(safe-area-inset-right` and `env(safe-area-inset-bottom` in the app's own rules, and read `--cp-safe-left`, `--cp-safe-right` or `--cp-safe-bottom` instead. marotte's `static-src/css/` holds such rules. ui has no token for the top inset, so a rule that reads `env(safe-area-inset-top)` keeps it. An app's own element fixed to a side of the window adds the token to its offset, as in `right: calc(var(--cp-space-4) + var(--cp-safe-right))`. No TypeScript API, `querySelector` string or Go template names the tokens.
- **Left alone.** An app rule that reads `env()` keeps working, and one that clears no inset leaves a notched phone in landscape covering that element's edge. An app rule that adds `env()` to the padding of a region ui now pads clears the inset twice.
- **Apps affected.** marotte.
- **Check.** On an iPhone in landscape, the header's first control and the toasts clear the notch, and the bottom bar's items clear the home indicator.
- **Page templates.** None changed.

### A shell copied from a page template drops its viewport meta

- **Before and now.** A shell copied from `templates/*.html` kept the template's `<meta name="viewport">`. It now keeps its `<meta charset>` and drops the viewport meta, because webbundle writes the head block, with `viewport-fit=cover`, right after `<meta charset>` and refuses a shell that carries one.
- **Why.** One viewport meta, webbundle's, gives every page the same `viewport-fit=cover` the safe-area tokens rely on.
- **Search for.** `<meta name="viewport"` in the app's shells (`*.html`, `*.gohtml`, `*.tmpl`), and delete it.
- **Left alone.** webbundle's build fails, naming the meta.
- **Apps affected.** Every app on webbundle. None builds with webbundle yet.
- **Check.** The app builds, and its page's source has one viewport meta, webbundle's.
- **Page templates.** None changed: every template keeps its viewport meta for its standalone view from the installed package, and [Page templates](../templates/README.md) says to drop it when copying one.

## The account screens on @cplieger/access 1.0.0-dev.30

The account screens follow `@cplieger/access` 1.0.0-dev.30 and later. Its own steps are in access's `docs/migrating.md`, "Upgrading to v1.0.0-dev.30". This section needs that pin, since access 1.0.0-dev.30 removes `oidcSignInURL`, and its earlier clients have no `oidcStartSignIn`.

### Single sign-on sign-in starts with a POST

- **Before and now.** "Continue with Authelia", and "Sign in with Authelia" under `sso: "only"`, were links to `access.oidcSignInURL(client, next)`, a GET of `{oidcPrefix}/start/signin?redirect=…`. Each is now a button that calls `access.startOIDC(client, "signin", next)`, a POST of `{"redirect": next}` to `{oidcPrefix}/start/signin`, and goes to the `url` it answers. It reads "Opening…" and takes no second press while the start runs. A refused start says why above the form: `auth_oidc_unavailable` as the other starts word it, `auth_rate_limited` as the countdown that holds every button, and `auth_bad_request` reason `redirect_too_long` as "This page's address is too long for single sign-on to return to. Open the app's home page and sign in from there.". `SignInAccess` loses `oidcSignInURL` and gains `startOIDC(c, "signin", redirect?)`, `accountActions` gains `auth.sign_in_oidc`, and `AccountWords` gains `signIn.providerBusy` and `auth_bad_request.redirect_too_long`.
- **Why.** `@cplieger/access` 1.0.0-dev.30 answers a GET of the sign-in start with 405, and admits the POST only from the app's own origin, so a cross-site page can no longer begin a sign-in in the browser. It removes `oidcSignInURL`.
- **Search for.** In TypeScript and JavaScript, `oidcSignInURL` in an `access` object or a test double passed to `mountSignIn`, which takes `startOIDC` in its place. Also `auth.sign_in_oidc` in a runner or an action log filter. Also an app's own `AccountWords`, which needs the two new keys. In end-to-end tests, the provider's `a[href*="/start/signin"]`, now a `button`. In CSS and `querySelector` strings, an `a.cp-button` rule or lookup meant for the provider's link. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it, since the script builds the button.
- **Left alone.** An `access` object typed `SignInAccess` that carries `oidcSignInURL` and no `startOIDC` fails to compile, and so does a complete `AccountWords` without the two keys. One written in JavaScript draws the button, and pressing it says "The server could not do this. Try again in a moment.", since `startOIDC` is missing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** On the sign-in page, press "Continue with Authelia". The browser's network panel shows one POST to `/api/auth/oidc/start/signin`, then the provider's page opens.
- **Page templates.** None changed.

### A sign-in page the back/forward cache brings back opens afresh

- **Before and now.** Once the sign-in screen had handed on, to the app after a sign-in or to the provider by "Recover with Authelia" or a sign-in that links an identity, a page the browser's Back button brought back from the back/forward cache showed the screen as it was left, and none of its buttons did anything until a reload. The screen now opens its address afresh on such a `pageshow`: it calls the host's `navigate` with `location.href`, or `location.reload()` when the host gave none. "Continue with Authelia" hands on the same way now that it is a button.
- **Why.** A screen that handed on refuses every later press and read, so a second sign-in cannot make its own session, and the back/forward cache keeps it that way. A fresh load is what the page does when the browser does not cache it.
- **Search for.** A `navigate` passed to `mountSignIn`, which now also receives the sign-in page's own address and must load it. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A `navigate` that ignores an address it is already on leaves the restored screen as it was left.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Press "Continue with Authelia", then the browser's Back button on the provider's page. The sign-in page loads again and its buttons work.
- **Page templates.** None changed.

### A password sign-in the second-factor rule overtook asks for a fresh one

- **Before and now.** A password sign-in refused with `auth_second_factor_required` and no reason read "This account cannot finish signing in to this app. Ask an admin." in a danger notice. It now reads "This app now requires a second factor. Sign in again to use or set up one." in a warning notice, and the form keeps the username. `AccountWords` gains `signIn.secondFactorApplied`.
- **Why.** In `@cplieger/access` 1.0.0-dev.30 that refusal means the app turned the second-factor rule on while the sign-in ran, and the next sign-in asks for the second factor or its setup.
- **Search for.** An app's own `AccountWords`, which needs the new key. In end-to-end tests, "This account cannot finish signing in" after a password sign-in refused this way. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A complete `AccountWords` without the key fails to compile. Overrides through `wordsOf` need nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Start a password sign-in, turn on Require a second factor before the password is checked, then let it answer. The notice asks you to sign in again.
- **Page templates.** None changed.

### An owner's sign-in stays off when enabling it is refused

- **Before and now.** On Users, turning on "Can sign in" for an owner without a break-glass sign-in (a password, with an authenticator app or a recovery code when the app requires a second factor) was saved under `@cplieger/access` 1.0.0-dev.29. Access 1.0.0-dev.30 refuses it, which the screen showed by closing the dialog with the refusal in the page notice. Now the dialog stays open, the box is unchecked, and the refusal is the box's own error: "An owner needs a password, with an authenticator app or a recovery code when the app requires a second factor.", the words of the owner promotion's refusal.
- **Why.** `@cplieger/access` 1.0.0-dev.30 refuses enabling such an owner with 403 `auth_forbidden` reason `owner_needs_break_glass`.
- **Search for.** In end-to-end tests, the users page's notice after saving "Can sign in" on an owner. No TypeScript API, CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** Nothing to change. An override of `auth_forbidden.owner_needs_break_glass` words both places.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** As an owner, edit another owner who holds only a passkey and is turned off, check "Can sign in" and save. The dialog stays open with the box unchecked and its error under it.
- **Page templates.** None changed.

### The second-factor rule's help says its sign-outs are at once and stay

- **Before and now.** `settings.requireSecondFactorEnds`, which an app shows under its own "Require a second factor" switch, read "Turning it on signs out everyone who signed in with a password alone, or by single sign-on without a second factor.". It now reads "Turning it on signs out at once everyone who signed in with a password alone, or by single sign-on without a second factor. Turning it off again signs none of them back in.".
- **Why.** `@cplieger/access` 1.0.0-dev.30 ends those sessions in the write that applies the rule, and turning it off restores none.
- **Search for.** An app's settings page or template that copies the old sentence in place of reading `settings.requireSecondFactorEnds`, and end-to-end tests reading it. No CSS or `querySelector` string names it.
- **Left alone.** An override keeps its own words. A copied sentence keeps the old one.
- **Apps affected.** None known. No app shows the rule's help from these words yet.
- **Check.** Open the app's settings page. The help under Require a second factor ends "Turning it off again signs none of them back in.".
- **Page templates.** None changed.

## Relative times

### A relative time counts dates and always gives a number

- **Before and now.** `relative()` and `enhanceRelativeTime` counted days, weeks, months and years from the seconds passed, and the `long` style let the locale name the day: a time written at 00:10 and read at 23:50 the same day said "yesterday", and a Monday morning read late on Sunday said "last week". Days now count dates in the page's time zone, once a time is 23 and a half hours or more away and on another date, and weeks, months and years count those days. Every style gives a number: "1 day ago", "in 1 day", "1 week ago", "1 year ago". The first case reads "24 hours ago", the second "6 days ago".
- **Why.** "Yesterday" and "last week" are claims about the calendar, which a count of seconds passed made false near midnight and across a week's end.
- **Search for.** In end-to-end tests and snapshots, the locale's words for a named day or period read from a relative time: "yesterday", "tomorrow", "last week", "next month", "last year", and their translations. No TypeScript, CSS, `querySelector` string or Go template names them.
- **Left alone.** Nothing fails to compile. A test that expects "yesterday" from a `long` relative time fails, and one that expects a day count from a time on today's date reads hours.
- **Apps affected.** None known. No app imports `@cplieger/ui/relative-time` or calls `relative()` yet.
- **Check.** A time from 18:00 yesterday, read in the evening, says "1 day ago" in the `long` style.

## A table's sort button is named by its column, and its scroll panel is a region only while it overflows

### `SortWords.sort` is gone: a `.cp-sort` keeps its column's words as its name

- **Before and now.** `enhanceSort` wrote an `aria-label` on each `.cp-sort`, such as "Sort by Size, ascending", from `words.sort`, so the column header and every cell read with it took those words. Now the button keeps its column's words, such as "Size", and writes no `aria-label`. The column's order is still its `aria-sort`, and "Sorted by Size, ascending" is still said after a press.
- **Why.** A screen reader reads a cell with its column header's name, so moving along a row read "Sort by Verdict, ascending, Not the best", and the order word contradicted the column's `aria-sort`. The APG sortable table names a header by its words alone.
- **Search for.** `words: { sort:` or `sort:` beside `sorted:` in an `enhanceSort` call, and tests that read a `.cp-sort`'s `aria-label`, in TypeScript and JavaScript.
- **Left alone.** A `sort` word in the options fails the type check, and a script that writes its own `aria-label` on the button brings the contradiction back. Delete both.
- **Apps affected.** None known: no local clone outside ui passes `words.sort`.
- **Check.** Inspect a sortable header in the browser's accessibility tree: the header and its button are named by the column's words, before and after a sort.
- **Page templates.** None.

### A wide table's panel takes `enhanceScrollRegion` in place of its static region attributes

- **Before and now.** A page wrote `<div class="cp-panel" data-flush role="region" tabindex="0" aria-labelledby="…">` round a table, so the panel was a Tab stop and a landmark even when its table fit. Now the page writes `<div class="cp-panel" data-flush>` and calls `enhanceScrollRegion(panel)` from `@cplieger/ui/table`, which gives the panel the three attributes, named by the table's `aria-labelledby`, only while the table overflows it.
- **Why.** A stop that scrolls nothing costs a keyboard user a Tab press per table, and a screen reader's landmark list a region per table. Markdown's table regions and the account screens' tables already did this. The account screens' tables now share the helper with `enhanceCopy`'s text.
- **Search for.** `data-flush role="region"` and `data-flush` with `tabindex="0"` in HTML and in scripts that build a panel.
- **Left alone.** A static panel keeps its stop and its landmark at every width, as before.
- **Apps affected.** None known: no local clone outside ui writes the static panel attributes.
- **Check.** Tab through a page whose table fits its panel: focus goes from the last control before the table to its first control. Narrow the window until the table scrolls: the panel is a stop, and the arrow keys scroll it.
- **Page templates.** None.

## A combobox's covers stack with no gap

### Options led by a `.cp-cover` touch, and their strip is `--cp-cover-row-w` wide

- **Before and now.** A combobox's options led by a cover stood `--cp-option-gap`, 2px, apart, so a thin line of the popup showed between two covers, and the strip was 2rem wide by its own rule. Now the covers stack as one strip with no gap, and the strip reads `--cp-cover-row-w`, the cover width a list row and a table's title cell use, each cover at its 2:3 shape. Every other option list keeps its 2px gap.
- **Why.** The owner asked for no gap between the posters of a dropdown like Jump to an entry, and one token now sizes every cover a row holds.
- **Search for.** Tests or scripts that place a combobox's cover option by counting row heights plus 2px, in TypeScript and JavaScript, and CSS that sets the strip's width or the options' gap in a cover combobox.
- **Left alone.** Such an offset runs 2px long per row above it. A page that sets `--cp-cover-row-w` now also sizes its combobox's covers.
- **Apps affected.** None known: no local clone outside ui writes a `.cp-listbox` today. seadex-scout's planned Jump to an entry is the first.
- **Check.** Open a combobox whose options lead with a cover: the covers form one unbroken strip, square-cornered, with the popup's two corners rounding its ends.
- **Page templates.** None.

## A popup's no-match line is `p.cp-empty`

### `.cp-listbox-empty` and a palette's or select panel's `[data-part="empty"]` are `p.cp-empty`

- **Before and now.** A combobox's popup said no match with `p.cp-listbox-empty`, and a palette and a select panel with their own `[data-part="empty"]`, three looks for one line (the palette's centred in a 24px block). Now each is `<p class="cp-empty" hidden>`: muted small words, an option tall, at an option's inset, where the first option would be. `enhancePalette` and `enhanceSelectPanel` find it by its class.
- **Why.** One empty element for the library, and one look for the same line of words in every popup.
- **Search for.** `cp-listbox-empty` and `data-part="empty"` in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and the TypeScript or JavaScript that builds a combobox's popup, a palette or a select panel, and CSS or tests that find them.
- **Write instead.** `<p class="cp-empty" hidden>No entry matches.</p>` beside the listbox, the same element passed as a combobox's `empty`.
- **Left alone.** A `p.cp-listbox-empty` is an unstyled paragraph. A palette's or select panel's `[data-part="empty"]` is never shown or announced, since the script no longer finds it, so the list goes blank with nothing said.
- **Apps affected.** None known.
- **Check.** Type a word no option holds in a combobox, a palette and a select panel: one muted line shows at the first option's place, and a screen reader says it.
- **Page templates.** None.

## A popup's options are list rows

### Popup options take `class="cp-list-row"`, a check option leads with `span.cp-checkbox`, and `.cp-menu-label` is removed

- **Before and now.** A menu's `[role^="menuitem"]` items and the `[role="option"]` options of a `.cp-listbox`, a `.cp-select-panel` and a `.cp-palette` were drawn by menu.css with no class, a check option's box drawn on its `::before`, and a group's heading was `div.cp-menu-label`. Now each option is a `.cp-list-row` with its role, a `menuitemcheckbox` and a select panel option lead with `<span class="cp-checkbox" aria-hidden="true"></span>`, which checkbox.css draws from the row's `aria-checked` or `aria-selected`, and a heading is `div.cp-list-heading` with `aria-hidden="true"`. A line that names no group, such as "Signed in as cplieger", is the same hidden heading, and its words join the menu's `aria-label` ("Account, signed in as cplieger"). `aria-selected="true"` draws the selected wash only on a popup's reached option: on a list row outside a popup write `aria-current` for an open row, or a checkbox lead for a picked one.
- **Why.** One row for every list, the popups included (owner: "1 base list and then items they can add on top"), and one box drawing for forms, menus and the select panel.
- **Search for.** `role="menuitem`, `role="option"`, `cp-menu-label` and `aria-selected` on a `.cp-list-row` in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and the TypeScript or JavaScript that builds menus or a combobox's options, and CSS or tests that find them.
- **Write instead.** `<button class="cp-list-row" role="menuitemcheckbox" aria-checked="false" type="button"><span class="cp-checkbox" aria-hidden="true"></span>Show ended</button>`. `<li class="cp-list-row" role="option">French<small>fr</small></li>`. `<div class="cp-list-heading" aria-hidden="true">Sort by</div><div role="group" aria-label="Sort by">…</div>`. `enhanceOverflow`, the account screens' row menus and `enhanceTokens` write the class on the options they build.
- **Left alone.** An option with no class is an unstyled button or item in the popup: no row height, padding, wash or ring. A check option with no `span.cp-checkbox` shows no box. A `.cp-menu-label` is plain text, and a list row's `aria-selected` takes no wash.
- **Apps affected.** None known.
- **Check.** Open a row's ⋯ menu and a combobox: each option is a small control tall with its icon, the reached one washed and ringed. A check item shows its box, checked without a wash.
- **Page templates.** `templates/app.html`, `list-detail.html`, `settings.html` and `not-found.html`: the account menu.

## A form's choices are list rows

### `.cp-choice` and `.cp-choice-field` are removed: a choice is a `label.cp-list-row`, and a radio's own field a `span[data-part="field"]`

- **Before and now.** A choice in a `fieldset.cp-choices` was `label.cp-choice` holding its input and a `span` of its words and `small` note, and a radio with its own field was `div.cp-choice` holding a `span.cp-choice-field`. Now a choice is `label.cp-list-row` led by its `input.cp-checkbox` or `input.cp-radio`, then a `span` of its words, or a `span.cp-cell-stack` of a `span` of its words and its `small` note. A radio with its own field is `div.cp-list-row` holding the radio and `span[data-part="field"]` with its labels and field. The rows tile with no gap and keep a small control's height, so each is one press area from edge to edge, and hover in the list's wash, which reaches 8px past the legend's edge. A checked row shows only its box or radio. A nested group's legend reads as a list's group heading.
- **Why.** One element for a whole-row checkbox or radio, the list row a rail's filters already use (owner: "1 base list and then items they can add on top").
- **Search for.** `cp-choice` and `cp-choice-field` in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), the TypeScript or JavaScript that builds a form's choices, CSS that keys on them, and tests that find `label.cp-choice`.
- **Write instead.** `<label class="cp-list-row"><input class="cp-checkbox" type="checkbox" name="ignore" value="pgs"><span class="cp-cell-stack"><span>PGS</span><small>From a Blu-ray</small></span></label>`. For a radio's field, `<div class="cp-list-row"><input class="cp-radio" …><span data-part="field"><label …>Every</label><input class="cp-input" …><label …>minutes</label></span></div>`. `enhanceChoiceFields` is called as before.
- **Left alone.** A `label.cp-choice` loses its row layout: its box and words still work as a native label, but sit inline with no gap and no small control height, and a `.cp-choice-field` stays live whatever its radio.
- **Apps affected.** Every app with a settings form or a confirmation with choices (subflux's ignored formats and scan interval, manade's forms). No local clone writes `.cp-choice` today.
- **Check.** Open a settings form: press anywhere on a choice's row and its box checks, with no wash. A note wraps under its words. A disabled choice reads disabled.
- **Page templates.** None.

## Rail filters are checkbox rows, and a one-of group is radio rows

### `button.cp-list-row[aria-pressed]` is removed: a filter row is a `label.cp-list-row` led by its input

- **Before and now.** A filter that was on or off was a `button.cp-list-row` with `aria-pressed`, which the app's script flipped on each click. Now it is `label.cp-list-row` led by `input.cp-checkbox`, so a press anywhere on the row checks the native box and Space checks it from the keyboard. A group whose values exclude each other is the same row led by `input.cp-radio`, every radio of the group sharing one `name`, with an "Any" row first, checked by default, where the group can mean no filter. A checked row takes the selected wash, faded in over 240ms, at once under reduced motion. A pressed button row now draws no selected wash.
- **Why.** One convention for picking rows, the checkbox the table's rows already use (owner: "I prefer checkboxes"), with native semantics and keys and no script to keep the state.
- **Search for.** `aria-pressed` on a `.cp-list-row` in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), TypeScript or JavaScript that builds a rail's filters or flips `aria-pressed` on a row, CSS that keys on `.cp-list-row[aria-pressed]`, and tests that find them.
- **Write instead.** `<label class="cp-list-row"><input class="cp-checkbox" type="checkbox" name="verdict" value="missing">` then the swatch, the `.cp-cell-stack` and the end's count, `</label>`. For a one-of group `input.cp-radio` with one `name` per group and an "Any" row first. The list `aria-labelledby` its heading's `id`. Read the filter from the inputs' `change` event or the form they submit. A one-of view held in the address stays links with `aria-current="page"`.
- **Left alone.** A `button.cp-list-row[aria-pressed="true"]` draws as a plain row, with no wash, so a filter that is on no longer looks on.
- **Apps affected.** Every app whose rail has filters (seadex-scout and forge-scout plan them). No local clone writes a `.cp-list-row` with `aria-pressed` today.
- **Check.** Open a screen's rail: press anywhere on a filter row and its box checks and its row takes the wash. In a one-of group, the arrows move the choice and Any clears it.
- **Page templates.** `templates/app.html`'s rail.

## A timeline is a divider, and a list's groups are items of one list

### `data-variant="timeline"` becomes `data-divider="timeline"`, and a history is one list with one foot

- **Before and now.** A timeline was `.cp-list[data-variant="timeline"]`, and a history wrote one such list per day under its own `.cp-list-heading`, with a `div.cp-list-foot` after the days for Load older. Now a timeline is `.cp-list[data-divider="timeline"]`, a history is one `ol` whose days are heading items, `<li><h3 class="cp-list-heading">Today</h3></li>`, and Load older is its last item, `li.cp-list-foot`. The joining line stops at each day's heading and above the foot. `data/history/history.css` is gone: an event's `<details>` takes the shared inline disclosure look, and what it opens starts 8px under the summary, at the summary's words, muted. `enhanceLoadMore` no longer places a page into groups that a `div.cp-list-foot` follows: a `div.cp-list-foot` follows a table, a panel holding one, or one list, such as a windowed one, whose end takes the page.
- **Why.** One list with add-ons: the timeline is a way of dividing rows, and a list of groups is one list a screen reader counts and moves through as one.
- **Search for.** `data-variant="timeline"` and `variant = "timeline"`, a `.cp-list-heading` followed by its own `.cp-list` per day, a `div.cp-list-foot` after such groups, and `history.css` in a bundle, in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), the TypeScript or JavaScript that builds a history or its Load older pages, CSS that keys on `data-variant="timeline"`, and tests that find them.
- **Write instead.** `data-divider="timeline"` on the `ol`. Each day's heading inside an `li` of that one list. The Load older button in an `li.cp-list-foot` as its last item. A load page's items as heading items and rows, in their order.
- **Left alone.** A list with `data-variant="timeline"` draws plain boxed rows with lines and no joining line. A `div.cp-list-foot` after a heading and list per day throws a `TypeError` from `enhanceLoadMore`, or adds a page's items only to the last day's list.
- **Apps affected.** Every app with an activity history (manade, seadex-scout, forge-scout). None writes the old markup today.
- **Check.** Open an activity history: one line joins each day's marks and stops at the next day's heading. Press Load older, and the next page continues the last day and starts the next under its heading.
- **Page templates.** Any template that writes a history or a timeline.

## A list's covers match the table's, one size and one inset

### A cover-led list row uses the shared cover tokens, so its poster is the table's size

- **Before and now.** A `.cp-list-row` led by a `.cp-cover` drew a smaller poster than the same cover in a table's title cell: 1.5rem wide at the regular density, 1rem compact and control, 2rem tall. Now a list's cover reads the shared cover tokens, so it is 2rem wide at the regular density (`--cp-cover-row-w`, the table's size), 1.375rem compact and control, and 2.5rem tall, and the row sits 6px above and below it (`--cp-cover-inset`), as a table's title cell does. A list of posters and a table of them now show one poster size.
- **Why.** The owner asked for the poster sizes in a list and a table to be one consistent look.
- **Search for.** App CSS that overrides `--cp-list-cover-w`, `--cp-list-cover-icon` or a `.cp-list-row > .cp-cover`'s size to match the old value. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** A list with cover rows shows larger posters, aligned with a table's. Nothing breaks.
- **Apps affected.** Every app with a cover-led `.cp-list`, by look only.
- **Check.** Open a list of posters beside a table of the same entries: the covers are the same size.
- **Page templates.** None changed.

## A list's rows run to sentences by an attribute on the list

### `data-lines="wrap"` moves from the row to its `.cp-list`

- **Before and now.** `data-lines="wrap"` on a `.cp-list-row` let that row's body run to sentences. Now it is an attribute of the list, as `data-density` is, and sets every row in it. On a row it does nothing. A list nested in a row, such as a job's steps in its `<details>`, takes its own attributes and none of its parent's.
- **Why.** A list's attributes set what every row in it looks like, so a problem list or a history is one attribute, and a list inside a row never inherits its parent's look.
- **Search for.** `data-lines="wrap"` on a `cp-list-row` in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), and `dataset.lines` or `"data-lines"` in TypeScript and JavaScript that builds a row: write it once on the row's `.cp-list`. In app CSS, `.cp-list-row[data-lines="wrap"]`: key it on `.cp-list[data-lines="wrap"]`.
- **Left alone.** A problem or a history event left with the attribute on its row loses its sentence layout: its lead and end centre on the words, its font returns to the list's, and the exact time no longer shows from 40rem.
- **Apps affected.** None known. No app writes `data-lines` today.
- **Check.** Open a list of problems: each row's glyph sits on its first line, and at 40rem wide the exact time shows beside the relative one.
- **Page templates.** None changed.

## Compact rows keep two lines' height, and control rows have a density of their own

### A one-line `data-density="compact"` row is as tall as a two-line one, and `data-density="control"` is new

- **Before and now.** A compact row of one line was a small control tall, 26px under a mouse and 44px under a finger, and 50px with two lines. Now a compact row is 50px with one line too, its line centred, so a compact list of files or a log keeps one row height. The small control's height moves to `data-density="control"`, which keeps compact's 8px inset, leads and end, and is 50px with two lines: a rail's filters, a settings page's categories and the header status's rows use it, and the header status writes it on its own lists.
- **Why.** A compact row of one line read as too tight beside rows of two, and a rail's filters and a panel's rows are controls, a small control tall.
- **Search for.** `data-density="compact"` on a plain `.cp-list` in a rail, a `.cp-settings-nav` or a panel, in Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), and `"data-density": "compact"` or `dataset.density` in TypeScript and JavaScript that builds one: write `control`. In app CSS, `[data-density="compact"]` meant for those lists.
- **Left alone.** A rail or a settings page left on `compact` grows each one-line row from 26px to 50px. Nothing breaks.
- **Apps affected.** None known.
- **Check.** Open a page with a rail of filters: each filter is 26px tall under a mouse. A compact list of files shows a one-line row as tall as a two-line one.
- **Page templates.** `templates/app.html` (the rail's filters) and `templates/settings.html` (the categories) write `data-density="control"`.

## A list is an outlined box, and cards are a surface of their own

### `.cp-list` paints no fill, and `data-surface="card"` draws each row as a card

- **Before and now.** A `.cp-list` drew its rows on a raised fill inside its line. Now the box is the line alone, so the surface the list sits on shows through, as a panel's does, and a chart in a row takes that surface's colour. `data-surface="card"` is new: each row is its own card, one fill step up with no line, 8px apart, and the list draws no box. A card row with `data-own`, a message the reader wrote, sits on the accent's wash in place of that fill. Forced colours draw a line round each card and a 2px line round the reader's own.
- **Why.** A surface takes a fill step or one line, never both ([Shape and depth](design.md#shape-and-depth)), and messages read as cards with a background.
- **Search for.** App CSS that paints a `.cp-list` or reads its `--cp-chart-surface` as the raised fill. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** A boxed list on the page shows the page's fill between its lines. Nothing else changes.
- **Apps affected.** Every app with a boxed `.cp-list`, by look only.
- **Check.** Open a page with a boxed list: its rows sit on the page's colour inside the line. Set `data-surface="card"` on it: each row is a raised card, 8px apart.
- **Page templates.** None changed.

## Larger targets with any pointer

### `data-targets="larger"` on `<html>` gives the coarse tier's sizes, and size rules key on `--cp-targets`

- **Before and now.** The coarse tier's sizes came only with `data-pointer="coarse"` or a finger, which also drops hover fills and makes a hold in a context zone select no text. Now `data-targets="larger"` on `<html>` gives those sizes with any pointer: `--cp-control-h`, `--cp-control-h-sm`, `--cp-hit-min` and `--cp-row-h`, the checkbox, radio and switch sizes, the field, search, secret, copy, toast and token buttons' hit areas, the token and filter chip spacing and a popup option's height. Hover fills, context-zone selection, an input's text size and the page's overscroll keep following `data-pointer` or the primary pointer. A new root property, `--cp-targets`, names the tier whose sizes apply, and ui's size rules key on `@container style(--cp-targets: coarse)` where they keyed on `--cp-pointer`.
- **Why.** WCAG 2.5.5 asks for 44px targets, and a mouse user who wants them had to give up hover to get them.
- **Search for.** `style(--cp-pointer: coarse)` in app CSS that sets a size or a hit area: key it on `style(--cp-targets: coarse)`. A rule that drops a hover or changes selection stays on `--cp-pointer`. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** An app that writes no `data-targets` sees nothing change. An app size rule still keyed on `--cp-pointer` keeps the mouse size under `data-targets="larger"`, so its controls are smaller than ui's.
- **Apps affected.** None known. No app writes `data-targets` yet. The stored choice that writes it comes with the larger-targets preference.
- **Check.** On a desktop with a mouse, set `data-targets="larger"` on `<html>` in the inspector: buttons turn 44px tall and a hovered button still takes its fill. Remove it: buttons are 32px.
- **Page templates.** None changed.

## A state history's table opens from a Table view chip

### `createStateHistory` takes `toggle`, and `words.show` is gone

- **Before and now.** A state history built a "Show as a table" `<details>` under its strip, its summary's words in `words.show`, which glided open as a disclosure does. It now takes `toggle`, the page's Table view button, which shows the table in the strip's and the legend's place and back, as a share bar's does. `StateHistoryWords` loses `show`. The table's row heads are `<th scope="row">`, written as a chart's table view is.
- **Why.** A chart, a share bar and a state history switch to their table one way, with one chip.
- **Search for.** `createStateHistory` in TypeScript and JavaScript: pass `toggle`, a `.cp-filter-chip` button written `hidden` with `aria-pressed="false"` beside the strip's heading, and drop `words.show`. In CSS and `querySelector` strings, `.cp-state-history` with `details` or `summary`. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them, since the script builds the strip.
- **Left alone.** A call with no `toggle` builds a strip whose table stays hidden: the strip's name and the legend still say the states, and nothing opens the table. A typed `words.show` fails to compile.
- **Apps affected.** None known. No app builds a state history.
- **Check.** The Table view chip beside the strip shows the table, the newest check first, and pressed again shows the strip.
- **Page templates.** None changed.

## A chart label takes a halo only where it crosses something

### A chart's halo is on `text[data-halo]`, and a label in one fill takes its contrast colour

- **Before and now.** Every note, bar value, in-plot rule label and tile label drew on a 3px halo of the chart's surface, set by a list of parts in chart.css. The chart now places those labels itself and writes the halo as `data-halo`, only on a label that crosses a mark, a line, a fill's edge, two fills or a gridline outside every fill. A label inside one fill, such as a treemap tile's name, takes `data-on` and draws in that fill's contrast colour, black or white, with no halo. A label on the bare surface is plain ink. A note beside a row's dots moves along its side past its own point's dot, and takes another side, or the numbered markers, rather than move past another dot.
- **Why.** A label on one solid fill read as text on a plate, and the halo only helps where something crosses the text.
- **Search for.** In CSS, a rule on `.cp-chart` `text` under `[data-part="note"]`, `[data-part="value"]`, `[data-part="rule-label"]` or `[data-part="tile"]` that sets `stroke` or `paint-order`: key it on `text[data-halo]`. No TypeScript, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A page rule that set the halo by part still draws it on every such label, and a label in one fill keeps its contrast colour under it.
- **Apps affected.** None known. No app draws a chart.
- **Check.** A treemap's tile names are plain black or white text on their tiles, and a line chart's note over its line keeps its halo.
- **Page templates.** None changed.

## A chart's `rect` mark draws columns only

### A `rect` mark takes no `shape`

- **Before and now.** A `rect` mark took `shape: "bars"` or `"area"`, and `"area"` drew each series' run of touching buckets as one flat-topped step area. `RectMark` loses `shape`, and bins always draw as columns.
- **Why.** The step area read the same buckets as the columns, less clearly. Counts per bucket are columns, and a sampled amount is an `area` mark.
- **Search for.** `shape` in a chart spec whose mark is `rect`, in TypeScript, JavaScript and spec JSON a page sends to `renderChart` or `update`. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A spec typed `ChartSpec` that sets `shape` fails to compile. In JavaScript the chart reads only the fields a mark takes, so it draws columns, and its short description starts "Stacked column chart" where it read "Stacked area chart".
- **Apps affected.** None known. No app sets `shape` on a `rect` mark.
- **Check.** A chart that set `shape: "area"` draws a column per bucket, 1px apart.
- **Page templates.** None changed.

## A chart's reference rule is a 1px dashed line

### `[data-part="rule"]` draws 1px dashed

- **Before and now.** A frame ref's rule, such as a histogram's median, a line's target or a bar chart's x rule, drew 2px solid in `--cp-ink`. It now draws 1px in `--cp-ink`, dashed 4px on and 3px off, on one device pixel as a gridline is. Its label keeps its ink. The box plot's median tick is not a rule and draws as before.
- **Why.** The 2px solid line read as heavy over the marks it crosses. The dash keeps it apart from the solid gridlines and the zero line.
- **Search for.** In CSS, a rule on `.cp-chart` `[data-part="rule"]` that sets `stroke-width` or `stroke-dasharray`. No TypeScript, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A page with no such rule draws the dashed rule. One that sets `stroke-width: 2px` draws a 2px dashed rule.
- **Apps affected.** None known. No app draws a chart.
- **Check.** A histogram's median rule is a thin dashed line across the bars.
- **Page templates.** None changed.

## A chart's selection is drawn by colour

### The `ring` and `crosshair` parts are gone, and `--cp-chart-rest` sets the lightening

- **Before and now.** A selection drew a 2px ink ring round the chosen bar, point, dot or row (`[data-part="ring"]`), a 1px line across the plot at the chosen x (`[data-part="crosshair"]`), and a ring on the cell key's chosen swatch. Now the chosen marks keep their fill and every other mark lightens toward the chart's surface, through an alpha mask (`[data-part="rest"]`) at `--cp-chart-rest`, 0.35 on `:root`. A line's or an area's points at the chosen x take a dot in their series' fill (`[data-part="spot"]`). The cell key's other swatches take `data-dim`. Another panel's echo of the selection lightens half as much. A share bar lightens its other segments while a segment or its chip is pointed at or focused.
- **Why.** The ring and the line across the plot read as a heavy outline and a stray line. Colour alone picks out the chosen marks.
- **Search for.** In CSS and `querySelector` strings, `[data-part="ring"]` and `[data-part="crosshair"]` under `.cp-chart`: delete those rules, and set `--cp-chart-rest` to change how far the rest lighten. No TypeScript API or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A rule on either part matches nothing and draws nothing.
- **Apps affected.** None known. No app draws a chart or a share bar.
- **Check.** Pointing at a stacked column keeps its segments' colours and lightens every other column, with no outline and no line across the plot.
- **Page templates.** None changed.

## The account screens on @cplieger/access 1.0.0-dev.29

The account screens and their shape types follow `@cplieger/access` 1.0.0-dev.29 and later. Its own steps are in access's `docs/migrating.md`, "Upgrading to v1.0.0-dev.29". Every section here needs that pin, since access 1.0.0-dev.29's client does not fit the earlier shapes, nor its earlier clients the new ones.

### First setup is by password alone

- **Before and now.** `mountSetup` offered "Create with a passkey" beside the password form when the host mounted the `"setup-passkey"` part and the state allowed passkeys. Setup now creates the first account by password alone. With `"passkeys"` mounted, "Add a passkey" is still offered once the account exists. `SetupAccess` loses `setupWithPasskey`, `AccountPart` loses `"setup-passkey"`, and `accountActions` loses `auth.setup_passkey`. Without the `"password"` part, setup draws no form and says `setup.noWay`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 removes the passkey-first setup routes and `setupWithPasskey`.
- **Search for.** In TypeScript and JavaScript, `"setup-passkey"` in a `parts` list, `setupWithPasskey` in a test double passed to `mountSetup`, and `auth.setup_passkey` in a runner or an action log filter. In end-to-end tests, "Create with a passkey" on the setup page. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A `parts` list naming `"setup-passkey"`, a runner `switch` with an `"auth.setup_passkey"` case and a typed test double carrying `setupWithPasskey` fail to compile.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open the setup page in a browser that runs passkeys. It offers the password form alone, and "Add a passkey" after Create account.
- **Page templates.** None changed.

### A locked method comes back by binding it again

- **Before and now.** A method turned off after many failed attempts showed "Unlock" or "Turn it back on", which called `client.reenableMethod(method)`. Now the locked row offers the binding that ends the lock: "Change password" for a password, "Replace" for an authenticator app and for a recovery code. A password or an authenticator app locked from known and unknown devices alike can no longer prove itself, so its row offers no binding and its line says how it comes back: the app by the recovery code at the next sign-in, else the owner's reset on the server. Passkey and single sign-on rows show no lock. `SecurityClient` loses `reenableMethod`, `accountActions` loses `auth.method_reenable`, and `AccountWords` loses `methods.reenable`, `methods.unlock`, `methods.reenableBusy` and `methods.reenableElsewhere`. `methods.lockedLine` takes a second argument, how the method comes back (`LockWay`), and adds that sentence, such as "Set a new password to turn it back on.". A password or authenticator app locked in one context keeps "Change password…" or "Replace authenticator app", and its line says to do it in a browser where the method still works, since the screen cannot tell which context it is in. While the password is locked, the change, remove and step-up dialogs word a refused password `password.wrongOrLocked` or `stepUp.wrongOrLocked`, and a replacement refused for the lock reads `totp.replaceLocked`: `AccountWords` adds these three keys. `auth_code_invalid.method_locked` and `pending.recoveryLocked` no longer say a passkey sign-in unlocks it.
- **Why.** `@cplieger/access` 1.0.0-dev.29 removes the re-enable route: setting a new password, a new authenticator app or a new recovery code ends that method's locks, and a passkey sign-in ends none.
- **Search for.** In TypeScript and JavaScript, `reenableMethod` in a test double or a client wrapper passed to `mountSecurity`. Also `auth.method_reenable` in a runner or an action log filter. Also the four `methods.*` keys, `methods.lockedLine`, `password.wrong`, `stepUp.wrong` and `auth_code_invalid.method_locked` in an app's own `AccountWords` or overrides. In end-to-end tests, "Unlock" and "Turn it back on". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A typed client carrying `reenableMethod` compiles and is never called. A complete `AccountWords` with the four keys or without the three new ones, and a runner `switch` with an `"auth.method_reenable"` case, fail to compile. An override of `methods.lockedLine` that takes one argument still compiles and drops the way back.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Lock the authenticator app with wrong codes, sign in another way and open Account and security. The app's row offers Replace and says "Replace it in a browser where it still works to turn it back on, or ask the owner to reset it on the server.".
- **Page templates.** None changed.

### Users leaves account resets to the owner on the server

- **Before and now.** Users offered "Issue a temporary password…", "Reset second factor…" and "Unlink and issue a temporary password…" on a row, and "Add user…" issued a temporary password with the new account. These run only on the app's admin socket now. The row actions and their dialogs are gone, and one line under the users table says where they went: "To issue a temporary password, reset a second factor or replace a single sign-on link, use the app's admin socket on the server." for an owner, or "…ask the owner to reset the account on the server." for another admin. It shows unless `me()` reads `single_user`. "Add user…" sends `{ username, role }`, has no lifetime field and shows no secret. Its sentence says the account has no way in until the owner issues a temporary password, and offers the invite when invites are mounted. An unlink that would leave the account no way to sign in reads "This account would have no way to sign in. The owner replaces its link on the server.", and the unlink question names what the person signs in with next. `UsersClient` loses `adminTemporaryPassword`, `adminResetSecondFactor` and `adminRelinkOIDC`. The exports lose `TemporaryPasswordOptions` and `TemporaryPasswordResponse`. `accountActions` loses `auth.admin_temporary_password`, `auth.admin_reset_second_factor` and `auth.admin_relink_oidc`. `AccountWords` loses `users.temporary`, `users.temporaryTitle`, `users.temporaryDoes`, `users.temporarySubmit`, `users.temporaryBusy`, `users.temporaryShown`, `users.temporaryLabel`, `users.temporaryGive`, `users.temporaryGiveUntimed`, `users.temporaryDormant`, `users.temporaryDormantUntimed`, `users.relink`, `users.relinkTitle`, `users.relinkDoes`, `users.relinkSubmit`, `users.revokePasskeys`, `users.revokePasskeysHelp`, `users.keepKeys`, `users.keepKeysHelp`, `users.passwordKept`, `users.reset`, `users.resetTitle`, `users.resetSentence`, `users.resetAnswer`, `users.resetDone`, `users.addedNoPassword`, `auth_forbidden.self_recovery` and `auth_sso_only.linked`, and gains `users.onServer` and `users.lastMethod`. `users.addSentence` takes whether invites are mounted, and `users.unlinkNext`'s second argument is `"own"`, `"temporary"`, `"admin-link"` or `"none"`. `users.temporaryUntil` stays, for a row's live temporary password.
- **Why.** `@cplieger/access` 1.0.0-dev.29 removes the three admin routes, the password from a new user's request and the reasons `self_recovery` and `linked`, and answers an admin unlink that would leave no way in with `auth_last_method`.
- **Search for.** In TypeScript and JavaScript, the three `UsersClient` calls in a test double or a client wrapper passed to `mountUsers`. Also imports of `TemporaryPasswordOptions` or `TemporaryPasswordResponse`. Also the three action names in a runner or an action log filter. Also every key above in an app's own `AccountWords` or overrides. In end-to-end tests, the three row actions and a temporary password shown after "Add user…". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An import of either type, a complete `AccountWords` with the removed keys or without the two new ones, an override of `users.addSentence` as a string, and a runner `switch` with a removed action fail to compile. A typed client carrying the three calls compiles and is never called.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** As the owner of an app with two accounts, open Users. No row offers a temporary password or a reset, and the line under the table names the admin socket.
- **Page templates.** None changed.

### An invite names its account when it is made

- **Before and now.** "Invite…" asked for a role, and the person who accepted chose a username. It now asks for the account's username first, a required field, and shows "That username is taken. Choose another." or the invalid-name words on that field, the dialog kept open. Its notice names the account, the invites table gains an Account column, and a key's invite line reads "Invite for build-bot as Admin, made …". The invite page asks only for a password and keeps it with the browser under the name the answer carries. A single sign-on invite whose name an account took since returns to the sign-in page with `?auth_error=auth_token_invalid`, which reads "This invite no longer works. Ask whoever sent it for a new one.". `UsersClient.adminInvite` takes `{ username, role, hours? }`, `InviteClient.inviteAcceptPassword` takes `{ token, password }`, and `TokenView` gains `username?`. `AccountWords` gains `invites.account`. `users.invited` takes the username, and `keys.inviteLine`'s argument gains `username`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 names the account at issue: the invite request carries the username and refuses a taken or invalid one, acceptance takes a password alone and answers `auth_token_invalid` once the name is taken, and the token list names each invite's account.
- **Search for.** In TypeScript and JavaScript, `adminInvite` and `inviteAcceptPassword` in a test double or a client wrapper passed to `mountUsers` or `mountInvite`. Also `users.invited` and `keys.inviteLine` in an app's own `AccountWords` or overrides. In end-to-end tests, a username typed on the invite page, and an invites table cell read by its column number, since the columns after the first move one to the right. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A typed test double with the old request shapes fails to compile, and so does a complete `AccountWords` without `invites.account`. An override of `users.invited` as a string fails to compile.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** On Users, invite `noor` as User and open the link. The invite page asks only for a password, and the account made is `noor`.
- **Page templates.** None changed.

### An owner's sign-in while the proxy is down is named

- **Before and now.** An owner's change refused because no owner kept a way in read "An owner needs a password or a passkey.", and Access settings said "Add a password or a passkey to your own account first.". The refusal now reads "An owner needs a password, with an authenticator app or a recovery code when the app requires a second factor.", and Access settings words it for the owner viewing it and for another admin. Removing an owner's password or authenticator app that is that path says it stays. `mountUsers` takes `breakGlass`, the owner IDs the app's `Service.BreakGlass` answered: each listed owner's row reads "No sign-in while the proxy is down: needs a temporary password from the server", and a listed owner viewing the list reads how to add one. Absent or empty, nothing new draws. `AccountWords` renames `auth_forbidden.owner_needs_local_method` to `auth_forbidden.owner_needs_break_glass` and `settings.needsOwnMethod` to `settings.needsBreakGlass`, and gains `auth_last_method.owner_needs_break_glass`, `users.breakGlassYou` and `users.noBreakGlass`.
- **Why.** In `@cplieger/access` 1.0.0-dev.29 an owner's way in while the proxy is down is a password, with a second factor while the app requires one, and a passkey never counts. The reason `owner_needs_local_method` becomes `owner_needs_break_glass`, and the owner's password or authenticator app removal answers it.
- **Search for.** The two renamed keys and the three new ones in an app's own `AccountWords` or overrides. Also `mountUsers(` calls, to pass `breakGlass` from `Service.BreakGlass`. In end-to-end tests, "An owner needs a password or a passkey". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A complete `AccountWords` with the old keys fails to compile. An override of an old key is never read. A `mountUsers` without `breakGlass` names no owner's missing path.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** As an owner holding a passkey alone, open Users with `breakGlass: [<your ID>]`. The notice above the table asks for a password, and your row says it has no sign-in while the proxy is down.
- **Page templates.** None changed.

### A temporary password's replacement ends on the sign-in form

- **Before and now.** Choosing a new password or a passkey after a temporary password signed the person in. It now sets the credential and signs in no one: the sign-in form comes back with the username kept and "Your new password is set. Sign in with it." or "Your passkey is registered. Sign in with it.". Under the second-factor rule, the enrolment that follows ends the same way, after showing its recovery code once. `pending.chooseLine` reads "Your temporary password worked. Choose your own, then sign in with it." and `pending.save` "Save password". `SignInOutcome` gains `{ credential_set: CredentialSet }`, `CredentialSet` holds an optional `recovery_code`, `PendingClient.pendingTOTPFinish` answers the new `EnrolmentOutcome`, and `RegisterClient.registerPassword` the new `RegistrationOutcome`, which has no such arm. `AccountWords` gains `pending.credentialSet`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 answers a temporary password's replacement with `credential_set` and no session cookie, so the person proves the new credential once.
- **Search for.** In TypeScript and JavaScript, a test double whose `loginSetPassword`, `loginSetPasskey`, `pendingTOTPFinish` or passkey enrolment answers `signed_in` after a temporary password, and a `switch` over `SignInOutcome`. Also `pending.chooseLine`, `pending.save` and `pending.credentialSet` in an app's own `AccountWords` or overrides. In end-to-end tests, a temporary-password sign-in that expects the app to open after "Save and sign in". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A complete `AccountWords` without `pending.credentialSet` fails to compile. A host's own code that narrows `SignInOutcome` by "not pending" reads a `credential_set` as a sign-in.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Sign in with a temporary password and choose a new one. The sign-in form returns with the username filled and "Your new password is set. Sign in with it.".
- **Page templates.** None changed.

### The words send a person to the owner for an account reset

- **Before and now.** Several words said an admin issues a temporary password or resets a second factor. They now name the app's owner, who does it on the server: `signIn.recoveryHint` "Lost access? Ask the app's owner for a temporary password.", `signIn.temporaryHelp` "The app's owner gave it to you. You choose your own password next.", `auth_second_factor_required.enrol_needs_known_device`, `pending.recoveryLocked`, `auth_code_invalid.method_locked`, `link.adminLine`, `settings.modeLine` under "only" and `keys.revokeAnySentence`.
- **Why.** In `@cplieger/access` 1.0.0-dev.29 a temporary password, a second-factor reset and a link's replacement run only on the app's admin socket, which an admin's session or key cannot reach.
- **Search for.** The keys above in an app's own `AccountWords` or overrides, and in end-to-end tests the text "Ask an admin for a temporary password" and "an admin gave you". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An override keeps its own words.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open the sign-in page. Its foot reads "Lost access? Ask the app's owner for a temporary password.".
- **Page templates.** None changed.

### A write that needs a full sign-in leaves out the authenticator app's code

- **Before and now.** "Confirm it is you" offered every way the account held. When a refusal asks for a full sign-in, it now leaves out the authenticator app's code and says "A code from your authenticator app is not enough for this. Confirm it is you another way.". When only a code remains, the write fails with "A code from your authenticator app is not enough for this. Sign out, then sign in again to do it.". `StepUpCallbacks.prompt` takes a second argument, `offered`, the choices `withStepUp` accepts. `AccountWords` gains `stepUp.fullSignIn` and `stepUp.fullSignInNone`.
- **Why.** In `@cplieger/access` 1.0.0-dev.29 a code is a step-up, not a full sign-in. A new or rotated API key and an applied single sign-on mode answer reason `full_sign_in` until the person signs in in full, and `withStepUp` passes a prompt the choices it accepts.
- **Search for.** In TypeScript and JavaScript, a test double of `withStepUp` passed to a screen's `access`, which passes `offered` and steps up on reason `full_sign_in`. Also the two keys in an app's own `AccountWords`. In end-to-end tests, a key creation confirmed with a code. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A `withStepUp` double that calls the prompt with one argument offers every way. A complete `AccountWords` without the two keys fails to compile.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** On an account with a passkey and an authenticator app, once its sign-in is no longer recent, create an API key. The dialog offers the passkey without the code, and says the code is not enough.
- **Page templates.** None changed.

### Account and security shows when a session last confirmed it is you

- **Before and now.** The sign-in time was the only time shown for a session. When a later step-up confirmed it, the top line adds "Last confirmed at 09:40." and the sessions table's "Signed in" cell adds "Last confirmed" with that time. `SessionNow` and `SessionView` gain `step_up_time?`, and `auth_time` is the last full sign-in. `AccountWords` gains `security.confirmed` and `sessions.confirmed`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 sends `step_up_time` beside `auth_time`, which no longer moves on a step-up.
- **Search for.** The two keys in an app's own `AccountWords`, and end-to-end tests reading the "Signed in" cell's exact text. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A complete `AccountWords` without the two keys fails to compile. Overrides through `wordsOf` need nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Confirm it is you on Account and security, then reload it. The top line ends "Last confirmed at" the time.
- **Page templates.** None changed.

### A refusal asking for a person's session reads `person_required`

- **Before and now.** A key rotation refused for an API key, and a link's or step-up's return with `?auth_error=auth_session_required`, read the word `auth_session_required`. They now read `person_required`, "Only a person's signed-in session can do this, not an API key.", and the return's code is `person_required`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 renames the code `auth_session_required` to `person_required`.
- **Search for.** `auth_session_required` in an app's own `AccountWords` or overrides, and in end-to-end tests. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A complete `AccountWords` with `auth_session_required` fails to compile. An override of it is never read.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open Account and security with `?auth_error=person_required`. The notice reads "Only a person's signed-in session can do this, not an API key.".
- **Page templates.** None changed.

### A key sent beside the sign-in has its own words

- **Before and now.** A request refused with `auth_bad_request` reason `mixed_credentials` read as the generic error, or as a code's format on the authenticator app, the second-factor proof and "Confirm it is you", or as a bad page on the security log. Every screen now says "A script on this page sent an API key along with your sign-in, so the app refused it. Ask the app's admin." in a notice, and marks no field. `AccountWords` gains `generic.mixedCredentials`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 refuses a request carrying both a session cookie and an API key with that reason.
- **Search for.** An app's own `AccountWords`, which needs the new key. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A complete `AccountWords` without the key fails to compile. Overrides through `wordsOf` need nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** With a page script that adds an `Authorization` header to the account calls, open the security log. The notice reads "A script on this page sent an API key along with your sign-in".
- **Page templates.** None changed.

### The security log follows access's event kinds

- **Before and now.** The kind filter offered `role_sync_skipped`, `recovery_issued`, `recovery_consumed` and `recovery_completed`, which access does not log, and a single sign-on mode change read "Single sign-on mode changed". The four kinds leave the filter and the `log.kind` words, and the change reads "Single sign-on mode changed from Alongside to For linked accounts". `LogEntryView` gains `sso_mode?` and `previous_sso_mode?`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 removes `role_sync_skipped` from its event kinds, which have not held the three recovery kinds since an earlier release, and sends both modes on `sso_mode_changed`.
- **Search for.** The four kinds in a `kinds` option or a `?kind=` link, and in end-to-end tests the filter's options and "Single sign-on mode changed". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An override of `log.kind` keeps its own words for every kind.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Change the single sign-on mode, then open the security log. The entry names the old and new modes.
- **Page templates.** None changed.

### A recovery's enrolment says it signs out other devices

- **Before and now.** After a recovery code sign-in, the enrolment step said only that the app asks for a second factor. It now adds "Finishing this signs you out on every other device.". `AccountWords` gains `pending.recoveredLine`.
- **Why.** In `@cplieger/access` 1.0.0-dev.29 the enrolment a recovery code leads to ends every other session of the account.
- **Search for.** An app's own `AccountWords`, which needs the new key. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A complete `AccountWords` without the key fails to compile. Overrides through `wordsOf` need nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Under the second-factor rule, sign in with a recovery code. The enrolment step says it signs you out on every other device.
- **Page templates.** None changed.

### Single sign-on without a second factor is worded

- **Before and now.** A single sign-on refused because the provider reported no second factor read as the generic error, and single sign-on turned off by the second-factor rule read as unavailable. Now a sign-in's, link's or step-up's return with `?auth_error=auth_second_factor_required` says the provider did not report a second factor and asks to use it there. A pending create or link refused with reason `oidc_assurance` keeps the identity and offers "Confirm with Authelia". `auth_oidc_unavailable` with reason `oidc_multi_factor_unset` says the admin has not set how the provider reports one, on every screen that starts single sign-on. Access settings shows that, or single sign-on not set up, under the current mode from the start, while `state()` names no provider. The app's "Require a second factor" field has two new words: what turning it on signs out, and the refusal of a save with no multi-factor claim. `AccountWords` gains `oidc.noSecondFactor`, `link.noSecondFactor`, `auth_oidc_unavailable.oidc_multi_factor_unset`, `settings.multiFactorUnset`, `settings.requireSecondFactorEnds` and `settings.multiFactorClaim`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 checks the provider's multi-factor evidence while the app requires a second factor, answering reason `oidc_assurance` or the callback's `auth_second_factor_required`, keeps single sign-on off with `oidc_multi_factor_unset` until the rules name the claim, and ends password-only sessions when the rule turns on.
- **Search for.** An app's own `AccountWords`, which needs the six keys. Also an app's own second-factor settings form, to show `settings.requireSecondFactorEnds` under the rule and `settings.multiFactorClaim` on a `RulesError` for `OIDCMultiFactor` (see [the account screens](screens/account.md)). No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A complete `AccountWords` without the six keys fails to compile. Overrides through `wordsOf` need nothing. An app form without the two settings words saves as before.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Require a second factor with no multi-factor claim set, then open Access settings. The note under the mode says single sign-on is off until the claim is set.
- **Page templates.** None changed.

### Every write on a pending identity names its attempt

- **Before and now.** "Link this identity" sent its writes with no attempt, so a write from a page drawn before a newer provider sign-in in the same browser acted on the identity the browser held last. Every write now sends the attempt the screen drew, and one that a newer sign-in replaced redraws the newer identity with "This sign-in was replaced by a newer one.". An ended one goes back to sign-in as before. `PendingLinkView.attempt` is required, and `SignInClient`'s `oidcStartConfirm`, `oidcLinkPending`, `oidcCreatePending` and `oidcLinkByAdmin` take `attempt`. "Create account" no longer reads `auth_token_invalid`. `AccountWords` gains `link.replaced`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 requires the attempt on the four pending writes, answers a stale one `auth_not_found` with the cookie kept, and no longer answers a pending create with `auth_token_invalid`.
- **Search for.** In TypeScript and JavaScript, a test double of the access client passed to `mountSignIn` whose `oidcPending` answers no `attempt`, or whose four writes take no request. Also the new key in an app's own `AccountWords`. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A typed test double without `attempt` fails to compile, and so does a complete `AccountWords` without `link.replaced`.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Sign in with single sign-on to an identity no account uses, sign in with it again in another tab, then press "Create account" in the first. It reads "This sign-in was replaced by a newer one." over the newer identity.
- **Page templates.** None changed.

### Single sign-on only offers a recovery by single sign-on

- **Before and now.** Under `sso: "only"`, a person whose link was gone could reach their account only through a sign-in that left the identity pending. The sign-in screen now offers "Recover with Authelia" under the recovery hint, with "With a temporary password from the app's owner, link your Authelia sign-in to your account.", when the host mounts `"pending-link"` and its client has `oidcStartRecover`, `oidcLinkByAdmin`, `oidcPending` and `oidcStartLink`. Its return draws the admin link with no confirm and no create. A return with `?auth_error=auth_identity_taken` reads "This Authelia account already signs in to an account here. Sign in with Authelia instead.". `SignInClient` gains `oidcStartRecover?()`, `accountActions` gains `auth.oidc_recover`, and `AccountWords` gains `signIn.recover`, `signIn.recoverBusy`, `signIn.recoverLine` and `oidc.identityTaken`.
- **Why.** `@cplieger/access` 1.0.0-dev.29 adds `oidcStartRecover`, whose callback creates and signs in no account and leaves the identity pending for the owner's temporary password, which only `sso: "only"` accepts.
- **Search for.** A runner's action list, and an app's own `AccountWords`, which needs the four keys. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A client without `oidcStartRecover` offers no recovery. A complete `AccountWords` without the four keys, and a runner `switch` over every action, fail to compile.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Under single sign-on only, open the sign-in page. "Recover with Authelia" shows under "Lost access?", and its press goes to the provider.
- **Page templates.** None changed.

## Every enhancement keeps one lifecycle contract

[Principles](principles.md#nothing-runs-on-import) states the six rules each `enhance…`, `install…` and `mount…` keeps. These modules changed to keep them. `enhanceLoader` did not change: a second call while it moves already did nothing.

### `enhanceSecret` and `enhanceDateRange` throw on markup they cannot use

- **Before and now.** `enhanceSecret` returned a handle that did nothing when the secret had no `data-part="saved"`, Replace button, `data-part="keep"` or field in `data-part="edit"`. It now throws a `TypeError`, "secret: the secret has no …", naming each missing hook, before it writes anything. `enhanceDateRange` returned silently when the range held fewer than two `<input type="date">`. It now throws a `TypeError` that begins "date-range: ". Every `TypeError` `enhanceSecret` throws now begins "secret: ": a state other than `set`, `not_set` or `unreadable`, a save outcome other than `kept`, `replaced` or `cleared`, and a Clear button without its checkbox.
- **Why.** A template that lost a hook drew a secret no one could replace, or a quick range that filled nothing, and nothing said so. A `TypeError` before the first write names the broken template and leaves the server's HTML as it came.
- **Search for.** `cp-secret` in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and TypeScript: each one holds a `data-part="saved"` with a Replace button, and a `data-part="edit"` with its field and a `data-part="keep"` button, as [secret](forms/secret.md) shows. Each fieldset passed to `enhanceDateRange` holds two `<input type="date">`. In tests, `toThrow` matchers on the old messages, such as "A secret's state is set, not_set or unreadable".
- **Left alone.** A secret or a range with every hook works as before. One missing a hook throws, so the page's script stops at that call instead of going on past an inert field.
- **Apps affected.** None known. A search of the default branches of grelot, subflux, marotte, seadex-scout, manade, forge-scout, knell and access found no app that imports `@cplieger/ui/secret` or `@cplieger/ui/date-range`.
- **Check.** Open Settings and press Replace on an API key. The field opens, and Keep saved value closes it again.
- **Page templates.** None changed. `templates/settings.html` already carries every hook.

### A second `createTheme` ends the first

- **Before and now.** Each `createTheme` call made a controller that followed the OS and other tabs until it was disposed, so two on one page both applied a change and both called `onChange`. A page now has one live controller: a second `createTheme` disposes the first. A controller made under an aborted `signal` applies nothing and follows nothing. Its `get()`, `set()` and `cycle()` only keep the choice in memory.
- **Why.** One change in another tab ran `onChange` once for each controller, so a settings screen that made its own controller beside the page's ran its handler twice. A page that disposed a screen's controller before mounting the next relied on nothing more.
- **Search for.** `createTheme(` in TypeScript and JavaScript. Make one per page, and hand that controller to the screens that show or change the theme rather than calling `createTheme` again.
- **Left alone.** A page with one controller works as before. On a page with two, the first stops following the OS and other tabs. A call on its handle, such as `set()` or `cycle()`, still applies the choice and calls its `onChange`. `applyTheme` did not change, so an app that imports only it, as seadex-scout's prepaint does, needs nothing.
- **Apps affected.** None. seadex-scout imports only `applyTheme` from `@cplieger/ui/theme` and calls no `createTheme`. marotte's `createTheme` is its own copy.
- **Check.** Choose Dark in Settings in one tab. Another tab of the app turns dark once, and its settings screen reads Dark.
- **Page templates.** None changed.

### A second call on the same element replaces the first

- **Before and now.** `enhanceToggle`, `enhanceReveal` and `enhanceConnectionTest` each added a second set of listeners on a second call on the same button, so one press ran `onChange` twice, flipped the field to text and back, or ran the check twice. `enhanceDateRange` added a second listener that unchecked the quick range the first had just filled. `enhancePill` refused a second call while the first held a served pill. Each of these, and `enhanceRovingFocus` and `enhanceSecret`, now ends the first call on that element and installs anew.
- **Why.** A page that replaces a fragment on every live update enhances the same element again, and a press should act once.
- **Search for.** `enhanceToggle`, `enhanceReveal`, `enhanceConnectionTest`, `enhanceDateRange`, `enhancePill`, `enhanceRovingFocus` and `enhanceSecret` in TypeScript, where a second call on one element relied on the first staying live. Once the second call runs, the first's listeners are gone and a connection test's `start()` from the first handle does nothing, so drive the element through the second call's handle.
- **Left alone.** One call per element works as before. A second call's handle is the live one, and the first call's signal no longer ends it.
- **Apps affected.** None known. No app's default branch imports any of these subpaths.
- **Check.** Press a toggle switch once. It changes once, and the screen saves one change.
- **Page templates.** None changed.

### An aborted signal hands back the served markup and writes nothing

- **Before and now.** Aborting `enhancePill`'s signal removed the `.cp-pill` the page was served with, and aborting `enhanceRovingFocus`'s removed every item's `tabindex`, the served ones included. Each now removes only what it wrote: a served pill gets back its `style`, `hidden` and still mark as it came, and each item gets back its served `tabindex`. `enhanceConnectionTest` and `enhanceSecret`, called under a signal that had already aborted, wrote the button's `type`, `role` and `data-cp-state`, or the secret's state, `disabled` field and `aria-pressed`. They now write nothing.
- **Why.** A fragment the page replaces hands its markup back as the server wrote it, so an element the server drew keeps its pill and its tab order when the script lets go.
- **Search for.** In app code and tests, a step after an abort that redraws a served `.cp-pill` or sets each item's `tabindex` again, which is no longer needed. Tests that expect a served pill gone after the abort, or an aborted connection test's button to carry `data-cp-state`.
- **Left alone.** A pill or a tab order the script made goes on abort as before. A served pill stays where it is, and a served `tabindex` keeps its value.
- **Apps affected.** None known. No app's default branch imports any of these subpaths.
- **Check.** Load a page with server-drawn tabs, then leave it for another screen in the app and come back. The current tab keeps its pill, and Tab reaches it.
- **Page templates.** None changed.

## The account screens on @cplieger/access 1.0.0-dev.24

The account screens and their shape types follow `@cplieger/access` 1.0.0-dev.24 and later. Its own steps are in access's `docs/migrating.md`, "Upgrading to v1.0.0-dev.24".

### The account types take access 1.0.0-dev.24's shapes

- **Before and now.** `PendingLinkView.can_create` was optional, and is now required beside a new required `fresh`, which is false when a link must sign the identity in again with the provider first. `OIDCReturn` gains `{ kind: "confirmed" }`, the return from that second sign-in. `SessionNow.auth_time` is optional, and `SessionView` gains an optional `auth_time`: both are absent for a single sign-on session whose provider stated no sign-in time. `SignInClient` gains the optional `oidcStartConfirm` and `oidcStartLink`, which the host's `@cplieger/access` client already carries.
- **Why.** `@cplieger/access` 1.0.0-dev.24 answers these fields, and its strict decoders refuse an answer without the required ones.
- **Search for.** `@cplieger/access` in `package.json`: pin 1.0.0-dev.24. In TypeScript and JavaScript, a test double of the access client whose `oidcPending` answers a `PendingLinkView` without `can_create` or `fresh`, and code that reads `auth_time` from `me().session` or a `SessionView` as always present. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A typed test double without `can_create` or `fresh` fails to compile, and so does an app still on `@cplieger/access` 1.0.0-dev.20, whose client's pending read has no `fresh` and so does not fit `SignInClient`.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** After a single sign-on sign-in that left an identity unlinked, the sign-in page still offers to link it or create an account.
- **Page templates.** None changed.

### An ended session always reads "session-ended"

- **Before and now.** `SignedOutReason` was `"session-ended" | "transport-changed" | "signed-out"`, and `SignInArrival` listed `"transport-changed"` too. A refusal with reason `transport_changed` ended a screen with `"transport-changed"`, and the sign-in screen opened with "You were signed out because the connection changed between HTTP and HTTPS.". Both types lose the member, and every ended session reads `"session-ended"`. `AccountWords` loses `arrived.transport-changed`, and the security log no longer words a `session_revoked` with detail `transport_changed` on its own: it reads "Signed out".
- **Why.** `@cplieger/access` 1.0.0-dev.24 has no plain session, so no session ends because the connection changed, and the reason `transport_changed` is gone from its wire.
- **Search for.** `transport-changed` and `transport_changed` in TypeScript and JavaScript, an `onSignedOut` handler and a sign-in page's `arrived` included. Also `arrived.transport-changed` in an app's own `AccountWords` or overrides. Search end-to-end tests for "the connection changed between HTTP and HTTPS". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A `switch` over `SignedOutReason` or `SignInArrival` with a `"transport-changed"` case fails to compile, and so does a complete `AccountWords` that keeps the word. A sign-in address with `?arrived=transport-changed` opens with no notice.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Let a session expire on Account and security. The sign-in page opens with "Your session ended. Sign in to continue.".
- **Page templates.** None changed.

### Account and security shows each session's sign-in time

- **Before and now.** Account and security showed no sign-in time. The line at its top now ends with it, "Signed in as mika with a passkey at 09:02.", or reads "Signed in as mika with Authelia. Sign-in time unknown." when `me().session` has no `auth_time`. The sessions table gains a "Signed in" column after "Signed in with", a `<time>` of each session's `auth_time`, or "Unknown" without one. `security.signedIn` takes a third argument, `when`, the time as text or `undefined`, and `AccountWords` gains `sessions.signedIn` and `sessions.signedInUnknown`.
- **Why.** `@cplieger/access` 1.0.0-dev.24 sends `auth_time` on each session, absent for a single sign-on session whose provider stated no sign-in time, and the screens show what it sends.
- **Search for.** `security.signedIn` in an app's own `AccountWords` or overrides: take the third argument. A complete `AccountWords` adds `sessions.signedIn` and `sessions.signedInUnknown`. In end-to-end tests, the exact text "Signed in as" and a sessions table cell read by its column number, since the columns after "Signed in with" move one to the right. No CSS or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An override of `security.signedIn` that takes two arguments still compiles and shows no time. A complete `AccountWords` without the two new keys fails to compile. Overrides through `wordsOf` need nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open Account and security. The top line names the sign-in time, and the sessions table has a "Signed in" column.
- **Page templates.** None changed.

### A body access could not read has its own words

- **Before and now.** `auth_bad_request` with reason `malformed_json` read "The server could not do this. Try again in a moment.", and in the confirm-it-is-you dialog "Enter the 6 digits from your authenticator app." on a password. Every screen now words it with the new `generic.malformed`, "The app could not read what was sent. Check for unusual characters, then try again.": on the field that sent it where the screen marks one, else in a notice.
- **Why.** `@cplieger/access` 1.0.0-dev.24 refuses a request body holding a lone surrogate, invalid UTF-8 or a repeated member name with that reason, where it read one before. A retry sends the same body, so the generic words gave the person no way forward.
- **Search for.** `generic.server` and `malformed_json` in an app's own `AccountWords` or overrides: a complete `AccountWords` adds `generic.malformed`. In end-to-end tests, "The server could not do this" asserted after a refused submit. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A complete `AccountWords` without the new key fails to compile. Overrides through `wordsOf` need nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** On the sign-in page, set the username field to `"a\ud800"` in the browser console, then sign in. The notice reads "The app could not read what was sent.".
- **Page templates.** None changed.

### An ended single sign-on attempt says a newer sign-in can replace it

- **Before and now.** `link.expired` read "Your sign-in expired. Sign in with Authelia again.", and a return with `?auth_error=auth_not_found` read "Single sign-on did not finish. Try again, or sign in another way.". Both now read "Your sign-in with Authelia ended: it timed out, or a newer sign-in in this browser replaced it. Sign in again." as a warning over the plain sign-in screen, which sends nothing more for that attempt.
- **Why.** In `@cplieger/access` 1.0.0-dev.24 a pending single sign-on identity belongs to the browser session its callback ran in: a sign-in or sign-out in that browser ends it, and the pending read, the confirm and every submit then answer `auth_not_found`, as they do once its 10 minutes pass.
- **Search for.** `link.expired` in an app's own `AccountWords` or overrides, and in end-to-end tests the text "Your sign-in expired". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** An override of `link.expired` keeps its own words, now shown for the return's `auth_not_found` too.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Sign in with single sign-on to an identity no account uses, sign in in another tab of the same browser, then reload the first tab. It reads "Your sign-in with Authelia ended".
- **Page templates.** None changed.

### Linking to an existing account goes through the provider once more

- **Before and now.** On "Link this identity", signing in to an existing account called `client.oidcLinkPending()`, which linked the identity, then went to `next`. Now the sign-in starts the account's own link flow, `client.oidcStartLink({ redirect })`, and goes to the provider, which signs the person in once more and returns to `redirect` with `?oidc=linked` or the link's refusal, worded by Account and security. The screen offers the link only when the client has `oidcStartLink`, and the sign-in that links only when the host also passes `linkReturn`. `oidcLinkPending` links only for a browser already signed in (the next section). `mountSignIn` takes `linkReturn`, the page that mounts Account and security (a path as `mountSecurity`'s `redirect` takes it, else a `RangeError` at mount). A sign-in that goes on to the provider skips `onSignedIn`, so its `cloneWarning` waits for the next sign-in. The start runs as `auth.oidc_link`, as Account and security's own link does, and `auth.link_pending` becomes `auth.pending_link` (the next section). `link.existingLine` reads "Sign in to that account here, then sign in with Authelia once more to link it.", and `AccountWords` gains `oidc.linkRecent`, "Linking Authelia needs a recent sign-in. Choose Link Authelia again to confirm it is you.", for a link that returns `auth_recent_auth_required`.
- **Why.** In `@cplieger/access` 1.0.0-dev.24 a pending identity belongs to the browser session its callback ran in, and a local sign-in ends it: `oidcLinkPending` then answers `auth_not_found`. The link flow binds the identity to the session that asked for it.
- **Search for.** In TypeScript and JavaScript, `oidcLinkPending` in a test double or a client wrapper passed to `mountSignIn`. Also `mountSignIn(` calls, to pass `linkReturn`. Also `auth.link_pending` in a runner or an action log filter. Also `link.existingLine` and `oidc.linkRecent` in an app's own `AccountWords` or overrides. In end-to-end tests, a link that expects the app to open right after the sign-in. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A client without `oidcStartLink` gets no "Link this identity": a return with `?oidc=not_linked` says the identity is not linked. A `mountSignIn` without `linkReturn` offers no sign-in under "Link to an existing account", and keeps the signed-in browser's link, the admin link and "Create a new account". A runner `switch` with an `"auth.link_pending"` case fails to compile, and so does a complete `AccountWords` without `oidc.linkRecent`.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Sign in with single sign-on to an identity no account uses, then sign in to an existing account on "Link this identity". The browser goes to the provider, then to Account and security with "Authelia is linked. You can sign in with it.".
- **Page templates.** None changed.

### A browser already signed in links the identity to its account

- **Before and now.** "Link this identity" always asked the person to sign in to the account, even in a browser already signed in to it. Now, when `client.me()` answers an account, it says "You are signed in here as sam." and offers "Link to sam", which calls `client.oidcLinkPending()` and then goes to `next` signed in as sam. While the pending read answers `fresh: false`, "Confirm with Authelia" stands in its place, as for the admin link. Its answers: `confirm_required` starts the confirm, `not_admitted` and `auth_not_found` end the attempt as the other submits do, and `auth_identity_taken`, `auth_already_linked` and `auth_oidc_unavailable` are worded over the offer. `auth_recent_auth_required` says "Your sign-in as sam is too old to link this identity directly." and `auth_session_expired` says "Your session ended. Sign in to continue." Both then draw the link as for a signed-out browser. `SignInClient` gains `me?()`, and `oidcLinkPending?()` answers the account (`MeView`) where it answered `unknown`. `accountActions` names the link `auth.pending_link`, where it was `auth.link_pending`. `AccountWords` gains `link.signedIn`, `link.direct` and `link.notRecent`.
- **Why.** `@cplieger/access` 1.0.0-dev.24 keeps `LinkPendingOIDC` for a browser that was signed in before it went to the provider, once its proof is fresh, under the session the pending identity belongs to. Signing in again there ends the pending identity and sends the person through the provider a second time.
- **Search for.** In TypeScript and JavaScript, a client wrapper or test double passed to `mountSignIn` that lacks `me` or `oidcLinkPending`, or whose `oidcLinkPending` answers something other than the account. Also `auth.link_pending` in a runner or an action log filter. Also the three `link.*` keys in an app's own `AccountWords`. In end-to-end tests, a link screen that expects a sign-in form in a browser already signed in. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A client without `me` or `oidcLinkPending` draws the sign-in that starts the link flow, as for a signed-out browser. A runner `switch` with an `"auth.link_pending"` case, and a complete `AccountWords` without the three keys, fail to compile.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Signed in as an account with no linked identity, open the sign-in page and choose single sign-on with an identity no account uses. "Link this identity" offers "Link to" that account, and its press opens the app.
- **Page templates.** None changed.

### An admin link confirms the identity with the provider first

- **Before and now.** Under single sign-on only, "Link this identity" always drew the admin link's username and temporary password. Now, while the pending read answers `fresh: false`, it draws "Linking needs a new sign-in with Authelia first, to confirm this identity is yours." and "Confirm with Authelia" in their place, which calls `client.oidcStartConfirm()` and goes to the provider. A submit answering `auth_oidc_failed` with reason `confirm_required`, the admin link or "Create account", starts the same confirm. The provider's return, `?oidc=confirmed`, reads the identity again and draws the form empty with "Authelia confirmed this identity. Fill in the form again and send it." A return with `?auth_error=auth_invalid_credentials` while an identity waits says "Authelia signed in a different account from the one waiting to be linked." over the form. Nothing is sent by itself on the return. `accountActions` gains `auth.pending_confirm`, and `AccountWords` gains `link.confirmLine`, `link.confirm`, `link.confirmBusy`, `link.confirmedAgain` and `link.otherAccount`.
- **Why.** `@cplieger/access` 1.0.0-dev.24 links a pending identity only while its provider proof is fresh, and a sign-in's proof never is. The submits answer `confirm_required` when the rules name a claim the pending cookie lacks.
- **Search for.** In TypeScript and JavaScript, a test double of the access client passed to `mountSignIn` that lacks `oidcStartConfirm` or whose `readOIDCReturn` does not read `oidc=confirmed`. Also `auth.pending_confirm` and the five `link.*` keys in a runner, an action log filter or an app's own `AccountWords`. In end-to-end tests, an admin link that submits straight after a single sign-on sign-in. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A complete `AccountWords` without the five keys, or a runner `switch` over every action, fails to compile. A client without `oidcStartConfirm` draws the admin link as before, which access then refuses with `confirm_required`.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Under single sign-on only, sign in with an identity no account uses. "Link this identity" offers "Confirm with Authelia". After the provider, the empty admin link form says Authelia confirmed the identity.
- **Page templates.** None changed.

### An identity the app does not admit says so

- **Before and now.** A single sign-on return with `?auth_error=auth_forbidden` read "Single sign-on did not finish. Try again, or sign in another way." on the sign-in screen and on Account and security. A create or admin link on "Link this identity" answering `auth_forbidden` with reason `not_admitted` read "This is not allowed." and kept the forms. Both now read the new `auth_forbidden.not_admitted`, "This app does not admit this account. Ask an administrator.", and a refused submit returns to the plain sign-in screen, sending nothing more for that attempt.
- **Why.** In `@cplieger/access` 1.0.0-dev.24 the admission rule answers `auth_forbidden` at every callback, whether the identity is linked to an account or not, and the pending create, link and admin link check it again, answering reason `not_admitted` and clearing the pending identity.
- **Search for.** `auth_forbidden` in an app's own `AccountWords` or overrides: a complete `AccountWords` adds `auth_forbidden.not_admitted`. In end-to-end tests, "Single sign-on did not finish" asserted after a provider refused the account by group. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A complete `AccountWords` without the new key fails to compile. Overrides through `wordsOf` need nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** With an admission rule the provider's account does not meet, choose "Sign in with Authelia". The sign-in screen reads "This app does not admit this account. Ask an administrator.".
- **Page templates.** None changed.

### An enrolment the server ends starts again at the form

- **Before and now.** During a setup, an invite or a registration under the second-factor rule, an authenticator code or passkey finish that the server refused for the attempt itself kept the step drawn, though its ticket was spent: `auth_setup_token_required` read "Enter the setup token." over the step, and `auth_setup_complete`, `auth_username_taken`, `auth_registration_closed` and `auth_registration_full` read "The server could not do this. Try again in a moment.". The screen now goes back to its form and words the refusal as its form's own submit does: setup marks the token field with "Enter the setup token." (keeping its value), or says it in a notice when the app asks for no token field, and goes to sign-in on `auth_setup_complete`. For a username taken meanwhile, an invite or a registration marks the username field with "That username is taken. Choose another." A registration settles on "This app is not taking new accounts. Ask an administrator for an invite." for `auth_registration_closed` and shows the warning "Too many new accounts are waiting for approval. Try again later." for `auth_registration_full`.
- **Why.** In `@cplieger/access` 1.0.0-dev.24 `authPendingTOTPFinish`, `authPendingPasskeyFinish` and `authSetupPasskeyFinish` drop the ticket on each of these answers and create nothing. A setup begun with no token finishes only while the app still asks that client for none. Another setup can finish first, another person can take the name, and the owner can close registration or the waiting accounts reach the cap while the person enrols.
- **Search for.** In end-to-end tests, a second-factor step still drawn after one of these answers. No type, CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** Nothing to change in an app.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Under the second-factor rule, set up from an address the app asks a token of, leaving the token empty, and finish the authenticator step. The setup form returns with "Enter the setup token." on the token field.
- **Page templates.** None changed.

### Users and Access settings word a single sign-on step-up that failed

- **Before and now.** A single sign-on step-up started from Users or Access settings that failed at the provider came back to that page with `?auth_error=<code>` and showed nothing. The code stayed in the address. Both screens now read the return as Account and security does: `auth_oidc_failed` (a repeated or mixed callback among them) says "Single sign-on did not finish. Try again, or sign in another way.", `auth_oidc_unavailable` (a stale key set among them) says "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.", `auth_forbidden` says "This app does not admit this account. Ask an administrator." and `auth_rate_limited` asks to try again later, and the screen removes the outcome from the address.
- **Why.** In `@cplieger/access` 1.0.0-dev.24 a callback that repeats or mixes its response parameters fails with `auth_oidc_failed`, and a key set past its 7-day limit with `auth_oidc_unavailable`. A step-up's failure lands on the page it began on.
- **Search for.** `mountUsers` and `mountAccessSettings` calls whose `access` is not `@cplieger/access`'s module: their `access` is now a `StepUpReturnAccess`, which adds `readOIDCReturn`. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** An app passing `import * as access from "@cplieger/access"` changes nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open Users with `?auth_error=auth_oidc_unavailable`. The notice says single sign-on is unavailable, and the address loses the parameter.
- **Page templates.** None changed.

### A single sign-on link or step-up that another sign-in overtook says so

- **Before and now.** A link or step-up whose provider callback arrived after someone else signed in on the browser came back with `?auth_error=auth_session_required` and read as "Single sign-on did not finish." Account and security, Users and Access settings now say "Someone signed in on this browser before single sign-on finished, so nothing changed. Try again." `AccountWords` gains `oidc.sessionRequired`.
- **Why.** In `@cplieger/access` 1.0.0-dev.24 a link or step-up commits only under the session that began it, and answers any other session with `auth_session_required` on the page the flow began on.
- **Search for.** An app's own `AccountWords`, which needs the new key. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A partial `words` override keeps the default words for the new key.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open Account and security with `?auth_error=auth_session_required`. The notice names the other sign-in, and the address loses the parameter.
- **Page templates.** None changed.

### A single sign-on step-up that signed in another provider account says so

- **Before and now.** A single sign-on step-up whose provider signed in an account other than the one linked to the person came back with `?auth_error=auth_invalid_credentials` and read as "Single sign-on did not finish. Try again, or sign in another way.", so trying again repeated the refusal. Account and security, Users and Access settings now say "{provider} signed in a different account from the one linked to yours. Sign out of {provider}, then try again." Users and Access settings show a failed return's notice once their first read names the provider. `AccountWords` gains `oidc.otherAccount`.
- **Why.** In `@cplieger/access` 1.0.0-dev.24 a step-up commits only for the identity linked to the user, and answers any other identity with `auth_invalid_credentials` on the page the step-up began on.
- **Search for.** An app's own `AccountWords`, which needs the new key. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A partial `words` override keeps the default words for the new key.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open Users with `?auth_error=auth_invalid_credentials`. The notice names the provider and asks to sign out of it, and the address loses the parameter.
- **Page templates.** None changed.

### Passkey refusals and a proof the page did not know of are worded

- **Before and now.** A passkey add, setup or proof that the server refused with `auth_ceremony_invalid`, `auth_unknown_credential`, `auth_assertion_failed` or `auth_registration_failed` read as the generic server error. It now reads as the matching passkey outcome: "The passkey request ran out of time. Try again.", "That passkey is not registered here. …" or "That passkey could not be checked. Try again." A passkey add or removal answered `auth_bad_request` `second_factor_proof_required` read as the generic error too. Account and security now reads the account again and says the next press asks for the second factor.
- **Why.** In `@cplieger/access` 1.0.0-dev.24 a registration's server refusals reach the screen as a refusal, not as a passkey outcome, and a change made from a page drawn before a second factor was set up elsewhere is refused until it carries a proof.
- **Search for.** Nothing: no key, option or type changed.
- **Left alone.** Every app.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** With Account and security open, set up an authenticator app from another device, then press "Add a passkey" on the open page without reloading it. The notice asks for the code, and pressing again opens "Confirm with your second factor".
- **Page templates.** None changed.

### A link's identity conflicts and an unavailable provider are worded on "Link this identity"

- **Before and now.** On "Link this identity", the admin link answering `auth_identity_taken` or `auth_already_linked`, and the admin link, "Create account" or "Confirm with Authelia" answering `auth_oidc_unavailable`, read "The server could not do this. Try again in a moment.". They now read "That identity is linked to another account.", "Your account already has a single sign-on identity. Unlink it first." and "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.", and the form stays.
- **Why.** `@cplieger/access` 1.0.0-dev.24 lists these codes among the answers of the pending create, the admin link and the confirm's start.
- **Search for.** Nothing: no key, option or type changed.
- **Left alone.** Every app.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Under single sign-on only, link a waiting identity with an admin's temporary password to an account that already has one. The notice reads "Your account already has a single sign-on identity. Unlink it first.".
- **Page templates.** None changed.

### A single sign-on step-up's return offers the held action instead of opening it

- **Before and now.** Coming back from a single sign-on step-up, Account and security and Users opened the held action's question or form by themselves, or focused its control. Now the screen says "Identity confirmed." in its notice, with a button naming the action, such as "Continue: Revoke". Only that button opens the question or form, its text fields empty, or focuses an action that writes at once. A return that holds no action, Access settings' included, shows "Identity confirmed." alone. `AccountWords` gains `stepUp.returned` and `stepUp.reopen`.
- **Why.** Nothing opens or runs after a redirect without the person's click, and the screen says why they came back.
- **Search for.** An app's own `AccountWords`, which needs the two new keys, and end-to-end tests that expect a dialog open on the return: they press "Continue: …" first. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A partial `words` override keeps the default words for the new keys.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** On Account and security, press Revoke… on a key, answer the question, and confirm with single sign-on. Coming back says "Identity confirmed." with "Continue: Revoke", no question is open, and pressing the button opens it with nothing revoked.
- **Page templates.** None changed.

### The setup token's help shows the whole host command

- **Before and now.** `mountSetup` took `token: { help, value }`, where `help` was the app's own text or node naming the command, and `AccountWords.auth_setup_token_required` could be a function of `PageHost` (`{ hostname, ipOrLocalhost }`) to word a missing token by the page's address. `mountSetup` now takes `token: { command, value }`, where `command` is the whole host command that prints the token, such as `docker exec <container> <app> setup-token`, and the field's help reads "Run this on the app's host to print it:" followed by the command in `<code>`. `auth_setup_token_required` is a string. The field hides the token, as a password field does, with "Show setup token" to reveal it, and keeps the token the person sent when an enrolment's finish asks for it again. `PageHost` leaves the exports, and `AccountWords` gains `setup.tokenHelp` and `setup.tokenShow`.
- **Why.** The setup screen shows the exact command that prints the token, one step per installation, and the same text at every address, so the person reads one instruction whichever address they opened the app at.
- **Search for.** `mountSetup` calls with `token: { help` in TypeScript and JavaScript. Also `PageHost`, `ipOrLocalhost` and an `auth_setup_token_required` function in an app's own `AccountWords` or overrides. Also end-to-end tests that expect the old help text. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A `token: { help }` option, an import of `PageHost` and a function for `auth_setup_token_required` fail to compile. A complete `AccountWords` without `setup.tokenHelp` or `setup.tokenShow` fails to compile. A partial `words` override keeps the default.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open the setup page at `localhost` and at the app's hostname. Both show "Run this on the app's host to print it:" and the same whole command under the token field.
- **Page templates.** None changed.

### A registration screen creates accounts while access takes them

- **Before and now.** No screen called access's registration routes, so an app that turned registration on had no way for a person to use it. `mountRegister(panel, options)` is new: a username with a password (`registerPassword`) or a passkey (`signUpWithPasskey`), the second factor a rule asks for, the wait for an administrator's approval, and every refusal of the routes in words. `mountSignIn` links it as "Create an account" while `state()` reads `registration` `"open"` or `"approval"`, at `registerPath` (default "/register"). A state with any other `registration` reads as unreadable, with the server error and Retry. A recovery code the registration issued shows even when the screen ended while it was answered, and `onSignedIn` gets the sign-in without `recovery_code`. `StateResponse` gains `registration?`, `RegistrationMode` is exported with `RegisterClient`, `RegisterAccess` and `RegisterOptions`, `accountActions` gains `auth.register` and `auth.register_passkey`, and `AccountWords` gains `signIn.register`, `registration.title`, `registration.approval`, `registration.signIn`, `registration.noWay`, `auth_registration_closed` and `auth_registration_full`.
- **Why.** access 1.0.0-dev.24 offers self-registration, and the account screens represent access's account API whole.
- **Search for.** An app whose access rules set a registration mode: mount `mountRegister` at `registerPath`. An app's own `AccountWords`, which needs the new keys, and its own runner's action list. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** Under `registration` `"off"`, or with none in `state()`, the sign-in screen links nothing. A partial `words` override keeps the default words for the new keys.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** With registration open, the sign-in screen shows "Create an account". On that page a username and a password create the account and sign it in. Under approval, the same steps end on "Your account is waiting for an administrator's approval."
- **Page templates.** None changed.

### Invite's `onSignedIn` gets no recovery code

- **Before and now.** `mountInvite`'s `onSignedIn` got the access answer whole, with the `recovery_code` the screen had already shown. It now gets the sign-in without `recovery_code`. The screen takes the link's `#token=` off the address at mount whether or not the host passes `token`.
- **Why.** The screen shows the code once. A host copy is a second place the secret lives. A token the host passes left the link's own in the address bar and the history entry.
- **Search for.** `onSignedIn` handlers passed to `mountInvite` that read `recovery_code`. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names it.
- **Left alone.** A handler that reads `user` or `clone_warning` keeps working. One that reads `recovery_code` reads `undefined`.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Page templates.** None changed.

## The pill keys on its place, not on a mark

### A served `.cp-pill` is the group's first child, and the group takes no `data-cp-pill`

- **Before and now.** The choices of a `.cp-segmented`, a `.cp-tabs` and a phone `.cp-nav` were drawn over the pill by `:has(> .cp-pill)` on the group, such as `.cp-tabs:has(> .cp-pill) > a`, wherever the pill sat among the group's children. The stylesheet now reads the pill's place instead, as `.cp-tabs > .cp-pill ~ a`, so a pill the page is served with is the group's first child. No `data-cp-pill` or other mark on the group stands in for the `:has()`: the stylesheet needs none, and an app writes none. `enhancePill` adds its pill first, takes over a pill the page was served with rather than adding a second, and moves a served pill to the front.
- **Why.** In Chromium a `:has()` left of a combinator makes the group re-test every choice on any change in the page that its argument could see, so on a long chat page one text write cost 48.1 ms, against 25.2 ms without the pill's rule. The pill's own place costs nothing to read. Every rewritten rule keeps its rendered result and its cascade weight, and works in every browser ui supports, down to Chrome or Edge 147, Firefox 154 and Safari 26.4.
- **Search for.** `cp-pill` in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and TypeScript, where the page serves the pill: make it the group's first child. Search CSS for `:has(> .cp-pill)` and `data-cp-pill` in an app's own rules, and key them on `.cp-pill ~` as the stylesheet does.
- **Left alone.** A pill `enhancePill` adds needs nothing. A pill served after the group's choices draws over them, and the selected choice keeps its own fill, until `enhancePill` moves it to the front.
- **Apps affected.** None known. No cplieger app serves a `.cp-pill` or writes a rule on one.
- **Check.** Open a page with tabs and pick another tab. The pill slides under the tab's words, and the words stay readable over it.
- **Page templates.** None changed.

## The theme is stored under ui's own key

### `createTheme`, `applyTheme` and `themeInitSnippet` take no key

- **Before and now.** Each app passed its own `storageKey` to `createTheme`, `applyTheme`, `themeInitSnippet` and `themeInitSnippetFromJSON`. An app could also keep the theme in its own JSON value through a `storage` adapter. The choice now lives under one key ui names, `localStorage["cp-theme"]`. `createTheme` and `applyTheme` throw on a `storageKey`, and `themeInitSnippet` takes `{ attribute }` in place of a key. `themeInitSnippetFromJSON` is gone. `storage` stays only for a test or a demo that must not keep the choice. `ThemeStorage` has no `subscribe`, because only the default storage follows another tab.
- **Why.** Every app stores the theme the same way, so no app names a key or keeps the theme anywhere else. [App conventions](app-conventions.md#theme-storage) states the rule.
- **Search for.** `storageKey`, `themeInitSnippet`, `themeInitSnippetFromJSON` and an adapter's `subscribe` in TypeScript and JavaScript, and every options object and `storage` adapter passed to `createTheme` or `applyTheme`. Remove `storageKey`. `themeInitSnippet(key, attr)` and `themeInitSnippetFromJSON(key, field, attr)` both become `themeInitSnippet({ attribute: attr })`, or `themeInitSnippet()` for `data-theme`. Delete a `storage` adapter in app code, and remove `subscribe` from one a test keeps. In Go templates, search the `*.go`, `*.gohtml`, `*.tmpl` and `*.html` files for a server-rendered snippet that names a key. Then [copy the old choice](#copying-a-choice-stored-under-the-old-key).
- **Left alone.** Options carrying `storageKey` make `createTheme`, `applyTheme` and `themeInitSnippet` throw a `TypeError` that names the fix. That holds for a shared options variable and for JavaScript, which no compiler checks. A key string passed to `themeInitSnippet` fails to compile, and throws when it runs. `themeInitSnippetFromJSON` fails on the missing export. An adapter's `subscribe` fails to compile in an object literal, and is otherwise ignored. No fallback reads the old key, so a choice stored under it comes back only once the app copies it.
- **Apps affected.** None known. A search of the front ends in the cplieger repositories, marotte, subflux, access, reactive, go and the web-terminal repositories, found no app that imports `@cplieger/ui/theme`. The theme code in marotte and the `applyTheme` in web-terminal-ui are their own. Other repositories were not searched.
- **Check.** Choose Dark in Settings, then run `localStorage.getItem("cp-theme")` in the browser console. It returns `"dark"`.
- **Page templates.** `templates/settings.html` names its Sign-in category Security.

### Copying a choice stored under the old key

The copy runs first in the pre-paint script, before `applyTheme` or the snippet. It writes `cp-theme` only while `cp-theme` is absent, so it never overwrites a choice made since, in this app or in another app on the origin. It takes only `light`, `dark` or `system`, leaves the old value as it is, and does nothing when the stored value is not valid JSON or storage is blocked.

```js
// Copies the theme choice stored under oldKey to cp-theme, once.
// field names the choice inside a JSON value; leave it out for a plain string.
function copyOldTheme(oldKey, field) {
  try {
    if (localStorage.getItem("cp-theme") !== null) {
      return;
    }
    let value = localStorage.getItem(oldKey);
    if (value !== null && field !== undefined) {
      try {
        const parsed = JSON.parse(value);
        value = parsed !== null && typeof parsed === "object" ? parsed[field] : null;
      } catch {
        value = null;
      }
    }
    if (value === "light" || value === "dark" || value === "system") {
      localStorage.setItem("cp-theme", value);
    }
  } catch {
    // Storage is blocked, so the page paints the system theme.
  }
}
copyOldTheme("app-theme"); // or copyOldTheme("app-settings", "theme") for a JSON value
```

## An app can state the pointer tier on the root

### `data-pointer="coarse"` or `"fine"` on `<html>` sets ui's pointer tier

- **Before and now.** ui sized controls, hit areas and hover fills from `(pointer: coarse)` alone, and a `data-pointer` on `<html>` changed nothing. Now `data-pointer="coarse"` or `data-pointer="fine"` on `<html>` sets the tier whatever the primary pointer, and with no attribute or another value the tier follows `(pointer: coarse)` as before. The app writes the attribute. ui never writes or stores it, and reads it only in the script helper that sizes a sparkle for the tier. The tier sets `--cp-pointer` and the sizes `--cp-control-h`, `--cp-control-h-sm`, `--cp-hit-min` and `--cp-row-h` on `:root`, and every rule that read the media feature follows the tier: the hit areas of the copy, field, search, secret, toast and token buttons, the switch, checkbox and radio sizes, the hover fills, an input's text size and sparkle among them. App CSS can key on the tier with `@container style(--cp-pointer: coarse)` or `fine`.
- **Why.** `(pointer: coarse)` reports only the primary pointer ([Media Queries 4](https://drafts.csswg.org/mediaqueries-4/#pointer)), and Chromium can miss an attached mouse ([crbug 398065927](https://issues.chromium.org/issues/398065927)), so a touchscreen laptop used by finger kept the mouse sizes, and an app's own touch setting had no way to reach ui's controls.
- **Search for.** `--cp-control-h`, `--cp-control-h-sm`, `--cp-hit-min` and `--cp-row-h` set in app CSS. Also `data-pointer` and `dataset.pointer` in TypeScript, JavaScript and the pre-paint script. Also `@media (pointer: coarse)`, `@media (pointer: fine)` and `not (pointer: coarse)` in app CSS meant to follow ui's tier. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** The change is additive: an app that writes no `data-pointer` sees nothing change. An app that writes `"coarse"` or `"fine"` now sizes ui's controls by it too. An app that sets one of the four tokens on `:root` after ui's stylesheet keeps that value on every tier, so its controls do not follow the tier it states: delete it and write `data-pointer`. App CSS keyed on the media feature keeps following the primary pointer, so under a stated tier it disagrees with ui's controls: key it on `@container style(--cp-pointer: …)`. On a device with no pointer, inputs take the interface size and the page stops overscroll, as at the mouse tier.
- **Apps affected.** marotte, whose pointer mode setting decides its tier and which sets the four tokens itself: it writes `data-pointer` from that setting and drops its copies of the tokens.
- **Check.** On a desktop with a mouse, set `data-pointer="coarse"` on `<html>` in the inspector: buttons turn 44px tall, a code block's Copy target is 44px tall and no button takes a hover fill. Set it to `"fine"`, or remove it: buttons are 32px and the hover fill returns.
- **Page templates.** None changed.

## A video pane's owner pauses it on hide

### The app calls the video handle's `pause()` as it hides the pane

- **Before and now.** `enhanceVideo` watched its pane and paused a playing video once the pane stopped being shown, such as a closed tab panel. It no longer watches the pane. The handle's new `pause()` pauses the video where it is, and the next `load()` stays paused, so the app calls it as it hides the pane. Playback that starts while the pane is not shown still stops at once. A source the app sets on the element itself, through `video.src`, `video.srcObject` or `video.load()`, is the app's to place and play, and only `load()` keeps the place and playback.
- **Why.** The app knows when it hides the pane, so one call there replaces an observer that read the pane's layout on every resize.
- **Search for.** `enhanceVideo` in TypeScript and JavaScript, then the code that hides its pane, such as a tab switch or `hidden` set on an ancestor. Call the handle's `pause()` there.
- **Left alone.** A video playing as its pane hides keeps playing, heard but not seen.
- **Apps affected.** None known. No cplieger app calls `enhanceVideo` yet.
- **Check.** Play a video in a tab panel and switch to another tab. The sound stops, and back on the tab the video is paused where it was.
- **Page templates.** None changed.

## The chart data frames follow go/chartdata v2

### A tree part and a flow link always carry `value`

- **Before and now.** `FrameTreePart.value` and `FrameFlowLink.value` were optional numbers, and the chart read a part or a link without one. Both are now required and `number | null`, `null` for no data, as for any gap. `renderChart` and `applyEvent` refuse a part or a link without `value` with a `TypeError` naming it, such as `data.parts[0].value must be a number or null`. A frame's `type` is now its own frame type's name, such as `"tree"`, so a check of `type` narrows a `Frame` to that frame.
- **Why.** The frames now come from `github.com/cplieger/go/chartdata/v2`, whose contract types both values as required, so a service always sends one and a frame without it is broken.
- **Search for.** `FrameTreePart`, `FrameFlowLink`, `TreeFrame` and `FlowFrame` in TypeScript and JavaScript, and the `parts:`, `children:` and `links:` literals of a frame built in the page: give each part and link a `value`, `null` where there is none. Under a check of a frame's `type`, an `as BinsFrame` or other `as <X>Frame` cast is now one typescript-eslint's `no-unnecessary-type-assertion` reports: remove it. No CSS or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A part or a link without `value` fails to compile, and in JavaScript `renderChart` throws its `TypeError`, so the chart is not drawn. A cast left in place still compiles.
- **Apps affected.** None known. No cplieger app draws a tree frame or reads a flow frame yet.
- **Check.** Open a treemap whose service sends a part with `value: null`. The chart draws, with no tile for that part.
- **Page templates.** None changed.

## Account calls refuse a redirect

### The account client's fetch instance takes `redirect: "error"`

- **Before and now.** The account screens' examples made the client on any `@cplieger/reactive/fetch` instance, and a credential call followed a redirect. The app now makes that instance with `createFetch({ redirect: "error" })`, on `@cplieger/reactive` 2.5.0-dev.2 or later, so no call the screens make follows one. A refused redirect fails with status 0 and code `redirect`, and the screens word it with the new `generic.redirect`, "The app sent this request to another address, so it was not sent on. Ask the app's admin.", where a missing answer reads `generic.network`.
- **Why.** A credential call that follows a redirect can send its credential to an address the app did not choose, and a 301, 302 or 303 turns a write into a GET with no body.
- **Search for.** `createAuthClient` in TypeScript and JavaScript, and the `createFetch` call that makes its `fetch`: add `redirect: "error"`, and move `@cplieger/reactive` to 2.5.0-dev.2 or later. An app's complete `AccountWords` adds `generic.redirect`. No CSS or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A credential call still follows a redirect. A complete `AccountWords` without `generic.redirect` fails to compile. Overrides through `wordsOf` need nothing.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Behind a proxy that redirects `/api/auth/state`, open the sign-in page. It reads "The app sent this request to another address, so it was not sent on. Ask the app's admin."
- **Page templates.** None changed.

## A secret is never a value set elsewhere

### `.cp-set-elsewhere` holds no secret's state

- **Before and now.** A secret the server took from its environment was a `.cp-set-elsewhere` line: `<strong>` with its name, its `.cp-state` word, then a chip such as "from `SONARR_API_KEY`". That pattern is gone. Every secret is a `.cp-secret` field in the app's settings, which the environment may seed once at first start. A `.cp-set-elsewhere` line now shows only a value a file on the host the app documents, such as config.yaml, or an administrator sets.
- **Why.** An app reads no product setting from its environment after first start, so a secret is always the app's own setting, and a line naming an environment variable sent the person to a place the app no longer reads.
- **Search for.** `cp-set-elsewhere` holding a `cp-state` or a chip naming an environment variable, in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and TypeScript. Replace each with a `.cp-secret` field, as [secret](forms/secret.md) shows, saved through the app's settings.
- **Left alone.** The line still draws as before: the stylesheet did not change.
- **Apps affected.** None known. No cplieger app writes a `.cp-set-elsewhere` yet.
- **Check.** Open Settings: each API key is a field with Replace, and no row reads "from" an environment variable.
- **Page templates.** None changed.

## A secret field shows the read's state and can be cleared

### `.cp-secret` takes `set`, `not_set` or `unreadable`

- **Before and now.** A `.cp-secret` had `data-cp-state="saved"` or `"edit"`, and showed Saved for any stored secret. Its `data-cp-state` is now the state the read's `secrets` object gives for the field's path, `"set"`, `"not_set"` or `"unreadable"`, and `enhanceSecret` throws a `TypeError` on any other value, `"saved"` included. Its words are ui's: Saved, Not set, and "Saved, but it cannot be read" in the danger tone. The state text is the `data-part="state"` span. A secret that may be empty takes a `data-part="clear"` Clear button and a hidden `input[type=checkbox][name=clear]` whose `value` is the field's path, so a save sends that path in `clear`. Ship the field and the checkbox `disabled`, so a form sends neither before the script runs. `enhanceSecret` returns `read(state)` for a state a read answered and `saved(outcome)` for what a save answered for the path (`kept`, `replaced` or `cleared`). Either keeps what the person changed while the save was busy. A submit with the field open and empty is stopped with the field's error.
- **Why.** A read reports a stored secret as set, not set, or stored but unreadable, and a save clears a secret only when its path is in `clear`. Saved alone hid a secret whose seal no longer opens, and no field could clear one.
- **Search for.** `cp-secret` with `data-cp-state="saved"` in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and TypeScript, and `cpState` set to `"saved"` on one. Write the read's state there, mark the Saved span `data-part="state"`, and add Clear and its checkbox to each secret the server lets the person clear. A server that read an empty value as clearing reads `clear` now.
- **Left alone.** `enhanceSecret` throws on `"saved"`, so the page's script stops there. Without the script, `"saved"` hides the field and shows the state box as before.
- **Apps affected.** None known. No cplieger app writes a `.cp-secret` yet.
- **Check.** Open Settings with a stored API key whose seal does not open. Its row reads "Saved, but it cannot be read" in red, with Replace and Clear.
- **Page templates.** `templates/settings.html`: the Sonarr API key's `data-cp-state` is `"set"` and its state span is `data-part="state"`.

## The page templates send no credential natively

### `gate-steps.html` takes no key, and `settings.html` posts nothing

- **Before and now.** The steps form of the gate page asked for Sonarr's API key in a form that posts with no script, and the settings page's form had `method="post"`. The steps form now takes no key, token or password, and says to add the key in Settings once setup is done. The settings form is `method="dialog"`, so the browser sends nothing natively, and the app's script saves it with `redirect: "error"`. The connection-test example sends its check with `redirect: "error"` too.
- **Why.** A form that posts natively sends a key over whatever transport the page has, and a 307 or 308 sends its body on to another address.
- **Search for.** A copy of `gate-steps.html` or `settings.html` in an app's HTML or Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`): an `<input>` for a key, token or password inside a `.cp-gate` form, and `method="post"` on a settings form. In TypeScript, a `fetch` that sends such a form without `redirect: "error"`.
- **Left alone.** A copied steps form still posts its key natively, and a settings form still posts natively when its script does not stop the submit.
- **Apps affected.** None known.
- **Check.** Submit the settings form with its script blocked. The network panel shows no request.
- **Page templates.** `gate-steps.html` and `settings.html`.

## The account screens over plain HTTP draw only the refusal

### An `http://localhost` page counts as plain HTTP

- **Before and now.** The account screens sent a credential from any secure context, so an `http://localhost` port, which the browser reads as one, drew the forms. A screen now draws its forms, reads the account and sends a credential only when the page's own origin is `https:` and it is a secure context (`secureTransport()`). An `http://localhost` port, or an HTTPS page framed under a plain one, draws only "This app needs HTTPS." with the link to `state()`'s `https_origin`, and `stepUp` there runs nothing and answers `"failed"` with `auth_https_required`. The sign-in screen checks its `next` option as it checks the `next` query value.
- **Why.** Access refuses every credential over plain HTTP, loopback included, and a session cookie the browser keeps for `localhost` could otherwise ride the first account read.
- **Search for.** An app or its tests that open the account screens on `http://localhost` or `http://127.0.0.1`, in TypeScript, Playwright and vitest configs. Serve them over HTTPS, or, in a test double, stub `origin` to an `https:` one.
- **Left alone.** Over a loopback HTTP port the screens draw the refusal, and no form or account read runs.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open the sign-in page on `http://localhost:<port>`. It shows only "This app needs HTTPS." and no form.
- **Page templates.** None changed.

### An invite or setup link over plain HTTP keeps its token

- **Before and now.** `mountInvite` and `mountSetup` took the link's `#token=` from the address bar on any page, so following "Open Release tracker over HTTPS" from a plain page opened an invite with no token, which said the link does not work. On a plain page they now leave the token in the address bar, draw only the HTTPS refusal, and add `plain.reopen`, "Then open the link you were sent again, with https:// in place of http://.". The HTTPS link never carries the token.
- **Why.** The HTTPS address comes from a read over plain HTTP, so a token sent there could reach an address an attacker chose.
- **Search for.** Nothing: the screens change on their own. An app with its own `words` adds `plain.reopen` if it words every key.
- **Left alone.** An app that passes `token` itself still gets the refusal and the line.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open an invite link with `http://`. The screen shows the HTTPS refusal with the line to open the link again, and the address bar keeps `#token=`.
- **Page templates.** None changed.

### A refusal over plain HTTP ends the whole screen

- **Before and now.** A write refused with `auth_https_required` showed "Needs HTTPS." in its notice or dialog, Users replaced only its list, and a refused first `state()` read offered Retry. Each account screen now ends on that refusal: its requests, the passkey autofill, its dialogs and its listeners stop, and the region holds only "This app needs HTTPS." with the link. `AccountWords` loses `security.needsHttps`.
- **Why.** Access refuses every credential over plain HTTP, so a control left on the screen can only be refused again.
- **Search for.** `security.needsHttps` in TypeScript, in an app's `words` override.
- **Left alone.** An object literal typed as `Partial<AccountWords>` that still sets `security.needsHttps` fails to compile on the excess property.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Over plain HTTP behind a proxy that reports HTTPS, open Account and security and change the password. The screen shows only "This app needs HTTPS." and no dialog stays open.
- **Page templates.** None changed.

### `looksLikeTemporaryPassword` leaves the access types

- **Before and now.** `SignInAccess` and `StepUpAccess` required `looksLikeTemporaryPassword(value): boolean`, and `PendingAccess`, with `SetupAccess` and `InviteAccess`, took it as optional. `SecurityAccess` and the `access` of `mountUsers` and `mountAccessSettings`, which extend `StepUpAccess`, required it too. None of them has it now, and no screen calls it. `StepUpCallbacks.signInAgain` is gone too.
- **Why.** Access refuses every credential route over plain HTTP with `auth_https_required` before it reads anything, so no password a screen could check is ever read there, and over HTTPS a temporary password is safe to send.
- **Search for.** `looksLikeTemporaryPassword` and `signInAgain` in TypeScript and JavaScript, test doubles included, wherever an app builds its own `access` object for `mountSignIn`, `mountSetup`, `mountInvite`, `mountSecurity`, `mountUsers`, `mountAccessSettings` or `stepUp`, or its own `withStepUp`. An app that passes `import * as access` from `@cplieger/access` changes nothing. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** An object literal typed as one of these interfaces that still sets `looksLikeTemporaryPassword` fails to compile on the excess property. One built another way compiles, and the function is never called.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open the sign-in page over plain HTTP. It shows only "This app needs HTTPS." with "Open Release tracker over HTTPS", and no form.
- **Page templates.** None changed.

### The plain-HTTP fields and words leave the account types

- **Before and now.** `StateResponse` had `https_required`, `plain_session` and `temporary_password_https_only`, `SessionNow` and `SessionView` had `secure`, and `TemporaryPasswordResponse` had `https_only`. Each is gone. `AccountWords` loses `signIn.temporaryHttps`, `signIn.looksTemporary`, `signIn.nextNeedsHttps`, `auth_https_required.temporary_password_exposed`, `stepUp.signInTitle`, `stepUp.signIn`, `stepUp.signInBusy`, `stepUp.signInElsewhere`, `stepUp.signInPage`, `plain.withheld`, `plain.session`, `security.plain`, `security.plainUntil`, `sessions.plainUntil` and `users.temporaryHttps`. Over plain HTTP, sign-in, setup, an invite, Account and security, Users and Access settings draw only "This app needs HTTPS." with the link to `https_origin`, and every call that would carry a credential stays home. The "Passkeys and single sign-on need HTTPS." line, the plain session's length, the "Plain HTTP" session line and row, the "Needs HTTPS." holds and the step-up's fresh sign-in are gone.
- **Why.** No plain session exists, and access answers every credential request over plain HTTP with `auth_https_required`, so each of these drew a state that cannot happen.
- **Search for.** `https_required`, `plain_session`, `temporary_password_https_only`, `https_only` and `.secure` on a session in TypeScript and JavaScript, test fixtures and fakes included. Also each word above in an app's own `AccountWords` or overrides. Search end-to-end tests for "Plain HTTP", "Needs HTTPS.", "Sign in again to continue" and "A temporary password works only on". No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A fixture typed as one of these answers that still sets a removed field fails to compile on the excess property, and so does a complete `AccountWords` that keeps a removed word. A word override for a removed key is never read. A test that expects a plain-HTTP form or line fails.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open Account and security over plain HTTP. It shows only "This app needs HTTPS." with the link, and the sessions table, the methods and the keys are absent.
- **Page templates.** None changed.

## A single sign-on step-up returns to a fixed path

### `redirect` is a bare path, and the action rides the continuation

- **Before and now.** `stepUp`, `mountSecurity`, `mountUsers` and `mountAccessSettings` returned from a single sign-on step-up to `redirect`, default this page's path, query and fragment, and a host put the pending action in it, such as `?confirm=revoke-key-12`. Now `redirect` must be a canonical path on this origin of at most 480 bytes, with no query, fragment, control byte, encoded separator or dot segment, else a `RangeError`, and its default is this page's path alone. `StepUpAccess` requires `continuation`. Account and security and Users hold in it the action whose write asked for the step-up, and offer that action's question or form again, its text fields empty, on the return. `stepUp` takes `resume`, a value it holds the same way.
- **Why.** A return address must carry no action name or typed value, and the return must never run an action by itself.
- **Search for.** `redirect:` passed to `stepUp`, `mountSecurity`, `mountUsers` or `mountAccessSettings` with a `?` or `#`, and `confirm=` in TypeScript, JavaScript and end-to-end tests. Also an app's own `access` object for these screens or `stepUp`, test doubles included, which needs `continuation`. An app that passes `import * as access` from `@cplieger/access` changes nothing there. No CSS or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A `redirect` with a query throws at mount, so the screen draws nothing. An `access` object without `continuation` fails to compile. A host that read `?confirm=` on the return never sees it.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** On Account and security, press Revoke… on a key, answer the question, and confirm with single sign-on. The provider's address has no action in its return, and coming back offers the Revoke question again with nothing revoked.
- **Page templates.** None changed.

## A page that cannot run a passkey offers none

### No passkey choice on a page with no WebAuthn, off HTTPS, at a host access refuses, or after a refused ceremony

- **Before and now.** The account screens offered a passkey wherever the server and `passkeySupport()` allowed one, and a ceremony that failed with `SecurityError` said `auth_origin_refused`'s words. Sign-in, the second step, setup, invites, Account and security, the second-factor proof and step-up now offer no passkey on a page that is not a secure context, has no `PublicKeyCredential`, is not served over `https:` (`http://localhost` included), sits at an IP address, a single-label host other than `localhost` or a host with a trailing dot, or whose permissions policy denies the operation. A ceremony that fails with `SecurityError` says the new word `passkey.refused`, and every passkey control on the page leaves at once until it reloads. Where a passkey was the only way, sign-in, the second step, linking, step-up and setup say the new word `passkey.untrusted` in place of `signIn.off`, `signIn.noUsableMethod`, `stepUp.none` and `setup.noWay`. A browser with no WebAuthn keeps `signIn.off` and `setup.noWay`. Sign-in with password sign-in off offers no temporary password there and says the new word `signIn.temporaryHere`. Remove password needs single sign-on or a passkey that runs here. `auth_origin_refused` now words only the server's code.
- **Why.** WebAuthn refuses an IP-address host in every browser, and Chromium and Firefox refuse a page whose certificate they do not trust, even after the person clicks through. A passkey button there could only fail. Firefox's certificate refusal is a `SecurityError` and drops the choice. Chromium's is a `NotAllowedError`, which `@cplieger/access` 1.0.0-dev.20 reads as a closed prompt, so on a Chromium page at a hostname with an untrusted certificate the choice stays and each try ends with no words.
- **Search for.** `AccountWords` in TypeScript, where an app keeps a complete translation, which adds `passkey.untrusted`, `passkey.refused` and `signIn.temporaryHere`. `Passkeys do not work at this address` and `auth_origin_refused` in TypeScript and JavaScript tests and end-to-end tests that expect it after a passkey ceremony. End-to-end tests that open the app at `127.0.0.1` or another IP address and expect a passkey: open it at `localhost` or a hostname. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) names them.
- **Left alone.** A complete `AccountWords` without the new words fails to compile. An app that overrides `auth_origin_refused` and not `passkey.refused` shows the English default after a refused ceremony. End-to-end tests served over `http://localhost` see no passkey: serve them over HTTPS.
- **Apps affected.** None known. No app mounts the account screens yet.
- **Check.** Open the sign-in page at the app's IP address and port over HTTPS. It offers the password form and no "Sign in with a passkey".
- **Page templates.** None changed.

## removeAnchorName takes out only the names addAnchorName added

### `removeAnchorName` leaves an element's own names

- **Before and now.** `removeAnchorName(el, name)` took `name` out of the element's inline `anchor-name` whoever wrote it. Now it takes out only a name `addAnchorName` added to the element, or to the element a `cloneNode` copy was made from. A name the element declared itself stays.
- **Why.** A control that declared `--tip` itself lost it when a tooltip added and removed the same name, and an inline `inherit` turned into a list no engine accepts.
- **Search for.** `removeAnchorName(` called on an element your code never passed to `addAnchorName`, in TypeScript and JavaScript. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** Such a call now leaves the declaration as it is: write the declaration you want with `el.style.setProperty("anchor-name", …)` instead.
- **Apps affected.** Apps that call `removeAnchorName` themselves. None of the apps does today.
- **Check.** Give a button `style="anchor-name: --tip"`, rest the mouse on it until its tip shows, then move away: the button's `anchor-name` is still `--tip`.
- **Page templates.** None changed.

## The stylesheet sizes controls from the primary pointer, with no script

### `@cplieger/ui/pointer` and `@cplieger/ui/pointer/follow` are gone

- **Before and now.** `applyPointerTier` in the pre-paint script and `installPointerTier` at startup wrote `data-pointer="fine"` or `"coarse"` on `<html>`, and the stylesheet sized controls from that attribute. Now the stylesheet reads the `(pointer: coarse)` media query, which the browser keeps up to date, and the two subpaths, the two functions, their option types and the `data-pointer` attribute are gone.
- **Why.** The browser already reports the primary pointer and updates the query when it changes, so the two scripts, their storage key and their listeners only repeated it.
- **Search for.** `@cplieger/ui/pointer`, `applyPointerTier`, `installPointerTier`, `PointerTierOptions` and `PointerTierFollowOptions` in TypeScript and JavaScript. Also `data-pointer` and `dataset.pointer` in TypeScript, JavaScript, CSS and tests. Also `@cplieger/ui/pointer` in a bundler's allow list for the pre-paint script. No Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** An import of either subpath fails to resolve: delete the import and the call. A `data-pointer` an app still writes no longer changes ui's controls. App CSS keyed on the attribute ui's scripts used to set stops matching once those scripts are gone: key it on `@media (pointer: coarse)` instead. An app that writes the attribute itself keeps its own CSS keyed on it, but not ui's sizes. A test that set `data-pointer` to measure the coarse sizes runs in a browser context with a touchscreen (Playwright's `hasTouch`) instead.
- **Apps affected.** Every app whose pre-paint script calls `applyPointerTier` or whose startup calls `installPointerTier`, and every app that writes `data-pointer` itself. marotte writes it from its pointer mode setting: after the bump that setting still sizes marotte's own controls but no longer reaches ui's, which follow `(pointer: coarse)`, so on a touchscreen laptop where the two disagree the two sets of controls differ in size.
- **Check.** On a phone, open any screen: buttons and rows are 44px tall. On a desktop with a mouse, the same screen shows 32px buttons.
- **Page templates.** None changed.

## A tip toggles at the browser's click for a tap

### `installTooltips` toggles a tip at a tap's `click`

- **Before and now.** A finger's or a pen's tap on a `data-cp-tip-toggle` element or an `aria-disabled="true"` control toggled its tip as the finger lifted within 15px of where it pressed. Now it toggles at the `click` the browser makes for that press, on the toggle the press began on.
- **Why.** The hand-made lift took presses the browser does not count as a tap: a lift over the next control, a long press that opened a menu, a pen's barrel button, a press joined by a pen, and one during which Escape or the Tab key moved on.
- **Search for.** Tests that dispatch a touch or pen `pointerdown` and `pointerup` and expect a tip to show, in TypeScript and JavaScript. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** A dispatched `pointerdown` and `pointerup` with no browser `click` now toggle nothing, and a dispatched `click` toggles a tip toggle's tip as Enter does and never an `aria-disabled` control's: drive the test with a real touchscreen tap (Playwright's `page.touchscreen.tap` in a context with `hasTouch`).
- **Apps affected.** Every app that calls `installTooltips` and tests a tap.
- **Check.** On a phone, tap an info glyph and its tip shows. Tap it again and the tip hides. Press and hold it until the menu opens, then lift: no tip shows.
- **Page templates.** None changed.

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

## A question answers only through its answer button

### `ask()` stays open for a cancelled or buttonless submission

- **Before and now.** `ask()` closed its question as answered on any submission of its form. It now answers only when the submission comes from its enabled answer button, no earlier `submit` listener called `preventDefault()`, and, with `choices`, at least one group is chosen. Any other submission leaves the question open.
- **Why.** A capture listener that cancelled a destructive confirmation, or a host's `form.requestSubmit()` with no group chosen, still answered yes.
- **Search for.** `requestSubmit` and `submit()` in TypeScript and JavaScript, end-to-end tests included, where code answers an `ask()` question by submitting its form. No CSS, `querySelector` string or Go template (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) changes.
- **Left alone.** Code that answers a question with `form.requestSubmit()` and no submitter leaves it open, and its promise unsettled. Press the answer button instead, or call `form.requestSubmit(button)` with it.
- **Apps affected.** None known. No app's source submits an `ask()` form.
- **Check.** On the gallery's Overlays page, ask a danger question, add a capture `submit` listener on the document that calls `preventDefault()`, and press the answer. The question stays open.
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

## Tip toggles are buttons

### An info glyph, a compact step track and a cut line are `<button type="button">`

- **Before and now.** An info glyph was `<span class="cp-info" tabindex="0" role="img" aria-label="About seeders" data-cp-tip="…" data-cp-tip-toggle></span>`. It is now `<button type="button" class="cp-info" data-cp-tip="…" data-cp-tip-toggle><span class="cp-visually-hidden">About seeders</span></button>`, with no `role`, `tabindex` or `aria-label`. A compact step track, `.cp-track-compact`, is likewise a `<button type="button">` holding its glyph and its step's words, with no `tabindex`. A list row's cut line was `<span class="cp-truncate" tabindex="0" data-cp-tip-toggle data-cp-tip="…">…</span>` and is now `<button type="button" class="cp-truncate" data-cp-tip-toggle data-cp-tip="…">…</button>`, drawn as the same text. A share legend's plain chip is a button while the bar's total is above zero, which `enhanceShareBar` writes itself. A click, Enter and Space now toggle a tip toggle's tip, as a tap does, and a tip a press showed stays until a second press, a press elsewhere or Escape.
- **Why.** A focus stop needs a role and a name (WCAG 4.1.2). A `span` with `tabindex="0"` has no role, and `role="img"` says a picture, so a screen reader said nothing that it can be pressed. A button gives its role and its name, and takes Enter and Space with no script. Its role says nothing of whether the tip is open. The tip's words reach the button as its description.
- **Search for.** `cp-info`, `cp-track-compact`, `cp-truncate` with `data-cp-tip-toggle`, and `data-cp-tip-toggle` itself in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), TypeScript and JavaScript that build markup. In tests, scripts and the app's own CSS, selectors that name the element, such as `span.cp-info`, `span.cp-truncate`, `span.cp-track-compact`, or `[tabindex="0"]` on them. For the share legend, `cp-share-legend` and `enhanceShareBar` in tests, scripts and CSS that select a legend chip as `span.cp-chip` or by `tabindex`. ui's stylesheet draws `.cp-info`, `.cp-track-compact` and `.cp-truncate` on either element, so ui's own CSS needs no change.
- **Left alone.** A `span` with `tabindex="0"` still shows its tip on focus, a mouse rest, a click and a tap, and looks the same. A screen reader still says it as a picture, or as nothing, so the page keeps the 4.1.2 failure. Enter and Space do nothing on it.
- **Apps affected.** seadex-scout (its info glyphs) and subflux (its info glyphs, compact tracks and cut lines), when they adopt ui. No app runs this markup on a ui dev tag yet.
- **Check.** Tab to an info glyph: the tip shows, and a screen reader says "About seeders, button" with the tip's words. Press Enter and the tip hides. Press Enter again and it shows.
- **Page templates.** None changed.

## Dialogs drawn in place and stretched stacks

### A dialog opened with `show()` or `open` is drawn in the page's flow

- **Before and now.** A `.cp-dialog` opened with `show()` or the `open` attribute, rather than `showModal()`, kept its modal look out of the top layer: placed absolutely over the content after it, faded and scaled in, and on a phone squared at its lower corners and raised from the bottom edge. It is now drawn in the page's flow, under what precedes it and above what follows, at its variant's width or its box's when narrower, with no entrance and every corner rounded. A sheet drawn in place takes its content's height and is outlined on every side, with no slide. It closes at once, through `closeDialog()` in every engine and through `dialog.close()` or a `<form method="dialog">` once `installDialogs()` has run. A dialog opened with `showModal()` is unchanged.
- **Why.** A page that shows a dialog's look without opening one, as a reference page or a settings preview does, drew it over the content it explains.
- **Search for.** `.show()` on a dialog and `<dialog class="cp-dialog" open` in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), TypeScript and JavaScript. Use `showModal()` for a dialog the person opens to answer.
- **Left alone.** Such a dialog now pushes the content after it down by its height, rather than covering it.
- **Apps affected.** None known.
- **Check.** Open a page that shows a `.cp-dialog` with `open`: it sits under the heading before it, and the text after it starts below its footer. Close it: it goes at once, with no fade.
- **Page templates.** None changed.

### A stretched `.cp-stack` keeps its rows at their own heights

- **Before and now.** A `.cp-stack` made taller than its rows, as a grid item in a taller row or a flex item given a height is, spread the extra height across its rows, so each row grew and the gaps between their contents widened. Its rows now keep their own heights from the top, and the extra height stays below the last row.
- **Why.** A stack's rows are its content's lines, and a list of states or sources beside a taller neighbour read as loosely spaced.
- **Search for.** `cp-stack` in HTML, Go templates and TypeScript, where the stack sits in a grid row or flex container taller than it, and CSS or tests that measure its rows.
- **Left alone.** Nothing else changes: a stack no taller than its rows draws as before.
- **Apps affected.** None known.
- **Check.** Put a `.cp-stack` of two short lines beside a taller panel in one grid row: its two lines sit together at the top, one gap apart.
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

## The header status's starts and the row fill, in 1.3.0-dev.58

### `StatusModel.startsInfo` is removed

- **Before and now.** `StatusModel.startsInfo`, `{ label, tip }`, drew an "i" button after the header status's starts, whose tip a tap opened. It is gone, and the two kinds of start each say their own words. An enabled start's `tip` is its tooltip, shown to a mouse or the keys, and a tap on it runs the start. A start with `unavailable` is `aria-disabled`, its reason is its tooltip and its description, and a tap shows that reason and runs nothing.
- **Why.** The info button repeated the starts' tips for a finger. A start that cannot run now shows its own reason to a tap, and one that can run does what its tap asks.
- **Search for.** `startsInfo` in TypeScript and JavaScript, in the model an app passes to `createHeaderStatus` or `update()`. Move words a finger needs before pressing an enabled start into the panel's text, since its tip opens only to a mouse or the keys. No CSS, `querySelector` string or Go template names it.
- **Left alone.** A typed model with `startsInfo` fails to compile. In JavaScript the panel ignores it and draws no info button.
- **Apps affected.** None known.
- **Check.** Open the header status's panel by touch. Tap a start that cannot run: its reason shows as its tooltip, and nothing starts. Tap an enabled start: it reads "Starting…". No "i" button follows the starts.
- **Page templates.** None changed.

### The info button is a `span.cp-info`

- **Before and now.** An info glyph was a quiet small `.cp-button` holding the info icon, with `data-cp-tip-toggle`. It is now a `<span>` inside the text it explains, as [tooltip](overlays/tooltip.md) shows: `<span class="cp-info" tabindex="0" role="img" aria-label="About seeders" data-cp-tip="People sharing the release right now" data-cp-tip-toggle></span>`. The `aria-label` names what it explains, `tabindex="0"` lets the keys reach its tip, and `data-cp-tip-toggle` lets a tap open it. A compact track, `.cp-track-compact`, is a `<span tabindex="0">` rather than a `<button>`, with the same class, and keeps its `data-cp-tip` and `data-cp-tip-toggle`.
- **Why.** The glyph explains its text and does nothing when pressed, so it is no button, and a bare glyph inside the words sits on their cap band.
- **Search for.** `data-cp-tip-toggle` and the info icon's name inside a `.cp-button`, in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), TypeScript and JavaScript. Search for `button.cp-track-compact` in CSS and `querySelector` strings too.
- **Left alone.** The old button still draws as a quiet button with its tip, a 24px control beside the words in place of the glyph in them. A selector `button.cp-track-compact` matches nothing the library draws. A span missing `role="img"` and `aria-label` is a Tab stop a screen reader cannot name, and one missing `data-cp-tip-toggle` shows nothing to a tap.
- **Apps affected.** None known.
- **Check.** Beside a setting's label, the info glyph is a bare glyph on the words' line, with no button fill under the mouse. Tap it: its tip opens, and a second tap hides it. Tab to it: its tip opens, and the accessibility tree names it as an image, "About seeders". Tap a compact track: its steps' tip opens.
- **Page templates.** None changed.

### A row takes a fill under a mouse only once `installRowActions()` runs

- **Before and now.** Every `div.cp-list-row`, `.cp-table` body row and `.cp-feed-entry` took the row fill under a mouse. Now one takes it only when it holds exactly one native link or button, which `installRowActions()` from `@cplieger/ui/list-row` marks with `data-cp-row-action` on the row and `data-cp-stretch` on its action. That action then covers the row: a press anywhere in it follows the action, and its focus ring is drawn round the row. It stays the one Tab stop. A row of two actions, or whose one control is a checkbox, is not marked.
- **Why.** A row of two actions or none gave a fill that promised a press the row does not take.
- **Search for.** `cp-list-row`, `cp-table` and `cp-feed-entry` in HTML, Go templates and TypeScript, on any page that has a row of one action, and the app's page setup, where `installRowActions()` belongs once.
- **Left alone.** Without the call, no such row takes a fill under a mouse, a press on its blank space does nothing, and its action's focus ring stays round the action. `<a>` and `<button>` rows, which are one action by their element, keep their fill.
- **Apps affected.** None known.
- **Check.** In a `div` row whose only action is its title link, point at it: it takes the row fill. Press its blank space: the link opens. Tab to it: the focus ring goes round the row. A row with a ⋯ menu beside its link takes no fill, and Tab stops at each of its two actions.
- **Page templates.** None changed.

### Header status panel rows follow the pointer

- **Before and now.** A one-line row of the header status's panel was 52px tall. It is now 26px under a mouse and 44px under a finger, as `data-pointer` says.
- **Why.** A row is a control tall at each pointer tier, as the panel's other controls are.
- **Search for.** Fixed heights or offsets that count the panel's rows, in CSS and tests.
- **Left alone.** The panel draws its rows at the new heights, so a test that counts 52px per row measures them wrong.
- **Apps affected.** None known.
- **Check.** Open the panel under a mouse: a one-line row is 26px tall. Touch the screen and open it again: the row is 44px.
- **Page templates.** None changed.

## Chart category names, in 1.3.0-dev.56

### A category name above its marks sits 4px inside the plot

- **Before and now.** Under 30rem, where a bar, point or box chart writes each category's name above its marks, the name started on the plot's edge. It now starts 4px inside it, the gap between a bar's end and its value label, on a reversed axis too, and a long name is cut 4px sooner. `applyEvent` in `@cplieger/ui/frame` is new and changes nothing that exists.
- **Why.** A name keeps the same room from the plot's edge that a value label keeps from its bar's end.
- **Search for.** Tests that assert a category name's `x` or its cut length in a narrow chart, in TypeScript and JavaScript.
- **Left alone.** The chart draws the names 4px in, so such a test reads a position 4px off.
- **Apps affected.** None known.
- **Check.** At 320px wide, a bar chart's first category name starts 4px right of the plot's left edge, and 4px left of its right edge on a reversed axis.
- **Page templates.** None changed.

## `@cplieger/ui/format`, in 1.3.0-dev.55

### `formatRelative` is `relative` from `@cplieger/ui/format`

- **Before and now.** `formatRelative(date, options)` from `@cplieger/ui/relative-time`, with its `FormatRelativeOptions` and `RelativeStyle` types, is now `relative(at, options)` from `@cplieger/ui/format`, with `RelativeOptions` and `RelativeStyle`. `enhanceRelativeTime` stays in `@cplieger/ui/relative-time`.
- **Why.** One subpath writes every number, size, duration and date in the page's language, so relative time's words moved there with no copy left behind.
- **Search for.** `formatRelative`, `FormatRelativeOptions` and `RelativeStyle` in imports from `@cplieger/ui/relative-time`, in TypeScript, JavaScript and tests, and tests comparing the words of `relative` or an enhanced `<time>`. No CSS or Go template names them.
- **Left alone.** The import fails to compile, and a bundler fails to resolve it.
- **Also changed.** The words are written in the page's language, no longer the browser's. With no `locale`, `relative` writes in the `<html>` element's `lang`, read at each call, and `enhanceRelativeTime` in the `lang` of the time or its nearest ancestor, then the page's. An empty `lang`, or one that is not a BCP 47 tag such as `en_US`, means the browser's language, while an invalid `locale` passed in the options still throws a `RangeError`. A no-break space binds the number to its unit, and the enhanced time's exact time, its hidden span and `data-cp-tip`, joins the medium date and the short time with no-break spaces too.
- **Apps affected.** None known.
- **Check.** In a browser set to French, open a page with `lang="en"`. A time four minutes old with `style: "long"` reads "4 minutes ago", in English, and a test comparing it sees `"4\u00a0minutes ago"`, U+00A0 after the 4. Its tooltip's exact time has no plain space in it.
- **Page templates.** None changed.

## The routed list and detail, in 1.3.0-dev.54

### `open()` and `close()` are `show(key)` and `show(null)`

- **Before and now.** `enhanceListDetail` returned `open(options)` and `close()`, and `OpenOptions` typed the options. It now returns `show(key, options)`, with `show(null)` to hide the detail, and `ShowOptions`. `onDismiss` defaults to `show(null)`.
- **Why.** The route names the entry the detail shows, so one call takes its key, and Back and Forward show the entry the URL names.
- **Search for.** `enhanceListDetail`, `.open(`, `.close(` and `OpenOptions` near it, in TypeScript and JavaScript. No CSS or Go template names them.
- **Left alone.** A typed call to `open` or `close` fails to compile. In JavaScript it throws `TypeError` at the call, and the detail stays as it was.
- **Upgrading.** Let the URL decide what shows, as [list-detail](layout/list-detail.md) shows: `const detail = enhanceListDetail(root, { onDismiss: backToList, entry: rowLink })`, where `backToList` leaves the entry by one Back or a navigation to the list's address and `rowLink` returns an entry's row link. Every route change calls `detail.show(key)` with the key the URL names, or `detail.show(null)`. Fill the detail in a `detailopen` listener from `event.detail.key`, and look its heading up by its `id` each time. With the default `onDismiss`, Close hides the sheet while the URL still names the entry, so Back then does nothing visible.
- **Apps affected.** None known.
- **Check.** On a narrow window, open an entry: the URL names it and the sheet shows it. Press Close: the URL returns to the list's and the sheet closes, with focus on that entry's row link. Press Back, then Forward: the sheet closes, then shows the same entry again, each time as the URL names.
- **Page templates.** None changed.

## Steppers and confirm widths, in 1.3.0-dev.53

### `.cp-stepper[data-variant="nudge"]` is removed

- **Before and now.** A signed stepper with steps of several sizes was `.cp-stepper[data-variant="nudge"]`. It is now a plain `.cp-stepper` bar with quiet buttons: a text `<input>` with `data-min`, `data-max` and `data-step`, as [stepper](forms/stepper.md#signed-steps-of-several-sizes) shows. Its field no longer takes `.cp-input`: any `<input>` child of `.cp-stepper` is the bar's value cell.
- **Why.** Every stepper is one bar, one control tall, so the signed one needs no look of its own.
- **Search for.** `data-variant="nudge"` and `cp-stepper` with `cp-input` inside it, in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), TypeScript and CSS selectors.
- **Left alone.** `data-variant="nudge"` is ignored and the stepper draws as the plain bar. A field that keeps `.cp-input` takes the bar's border and fill, which the stepper's rule sets, but keeps the field's padding, which crowds the value in its cell.
- **Apps affected.** subflux's planned Timing tab offset control, in its UI ledger. No built app.
- **Check.** At 320px wide, the signed stepper wraps inside its own edge, and its value keeps one width as it changes sign.
- **Page templates.** None changed.

### A stepper's Reset sits beside the bar

- **Before and now.** A `data-reset` button inside the `.cp-stepper` reset that stepper's field. A Reset now sits beside the bar and names its field through `aria-controls`, so the field needs an `id`. The stepper finds it at the click, so a Reset rendered after the stepper works too. It sets the field to the Reset button's own `data-reset` value, or to the field's value in the markup when that attribute is empty.
- **Why.** The bar holds only the minus, the value and the plus, and `aria-controls` says which field a Reset sets.
- **Search for.** `data-reset` in HTML, Go templates, TypeScript and JavaScript.
- **Left alone.** A Reset whose `aria-controls` does not name the field's `id` does nothing when pressed.
- **Apps affected.** subflux's planned Timing tab, in its UI ledger. No built app.
- **Check.** Change a stepper's value, then press its Reset beside the bar. The value returns to the Reset's `data-reset` value, or to the field's first value when `data-reset` is empty.
- **Page templates.** None changed.

### `ConfirmWidth` `"footprint"` is removed

- **Before and now.** `enhanceConfirm`'s `width: "footprint"`, and `data-cp-confirm="footprint"`, held a button at a measured footprint. It is gone. Pass `width: "fixed"`, which a table's actions cell now takes by default.
- **Why.** `"fixed"` sizes the button from a hidden cell holding every state's icon and words, so it holds its width through every frame with no measuring, and two ways to do that were one too many.
- **Search for.** `footprint` in `enhanceConfirm` options in TypeScript and JavaScript, and `data-cp-confirm="footprint"` in HTML and Go templates.
- **Left alone.** `enhanceConfirm` writes `data-cp-confirm` itself, from `width` or its default, so a stale `data-cp-confirm="footprint"` in the markup is overwritten: the button is `"fixed"` in a table's actions cell or a `.cp-split`, and `"glide"` elsewhere, where what sits beside it moves during the cycle. A typed `width: "footprint"` fails to compile. In JavaScript the button glides to each word's width, as `"glide"` does, so pass `"fixed"` or drop the option.
- **Apps affected.** None known.
- **Check.** Press a table row's action. The other columns do not move while it shows its busy and done words.
- **Page templates.** None changed.

### A two-line cell's title is an element

- **Before and now.** A title written as bare text in a two-line `.cp-cell-stack`, as `Christophe<small>Owner</small>`, took the two-line spacing. It no longer does. Wrap the title in a `<span>`, or write it as an `<a>`, `<code>` or `<h2>` to `<h4>`.
- **Why.** The two lines are trimmed to their text and set `--cp-space-1` apart, which needs the title to be an element.
- **Search for.** `cp-cell-stack` in HTML, Go templates and TypeScript, where text comes straight before its `<small>`.
- **Left alone.** The row draws its two lines at their own line heights, a little further apart than the rows beside it.
- **Apps affected.** None known.
- **Check.** In a compact list, a two-line row's title and muted line sit as close as those of the row above.
- **Page templates.** `templates/app.html` and `templates/list-detail.html` wrap their titles.

### A split button keeps its width after a cycle

- **Before and now.** A split button grew 36px after its first confirm cycle, and its caret moved with it. It now fits its content through every cycle.
- **Why.** The button holds its widest state's width from the start, so nothing beside it moves.
- **Search for.** Offsets or widths an app set to make room for the grown split button, in CSS and tests.
- **Left alone.** That room stays as empty space after the button.
- **Apps affected.** None known.
- **Check.** Press a split button's action and wait for it to settle. Its caret stays where it was.
- **Page templates.** None changed.

## Video captions, in 1.3.0-dev.52

### A caption the browser places sits above the picture's edge

- **Before and now.** With the browser's own controls off, a caption the browser placed sat on the video's bottom edge. The pane now lifts it `--cp-space-3` above the edge, at rest, after a resize and in full screen. A caption the app gives a `line`, such as `line = 0` for the top, stays where the app put it.
- **Why.** A browser puts a caption it places right on the picture's bottom edge, with no room under it.
- **Search for.** Code that moves a cue's `line` to lift it off the edge, in TypeScript and JavaScript.
- **Left alone.** Such a cue is one the app places, so it stays where the app's own `line` puts it, and the pane does not lift it.
- **Apps affected.** None known.
- **Check.** Play a video with captions. A browser-placed cue sits above the picture's bottom edge, after a resize and in full screen too, and a cue with `line = 0` stays at the top.
- **Page templates.** None changed.

## The Notify me bell, in 1.3.0-dev.51

### A bell toggle rings with `data-motion="ring"`

- **Before and now.** A bell toggle took `data-motion="beat"`, the heart's, and beat when turned on. `data-motion="ring"` now swings the bell once from its crown, its clapper against it, and draws the on bell without its sound lines. A toggle that keeps `data-motion="beat"` keeps beating, and every toggle pads 1px top and bottom, so its icon sits on a whole pixel in WebKit.
- **Why.** A bell rings where a heart beats.
- **Search for.** `data-motion="beat"` on a bell toggle, in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`) and TypeScript. Change the bell's to `ring` and leave the heart's as `beat`.
- **Left alone.** The bell beats as before.
- **Apps affected.** None known.
- **Check.** Turn the Notify me bell on: it swings once and settles. Turn it off: it stays still. Under reduced motion, turning it on plays no motion.
- **Page templates.** None changed.

## Option list rows, in 1.3.0-dev.50

### Option rows stand 2px apart

- **Before and now.** The rows of a menu, a context menu, a combobox or token suggestion list, a select panel and the command palette touched. They now stand `--cp-option-gap`, 2px, apart, and a menu's separator keeps 4px clear on each side. Each row stays 26px under a mouse and 44px under a finger.
- **Why.** The row the keys reach and the row under the pointer no longer touch.
- **Search for.** Tests or scripts that place a popup's row by counting row heights, such as `index * 26`, in TypeScript and JavaScript.
- **Left alone.** Such an offset falls 2px short per row above it.
- **Apps affected.** None known.
- **Check.** Open a menu and press Down through every row at both pointer tiers. Each row the keys reach shows whole, 2px from the next.
- **Page templates.** None changed.

## `installPointerTier` moves, in 1.3.0-dev.49

### `installPointerTier` is imported from `@cplieger/ui/pointer/follow`

- **Before and now.** `installPointerTier` and `PointerTierFollowOptions` came from `@cplieger/ui/pointer`. They now come from `@cplieger/ui/pointer/follow`. `applyPointerTier`, `PointerTier` and `PointerTierOptions` stay in `@cplieger/ui/pointer`.
- **Why.** `@cplieger/ui/pointer` imports nothing, like `@cplieger/ui/theme`, so a pre-paint script's bundler can allow exactly those two and bound what it pulls in. `installPointerTier` needs the shared listeners, so it lives apart.
- **Search for.** `installPointerTier` and `PointerTierFollowOptions` in imports from `@cplieger/ui/pointer`, in TypeScript and JavaScript.
- **Left alone.** The import fails to compile, and a bundler fails to resolve it, so the app does not boot.
- **Apps affected.** subflux, in its UI ledger. No built app.
- **Check.** On a touch laptop, load the page by touch: `<html>` has `data-pointer="coarse"`. Move or click the mouse: it turns `"fine"`, and a small `.cp-button` shrinks from 44px to 24px tall without a reload. Touch the screen again: it turns `"coarse"`. Plugging in a mouse alone changes nothing until it moves.
- **Page templates.** None changed.

## Batch reports and outcomes, in 1.3.0-dev.45

### A batch report lists its items in a `dl.cp-facts`

- **Before and now.** An app wrote its batch report by hand: a `<p>` with the sum, then a `<ul>` of each item that did not go, each `<li>` holding its name beside a `.cp-state` word, styled by `.cp-batch-report > ul` and `> ul > li`, with `tabindex="-1"` on the report. The library now styles a `dl.cp-facts[data-variant="compare"]` in it: each name a `<dt>`, each reason a `<dd>` holding `<span class="cp-state" data-cp-state="failed">`, as [batch-report](feedback/batch-report.md) shows. `enhanceBatchedAction`, new in this release, writes that markup and moves focus itself, so the report needs no `tabindex="-1"`.
- **Why.** Each item pairs a name with its reason, which a description list says to a screen reader, and the state line gives the reason its glyph.
- **Search for.** `cp-batch-report` in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), TypeScript, CSS selectors, `querySelector` strings and tests, where a `ul` or `li` follows it. Replace the hand-written `ul` with the `dl`, or let `enhanceBatchedAction` write the report.
- **Left alone.** A hand-written `ul` still matches the app's own selectors but loses the library's columns and spacing, and draws as a plain bulleted list. A stray `tabindex="-1"` does no harm.
- **Apps affected.** None known.
- **Check.** Finish a batch with a failed item. The report lists its name beside a failed state line with its reason, in aligned columns that stack under 40rem.
- **Page templates.** None changed.

### An outcome's failure is a `.cp-state`

- **Before and now.** An app wrote a row action's failed result by hand as `.cp-outcome > .cp-field-error` beside Retry. The library now styles `.cp-outcome > .cp-state[data-cp-state="failed"]` there, with Retry's `aria-describedby` naming it, as [outcome](feedback/outcome.md) shows. `enhanceOutcome`, new in this release, writes that markup.
- **Why.** A failure is a state with its glyph, as every other failed line in the library is.
- **Search for.** `cp-outcome` with `cp-field-error` in HTML, Go templates, TypeScript, CSS selectors, `querySelector` strings and tests.
- **Left alone.** A hand-written `.cp-field-error` still matches the app's own selectors but loses the outcome's alignment beside Retry.
- **Apps affected.** None known.
- **Check.** Make an outcome's work fail. Its failed state line shows beside Retry. Retry takes focus only when focus was still on the pressed button or had dropped to the page, and a reader who moved on keeps their place.
- **Page templates.** None changed.

### A list row's controls sit at the top

- **Before and now.** A list row holding a bar, a track, a disclosure or actions stretched its lead, end and action to the lines beside them, so a small Stop drew about 40px tall under a mouse. They now sit at the top at their own height, 26px under a mouse and 44px under a finger.
- **Why.** A small button is the same height in every row.
- **Search for.** CSS an app wrote to undo the stretch, such as `align-self: start` on a row's end or action.
- **Left alone.** That CSS repeats what the row does now.
- **Apps affected.** None known.
- **Check.** In a job row with its bar and Stop, Stop is 26px tall under a mouse, at the top of the row.
- **Page templates.** None changed.

## Page templates and code blocks, in 1.3.0-dev.44

### The app frame keeps clear of the bottom bar with `--cp-nav-inset`

- **Before and now.** Under 40rem the app frame's bottom padding was the phone's bottom bar's height. It is now `--cp-nav-inset`, which adds the bar's top line, and the settings save bar and the toasts keep clear of it too. A code block with no bar, its `pre` alone, now selects its whole command at one click. `@cplieger/ui/templates/*`, the logo in `.cp-mark` and the about line are new.
- **Why.** The frame clears the whole bar, its line included, so the last item never sits under it.
- **Search for.** Bottom padding or margins an app added under 40rem to clear the bottom bar, in CSS, and code that selects a command for the reader on click, in TypeScript and JavaScript.
- **Left alone.** The app's own padding adds to the frame's, leaving a gap above the bar, and its own selection repeats the block's.
- **Apps affected.** None known.
- **Check.** At 390px wide, scroll to the page's end: the last item ends just above the bottom bar's line. Click a code block with no bar: its whole command is selected.
- **Page templates.** None changed.

## Charts, in 1.3.0-dev.43

### A page of many charts loads fast in Chromium

- **Before and now.** In Chromium, a page with many charts took far longer to load, because each insertion restyled the whole page. It loads in seconds again, and its charts share one font re-measure per font load.
- **Why.** The choices row rule and the save bar's scroll clearance no longer make Chromium restyle every element.
- **Search for.** Nothing to change: the API is the same.
- **Left alone.** The page loads faster.
- **Apps affected.** None known.
- **Check.** In Chromium, load a page with many charts. It is ready in seconds.
- **Page templates.** None changed.

## Settings, in 1.3.0-dev.42

### `.cp-secret-source` is `.cp-set-elsewhere`

- **Before and now.** `.cp-secret-source` showed a secret the server takes from its environment: `<strong>` with its name, then its source, then a `.cp-state` word such as Set. It is now `.cp-set-elsewhere`, the line for any value set outside the page. For a secret it keeps the same parts in a new order: `<strong>` with its name, its `.cp-state` word in place of its value, then a neutral `.cp-chip` naming where it is set, such as "from `SONARR_API_KEY`", as [secret](forms/secret.md) shows. Only a setting that is not a secret shows its value there, as text or a `.cp-mono`.
- **Why.** A config file, the environment or an administrator sets more than secrets, so one line serves them all, and a secret's state stands where another setting's value would.
- **Search for.** `cp-secret-source` in HTML, Go templates (`*.go`, `*.gohtml`, `*.tmpl`, `*.html`), TypeScript and CSS. Move the source's words into the `.cp-chip` and keep the `.cp-state`. Never put the secret's value in the line.
- **Left alone.** The line has no look: plain text where the setting's control would be.
- **Apps affected.** None known. subflux's UI ledger already writes `.cp-set-elsewhere`.
- **Check.** A key set by `SONARR_API_KEY` shows its name, a Set state and a "from `SONARR_API_KEY`" chip in the control's place. Search the page's DOM for the key itself: it is absent.
- **Page templates.** None changed.

### The save bar is a named group

- **Before and now.** The save bar was `<section class="cp-savebar" aria-label="Unsaved changes">`, a named region. It is now `<div class="cp-savebar" role="group" aria-label="Unsaved changes">`, a named group.
- **Why.** A named `section` is a region landmark, so each form added one to the page's landmarks.
- **Search for.** `cp-savebar` in HTML, Go templates and TypeScript.
- **Left alone.** The bar draws the same, and a screen reader lists one more region per form.
- **Apps affected.** None known.
- **Check.** Change a setting. The save bar shows, and the browser's accessibility tree lists it as the group "Unsaved changes", with no region of that name among the page's landmarks.
- **Page templates.** None changed.

### The categories are a select below 48rem

- **Before and now.** Below 48rem, a settings page's categories were a row of links. With `@cplieger/ui/settings`, new in this release, the script appends a select labelled "Category" to the nav, and a changed category's option reads "Checks, unsaved changes". Choosing an option presses its link, so the router and the unsaved-changes guard treat it as that link. Without script the links stay and scroll sideways.
- **Why.** A phone's width holds one category's name, not a row of them.
- **Search for.** A select or menu an app built over its settings links for narrow windows, in HTML, Go templates and TypeScript.
- **Left alone.** The app's own control shows beside the library's select.
- **Apps affected.** None known.
- **Check.** At 390px wide, open Settings. A "Category" select stands in place of the links, and choosing another category opens it.
- **Page templates.** None changed.

## Tables, relative time and quiet buttons, in 1.3.0-dev.41

### A table's caption has no look

- **Before and now.** `.cp-table > caption` drew the table's name. It has no look now. Name a table with a heading outside it, through `aria-labelledby`.
- **Why.** A table sits under its section's heading, which names it, so a visible caption said it twice.
- **Search for.** `<caption` inside a `cp-table` in HTML, Go templates and TypeScript.
- **Left alone.** The caption shows in the browser's own style, centred over the table.
- **Apps affected.** None known.
- **Check.** A table under its heading shows no caption, and a screen reader names it by that heading.
- **Page templates.** None changed.

### Relative time defaults to narrow words

- **Before and now.** `enhanceRelativeTime` and `formatRelative`, both from `@cplieger/ui/relative-time`, wrote "4 minutes ago" by default. They default to `style: "narrow"`, "4m ago". Pass `style: "long"` to either for the old words, as for a time inside a sentence. `formatRelative` became `relative` in `@cplieger/ui/format` in 1.3.0-dev.55.
- **Why.** The narrow words fit a row's end column, and a time inside a sentence asks for `"long"`.
- **Search for.** `enhanceRelativeTime` and `formatRelative` calls with no `style`, in TypeScript and JavaScript, and tests comparing their words.
- **Left alone.** The time writes the narrow words.
- **Apps affected.** None known.
- **Check.** A list row's time reads "4m ago".
- **Page templates.** None changed.

### A quiet button no longer reads `--cp-quiet-hover`

- **Before and now.** A quiet button took its hover wash from `--cp-quiet-hover`. Its wash now adapts to the surface under it, and the property is gone.
- **Why.** One wash reads on every surface, so no surface sets its own.
- **Search for.** `--cp-quiet-hover` in CSS and inline styles.
- **Left alone.** Setting it does nothing.
- **Apps affected.** None known.
- **Check.** Point at a quiet button on a raised panel. Its wash shows against the panel.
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

The components here need no foundation, except the subpaths that import `@cplieger/reactive/dom`: account, batch-report, confirm, copy, file, header-status, keyed-list, load-more, loading-region, markdown, outcome, proposal, thread and turn. Each takes an `AbortSignal` for its lifetime, so an app on `@cplieger/reactive` passes its owner's `signal`.

### The widgets

| Earlier subpath | Replacement |
| --- | --- |
| `dialog`, `modal`, `focus-trap` | A native `<dialog class="cp-dialog">` opened with `commandfor` or `showModal()`. The modal dialog moves focus in, makes the page inert and returns focus. [dialog](overlays/dialog.md) adds a press outside, the keep-typed shake and the exit animation where an engine lacks them, and the stylesheet stops the page scrolling. |
| `ask` | [ask](overlays/ask.md), with the same `ask(message, options)` call over a `.cp-dialog`. `variant: "destructive"` is `tone: "danger"`, which also puts focus on declining. |
| `popover`, `popup` | A native `popover` opened by `popovertarget`, placed by CSS anchor positioning in `.cp-popover`, which closes on Escape and on a press outside by itself. [anchor](overlays/anchor.md) names each opener and panel pair and opens a panel at a point. A menu is [menu](overlays/menu.md). |
| `tooltip` | [tooltip](overlays/tooltip.md): `data-cp-tip` on the control and `installTooltips()` once. |
| `toast` | [toast](feedback/toast.md): `toast({ kind, title, body, actions })`, returning `{ dismiss, update }`. |
| `announce` | [announce](feedback/announce.md): `installAnnouncer()` once, then `announce(message, politeness)`, which reaches any open modal dialog. |
| `disclosure` | A native `<details>`, with a shared `name` for one at a time, which the stylesheet glides as [disclosure](navigation/disclosure.md) says. |
| `roving-focus` | [roving-focus](core/roving-focus.md): `enhanceRovingFocus(group, options)`. |
| `connection-test` | [connection-test](forms/connection-test.md): `enhanceConnectionTest(button, status, options)`. |
| `stepper` | `.cp-steps`, an `<ol>` of steps with `data-state` and `aria-current="step"`, styled by the stylesheet with no script. `@cplieger/ui/stepper` is now [stepper](forms/stepper.md), a number between a minus and a plus, with no `createStepper`. |
| `transition` | CSS transitions and `@starting-style`, which every component here uses. |
| `feed` | A [list](data/list-row.md) of cards, newest first, held by [held-list](data/held-list.md) in insert mode, as [A conversation is a list of cards](#a-conversation-is-a-list-of-cards-and-the-feed-and-the-context-panel-are-gone) says. |
| `context-panel` | One shut section of an [accordion](navigation/disclosure.md) above the conversation. |
| `theme`, `skeleton`, `view-transition` | The same modules: [theme](core/theme.md), [skeleton](feedback/skeleton.md) and [view-transition](core/view-transition.md). |

Each replacement is a function you call with an element, or one install at startup, and none of them does anything as it loads.
