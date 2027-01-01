# Screens

The screens around the accounts of an app built on `@cplieger/access`, from sign-in to the security log. The [account](../screens/account.md) module draws every screen here, and its page says how an app mounts each one. They build on [Design language](../design.md) and on the [layouts](layouts.md) and [lists](lists.md) guides.

A screen shows a method or a section only when the app mounts its routes and `GET /api/auth/state` or `GET /api/auth/me` turns it on. A method the app leaves out is absent, never a disabled control. "Off in this app" is only for a method the app wires and has turned off.

## The gate page

Sign-in, setup and invites each open a gate page outside the app frame.

1. `.cp-gate` is the page's `<main>`. It holds the app's `.cp-wordmark` with its `.cp-mark`, one `.cp-panel` with the task, and at most one line under the panel, the app's own, such as a link to its help.
2. The panel starts with the screen's `<h1>`, then a notice slot, then the form. Its buttons sit in a `.cp-stack`, so they take the panel's width. The panel's last line says how to get back in, such as "Lost access? Ask the app's admin for a temporary password."

   A setup of several steps is `.cp-gate[data-variant="steps"]`. Its panel starts with the `.cp-steps` list and its `.cp-steps-compact` line, each done step a link back to its address, then the step's `<h1>`, its notice slot and its form. The step's buttons sit in one `data-part="actions"` row: Back first, a link to the step before, and the primary last. In [setup](../screens/setup.md), where a step is a form of the settings, the form's button stands under it, and Back and "Skip for now" under that. A setup inside such a step leaves out its own `<h1>`.
3. One button on the page is primary, the main form's submit or else the only method.
4. `<title>` is the screen and the app, such as "Sign in · Release tracker". The theme follows the person's choice from `@cplieger/ui/theme`, which needs no account.

A password field holds a quiet Show button inside its end, in a `.cp-input-wrap`, so it keeps the width of the field above it. The button has `eye` and `eye-off` and an `aria-pressed` that follows the state, which [secret](../forms/secret.md)'s `enhanceReveal` keeps. Passwords here run to 15 characters or more, so reading one back saves a retry.

![The sign-in gate page in the light theme: the mark and name over one panel with a session-ended notice, a password form, the passkey and single sign-on buttons and the recovery hint, and a help link under the panel](../images/system-sign-in-light.png)

![The same page on a phone in the dark theme, the panel the width of the screen and its controls sized for a finger](../images/system-sign-in-phone.png)

## Sign-in

In order, the panel holds:

1. The `<h1>` "Sign in".
2. The notice slot.
3. A form with Email address, Password, "This is a trusted device" and the primary "Sign in". Email address takes `inputmode="email"`, `autocomplete="username"`, `autocapitalize="none"`, `autocorrect="off"` and `spellcheck="false"`, and never `type="email"`: an account whose name is no address still signs in, and access takes addresses that `type="email"` refuses. Password takes `autocomplete="current-password"`.
4. An `<hr>`, then "Sign in with a passkey" with `key-round` when somebody in the app has one, and "Continue with" and the app's provider label when single sign-on is on, a button that asks the server for the provider's address, reads "Opening…" while it waits, then goes there.
5. The recovery hint.

**This is a trusted device** is a checkbox, off at first, in an app that offers it. It stands once, below the fields and above the first button, whichever way the person then signs in, and under single sign-on only above the provider's button. Its line gives the app's two times: "You stay signed in for 7 days after your last use. Without it: 30 minutes, and it ends when the browser closes. A page you have open in front of you is a use." The client of access reports such a page by itself. It keeps its state after a wrong password and through every further step. Setup, an invite and a registration hold the same box, since each signs the person in.

When `passkeySupport()` reports `conditional`, the address field's `autocomplete` is `"username webauthn"` and the page starts `signInWithPasskey` with `mediation: "conditional"` on load, so the browser's autofill offers the passkeys. Abort it before the passkey button's own request or a password submit.

After a password sign-in, call `storePasswordCredential` so the browser offers to save it. Then go to the `next` query value when it is a path on this origin, starting with `/` and not `//`, or else to the app's home.

| Answer | Shows | Words |
| --- | --- | --- |
| `auth_invalid_credentials` | a danger notice, and focus on the password with its text selected | "The email address or password is wrong." |
| `rate_limited` | a warning notice with a countdown when `Retry-After` gives a wait of a second or more, the submit held until it ends. Otherwise the notice says to try again later | "Too many attempts. Try again in 0:42." |
| `auth_busy` | one silent retry after a second, then a danger notice | "The server is busy. Try again in a moment." |
| `accounts_unavailable` | a danger notice | "Sign-in is unavailable right now. Try again in a few seconds." |
| `auth_username_invalid` | a field error on Email address | "Enter an email address." for `empty`, "This address contains a character that cannot be used." for `disallowed_character`, "That is too long. Use a shorter one." for `too_long` |
| `auth_sso_only` | a danger notice, and focus on the provider's button | "Use your organisation's sign-in." |
| `auth_second_factor_required` with no reason, when the app turned the second-factor rule on during the sign-in | a warning notice, the form kept | "This app now requires a second factor. Sign in again to use or set up one." |
| `invalid_body` `redirect_too_long`, on the provider's button | a danger notice | "This page's address is too long for single sign-on to return to. Open the app's home page and sign in from there." |
| passkey `cancelled` | nothing, since the person closed the prompt | |
| passkey `timeout`, `ceremony-expired` | a warning notice | "The passkey request ran out of time. Try again." |
| passkey `unknown-credential` | a warning notice | "That passkey is not registered here. Try another one, or sign in another way." |
| passkey `verification-failed` | a danger notice | "That passkey could not be checked. Try again." |
| `auth_ceremony_invalid`, `auth_unknown_credential`, `auth_assertion_failed` or `auth_registration_failed` on a passkey add or registration, or a proof | the words of `ceremony-expired`, `unknown-credential` and, for the last two, `verification-failed` | |
| passkey `failed` `SecurityError` | a danger notice, and the page offers no passkey from then on | "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate." |
| `auth_origin_refused` | a danger notice | "Passkeys do not work at this address. Open the app at its usual address, or ask its admin to check its public URL." |

The countdown announces its start and its end only. A lockout never shows on the first step, because the server answers a locked method as a wrong password.

A sign-in that follows another step opens with a neutral notice: "Your session ended. Sign in to continue.", "Setup is already done. Sign in." or "You signed out.". A session that ended because its cookie came from two places opens it with a warning: "Your sign-in was used from two places, so it has ended. That happens once when you add this app to the Dock of a Mac. It can also happen after the browser crashed. If it was neither, sign in and change your password, if you have one." An app that sends a person here after such a refusal of its own (`auth_session_expired`, reason `old_cookie`) adds `arrived=old-cookie` to the address.

**Single sign-on.** The provider sends the browser back to a page, never a JSON error. `readOIDCReturn(location.search)` reads the outcome, and the page removes it from the URL with `history.replaceState`. The return carries the code alone, so an error shows as the notice for its code: `auth_oidc_failed` says "Single sign-on did not finish. Try again, or sign in another way." and `auth_oidc_unavailable` "Single sign-on is unavailable right now. Try again in a moment, or sign in another way." An identity the app's admission rule refuses returns `auth_forbidden`, linked to an account or not, and so does one an app with a single owner has no place for. On the sign-in screen and on a link's or step-up's own page it says "This app did not accept this sign-in. Ask an administrator." A step-up's own page is whichever screen started it, Account and security, Users or Access settings, and each words its failure the same way. A callback that repeats or mixes its response parameters lands `auth_oidc_failed`, and a provider key set past its 7-day limit lands `auth_oidc_unavailable`. Where the app requires a second factor, a provider sign-in that reported none lands `auth_second_factor_required`, on the sign-in screen and on a link's or step-up's own page: "Authelia did not report a second factor for this sign-in, and this app requires one. Try again, and use your second factor at Authelia." A link or step-up whose callback arrives under another session than the one that began it (someone signed in on the browser in between) lands `person_required`, which links or confirms nothing: "Someone signed in on this browser before single sign-on finished, so nothing changed. Try again." A step-up whose provider signed in an account other than the one linked to the person lands `auth_invalid_credentials`: "{provider} signed in a different account from the one linked to yours. Sign out of {provider}, then try again."

The app's single sign-on mode changes the panel:

- Alongside, the default, keeps the panel as above.
- For linked accounts adds the line "Accounts linked to Authelia sign in with it." under the provider's button, and a linked person's password attempt answers `auth_sso_only`.
- Where only an owner may use a password (`owner_passwords_only`), the passkey leads, then the provider. The password form stands in an inline disclosure "Sign in with a password" with "For the app's owners, and for a temporary password." A page with no other way, such as at an address in numbers, shows the form with "For the app's owners."
- Single sign-on only shows one primary "Sign in with Authelia", then an inline disclosure "Owner sign-in" holding "For the app's owners." and the password form and passkey, since an owner keeps their own sign-in under every mode. In an app that mounts the pending link with its admin link, the recovery follows the recovery hint: "With a temporary password from the app's owner, link your Authelia sign-in to your account." and "Recover with Authelia" (`oidcStartRecover`), which goes to the answer's address. Authelia signs the person in again and returns with `not_linked`, creating and signing in no account. The identity's proof is fresh and no new account is offered, so the link asks at once for the account's email address and the owner's temporary password. A recovery whose identity already signs in to an account returns `auth_identity_taken`: "This Authelia account already signs in to an account here. Sign in with Authelia instead." A refused start says why in a notice: `auth_oidc_unavailable` as on a return, a rate limit as on the password form.

**Linking a new identity**, in an app that mounts the pending link. A sign-in here links the identity itself when the app names its return page (`linkReturn`). Without one it says "Sign in to that account here, then link this identity in Security." A return with `not_linked` shows "Link this identity" and "You signed in with Authelia as mika.", then:

1. "Link to an existing account": in a browser already signed in, "You are signed in here as sam." and "Link to sam" (`oidcLinkPending`), which links the identity and opens the app. A sign-in older than the recent window says "Your sign-in as sam is too old to link this identity directly." and offers the sign-in below instead, or under single sign-on only the ordinary sign-in screen with "Owner sign-in", which says to link the identity in Security after it. Otherwise the person signs in to it on this page with a method other than single sign-on, and the screen starts the account's own link flow (`oidcStartLink`): the provider signs the person in once more and returns to `linkReturn`, where Account and security asks whether to link that account. A refused start leaves the person signed in, with its words and Continue. Under single sign-on only, it asks instead for the account's email address and the temporary password the app's owner gave them, with "Link account". While the identity's provider proof is not fresh (`fresh: false`, as after any plain sign-in), "Confirm with Authelia" stands in their place, with "Linking needs a new sign-in with Authelia first, to confirm this identity is yours." It goes to the provider (`oidcStartConfirm`), whose return, `?oidc=confirmed`, reads the identity again and draws the form empty with "Authelia confirmed this identity. Fill in the form again and send it." A submit answering `confirm_required`, a link or a creation, starts the same confirm. A return of `auth_invalid_credentials` while the identity waits says "Authelia signed in a different account from the one waiting to be linked." Nothing is sent by itself on a return.
2. "Create a new account" where the answer allows it, with Email address filled from the provider's suggestion and "Create account".

Every write on the identity (the create, either link and the confirm's start) sends the `attempt` the pending read answered for the identity on the page. A newer provider sign-in in this browser replaces that identity, and a write naming the old one answers `not_found`. After a write's `not_found` the screen reads the pending identity again: one with another `attempt` is drawn in its place with "This sign-in was replaced by a newer one.", and anything else ends the attempt as below.

On the link's return, and on a create, a link, an admin link or the confirm's start, `auth_identity_taken` says "That identity is linked to another account.", `auth_already_linked` says "Your account already has a single sign-on identity. Unlink it first." and `auth_oidc_unavailable` says "Single sign-on is unavailable right now. Try again in a moment, or sign in another way." On the return, `auth_recent_auth_required` says "Linking Authelia needs a recent sign-in. Choose Link Authelia again to confirm it is you." A pending sign-in that ended (`not_found` from the pending read or a return, or from a submit when no newer identity waits: its 10 minutes passed, or a sign-in or sign-out in this browser ended it) says "Your sign-in with Authelia ended: it timed out, or a newer sign-in in this browser replaced it. Sign in again." over the provider's button, for every form on the screen, and sends nothing more. The screen never clears the pending cookie itself. `provisioning_disabled` says "New accounts by single sign-on are turned off. Ask an administrator." A create, a link or an admin link answering `auth_forbidden` with reason `not_admitted` ends the attempt the same way, with "This app does not admit this account. Ask an administrator." over the plain sign-in screen: access has cleared the pending identity.

**A copied passkey.** A sign-in answer with `clone_warning` reaches the app, whose page then shows a warning notice, "One of your passkeys may have been copied.", linked to the passkeys in Account and security. A sign-in that goes on to the provider to link an identity does not reach the app, so the next sign-in carries the warning.

## The second step

A password sign-in that needs more answers with a pending sign-in: a ticket, the next step and the methods it allows. The panel swaps its form for the step under the same `<h1>`, and keeps the ticket in memory only. Each answer's newer ticket replaces it, and a lapsed one, after 10 minutes, says "This sign-in timed out. Start again." and goes back to the form with the address kept.

- A second factor asks one way at a time, the code first, then a passkey, then the recovery code, each other way a quiet button such as "Use a passkey" or "Use your recovery code". The code is one field of 6 digits, with `inputmode="numeric"` and `autocomplete="one-time-code"`: "Enter the 6-digit code from your authenticator app." The recovery code field takes the 16 characters in any case, with or without dashes, and groups them in fours as typed.
- After a temporary password, "Choose your password" says "Your temporary password worked. Choose your own, then sign in with it." and asks for a new password with "Save password", or offers "Register a passkey instead". The replacement signs nobody in: the server answers `credential_set` with no session, and the sign-in form comes back with the address kept and "Your new password is set. Sign in with it.", or "Your passkey is registered. Sign in with it." Where the app requires a second factor, the new password leads to setting one up first, and that step's finish answers `credential_set` the same way.
- "Set up a second factor" comes when the app requires one and the account has none ("You used your recovery code. Set up a new authenticator" after a recovery code, with "Finishing this signs you out on every other device.", since that enrolment ends the account's other sessions). It offers the QR code and key of an authenticator app with its first code, or "Register a passkey", only for the second factors the app wires.

| Answer | Words |
| --- | --- |
| `auth_code_invalid` `code_invalid` | on the field, "That code is not right." |
| `auth_code_invalid` `code_reused` | on the field, "That code was already used. Wait for the next one. If you did not just sign in elsewhere, someone else may have, and you should change your password." A code this page used itself in the last 90 seconds says only "That code was already used. Wait for the next one." |
| `auth_code_invalid` `method_locked` | "Too many wrong codes. Sign in with a passkey, or ask the app's owner to reset your authenticator app.", the passkey part only when one is allowed, and the way is dropped |
| `rate_limited` | the countdown, with the submit held, when `Retry-After` gives a wait, otherwise "Try again later" |
| `auth_totp_disabled` | the code field goes, the ticket stays |
| `auth_second_factor_unavailable` | "Codes from an authenticator app cannot be checked right now. Try again later, or confirm it is you another way." |
| `auth_password_rejected` `is_temporary_password` | "This is the temporary password you were given. Choose your own." |
| `auth_forbidden` `no_usable_method` | "This app allows no second factor this account can set up. Ask an administrator." |

When the step that binds the first second factor answers with a recovery code, the code shows once before the app opens, or before the sign-in form comes back after a temporary password ([Secrets shown once](#secrets-shown-once)).

**A temporary password.** A temporary password, which an admin gives in the users list and the owner on the server, is typed in the sign-in form. "Use a temporary password" under the password field relabels it "Temporary password", with the help "The app's admin gave it to you. You choose your own password next.", and the browser is never offered to save it. On a page that takes no other password, since the host mounts `temporary-password` without `password`, the form is for a temporary password alone. It is there where a passkey can be created to replace it.

## Plain HTTP

access takes no credential over plain HTTP. An app wraps its pages in access's `SecurePages`, which answers a page opened over plain HTTP with one sentence and a link to the app's address, so none of these screens is drawn there. In an app without it, access's client refuses every call before it sends anything, and the screen draws only "This app needs HTTPS.", with no form.

A developer's `http://localhost` works like an HTTPS address when the app's server takes it as secure. When it does not, the screen draws "This app needs HTTPS." too, with the primary link "Open Release tracker over HTTPS" when the app gives its HTTPS address. A call refused with `auth_https_required` ends the screen and draws the same, with no Retry, dialog or other section left.

A screen of a signed-in person is that one person's. Once somebody else has signed in on the browser, the next read or change ends the screen: "Somebody else is signed in now. Reload the page.", with "Reload". Nothing typed before is sent for them. An app that signs somebody in through the client of an open screen ends that screen first, since the client writes for whoever signed in through it last.

## A page that cannot run a passkey

No screen offers a passkey where it cannot run: no passkey button, autofill, second step, setup choice, "Add a passkey", proof or step-up way. Password, the authenticator app and single sign-on stay offered. A page cannot run a passkey when:

- the server says so. `state()` and `methods.step_up` leave passkeys out at an address the app's passkeys do not belong to, such as an IP address.
- `passkeySupport()` answers no `webauthn`: the page is not a secure context, or the browser has no `PublicKeyCredential`.
- the page's permissions policy denies `publickey-credentials-get` or `publickey-credentials-create`, which hides the operation it denies. A browser that cannot report its policy counts as allowing both.
- a ceremony on it failed with `SecurityError`, the browser refusing passkeys for this page's origin or certificate.

At an IP address nothing on the page would tell a person where their passkeys went. So where the app mounts passkeys and the browser has WebAuthn, but `state()` says `passkeys: false`, these screens say "Passkeys work only when you open the app by its name, not by an IP address.":

- Sign-in, as one muted line above the recovery hint. With no other way in left, it stands in place of "Sign-in is turned off. Ask the app's admin."
- Account and security, as one muted line under the methods, unless the identity provider manages the person's sign-in.
- Registration, in place of "This page cannot create an account. Ask an administrator."

The words are the same whether or not the app has passkeys, since `state()` does not tell the two apart. At a name the screens say nothing.

On a refusal every passkey control already drawn leaves the page at once, whichever screen or dialog started the ceremony, even one closed since, and a control pressed after that starts no ceremony. The screen says "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate." The page offers no passkey until it reloads. A reload or another tab starts afresh.

The screens also hold back what only a passkey could finish here:

- Account and security offers Remove password only when single sign-on is linked or a passkey for this address can run here.
- Setup invites a passkey after the password only where "Add a passkey" can run. A proof whose code locks recommends a passkey only while the dialog still offers one.
- A pending step's passkey leaves in place: an authenticator key already shown stays, with its code field.

Where a refused passkey was the only way, sign-in, the second step, linking and step-up say the same sentence in place of "Sign-in is turned off. Ask the app's admin.", "This account cannot finish signing in to this app. Ask an admin." and "Nothing on this account can confirm it is you here. Sign out, then sign in again." Sign-in keeps an arrival notice above it.

A certificate the browser does not trust shows only as a ceremony's refusal: no browser tells a page about it beforehand. Firefox refuses with `SecurityError` for an exception the person added for an unknown issuer or a wrong name, so the passkey leaves the page after the first try. It runs the ceremony under an exception for an expired certificate alone, and on a loopback host. Chromium refuses with `NotAllowedError`, which access reads as the person closing the prompt: the passkey stays offered, and each try ends with no words. WebKit does not refuse a ceremony for a certificate.

## First run and invites

While `GET /api/auth/state` says `setup_required`, every address opens the setup gate, "Set up Release tracker", with a form to create the first account:

1. Setup token, only for a visitor access asks for one (`setup_token_required`), with help "Run this on the app's host to print it:" and the whole host command the app passes, such as `docker exec <container> <app> admin setup-token`, the same at every address. A setup link fills it. At home most people never see it, as access's [Local clients](https://github.com/cplieger/access/blob/dev/docs/configuration.md#local-clients) says. A form drawn without the field gains it when the server asks after all, and one with the field loses it once the server has stopped asking, with what the person typed kept.
2. Email address, with help "You sign in with it. An address such as ada@home works too." A name that is no address is refused on the field: "Use a mail address, such as ada@home."
3. Password, with `autocomplete="new-password"` and help naming the app's bounds, `state()`'s `password_length`: "15 to 128 characters. A few unrelated words make a strong one." The page sets no `minlength` or `maxlength`, since those count code units rather than characters. It counts characters of the composed (NFC) form, as access does: a password outside the bounds is marked when the person leaves the field and refused before sending. The server's refusal shows on the field.
4. "This is a trusted device", in an app that offers it.
5. The primary "Create account".

In an app whose accounts came back from a backup (`restored`), a line above the form says so: "The backup is back. Set up your sign-in again, with the address you had: what belongs to it is yours then."

After a password setup the app may offer a passkey: "Add a passkey to sign in without typing your password. You can also add one later.", with "Add a passkey" and "Skip". Then the app opens on its own [first run](layouts.md#first-run) states. Where the app requires a second factor, the answer is a pending sign-in whose next step is enrolment: the account exists, and the token is spent, only once the person sets one up. The screen continues into the sign-in's own setup step, and its recovery code, in the same panel.

| Answer | Words |
| --- | --- |
| `auth_setup_token_required` | on the token field, "Enter the setup token." When the second-factor step's finish answers it, the attempt is over: the screen goes back to the form, its token kept, and says it there. So does every refusal that finish ends the attempt with (`auth_setup_complete` on setup, `auth_username_taken` on a registration, `auth_registration_closed` on a registration), each worded as on the form's own submit. |
| `auth_token_invalid` | on the token field, "That setup token does not work. Make a new one with the setup-token command." |
| `auth_setup_complete` | the sign-in page, with a neutral notice "Setup is already done. Sign in." |
| `auth_breach_check_unavailable` | a warning notice, "The password check is not answering. Try again in a moment. Your password can stay as it is." |

An app may word the token's refusal by the page's address, such as one sentence at `localhost` or an IP address and another at a name.

Every new-password field shows `auth_password_rejected` on itself, by reason:

| Reason | Words |
| --- | --- |
| `too_short`, `too_long` | "Use 15 to 128 characters.", with the bounds from `state()` |
| `contains_username` | "Leave your email address out of the password." |
| `contains_forbidden_word` | "Leave the app's name and words like "password" out of it." |
| `common` | "That password is too common. Choose another." |
| `breached` | "That password has appeared in a data breach. Choose another." |

**Links.** An invite or setup link carries its token as `#token=<value>`. The page reads it with `takeFragmentToken("token")` before anything else runs, which also removes it from the address bar.

**An invite**, in a multi-user app, opens such a link. The invite names the account it creates, so the gate "Join Release tracker" asks for a password alone, with "Create account". Under an `<hr>` it offers "Create with a passkey" where the page can make one, with "An account with a passkey alone has no recovery code. If you lose the passkey, ask the app's owner.", and "Accept with Authelia" when single sign-on is on, alone under single sign-on only. Where only an owner may use a password (`owner_passwords_only`), there is no password to set, and the passkey is the primary. "This invite is for you alone. Do not forward it." sits under the form. The browser keeps the password under the name the answer gives. Under the app's second-factor rule it continues into the same setup step as first run. A page with no token, as after a reload, says "Open the invite link again." `auth_token_invalid` on submit replaces the form with a `.cp-empty`: "This invite link does not work. Ask whoever sent it for a new one." The heading takes focus and a screen reader says the sentence, as wherever a gate's form gives way to one. Access answers `auth_token_invalid` too for an invite whose name an account took since it was made, so the link says nothing about the accounts the app holds. An acceptance by single sign-on that returns with `auth_token_invalid` says "This invite no longer works. Ask whoever sent it for a new one." on the sign-in screen. Accepting needs HTTPS.

**Registration**, while `state()` reads `registration` `"open"` or `"approval"`, is a link on the sign-in screen, "Create an account", to the gate "Create your Release tracker account". It asks for an email address and a password, with "Create account", and offers "Create with a passkey" under an `<hr>` where passkeys work on the page, alone and primary where the app mounts no password or only an owner may use one. Under `"approval"`, "An administrator approves each new account. You can sign in once yours is approved." sits over the form. "Back to sign-in" sits under every state. Under the app's second-factor rule a password registration continues into the same setup step as first run, and the account exists only once it finishes. An account that waits for approval replaces the form with a `.cp-empty`, after its recovery code where one was issued: "Your account is waiting for an administrator's approval. You can sign in once it is approved." So do `"off"` and `auth_registration_closed`: "This app is not taking new accounts. Ask an administrator for an invite." So does a page that can offer neither way: "This page cannot create an account. Ask an administrator." `auth_registration_closed` with reason `full` is a warning notice, "Too many new accounts are waiting for approval. Try again later.", and `auth_sso_only` says "Use your organisation's sign-in." The name and password refusals show on their fields, as on setup. Registering needs HTTPS.

## Getting back in

There are no recovery links. A person who lost every way in asks the app's admin for a temporary password, which they type in the sign-in form and then replace with their own password or passkey. Under single sign-on only, where the person has no sign-in form, the temporary password links their provider sign-in instead, through the recovery under the sign-in panel's hint ([Sign-in](#sign-in)). A person who lost their second factor signs in with their recovery code, then sets up a new one.

The recovery code is one code of 16 characters, shown once when the first second factor is bound, and again whenever it is replaced or used. "Replace…" in Account and security makes a new one after a code from the authenticator app or a passkey.

## Step-up

An action that needs a recent sign-in runs through `withStepUp`. When the server asks for one, a `.cp-dialog` opens:

1. Its title is "Confirm it is you", and its sentence names the action, such as "Revoking an API key needs a recent sign-in."
2. It offers only the ways the account holds: those in `methods.step_up`: a password field with the primary "Confirm", a code field for the authenticator app, "Use a passkey" and "Use Authelia". access lists a way only while it works for this account in this browser. Focus starts in the first field, or else on the first way.
3. A wrong password or code is a field error, "The password is wrong." or "That code is not right.", since the person is signed in.
4. Cancel closes the dialog, shows no error, and returns focus to the action's control.
5. After a step-up, the action runs again once, and its result shows as usual. An action that had already taken a code or a passkey as its second factor asks for a new one in its own dialog: "You confirmed it is you. Now enter the next code your authenticator app shows."

A person who holds a second factor steps up with it, not a password. If a stale page sends the password anyway, the dialog says "Step up with your code or passkey." and keeps the code and passkey only.

Some writes need a full sign-in, which a code from the authenticator app does not give: creating or rotating a key, applying a single sign-on mode and saving the second-factor rule on. The server asks with `full_sign_in`, and the dialog offers no code, only the ways `withStepUp` accepts, under "A code from your authenticator app is not enough for this. Confirm it is you another way." When the code is the account's only way here, nothing opens, and the step-up fails with "A code from your authenticator app is not enough for this. Sign out, then sign in again to do it." An account with a password and an authenticator app (`step_up_with_code`) gets both fields in one form, under "Confirm with your password and a code from your authenticator app."

Single sign-on leaves the page, so `withStepUp` cannot run the action again. The step-up navigates only to the URL access's start route answers, and returns to a fixed path on this origin with no query or fragment. The action whose write asked for the step-up, named by the write itself and kept across a Retry, with the id of the account that began it, is held in `@cplieger/access`'s `continuation`, a `sessionStorage` entry under a nonce that is spent on read, and only `?continue=<nonce>` rides the return. The address never carries an action name or anything the person typed. On the return with `stepped_up`, the screen says "Identity confirmed." in a success notice, with a button naming the held action, such as "Continue: Revoke". The button shows only when the screen's own first read of the account, made on the return, answers the account that began the step-up, and a press reads `me()` again first: another account, a failed read or a control no longer drawn drops the held action, and the notice stands alone. Only that button reopens the action's question or form, its text fields empty, a rename in place included, and the notice goes. "Add a passkey" reopens its proof form when the person holds a second factor. An action that writes at once, such as "Add a passkey" without one, only takes focus. A return that holds no action, Access settings' included, shows the notice alone. Every screen a step-up returns to takes the return the same way, spending the continuation once, so on a page that shows several of them the held action reaches its own screen whichever mounts first, and only that screen says "Identity confirmed.". Nothing opens or runs by itself after a redirect. A tab that cannot keep the action, such as one whose storage is blocked, stays in the dialog with "This browser tab cannot keep the action while you sign in elsewhere. Allow this site's storage, or confirm another way." and does not leave. The return waits for its section to draw, however slow the first read, until the screen ends.

**A second-factor proof.** Adding or removing a passkey while a second factor is held, replacing the recovery code and removing the authenticator app ask for that factor itself: a dialog "Confirm with your second factor" with a code field, or a passkey. A passkey add or removal that the server answers `second_factor_proof_required`, because a second factor was set up elsewhere since the page drew, reads the account again and says what the next press asks, such as "Adding a passkey needs a code from your authenticator app or one of your passkeys."

## Account and security

The header reaches it through the account button, `.cp-account`, a menu button whose menu says who is signed in, links to this page as "Account and security" and ends with "Sign out".

The page says who is signed in and when, "Signed in as mika with a passkey at 9:02 AM.", or "Signed in as mika with Authelia. Sign-in time unknown." when the identity provider stated no sign-in time, followed by "Last confirmed at 9:40 AM." when the session's last step-up is later. These times, and the keys', invites' and temporary passwords' times below, are [format](../core/format.md)'s `date(at, "near")`: the time alone today, the day and month added another day, and the year added outside this year. The sessions table's "Signed in" cell shows the same "Last confirmed" time under the sign-in. The page then has one section each for the profile, the sign-in methods, the sessions, the API keys for a person who may make them, and the security log for a person who may manage people, in that order. Inside an app's own settings part the sections are `<h3>` under the part's `<h2>`. Each section saves on its own. The methods, passkeys, sessions and keys are `.cp-table`s, since they compare values down columns. Each table sits in a flush `.cp-panel` that scrolls it sideways on a phone. While the table is wider than the panel, the panel is a region named by the table's heading and ", table", such as "API keys, table", with `tabindex="0"`, so the arrow keys reach every column. A table that fits adds no stop. A panel that holds focus when its table comes to fit, after the window widens, keeps its role, name and stop until focus leaves it, so focus never drops to the page. A redraw while the panel holds focus, such as the read the window's focus starts, puts focus on the new panel at the same scroll. A row with one action shows it as a small button with a short word, "Change…" named "Change password…". A row with more holds them in a ⋯ menu, as [row actions](lists.md#tables) asks.

![Account and security in the dark theme: who is signed in, the profile, the sign-in methods with their states, the passkeys with one that may be copied, the sessions, and the API keys with one retiring after a rotation](../images/system-security-dark.png)

**Profile.** The sign-in name as a fact, and the display name, saved with "Save profile".

**Sign-in methods.** One row per method, its state a `.cp-state`: "Set" or "Not set", "Turned off in new browsers" for a locked method, "Linked to Authelia as kim" for single sign-on.

- Password: "Change password…", which asks for the current and the new one, or "Set a password…" when there is none, and "Remove password…" in the apps that allow it. Both forms have a box for whoever has API keys or may invite people, "End my API keys and open invitations too", with "Somebody who knew the old password can have made some." behind a small "i" when there was one It is ticked at first, and names only what the person can have. The form opens once the list of API keys is read, and has the box where it cannot be read, so nobody ends one without knowing it.
- Passkeys: the count and "Add a passkey". The Passkeys table under the methods shows the name, the date it was added, its last use, and a chip for "Synced" (`backed_up`) or "This device only". A passkey with `clone_warning` shows a warning chip "May be copied", and one whose `rp_id` is not this app's shows "Not usable here". Its actions are "Rename…", an edit of the name in place, and "Remove…" when it may go.
- Authenticator app, where the app wires it: "Set up an authenticator app" for a person with a password, a dialog with the QR code of the app's link, its key in groups of four with Copy, and the first code ("Turn on"). Once set: "Set up 3 Nov", "Replace authenticator app", which asks for a code from the new app and then the old one, and "Remove authenticator app…". "Off in this app" while the app has turned them off.
- Recovery code: "Set" or "Not set", and "Replace…".
- Single sign-on: "Linked to Authelia as kim", or "Linked to Authelia" when the provider gave no name, with "Unlink…" for a person who has another way in that would work after it, or "Link Authelia" when `can_link_oidc` is true. The way back from the provider (`?oidc=link`) links nothing: "Link Authelia to your account?" shows the account the provider signed in and the one here, since the browser may hold somebody else's, and "Link" links them. After "Not now" nothing is linked. A link refused because either sign-in is too old says to choose "Link Authelia" again, since a confirmation in place would end it.
- A lock holds in browsers the account does not know, so this one, where the person is signed in, still takes the method. A locked password, authenticator app or recovery code gets the line "Password was turned off in browsers you have not signed in on, after many failed attempts there." and the way it comes back, since only binding it again ends its lock: "Change it here to turn it back on everywhere. If this browser refuses it too, ask the owner to reset it on the server." beside "Change password…", and "Replace it" in the same sentence beside "Replace authenticator app" and the recovery code's "Replace…". An account with no password reads "Set a new password to turn it back on." beside "Set a password…". A row with no binding to offer, such as an authenticator app while the app has turned them off, says "Ask the owner to reset it on the server.", and a person whose sign-in single sign-on manages reads the first sentence alone. Ten wrong tries in a row make this browser one the account does not know. The lock then holds here too, and access answers a locked password as a wrong one. So while the password is locked, a refused password in the change and remove dialogs reads "The current password is wrong, or it was turned off in this browser after many failed attempts.", and a replacement refused for the lock reads "Too many wrong codes in this browser. Replace your authenticator app in a browser where it still works, or ask the app's owner to reset it." Passkeys and single sign-on never lock.

Where the app manages sign-in through single sign-on for this person (`MeResponse.sso_only`), only the rows of what the person still has are there, with their state and no actions, over the line "Authelia manages how you sign in."

| Answer | Words |
| --- | --- |
| `auth_last_method` | "Set up another way to sign in here before you remove this." |
| `auth_last_method` `last_second_factor` | "This app requires a second factor. Set up another one before you remove this." |
| `auth_last_method` `owner_needs_break_glass`, removing the password | "As an owner, you sign in with your password while the app's proxy is down, so it stays." |
| `auth_last_method` `owner_needs_break_glass`, removing the authenticator app | "As an owner, you sign in with your password and authenticator app while the app's proxy is down. Get a new recovery code before you remove it." |
| `auth_duplicate_credential`, register `duplicate` | "That passkey is already on your account." |
| register `not-discoverable` | "That authenticator cannot keep a passkey for this app. Try another one." |
| `auth_identity_taken` | "That identity is linked to another account." |
| `auth_forbidden` `totp_needs_password` | "Set a password first: an authenticator app protects password sign-in." |
| `not_found` | no words, and the list refreshes without the item |
| `accounts_unavailable`, on this page and the admin's | "The app cannot do this right now. Try again in a few seconds." |

`registerPasskey` tells the person's password manager about a new passkey. The screen calls `sendSignals` when it loads, after a removal and after a new display name, so the password manager drops a passkey the server no longer accepts and shows the current name. A passkey's own name lives only on the server, so a rename sends nothing.

**Sessions.** This device first, marked "This device", then the others by last activity. One signed in with the box checked is marked "Trusted device". Its columns are the label or else the browser, such as "Firefox on Linux", the sign-in method, the sign-in time and the last activity, each as a `<time>`, and the address. A session whose identity provider stated no sign-in time reads "Unknown" there. Row actions are "Rename…" and "Sign out". The section's action is "Sign out everywhere else…", and its confirmation names the count, such as "Sign out 3 other sessions".

**The browsers the account knows,** in an app whose server lists them (`authBrowsers`), stand in the same table, below the sessions: those on which nobody is signed in any more, with "Signed out", when they were first and last used, and "Forget". A session on a known browser has "Sign out and forget" beside "Sign out". A sign-in on a forgotten browser counts as one in a new browser, where wrong passwords of strangers count too. "Forget all others…" does it for every other browser after a question that names the count. An old laptop that somebody has given away is the one to forget.

**API keys.** Each key's label, its two ends in `.cp-mono` (`rt_exa…nce`), what it may do as chips, expiry, last use and state. A key another key made reads "Made with ci" under its label, and a key with no label reads "Unnamed API key".

- "Create API key…" asks for a label of at most 128 characters once access maps it, marked "(Required)" in its label, what the key may do, and an expiry of 1, 7, 30, 90 or 365 days or "Never", 90 by default. "What this API key may do" has one checkbox for each permission the app names, with its sentence. At first only the common permission `view` is checked, where the app has it and the person too. "All of these" above them, where at least two can be changed, checks every one that can be. The form asks for at least one, and a permission the person lacks is disabled with "You can give only permissions you have yourself." A permission that is as good as the whole app says so under it. A permission a key has and its person does not reads "Has no effect: the user does not have it." in the list. `auth_key_label_taken` says "You already have an API key named Agent." on the label. The key shows once.
- "Rename…" edits the label in place: Enter saves and Escape puts it back.
- "Permissions…" shows the same checkboxes as "Create API key…", checked as they count for the key now. A permission it has without effect, because its person lost it, is disabled with "The API key has this without effect. Saving removes it." A key that another key made can have no more than that one: other boxes are disabled with "The API key that made this one does not have it." The secret stays, and keys made with it lose what it loses.
- "Pause" switches the key off at once, with the keys made with it, and asks nothing. The row reads "Paused", and theirs "Paused with ci". "Resume" switches it on again, after a recent sign-in.
- "Rotate…", on an active key that has not expired, asks "Rotate backup script?" with "A new secret replaces the current one, shown once. The current secret keeps working until this machine first uses the new one, or for 1 hour." and "Lost or leaked? Revoke it instead." The new secret shows once, and the row reads "Retiring until 14:32" until the machine uses it or the time passes.
- "Revoke…" asks first and says what stops, as in "Revoke backup script? Anything using it stops working at once, both its current and its previous secret." A key that minted others counts them: "Revoke ci and the API key made with it?"

A person who may not make keys here sees the app's own line and link in place of "Create API key…". Somebody without the permission to make API keys sees the ones they have all the same, since these go on working, with "Rename…", "Pause" and "Revoke…" alone.

**What happened on your account** stands last for whoever may not read the security log of the app (`authActivity`): the newest 20 entries, with the browser and the address, or "By an admin", "With a command on the server" and "With one of your API keys", and "Show more". A sign-in says when the browser was new. From five wrong tries in a row in browsers the account does not know, a warning above says how many there were. The log of the app shows an owner and an admin the same and more, so they do not have this list. Its entries hold no wrong tries, so the same warning about their own account stands above it.

## Secrets shown once

A new API key or secret, a recovery code, an invite link and an authenticator app's key show once, and no list carries them again.

1. Show it in a dialog, never in a toast, in a `.cp-code` with a Copy button, as [copy](../forms/copy.md) describes. The `<code>` takes `tabindex="0"`, so the arrow keys reach the end of a long value.
2. Above it, a warning notice: "Copy it now. It will not be shown again."
3. Hold it with [secret](../forms/secret.md)'s `shownOnce`, which clears it when the dialog closes and on `pagehide`. "Done" dismisses it, and until it is copied, Escape and a press outside keep the dialog open. On the account screens a reload or a closed tab then gets the browser's own question too, except on an iPhone or iPad, whose browsers have none. An authenticator app's key, during setup or a pending sign-in's enrolment, leaves the page on `pagehide`: the setup dialog closes, at once or once a finish already sent answers, and a sign-in page that the back/forward cache brings back begins anew.
4. An API key, new or rotated, may carry the app's own line under it, saying where the secret goes.
5. A recovery code adds "Download", the line "Keep it offline, such as on paper, away from this device." and a checkbox "I saved my recovery code" that enables Continue.

## Admin

A multi-user app's admin pages use the [table patterns](lists.md#tables):

- The users table shows each person with "Owner" and "You" where they apply, what they may do, as chips, with "from the identity provider" when it comes from there, "Everything" for an owner, how they sign in ("Password, 2 passkeys, Authenticator app, Authelia", "Temporary password until 14 Nov, 18:00", "Local sign-in dormant"), and Enabled or Disabled. Its row actions are "Edit…", "Make owner" or "Remove owner", "Unlink single sign-on…" and "Delete…", each where it applies. On the admin's own row only "Remove owner" shows.
- Whoever the login service lets in no more is "Away", with why: the service refused them, the app's rule admits them no more, or there has been no answer about them for a week. "Their API keys and invitations rest until they sign in with it again."
- "Temporary password…" helps somebody who forgot theirs. It says what it ends first: "Their password stops working now, and they are signed out everywhere. A passkey or an authenticator app they have stays, and is asked for at the sign-in." A box, "End their API keys and open invitations too", is ticked at first. Then the password shows once, with "Hand it over in person or by phone. It works once, until Nov 19, 2:32 PM, and they set up a sign-in of their own with it." It stands at nobody who could not use it: an owner, somebody who is turned off, and somebody who signs in with single sign-on alone. It is not there for somebody who may do more than the viewer either.
- A second factor's reset and a new single sign-on link are made on the app's admin socket, never on this screen. One line under the table says so, once for the whole list since it holds for every row: to an owner, "To help an owner who cannot sign in, reset a second factor or replace a single sign-on link, use the app's admin socket on the server." To anybody else it says the same with "ask the owner to reset the account on the server."
- "Add user…" and "Invite…" show to whoever has a permission to give. "Add user…" asks for an email address, with the help "Required.", and what the person may do, as checkboxes. It says "The account has no way to sign in until you give it a temporary password, in its row." (or, where the app does not mount that, "until the owner issues it a temporary password on the server."), and, where the app takes invites, "To let the person choose their own password, invite them instead." "Invite…" asks for the account's name, with the help "Required.", what they may do and a lifetime, 7 days by default, and shows the link once. A name an account holds says "That address is taken. Choose another." on the field, and an invalid one its rule's words, with the dialog kept open and no link made. The waiting invites table lists the kind, the account each invite creates, what it may do, the dates and who made each one, never the link, and a key's live invites under its row name the account too.
- "Unlink single sign-on…" says what the person can do next: sign in with their own password or passkey, with their temporary password, or only by linking single sign-on with it. Where the link is their only way in, it says "It works only while alice keeps another way to sign in. The owner replaces a link on the server.", and the server's `auth_last_method` says "This account would have no way to sign in. The owner replaces its link on the server."
- Every API key uses the API keys table with a "Belongs to" column and Revoke only. A key's row links the people it added. A person's row shows under "Added by" the way they came as breadcrumbs, from the first who added somebody to the last, with whoever is gone as "deleted person 8" or "revoked API key 9". Each key in it is a link to the users list filtered by that key: "Users added through ci", with "Show all users".
- "Delete…" asks "Delete sam?" with "Their account goes for good, and nothing signed in as them works." When others were added through that person, a box offers to take them along, "Also delete the 2 people added through sam", over their names. It starts off, and ticked, the button says "Delete 3 users". Where they cannot all go, since an owner is deleted alone and only an owner deletes somebody who manages people, the question says "The 2 people added through sam stay: alice, robin." instead.
- The break-glass sign-in, at the app's own address while its proxy is down, takes a password and, where the app requires a second factor, an authenticator app or a recovery code. A passkey never works there. Where the app passes the owners lacking it, from access's `Service.BreakGlass`, each one's row reads "No sign-in while the proxy is down: needs a temporary password from the server", and a listed owner viewing the list reads, above it, "Add a password and, where the app requires a second factor, an authenticator app, so you can sign in while the proxy is down. Until then, a temporary password issued on the server's admin socket gets you in."
- In an app with one account, nothing here that needs a second person shows.

Refusals say whose action it is, and what to do instead:

| Refusal | Words |
| --- | --- |
| `auth_forbidden` `owner_target` | "Only an owner can change an owner." |
| `auth_forbidden` `admin_target` | "Only an owner can change somebody who manages people." |
| `auth_forbidden` `owner_rights` | "An owner has every permission. Remove them as an owner first." |
| `auth_forbidden` `right_not_held` | on the checkboxes, "You can give only permissions you have yourself." |
| `auth_right_required` | "You do not have the permission to see the users. Ask an admin.", with the table, the invites, the keys and every button gone |
| `auth_forbidden` `owner_needs_break_glass` | "An owner needs a password, with an authenticator app or a recovery code when the app requires a second factor." |
| `auth_forbidden` `last_owner` | "This is the last owner. Make someone else an owner first." |
| `auth_forbidden` `owner_alone`, on a deletion of several | "One of them is an owner, who can only be deleted alone. Nobody was deleted." |
| `auth_tree_changed`, on a deletion of several | "Somebody was added through them meanwhile, so nobody was deleted. Choose Delete again to see who.", with the list read again |
| `auth_last_method`, on an unlink | "This account would have no way to sign in. The owner replaces its link on the server." |
| `auth_forbidden`, any other | "This is not allowed." |

**Access settings**, for whoever may manage people: how people sign in with the provider, one of "Alongside", "For linked accounts" and "Single sign-on only", each with its line, and "Owners keep their own password and passkeys under every choice." Choosing one checks first and says who it changes ("2 accounts are not linked yet and could not sign in") or "Nobody's sign-in changes.". Single sign-on only needs an owner with the break-glass sign-in: an owner without one reads "Add a password to your own account first, with an authenticator app or a recovery code when the app requires a second factor.", and another admin, while no owner has one, reads the `owner_needs_break_glass` words above. Only an owner gets "Apply", after a recent sign-in. Any other admin sees the same check with "Only an owner can change this." While the app names no provider, the section checks the current mode as it draws and says why under it from the start: "Set up single sign-on first." "Authenticator app" and "Require a second factor" are switches on the app's own settings page, saved by its own form. The rule's switch adds "Turning it on signs out at once everyone who signed in with a password alone, and may sign out people who came by single sign-on before an update. Turning it off again signs none of them back in. This app asks for no second factor at single sign-on: whether its provider does is set there."

## Security log

A `.cp-table` of what succeeded and what changed, newest first:

1. Its columns are the time as a `<time>`, what happened, the account, who did it, the address and the entry's class as a chip, Change or Session. The app words each kind it knows and shows an unknown one as sent. Who is "You", a person, a key by its label, or "The app's own command". Somebody who is deleted since stands under the name they had at the entry.
2. Above the table: the kind filter, the account filter where the log shows every account, the order as "Newest first" and "Oldest first", the answer's count for each class, and, when the size limit has removed entries, a neutral notice such as "312 older entries were removed."
3. Under it, a `.cp-pager`: "Older" puts `before` with the smallest seq shown into the address and asks access up to the one below it, and "Newer" puts `after` with the largest and asks from the one above it, the oldest first, shown in the page's order again ("Earlier" and "Later" oldest first). Each read asks for one entry more than the page shows, so the side it reads toward is offered exactly when that entry came back. Newest first, a Newer page that reaches the newest end is the first page again, and the address drops its `after`. A refresh says how many entries were written since only on the log's newest end, since on any other page the size limit shifts older entries in. There is no total, since entries keep arriving. A page holds 50 entries. The address holds the view, so a page opens in a new tab.
4. Its help says that failed sign-ins are not recorded.

## Words

- "Sign in" and "Sign out", never "log in", "login" as a verb, or "log out".
- "Passkey" in lowercase inside a sentence, and "single sign-on" spelled out.
- No code, status or reason shows on screen.
- Never say which half of a credential was wrong, whether an address has an account or why a link failed. On the first step of a sign-in, never say that a method is locked or how many attempts are left. "That address is taken" is the one exception, on screens where the person is signed in or invited.
