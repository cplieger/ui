/**
 * words.ts — every word the account screens show, with the defaults from
 * docs/guide/screens.md. A host overrides any of them through a screen's
 * `words` option: a key named after an answer's code, or its code and
 * reason, holds that answer's words.
 * @module
 */

import type { LogEntryView } from "@cplieger/access";

/** How a method locked for new browsers comes back: a first password, its
 *  row's Change or Replace, or a reset on the server. */
export type LockWay = "new-password" | "change" | "replace" | "server";

const outOfTime = "The passkey request ran out of time. Try again.";

const LOCK_WAYS: Readonly<Record<LockWay, string>> = {
  "new-password": "Set a new password to turn it back on.",
  change:
    "Change it here to turn it back on everywhere. If this browser refuses it too, ask the owner to reset it on the server.",
  replace:
    "Replace it here to turn it back on everywhere. If this browser refuses it too, ask the owner to reset it on the server.",
  server: "Ask the owner to reset it on the server.",
};
const modeOf = (mode: string): string =>
  mode === "alongside"
    ? "Alongside"
    : mode === "for_linked"
      ? "For linked accounts"
      : mode === "only"
        ? "Single sign-on only"
        : mode;

/** The method a lock or its re-enable names, as its own subject. */
function lockOf(method: string): string {
  switch (method) {
    case "password":
      return "Password sign-in";
    case "totp":
      return "The authenticator app";
    case "recovery_code":
      return "The recovery code";
    case "passkey":
      return "Passkey sign-in";
    default:
      return "A sign-in method";
  }
}

/** Words for each kind access logs (its docs/security-log.md). `label` words
 *  a permission as the app names it. */
function logKind(
  e: LogEntryView,
  how: (method: string) => string,
  label: (right: string) => string,
): string | undefined {
  const names = (rights: readonly string[]): string => rights.map(label).join(", ");
  const given = e.added === undefined || e.added.length === 0 ? "" : ` with ${names(e.added)}`;
  const changed = [
    ...(e.added === undefined || e.added.length === 0 ? [] : [`added ${names(e.added)}`]),
    ...(e.removed === undefined || e.removed.length === 0 ? [] : [`removed ${names(e.removed)}`]),
  ].join(", ");
  const by =
    e.method === "password" || e.method === "passkey" || e.method === "oidc"
      ? ` with ${how(e.method)}`
      : "";
  const sso = how("oidc");
  switch (e.kind) {
    case "signed_in":
      return `Signed in${by}${e.new_browser === true ? ", in a new browser" : ""}`;
    case "stepped_up":
      return `Confirmed a recent sign-in${by}`;
    case "session_revoked": {
      const n = e.session_ids?.length ?? 1;
      if (e.detail === "signed_in_again") {
        return "Signed out by a fresh sign-in";
      }
      if (e.detail === "old_cookie") {
        return "Signed out, because the sign-in was used from two places";
      }
      return n > 1 ? `Signed out ${String(n)} sessions` : "Signed out";
    }
    case "browser_forgotten":
      return e.detail === "failures"
        ? "Browser forgotten after too many failed attempts"
        : "Browser forgotten";
    case "user_sessions_revoked":
      return "Signed out everywhere else";
    case "provider_withdrew":
      switch (e.detail) {
        case "refused":
          return `Let in no more by ${sso}`;
        case "not_admitted":
          return "Admitted no more by the app's rule for single sign-on";
        case "unreachable":
          return `No answer from ${sso} about them for a week`;
        default:
          return `Let in no more through ${sso}`;
      }
    case "password_set":
      return "Password set";
    case "password_changed":
      return "Password changed";
    case "password_removed":
      return "Password removed";
    case "passkey_added":
      return "Passkey added";
    case "passkey_removed":
      return "Passkey removed";
    case "oidc_linked":
      return `Linked to ${sso}`;
    case "oidc_unlinked":
      return `Unlinked from ${sso}`;
    case "setup_token_issued":
      return "Setup token issued";
    case "key_minted":
      return "API key created";
    case "key_rotated":
      return "API key rotated";
    case "key_rights_changed":
      return `API key's permissions changed${changed === "" ? "" : `: ${changed}`}`;
    case "key_paused":
      return "API key paused";
    case "key_resumed":
      return "API key resumed";
    case "key_revoked":
      return "API key revoked";
    case "user_created":
      return `Account created${given}`;
    case "user_renamed":
      return e.former_name === undefined
        ? "Account renamed"
        : `Account renamed from ${e.former_name}`;
    case "user_disabled":
      return "Account turned off";
    case "user_enabled":
      return "Account turned back on";
    case "user_deleted":
      return "Account deleted";
    case "rights_changed":
      return changed === "" ? "Permissions changed" : `Permissions changed: ${changed}`;
    case "invite_issued":
      return `Invite issued${given}`;
    case "invite_revoked":
      return "Invite withdrawn";
    case "method_locked":
      if (e.method === undefined) {
        return "Locked after failed attempts";
      }
      return `${lockOf(e.method)} turned off after too many failed attempts from unknown devices`;
    case "method_reenabled":
      return e.method === undefined ? "Unlocked" : `${lockOf(e.method)} turned back on`;
    case "totp_added":
      return "Authenticator app set up";
    case "totp_replaced":
      return "Authenticator app replaced";
    case "totp_removed":
      return "Authenticator app removed";
    case "second_factor_reset":
      return "Second factor reset";
    case "second_factor_failed":
      return "A second-factor code was refused";
    case "recovery_code_issued":
      return "Recovery code issued";
    case "recovery_code_replaced":
      return "Recovery code replaced";
    case "recovery_code_used":
      return "Recovery code used";
    case "temporary_password_set":
      return "Temporary password issued";
    case "temporary_password_withdrawn":
      return "Temporary password withdrawn";
    case "temporary_password_used":
      return "Temporary password used";
    case "user_approved":
      return "Account approved";
    case "accounts_restored":
      return "Accounts restored from a backup";
    case "accounts_reset":
      return "Accounts reset on the server";
    case "registration_expired":
      return "Waiting account removed";
    case "owner_set":
      return "Made an owner";
    case "owner_removed":
      return "No longer an owner";
    case "oidc_not_admitted":
      return `${sso} sign-in not admitted`;
    case "rights_synced":
      return `Permissions set by ${sso}${changed === "" ? "" : `: ${changed}`}`;
    case "sso_mode_changed":
      if (e.sso_mode === undefined) {
        return "Single sign-on mode changed";
      }
      return e.previous_sso_mode === undefined
        ? `Single sign-on mode changed to ${modeOf(e.sso_mode)}`
        : `Single sign-on mode changed from ${modeOf(e.previous_sso_mode)} to ${modeOf(e.sso_mode)}`;
    default:
      return undefined;
  }
}

export const defaultAccountWords = {
  /** A request that got no answer. */
  "generic.network": "The app is not answering. Check your connection, then try again.",
  /** A request the fetch instance stopped at a redirect. */
  "generic.redirect":
    "The app sent this request to another address, so it was not sent on. Ask the app's admin.",
  /** An answer with no words of its own. */
  "generic.server": "The server could not do this. Try again in a moment.",
  /** A body access could not read, such as one holding a lone surrogate. */
  bad_body: "The app could not read what was sent. Check for unusual characters, then try again.",
  /** A request carrying an API key beside the session cookie. */
  auth_mixed_credentials:
    "A script on this page sent an API key along with your sign-in, so the app refused it. Ask the app's admin.",
  "generic.retry": "Retry",
  /** Another person signed in on this browser since the page was drawn. */
  "generic.another": "Somebody else is signed in now. Reload the page.",
  "generic.reload": "Reload",
  /** `accounts_unavailable` on a signed-in screen. */
  "generic.unavailable": "The app cannot do this right now. Try again in a few seconds.",
  /** A signed-in request whose credential the app refused. */
  "generic.signInAgain": "Your sign-in did not check out. Sign in again, then try once more.",
  /** The heading of a form's error summary. */
  "form.summary": (count: number): string => `${String(count)} fields need a fix`,
  /** In the label of a field the submit needs that has help of its own. */
  "form.requiredLabel": "(Required)",
  /** The help of a field the submit needs that has none of its own. */
  "form.requiredHelp": "Required.",
  /** What the small "i" beside `label` is called. */
  "form.about": (label: string): string => `About ${label}`,
  "password.show": "Show password",
  /** The single sign-on provider's name, when the host gives none. */
  provider: "single sign-on",

  /** The name a person signs in with, on every form that asks for it. */
  "address.label": "Email address",
  "address.help": "You sign in with it. An address such as ada@home works too.",
  "address.empty": "Enter an email address.",
  "trusted.label": "This is a trusted device",
  /** The app's two times: on a trusted device, and on any other. */
  "trusted.help": (trusted: string, other: string): string =>
    `You stay signed in for ${trusted} after your last use. Without it: ${other}, and it ends when the browser closes. A page you have open in front of you is a use.`,

  "signIn.title": "Sign in",
  "signIn.password": "Password",
  "signIn.submit": "Sign in",
  "signIn.busy": "Signing in…",
  "signIn.done": "Signed in",
  "signIn.passkey": "Sign in with a passkey",
  "signIn.passkeyBusy": "Waiting for your passkey…",
  "signIn.provider": (provider: string): string => `Continue with ${provider}`,
  "signIn.providerBusy": "Opening…",
  "signIn.recoveryHint": "Lost access? Ask the app's admin for a temporary password.",
  /** Under `sso: "only"`, the start of a recovery by single sign-on: its
   *  return links the identity with the owner's temporary password. */
  "signIn.recover": (provider: string): string => `Recover with ${provider}`,
  "signIn.recoverBusy": "Opening…",
  "signIn.recoverLine": (provider: string): string =>
    `With a temporary password from the app's owner, link your ${provider} sign-in to your account.`,
  /** The link to the registration screen, while registration is on. */
  "signIn.register": "Create an account",
  "signIn.off": "Sign-in is turned off. Ask the app's admin.",
  "signIn.passwordEmpty": "Enter your password.",
  /** Said when a rate limit's countdown ends. */
  "signIn.again": "You can sign in again.",
  /** The app's name, in "Open Release tracker over HTTPS", when the host
   *  gives none. */
  "signIn.app": "the app",
  "signIn.temporary": "Use a temporary password",
  "signIn.ownPassword": "Use your own password",
  "signIn.temporaryLabel": "Temporary password",
  "signIn.temporaryHelp": "The app's admin gave it to you. You choose your own password next.",
  /** On a page that takes no other password. */
  "signIn.temporaryPasskeyHelp": "The app's admin gave it to you. You register a passkey next.",
  "auth_second_factor_required.enrol_needs_known_device":
    "Set up a second factor from a device you have signed in on before, or ask the app's admin for a temporary password.",
  /** `auth_forbidden` `no_usable_method` on the sign-in screen, or a step
   *  holding no method this page can run. */
  "signIn.noUsableMethod": "This account cannot finish signing in to this app. Ask an admin.",
  /** A password sign-in refused because the second-factor rule was turned
   *  on while it ran. */
  "signIn.secondFactorApplied":
    "This app now requires a second factor. Sign in again to use or set up one.",
  auth_sso_only: "Use your organisation's sign-in.",
  /** Under `sso: "only"`, the one provider button. */
  "sso.only": (provider: string): string => `Sign in with ${provider}`,
  "sso.forLinked": (provider: string): string => `Accounts linked to ${provider} sign in with it.`,
  "sso.ownerSignIn": "Owner sign-in",
  "sso.ownerLine": "For the app's owners.",
  /** Where only an owner signs in with a password, behind the other ways in. */
  "signIn.withPassword": "Sign in with a password",
  "signIn.ownersLine": "For the app's owners, and for a temporary password.",

  "pending.code": "Code",
  "pending.codeHelp": "Enter the 6-digit code from your authenticator app.",
  "pending.continue": "Continue",
  "pending.busy": "Checking…",
  "pending.done": "Signed in",
  "pending.usePasskey": "Use a passkey",
  "pending.passkeyLine": "Confirm with one of your passkeys to finish signing in.",
  "pending.passkeyBusy": "Waiting for your passkey…",
  "pending.useRecovery": "Use your recovery code",
  "pending.useCode": "Use your authenticator app",
  "pending.recovery": "Recovery code",
  "pending.recoveryHelp": "The 16 characters you saved. Dashes and spaces are optional.",
  "pending.recoveryFormat": "Enter the 16 characters of your recovery code.",
  "pending.choose": "Choose your password",
  "pending.chooseLine": "Your temporary password worked. Choose your own, then sign in with it.",
  /** The same where no password can take its place. */
  "pending.choosePasskeyLine":
    "Your temporary password worked. Register a passkey, then sign in with it.",
  "pending.newPassword": "New password",
  "pending.save": "Save password",
  "pending.saveBusy": "Saving…",
  "pending.registerInstead": "Register a passkey instead",
  "pending.registerPasskey": "Register a passkey",
  "pending.enrol": "Set up a second factor",
  "pending.recovered": "You used your recovery code. Set up a new authenticator",
  /** Under `pending.recovered`: the enrolment's finish ends the account's
   *  sessions on every other device. */
  "pending.recoveredLine": "Finishing this signs you out on every other device.",
  "pending.enrolLine": "This app asks for a second factor after your password.",
  "pending.startAgain": "Start again",
  "pending.timedOut": "This sign-in timed out. Start again.",
  "pending.unavailable":
    "Sign-in with an authenticator app is unavailable right now. Try again later, or use a passkey or your recovery code.",
  "pending.waiting":
    "Your account is waiting for an administrator's approval. You can sign in once it is approved.",
  /** A temporary password replaced, back on the sign-in form; `method`
   *  names the credential that replaced it. */
  "pending.credentialSet": (method: "password" | "passkey"): string =>
    method === "passkey"
      ? "Your passkey is registered. Sign in with it."
      : "Your new password is set. Sign in with it.",
  /** `passkey`: the person can sign in with a passkey instead. */
  "pending.recoveryLocked": (passkey: boolean): string =>
    passkey
      ? "Too many wrong recovery codes. Sign in with a passkey, or ask the app's owner to reset your second factor."
      : "Too many wrong recovery codes. Ask the app's owner to reset your second factor.",
  "auth_password_rejected.is_temporary_password":
    "This is the temporary password you were given. Choose your own.",

  /** The accounts came from a backup, and nobody has set the app up since. */
  "setup.restored":
    "The backup is back. Set up your sign-in again, with the address you had: what belongs to it is yours then.",
  "setup.title": (app: string): string => `Set up ${app}`,
  "setup.token": "Setup token",
  "setup.tokenShow": "Show setup token",
  /** Before the host command, which follows it in `<code>`. */
  "setup.tokenHelp": "Run this on the app's host to print it:",
  /** In its place, on a page that names no command. */
  "setup.tokenWhere": "The app's setup-token command, run on its host, prints it.",
  "setup.password": "Password",
  "setup.passwordHelp": (min: number, max: number): string =>
    `${String(min)} to ${String(max)} characters. A few unrelated words make a strong one.`,
  "setup.submit": "Create account",
  "setup.busy": "Creating account…",
  "setup.done": "Account created",
  "setup.passkey": "Create with a passkey",
  "setup.passkeyBusy": "Waiting for your passkey…",
  "setup.tokenEmpty": "Enter the setup token.",
  "setup.passwordEmpty": "Enter a password.",
  /** When the host mounts no part that can create the first account. */
  "setup.noWay": "This page cannot create the first account. Ask the app's admin.",
  /** The passkey offer after a password setup. */
  "setup.offer":
    "Add a passkey to sign in without typing your password. You can also add one later.",
  "setup.offerAdd": "Add a passkey",
  "setup.offerBusy": "Waiting for your passkey…",
  "setup.offerDone": "Passkey added",
  "setup.offerSkip": "Skip",
  /** The offer stood open past the time a sign-in counts as recent, so the
   *  server asks for a new one. */
  "setup.offerLate":
    "Too much time has passed to add it here. Choose Skip, then add a passkey in your account.",
  "setup.created": "Your account is ready.",

  "stepUp.title": "Confirm it is you",
  "stepUp.password": "Password",
  "stepUp.code": "Code",
  "stepUp.codeHelp": "Enter the 6-digit code from your authenticator app.",
  "stepUp.confirm": "Confirm",
  "stepUp.busy": "Confirming…",
  "stepUp.usePassword": "Use your password",
  "stepUp.useCode": "Use your authenticator app",
  "stepUp.usePasskey": "Use a passkey",
  "stepUp.passkeyBusy": "Waiting for your passkey…",
  "stepUp.useProvider": (provider: string): string => `Use ${provider}`,
  /** Single sign-on cannot leave: the tab could not keep the action for the return. */
  "stepUp.noStorage":
    "This browser tab cannot keep the action while you sign in elsewhere. Allow this site's storage, or confirm another way.",
  "stepUp.passwordEmpty": "Enter your password.",
  "stepUp.codeFormat": "Enter the 6 digits from your authenticator app.",
  /** A wrong password: the person is signed in, so it names the password. */
  "stepUp.wrong": "The password is wrong.",
  /** `auth_second_factor_required` `second_factor_held`: a password
   *  step-up offered from a `me()` read before a second factor was held. */
  "stepUp.secondFactorHeld": "Step up with your code or passkey.",
  /** `auth_recent_auth_required` `full_sign_in` while the account's code
   *  could confirm otherwise: the dialog offers no code. */
  "stepUp.fullSignIn":
    "A code from your authenticator app is not enough for this. Confirm it is you another way.",
  /** The same where the password beside the code is enough. */
  "stepUp.both": "Confirm with your password and a code from your authenticator app.",
  /** `stepUp.fullSignIn`'s case when nothing else on the account can
   *  confirm it is you here. */
  "stepUp.fullSignInNone":
    "A code from your authenticator app is not enough for this. Sign out, then sign in again to do it.",
  /** The account holds no method this page can confirm with. */
  "stepUp.none":
    "Nothing on this account can confirm it is you here. Sign out, then sign in again.",
  /** A code this page sent itself, sent again. */
  "stepUp.codeUsed": "That code was already used. Wait for the next one.",
  /** Said when a rate limit's countdown ends. */
  "stepUp.again": "You can try again.",
  /** A single sign-on step-up's return. */
  "stepUp.returned": "Identity confirmed.",
  /** Opens again the action `label` names, which the step-up interrupted. */
  "stepUp.reopen": (label: string): string => `Continue: ${label}`,

  "auth_code_invalid.code_invalid": "That code is not right.",
  "auth_code_invalid.code_reused":
    "That code was already used. Wait for the next one. If you did not just sign in elsewhere, someone else may have, and you should change your password.",
  /** `passkey`: the person can sign in with a passkey instead. */
  "auth_code_invalid.method_locked": (passkey: boolean): string =>
    passkey
      ? "Too many wrong codes. Sign in with a passkey, or ask the app's owner to reset your authenticator app."
      : "Too many wrong codes. Ask the app's owner to reset your authenticator app.",
  auth_totp_disabled: "Authenticator apps were just turned off in this app.",
  auth_second_factor_unavailable:
    "Codes from an authenticator app cannot be checked right now. Try again later, or confirm it is you another way.",

  "plain.needed": "This app needs HTTPS.",
  "plain.open": (app: string): string => `Open ${app} over HTTPS`,
  "plain.days": (n: number): string => `${String(n)} days`,
  "plain.hours": (n: number): string => (n === 1 ? "1 hour" : `${String(n)} hours`),
  "plain.minutes": (n: number): string => (n === 1 ? "1 minute" : `${String(n)} minutes`),
  "plain.seconds": (n: number): string => (n === 1 ? "1 second" : `${String(n)} seconds`),

  /** `when` is the sign-in time, such as "18:40" or "14 Nov, 18:40";
   *  undefined when the identity provider stated none. */
  "security.signedIn": (who: string, how: string, when: string | undefined): string =>
    when === undefined
      ? `Signed in as ${who} with ${how}. Sign-in time unknown.`
      : `Signed in as ${who} with ${how} at ${when}.`,
  /** After "Signed in as…" when the session's last step-up is later than
   *  its sign-in; `when` is worded as there. */
  "security.confirmed": (when: string): string => `Last confirmed at ${when}.`,
  /** How this session signed in, from `session.method`. */
  "security.method": (method: string, provider: string): string => {
    switch (method) {
      case "password":
        return "a password";
      case "passkey":
        return "a passkey";
      case "oidc":
        return provider;
      default:
        return "another way";
    }
  },
  "security.cancel": "Cancel",
  /** A write that needs a recent sign-in, named for "Confirm it is you". */
  "security.recent": "This change needs a recent sign-in.",

  "profile.title": "Profile",
  "profile.username": "Sign-in name",
  "profile.displayName": "Display name",
  "profile.save": "Save profile",
  "profile.busy": "Saving…",
  "profile.done": "Saved",
  "invalid_body.display_name_disallowed_character":
    "Some characters cannot be used in a name, such as emoji made of several symbols.",
  "invalid_body.display_name_too_long": "Use at most 128 characters.",

  "methods.title": "Sign-in methods",
  "methods.method": "Method",
  "methods.state": "State",
  "methods.actions": "Actions",
  /** A table wider than its panel, as the region that scrolls it. */
  "table.scroll": (title: string): string => `${title}, table`,
  "methods.actionsFor": (name: string): string => `Actions for ${name}`,
  "methods.set": "Set",
  "methods.notSet": "Not set",
  "methods.locked": "Turned off in new browsers",
  /** A lock's line; `method` is the method's row name, and `way` how it
   *  comes back, absent where the person cannot act on it. */
  "methods.lockedLine": (method: string, way?: LockWay): string =>
    `${method} was turned off in browsers you have not signed in on, after many failed attempts there.${way === undefined ? "" : ` ${LOCK_WAYS[way]}`}`,
  /** The identity provider manages the person's sign-in. */
  "methods.ssoOnly": (provider: string): string => `${provider} manages how you sign in.`,

  "password.title": "Password",
  "password.change": "Change password…",
  "password.changeShort": "Change…",
  "password.set": "Set a password…",
  /** Beside a new password: `keys` for whoever has API keys, `invitations` for
   *  whoever may invite. */
  "password.endToo": (keys: boolean, invitations: boolean): string =>
    keys && invitations
      ? "End my API keys and open invitations too"
      : keys
        ? "End my API keys too"
        : "End my open invitations too",
  /** Behind the "i" beside it, when there was a password before. */
  "password.endWhy": "Somebody who knew the old password can have made some.",
  "password.setShort": "Set…",
  /** The state of a password that "Only an owner may use a password" keeps
   *  asleep, and the line under it. */
  "password.rests": "Not in use",
  "password.ownersOnly": "Only an owner may use a password here.",
  "password.remove": "Remove password…",
  "password.changeTitle": "Change password",
  /** While it is asked what a new password would end. */
  "password.opening": "Opening…",
  "password.setTitle": "Set a password",
  "password.current": "Current password",
  "password.new": "New password",
  "password.save": "Save password",
  "password.busy": "Saving…",
  "password.done": "Saved",
  "password.currentEmpty": "Enter your current password.",
  "password.wrong": "The current password is wrong.",
  /** `password.wrong` while the password is locked, which this browser may
   *  have come under since the page was read. */
  "password.wrongOrLocked":
    "The current password is wrong, or it was turned off in this browser after many failed attempts.",
  "password.changed": "Password saved.",
  "password.removeQuestion": "Remove your password?",
  "password.removeSentence":
    "You will sign in with your passkeys or single sign-on only. Enter your current password to remove it.",
  "password.removeAnswer": "Remove password",
  "password.removed": "Password removed.",
  "password.recentSet": "Setting a password needs a recent sign-in.",
  "password.recentRemove": "Removing your password needs a recent sign-in.",
  auth_last_method: "Set up another way to sign in here before you remove this.",
  "auth_last_method.last_second_factor":
    "This app requires a second factor. Set up another one before you remove this.",
  /** An owner's removal of the method its break-glass sign-in needs. */
  "auth_last_method.owner_needs_break_glass": (method: "password" | "totp"): string =>
    method === "password"
      ? "As an owner, you sign in with your password while the app's proxy is down, so it stays."
      : "As an owner, you sign in with your password and authenticator app while the app's proxy is down. Get a new recovery code before you remove it.",

  "passkeys.title": "Passkeys",
  "passkeys.count": (n: number): string => (n === 1 ? "1 passkey" : `${String(n)} passkeys`),
  "passkeys.add": "Add a passkey",
  "passkeys.addShort": "Add",
  "passkeys.addBusy": "Waiting for your passkey…",
  "passkeys.added": "Passkey added.",
  "passkeys.name": "Name",
  "passkeys.created": "Added",
  "passkeys.lastUsed": "Last used",
  "passkeys.where": "Where",
  "passkeys.never": "Never",
  "passkeys.synced": "Synced",
  "passkeys.device": "This device only",
  "passkeys.copied": "May be copied",
  "passkeys.elsewhere": "Not usable here",
  /** A passkey whose name was cleared. */
  "passkeys.unnamed": "Unnamed passkey",
  "passkeys.rename": "Rename…",
  "passkeys.renameLabel": (name: string): string => `Rename ${name}`,
  "passkeys.remove": "Remove…",
  "passkeys.removeLabel": (name: string): string => `Remove ${name}`,
  "passkeys.removeQuestion": (name: string): string => `Remove ${name}?`,
  "passkeys.removeSentence": "You can no longer sign in with it.",
  "passkeys.removeAnswer": "Remove passkey",
  "passkeys.removed": (name: string): string => `${name} removed.`,
  "passkeys.recentAdd": "Adding a passkey needs a recent sign-in.",
  "passkeys.recentRemove": "Removing a passkey needs a recent sign-in.",

  "invalid_body.label_empty": "Give it a name.",
  "invalid_body.label_too_long": "Use at most 128 characters.",
  "invalid_body.label_disallowed_character":
    "Some characters cannot be used in a name, such as emoji made of several symbols.",

  "totp.title": "Authenticator app",
  "totp.since": (date: string): string => `Set up ${date}`,
  /** Enrolled, but the app has authenticator apps turned off. */
  "totp.paused": "Off in this app",
  "totp.pausedLine": "Authenticator apps are turned off in this app. Yours is kept.",
  "totp.setUp": "Set up an authenticator app",
  "totp.setUpShort": "Set up",
  "totp.replace": "Replace authenticator app",
  "totp.remove": "Remove authenticator app…",
  "totp.removeShort": "Remove…",
  "totp.setUpTitle": "Set up an authenticator app",
  "totp.replaceTitle": "Replace authenticator app",
  "totp.scan": "Scan this code with your authenticator app, or type the key.",
  "totp.key": "Or type this key",
  "totp.code": "Code from the app",
  "totp.codeHelp": "Enter the 6-digit code the app shows now.",
  "totp.oldCode": "Code from your current app",
  "totp.oldCodeHelp": "The app you are replacing, so we know it is still yours.",
  "totp.confirm": "Turn on",
  "totp.busy": "Checking…",
  "totp.done": "Turned on",
  "totp.loading": "Making a key…",
  "totp.added": "Authenticator app set up. Sign-in now asks for its code.",
  "totp.replaced": "Authenticator app replaced. The old one no longer works.",
  /** A replacement refused because the current app came to be locked here. */
  "totp.replaceLocked":
    "Too many wrong codes in this browser. Replace your authenticator app in a browser where it still works, or ask the app's owner to reset it.",
  "totp.removeQuestion": "Remove your authenticator app?",
  "totp.removeSentence": "Signing in will no longer ask for its code.",
  "totp.removeAnswer": "Remove app",
  "totp.removed": "Authenticator app removed.",
  "totp.recentSetUp": "Setting up an authenticator app needs a recent sign-in.",
  "totp.recentRemove": "Removing your authenticator app needs a recent sign-in.",
  "totp.expired": "This setup timed out. Start again.",
  "auth_code_invalid.current_code_invalid": "That code is not right for your current app.",

  "recoveryCode.title": "Recovery code",
  "recoveryCode.replace": "Replace…",
  "recoveryCode.replaceLabel": "Replace recovery code…",
  "recoveryCode.replaceQuestion": "Replace your recovery code?",
  "recoveryCode.replaceSentence": "The one you saved stops working at once.",
  "recoveryCode.replaceAnswer": "Replace code",
  "recoveryCode.recent": "Replacing your recovery code needs a recent sign-in.",
  "recoveryCode.shownTitle": "Your recovery code",
  "recoveryCode.shownLine":
    "If you lose your authenticator app, this code signs you in once. It is shown only now.",
  "recoveryCode.label": "Recovery code",
  "recoveryCode.offline": "Keep it offline, such as on paper, away from this device.",
  "recoveryCode.saved": "I saved my recovery code",
  "recoveryCode.continue": "Continue",
  "recoveryCode.saveFirst": "Save the recovery code first, then check the box.",

  "proof.title": "Confirm with your second factor",
  "proof.add": "Adding a passkey needs a code from your authenticator app or one of your passkeys.",
  "proof.remove":
    "Removing a passkey needs a code from your authenticator app or one of your passkeys.",
  "proof.replace":
    "A new recovery code needs a code from your authenticator app or one of your passkeys.",
  "proof.removeTotp":
    "Removing your authenticator app needs a code from it or one of your passkeys.",
  /** After "Confirm it is you" in the middle of the action: a code or a
   *  passkey's answer counts once. */
  "proof.again": (code: boolean): string =>
    code
      ? "You confirmed it is you. Now enter the next code your authenticator app shows."
      : "You confirmed it is you. Now use your passkey once more.",
  "proof.usePasskey": "Use a passkey",
  "proof.passkeyBusy": "Waiting for your passkey…",

  "shown.warning": "Copy it now. It will not be shown again.",
  "shown.copy": "Copy",
  "shown.copied": "Copied",
  "shown.download": "Download",
  "shown.done": "Done",

  "oidc.title": "Single sign-on",
  /** `name` is what the provider calls the account, when it says. */
  "oidc.linkedTo": (provider: string, name?: string): string =>
    `Linked to ${provider}${name === undefined ? "" : ` as ${name}`}`,
  "oidc.notLinked": "Not linked",
  "oidc.link": (provider: string): string => `Link ${provider}`,
  "oidc.linkBusy": "Opening…",
  "oidc.unlink": "Unlink…",
  "oidc.unlinkLabel": (provider: string): string => `Unlink ${provider}…`,
  "oidc.unlinkQuestion": (provider: string): string => `Unlink ${provider}?`,
  "oidc.unlinkSentence": (provider: string): string =>
    `You will no longer sign in here with ${provider}.`,
  "oidc.unlinkAnswer": "Unlink",
  "oidc.unlinked": (provider: string): string => `${provider} is unlinked.`,
  "oidc.linked": (provider: string): string => `${provider} is linked. You can sign in with it.`,
  "oidc.askQuestion": (provider: string): string => `Link ${provider} to your account?`,
  "oidc.askSentence": (provider: string): string =>
    `Once linked, this account at ${provider} can sign in here as you.`,
  "oidc.askThere": (provider: string): string => `Account at ${provider}`,
  "oidc.askNoName": (provider: string): string => `${provider} gave no name`,
  "oidc.askHere": "Account here",
  "oidc.askAnswer": "Link",
  "oidc.askCancel": "Not now",
  /** The sign-in at the provider that a link needs is over or too old. */
  "oidc.linkAgain": (provider: string): string =>
    `Your sign-in with ${provider} ended before it was linked. Choose Link ${provider} again.`,
  /** A link whose session signed in too long ago. */
  "oidc.linkRecent": (provider: string): string =>
    `Linking ${provider} needs a recent sign-in. Choose Link ${provider} again to confirm it is you.`,
  /** A link or step-up whose callback came back under another session, or none. */
  "oidc.sessionRequired":
    "Someone signed in on this browser before single sign-on finished, so nothing changed. Try again.",
  /** A step-up whose provider signed in an account other than the one linked here. */
  "oidc.otherAccount": (provider: string): string =>
    `${provider} signed in a different account from the one linked to yours. Sign out of ${provider}, then try again.`,
  /** A recovery's return, `auth_identity_taken`: the identity already
   *  signs in to an account. */
  "oidc.identityTaken": (provider: string): string =>
    `This ${provider} account already signs in to an account here. Sign in with ${provider} instead.`,
  auth_identity_taken: "That identity is linked to another account.",
  auth_already_linked: "Your account already has a single sign-on identity. Unlink it first.",

  "arrived.session-ended": "Your session ended. Sign in to continue.",
  "arrived.old-cookie":
    "Your sign-in was used from two places, so it has ended. That happens once when you add this app to the Dock of a Mac. It can also happen after the browser crashed. If it was neither, sign in and change your password, if you have one.",
  "arrived.setup-complete": "Setup is already done. Sign in.",
  "arrived.password-set": "Password set. Sign in with it.",
  "arrived.signed-out": "You signed out.",

  "sessions.title": "Sessions",
  "sessions.device": "Device",
  "sessions.method": "Signed in with",
  "sessions.signedIn": "Signed in",
  /** Under "Signed in" for a session whose identity provider stated no
   *  sign-in time. */
  "sessions.signedInUnknown": "Unknown",
  /** Before the time of a session's last step-up, under its sign-in time
   *  when later. */
  "sessions.confirmed": "Last confirmed",
  "sessions.lastActive": "Last active",
  "sessions.address": "Address",
  "sessions.this": "This device",
  /** The person ticked "This is a trusted device" at the sign-in. */
  "sessions.trusted": "Trusted device",
  /** A session whose browser the user agent does not name. */
  "sessions.unknownDevice": "A browser",
  "sessions.browserOn": (browser: string, system: string): string => `${browser} on ${system}`,
  "sessions.rename": "Rename…",
  "sessions.renameLabel": (name: string): string => `Rename ${name}`,
  "sessions.signOut": "Sign out",
  "sessions.signOutLabel": (name: string): string => `Sign out ${name}`,
  "sessions.signedOut": (name: string): string => `${name} is signed out.`,
  "sessions.others": "Sign out everywhere else…",
  "sessions.othersQuestion": "Sign out everywhere else?",
  "sessions.othersSentence":
    "Every other device signed in as you is signed out. This one stays, and API keys go on.",
  "sessions.othersAnswer": (n: number): string =>
    n === 1 ? "Sign out 1 other session" : `Sign out ${String(n)} other sessions`,
  "sessions.othersBusy": "Signing out…",
  "sessions.othersDone": "Every other session is signed out.",
  /** A browser the account knows and nobody is signed in on. */
  "browsers.signedOut": "Signed out",
  /** Before when a person first signed in on it. */
  "browsers.first": "First used",
  "browsers.forget": "Forget",
  "browsers.forgetLabel": (name: string): string => `Forget ${name}`,
  "browsers.signOutForget": "Sign out and forget",
  "browsers.signOutForgetLabel": (name: string): string => `Sign out ${name} and forget it`,
  "browsers.forgotten": (name: string): string =>
    `${name} is forgotten. A sign-in there counts as one in a new browser.`,
  "browsers.others": "Forget all others…",
  "browsers.othersQuestion": "Forget every other browser?",
  "browsers.othersSentence":
    "Every other session ends, and a sign-in there counts as one in a new browser. This one stays, and API keys go on.",
  "browsers.othersAnswer": (n: number): string =>
    n === 1 ? "Forget 1 browser" : `Forget ${String(n)} browsers`,
  "browsers.othersBusy": "Forgetting…",
  "browsers.othersDone": "Every other browser is forgotten.",
  "activity.title": "What happened on your account",
  /** An entry of a newer server. */
  "activity.other": "Something else changed",
  "activity.none": "Nothing yet.",
  "activity.what": "What",
  "activity.where": "Where",
  "activity.when": "When",
  "activity.more": "Show more",
  "activity.moreBusy": "Reading…",
  /** Who did it, where it was not the person themself in a browser. */
  "activity.key": "With one of your API keys",
  "activity.admin": "By an admin",
  "activity.server": "With a command on the server",
  /** Tries that failed in a row in browsers the account does not know. */
  "activity.failed": (n: number, method: string): string => {
    const what = method === "password" ? "passwords" : method === "passkey" ? "passkeys" : "codes";
    return `At least ${String(n)} wrong ${what} in a row, from browsers this account does not know. None of them got in. If it was not you, take a long password or a passkey.`;
  },

  /** The column, on the people, the invites and the keys. */
  "rights.title": "Permissions",
  "rights.none": "None",
  /** An owner's. */
  "rights.all": "Everything",
  /** The legend of the boxes in a person's or an invite's form. */
  "rights.person": "What this person may do",
  "rights.key": "What this API key may do",
  /** The box over an API key's permissions that ticks them all. */
  "rights.every": "All of these",
  /** Under a permission its holder can do everything the app can with. */
  "rights.warning": "Whoever has this can in effect do everything this app can.",
  /** Under a box the viewer may not change. */
  "rights.ownerOnly": "Only an owner gives or takes this.",
  /** A key's permission its user does not have. */
  "rights.noEffect": "Has no effect: the user does not have it.",
  /** A permission given earlier that the app no longer has. */
  "rights.gone": "Has no effect: this app no longer has it.",

  "keys.title": "API keys",
  "keys.label": "Label",
  "keys.key": "API key",
  "keys.expires": "Expires",
  "keys.lastUsed": "Last used",
  "keys.state": "State",
  "keys.never": "Never",
  "keys.notUsed": "Not yet",
  /** A key made before labels were required. */
  "keys.unnamed": "Unnamed API key",
  /** The key that minted this one, by its label. */
  "keys.mintedBy": (label: string): string => `Made with ${label}`,
  /** A minting key no longer in the list. */
  "keys.revokedParent": (id: number, label?: string): string =>
    label === undefined ? `revoked API key ${String(id)}` : `${label} (revoked)`,
  "keys.active": "Active",
  "keys.retiring": (time: string): string => `Retiring until ${time}`,
  "keys.retiringLine": (time: string): string =>
    `The old API key works until this machine first uses the new one, or until ${time}.`,
  "keys.expired": (date: string): string => `Expired ${date}`,
  "keys.empty": "No API keys yet.",
  "keys.create": "Create API key…",
  "keys.createTitle": "Create an API key",
  "keys.labelHelp": "Name what will use it, such as backup script.",
  "keys.expiresIn": "Expires",
  "keys.days": (n: number): string => (n === 1 ? "In 1 day" : `In ${String(n)} days`),
  "keys.createSubmit": "Create API key",
  "keys.createBusy": "Creating…",
  "keys.created": (label: string): string => `${label} is ready to use.`,
  "keys.recent": "Creating an API key needs a recent sign-in.",
  "keys.createdTitle": (label: string): string => `New API key for ${label}`,
  "keys.secret": "API key",
  "keys.rename": "Rename…",
  "keys.renameLabel": (label: string): string => `Rename ${label}`,
  "keys.rotate": "Rotate…",
  "keys.rotateLabel": (label: string): string => `Rotate ${label}…`,
  "keys.rotateQuestion": (label: string): string => `Rotate ${label}?`,
  /** `overlap` is how long the current secret keeps working, such as
   *  "1 hour". */
  "keys.rotateSentence": (overlap: string): string =>
    `A new secret replaces the current one, shown once. The current secret keeps working until this machine first uses the new one, or for ${overlap}.`,
  /** Rotating a Retiring key: its older secret goes. */
  "keys.rotateAgain": "The secret from the last rotation stops working at once.",
  "keys.rotateLeaked": "Lost or leaked? Revoke it instead.",
  "keys.rotateAnswer": "Rotate API key",
  "keys.rotateBusy": "Rotating…",
  "keys.rotateRecent": "Rotating an API key needs a recent sign-in.",
  "keys.rotatedTitle": (label: string): string => `New secret for ${label}`,
  "keys.rotatedLine": (time: string): string =>
    `The old secret stops working at ${time}, or as soon as the new one is used.`,
  "keys.overlap": "1 hour",
  "keys.rights": "Permissions…",
  "keys.rightsLabel": (label: string): string => `Permissions of ${label}…`,
  "keys.rightsTitle": (label: string): string => `Permissions of ${label}`,
  /** `minted` is how many keys were made with it. */
  "keys.rightsSentence": (minted: number): string =>
    `The API key keeps its secret.${
      minted === 0 ? "" : " Whatever it loses, the API keys made with it lose too."
    }`,
  "keys.rightsSubmit": "Save permissions",
  "keys.rightsBusy": "Saving…",
  "keys.rightsRecent": "Changing what an API key may do needs a recent sign-in.",
  "keys.rightsSaved": (label: string): string => `The permissions of ${label} are saved.`,
  "keys.pause": "Pause",
  "keys.pauseLabel": (label: string): string => `Pause ${label}`,
  "keys.pauseDone": (label: string, minted: number): string =>
    minted === 0
      ? `${label} is paused. Requests with it are refused until you resume it.`
      : `${label} is paused, and so ${
          minted === 1 ? "is the API key" : `are the ${String(minted)} API keys`
        } made with it. Requests with them are refused until you resume ${label}.`,
  "keys.resume": "Resume",
  "keys.resumeLabel": (label: string): string => `Resume ${label}`,
  "keys.resumeRecent": "Resuming an API key needs a recent sign-in.",
  /** `above` is the key it was made with, or one further up, while that one
   *  is paused. */
  "keys.resumeDone": (label: string, above?: string): string =>
    above === undefined
      ? `${label} works again.`
      : `${label} works again once you resume ${above}.`,
  "keys.paused": "Paused",
  "keys.pausedWith": (above: string): string => `Paused with ${above}`,
  "keys.revoke": "Revoke…",
  "keys.revokeLabel": (label: string): string => `Revoke ${label}…`,
  /** `minted` is how many keys it minted, which go with it. */
  "keys.revokeQuestion": (label: string, minted: number): string =>
    minted === 0
      ? `Revoke ${label}?`
      : `Revoke ${label} and the ${minted === 1 ? "API key" : `${String(minted)} API keys`} made with it?`,
  "keys.revokeSentence":
    "Anything using it stops working at once, both its current and its previous secret.",
  "keys.revokeAnswer": "Revoke API key",
  "keys.revokeRecent": "Revoking an API key needs a recent sign-in.",
  "keys.revoked": (label: string): string => `${label} is revoked.`,
  "keys.gone": "This API key is gone.",
  /** An expired key's Rotate, refused. */
  "keys.expiredRefused": "This API key has expired. Revoke it, or create a new one.",
  "keys.everyTitle": "Every API key",
  "keys.noneAnywhere": "Nobody has an API key yet.",
  "keys.owner": "Belongs to",
  "keys.invites": "Live invites",
  /** A key no other key minted, on the every-account table. */
  "keys.bySession": "Made in a signed-in session",
  "keys.reached": "People it added",
  /** The words after "keys.reached" that only a screen reader hears,
   *  naming the key. */
  "keys.reachedKey": (label: string): string => `, ${label}`,
  "keys.reachedBy": (label: string): string => `Show the people ${label} added`,
  "keys.invitesOf": (label: string, count: number): string =>
    `${count === 1 ? "1 live invite" : `${String(count)} live invites`} from ${label} and the API keys made with it`,
  "keys.inviteLine": (i: {
    readonly purpose: string;
    /** An invite's account. */
    readonly username: string | undefined;
    /** What that account may do, in words. */
    readonly rights: string;
    readonly made: string;
    readonly until: string;
  }): string =>
    `${i.purpose === "setup" ? "Setup link" : i.purpose === "invite" ? "Invite" : i.purpose}${
      i.username === undefined ? "" : ` for ${i.username}`
    }${i.rights === "" ? "" : `, ${i.rights}`}, made ${i.made}, works until ${i.until}`,
  /** The admin's revoke: what goes with the key, and what stays. */
  "keys.revokeAnySentence": (minted: number, invites: number, here: boolean): string => {
    const many = minted > 0;
    return [
      `Anything using ${many ? "them" : "it"} stops working at once, current and previous secrets alike.`,
      ...(invites === 0
        ? []
        : [
            `${many ? "Their" : "Its"} ${invites === 1 ? "unused invite stops" : `${String(invites)} unused invites stop`} working too.`,
          ]),
      `People ${many ? "they" : "it"} added or changed stay, with any password an API key set: disable them in the users list${here ? ", or give them a temporary password there" : ""}.`,
    ].join(" ");
  },
  "users.title": "Users",
  "users.person": "Person",
  "users.signIn": "Signs in with",
  "users.state": "State",
  "users.fromProvider": "from the identity provider",
  "users.owner": "Owner",
  "users.you": "You",
  "users.enabled": "Enabled",
  "users.disabled": "Disabled",
  "users.waiting": "Waiting for approval",
  /** The login service lets them in no more, for access's reason `why`. */
  "users.away": "Away",
  "users.awayLine": (why: string, provider: string): string =>
    `${
      why === "not_admitted"
        ? "The app's rule for single sign-on admits them no more."
        : why === "unreachable"
          ? `There has been no answer from ${provider} about them for a week.`
          : `They are let in no more by ${provider}.`
    } Their API keys and invitations rest until they sign in with it again.`,
  /** Single sign-on among a person's ways in; `name` is what the provider
   *  calls them, when it says another. */
  "users.provider": (provider: string, name?: string): string =>
    name === undefined ? provider : `${provider} as ${name}`,
  /** A person's ways in, as one list. */
  "users.ways": ({
    password,
    passkeys,
    totp,
    oidc,
  }: {
    readonly password: boolean;
    readonly passkeys: number;
    readonly totp: boolean;
    readonly oidc: string | undefined;
  }): string => {
    const ways = [
      ...(password ? ["Password"] : []),
      ...(passkeys === 0 ? [] : [passkeys === 1 ? "1 passkey" : `${String(passkeys)} passkeys`]),
      ...(totp ? ["Authenticator app"] : []),
      ...(oidc === undefined ? [] : [oidc]),
    ];
    return ways.length === 0 ? "No way in yet" : ways.join(", ");
  },
  "users.temporaryUntil": (until: string): string => `Temporary password until ${until}`,
  "users.dormant": "Local sign-in dormant",
  "users.forbidden": "You do not have the permission to see the users. Ask an admin.",
  "users.recent": "Changing people needs a recent sign-in.",
  "users.gone": "This person is gone.",
  "users.approve": "Approve",
  "users.approveLabel": (name: string): string => `Approve ${name}`,
  "users.approved": (name: string): string => `${name} can sign in now.`,
  "users.edit": "Edit…",
  "users.editTitle": (name: string): string => `Edit ${name}`,
  "users.editSubmit": "Save",
  "users.editBusy": "Saving…",
  "users.canSignIn": "Can sign in",
  "users.rightsSynced": "The identity provider sets these again at their next sign-in.",
  "users.saved": (name: string): string => `${name} is saved.`,
  "users.lasts": "Works for",
  "users.hours": (hours: number): string =>
    hours % 24 === 0 && hours > 24
      ? `${String(hours / 24)} days`
      : hours === 1
        ? "1 hour"
        : `${String(hours)} hours`,
  "users.makeOwner": "Make owner",
  "users.makeOwnerTitle": (name: string): string => `Make ${name} an owner?`,
  "users.makeOwnerSentence":
    "An owner has every permission, keeps their own sign-in under every single sign-on rule, and only an owner can change them.",
  "users.removeOwner": "Remove owner",
  "users.removeOwnerTitle": (name: string): string => `Remove ${name} as an owner?`,
  "users.removeOwnerSentence": "They keep the permissions they were given.",
  "users.ownerDone": (name: string, owner: boolean): string =>
    owner ? `${name} is an owner.` : `${name} is no longer an owner.`,
  "users.unlink": "Unlink single sign-on…",
  "users.unlinkTitle": (name: string, provider: string): string =>
    `Unlink ${name} from ${provider}?`,
  /** What the person can do once unlinked: sign in with their own
   *  password or passkey, with their temporary password, only by linking
   *  single sign-on with it, or nothing, which the server refuses. */
  "users.unlinkNext": (name: string, next: "own" | "temporary" | "admin-link" | "none"): string =>
    next === "own"
      ? `It signs them out everywhere. ${name} then signs in with their own password or passkey.`
      : next === "temporary"
        ? `It signs them out everywhere. ${name} then signs in with their temporary password.`
        : next === "admin-link"
          ? `It signs them out everywhere. ${name} then signs in only by linking single sign-on with their temporary password.`
          : `It works only while ${name} keeps another way to sign in. The owner replaces a link on the server.`,
  "users.unlinkAnswer": "Unlink",
  "users.unlinked": (name: string, provider: string): string =>
    `${name} is unlinked from ${provider}.`,
  "users.delete": "Delete…",
  "users.deleteTitle": (name: string): string => `Delete ${name}?`,
  "users.deleteSentence": "Their account goes for good, and nothing signed in as them works.",
  "users.deleteAnswer": "Delete user",
  "users.deleteAnswerAll": (n: number): string => `Delete ${String(n)} users`,
  /** In place of the box, where not all of them can go along: an owner is
   *  deleted alone, and only an owner deletes somebody who manages people. */
  "users.deleteStay": (name: string, names: readonly string[]): string =>
    names.length === 1
      ? `The person added through ${name} stays: ${names.join("")}.`
      : `The ${String(names.length)} people added through ${name} stay: ${names.join(", ")}.`,
  /** The box that takes along whoever `name` added, and whoever those
   *  added. */
  "users.deleteBelow": (name: string, n: number): string =>
    n === 1
      ? `Also delete the person added through ${name}`
      : `Also delete the ${String(n)} people added through ${name}`,
  /** `more` is how many went along. */
  "users.deleted": (name: string, more: number): string =>
    more === 0
      ? `${name} is deleted.`
      : `${name} and ${more === 1 ? "1 more person" : `${String(more)} more people`} are deleted.`,
  "users.add": "Add user…",
  "users.addTitle": "Add a user",
  /** `invites`: the app takes invites, the way a person sets their own
   *  password. `here`: an admin gives a temporary password in the list. */
  "users.addSentence": (invites: boolean, here: boolean): string =>
    `The account has no way to sign in until ${here ? "you give it a temporary password, in its row" : "the owner issues it a temporary password on the server"}.${invites ? " To let the person choose their own password, invite them instead." : ""}`,
  "users.addSubmit": "Add user",
  "users.addBusy": "Adding…",
  "users.added": (name: string): string => `${name} is added.`,
  /** Under the users table: a second factor's reset and a new single sign-on
   *  link are the owner's, on the server's admin socket. `owner`: the viewer is
   *  an owner. `here`: an admin gives a temporary password in the list. */
  "users.onServer": (owner: boolean, here: boolean): string =>
    owner
      ? `To ${here ? "help an owner who cannot sign in" : "issue a temporary password"}, reset a second factor or replace a single sign-on link, use the app's admin socket on the server.`
      : `To ${here ? "" : "issue a temporary password, "}reset a second factor or replace a single sign-on link, ask the owner to reset the account on the server.`,
  "users.temporary": "Temporary password…",
  "users.temporaryTitle": (name: string): string => `Give ${name} a temporary password?`,
  /** Why the server gives none, by the reason of its `auth_forbidden`. */
  "users.temporaryRefused": (reason: string | undefined): string | undefined =>
    reason === "no_usable_method"
      ? "Their second factor cannot be used now, so a temporary password would not let them in. It has to be reset on the server first."
      : reason === "right_not_held"
        ? "They may do more than you, so you cannot help them. Ask an owner."
        : undefined,
  "users.temporarySentence":
    "Their password stops working now, and they are signed out everywhere. A passkey or an authenticator app they have stays, and is asked for at the sign-in.",
  "users.temporaryKeys": "End their API keys and open invitations too",
  "users.temporaryAnswer": "Make one",
  "users.temporaryBusy": "Making…",
  "users.temporaryShown": (name: string): string => `Temporary password for ${name}`,
  "users.temporaryLine": (until: string): string =>
    `Hand it over in person or by phone. It works once, until ${until}, and they set up a sign-in of their own with it.`,
  "users.temporaryMade": (name: string): string => `${name} has a temporary password.`,
  /** `auth_last_method` on an unlink. */
  "users.lastMethod":
    "This account would have no way to sign in. The owner replaces its link on the server.",
  /** Above the users table, to a viewer the app's break-glass answer lists. */
  "users.breakGlassYou":
    "Add a password and, where the app requires a second factor, an authenticator app, so you can sign in while the proxy is down. Until then, a temporary password issued on the server's admin socket gets you in.",
  /** On the row of an owner the app's break-glass answer lists. */
  "users.noBreakGlass":
    "No sign-in while the proxy is down: needs a temporary password from the server",
  "users.invite": "Invite…",
  "users.inviteTitle": "Invite someone",
  "users.inviteSentence":
    "The link lets one person make the account with this name and these permissions. Send it only to them.",
  "users.inviteSubmit": "Make the link",
  "users.inviteBusy": "Making…",
  "users.inviteShown": "Invite link",
  "users.inviteLabel": "Invite link",
  "users.inviteLine": (until: string): string =>
    `Send this link to the person you invite. It works once, until ${until}.`,
  "users.invited": (username: string): string => `The invite link for ${username} is made.`,
  "users.through": "Added by",
  "users.keyPath": (name: string): string => `Who added ${name}`,
  /** A step of that way whose person is no longer in the list. */
  "users.deletedPerson": (id: number, name?: string): string =>
    name === undefined ? `deleted person ${String(id)}` : `${name} (deleted)`,
  "users.keyName": (id: number): string => `API key ${String(id)}`,
  "users.reachedTitle": (label: string): string => `Users added through ${label}`,
  "users.showAll": "Show all users",
  "users.reachedNone": "No one was added through this API key.",
  "invites.title": "Waiting invites",
  "invites.kind": "Kind",
  /** The column naming the account an invite creates. */
  "invites.account": "Account",
  "invites.made": "Made",
  "invites.until": "Works until",
  "invites.by": "Made by",
  "invites.purpose": (purpose: string): string =>
    purpose === "invite" ? "Invite" : purpose === "setup" ? "Setup link" : purpose,
  "invites.byKey": (label: string): string => `API key ${label}`,
  "invites.bySession": "A signed-in admin",
  "invites.empty": "No invite is waiting.",
  "auth_forbidden.owner_target": "Only an owner can change an owner.",
  "auth_forbidden.owner_alone":
    "One of them is an owner, who can only be deleted alone. Nobody was deleted.",
  auth_tree_changed:
    "Somebody was added through them meanwhile, so nobody was deleted. Choose Delete again to see who.",
  "auth_forbidden.owner_rights": "An owner has every permission. Remove them as an owner first.",
  "auth_forbidden.admin_target": "Only an owner can change somebody who manages people.",
  /** A box of a key's form that the key which made it does not have. */
  "rights.notAbove": "The API key that made this one does not have it.",
  /** Such a box, or one the person cannot give, when the key has it all the
   *  same. */
  "rights.idle": "The API key has this without effect. Saving removes it.",
  "auth_forbidden.right_not_held": "You can give only permissions you have yourself.",
  /** Permissions chosen from a list the app has changed since. */
  auth_unknown_right: "This app no longer has one of these. Reload the page, then choose again.",
  /** A password set in another tab since this page was read. */
  "invalid_body.current_password_required":
    "This account has a password by now. Reload the page, then change it.",
  "invalid_body.no_rights": "Choose at least one.",
  "auth_forbidden.owner_needs_break_glass":
    "An owner needs a password, with an authenticator app or a recovery code when the app requires a second factor.",
  "auth_forbidden.last_owner": "This is the last owner. Make someone else an owner first.",
  "settings.title": "Single sign-on",
  "settings.help": "Owners keep their own password and passkeys under every choice.",
  "settings.mode": (provider: string): string => `How people sign in with ${provider}`,
  "settings.modeOf": modeOf,
  "settings.modeLine": (mode: string, provider: string): string =>
    mode === "alongside"
      ? `A person linked to ${provider} signs in with it, or with their own password or passkey.`
      : mode === "for_linked"
        ? `A person linked to ${provider} signs in only with it. Their own password and passkeys rest, and come back under Alongside.`
        : mode === "only"
          ? `Everyone signs in with ${provider}. A person not linked yet links once, with a temporary password from the owner.`
          : "",
  "settings.recent": "Changing how people sign in needs a recent sign-in.",
  "settings.checking": "Checking who this changes…",
  /** The heading of what choosing `label` would change. */
  "settings.changes": (label: string): string => `Choosing ${label}:`,
  "settings.lockedOut": (n: number): string =>
    n === 1
      ? "1 account is not linked yet and could not sign in"
      : `${String(n)} accounts are not linked yet and could not sign in`,
  "settings.dormant": (n: number): string =>
    n === 1
      ? "1 account's local sign-in turns dormant"
      : `${String(n)} accounts' local sign-in turns dormant`,
  "settings.restored": (n: number): string =>
    n === 1
      ? "1 account gets its local sign-in back"
      : `${String(n)} accounts get their local sign-in back`,
  "settings.withdrawn": (n: number): string =>
    n === 1
      ? "1 temporary password is withdrawn"
      : `${String(n)} temporary passwords are withdrawn`,
  "settings.noChange": "Nobody's sign-in changes.",
  "settings.apply": "Apply",
  "settings.applyBusy": "Applying…",
  "settings.applyDone": "Applied",
  "settings.applied": (label: string): string => `${label} is on.`,
  /** A refusal of the readiness read: single sign-on is not set up. */
  "settings.needsOidc": "Set up single sign-on first.",
  /** A refusal of the change, or of an owner's readiness read: this owner
   *  lacks the break-glass sign-in. */
  "settings.needsBreakGlass":
    "Add a password to your own account first, with an authenticator app or a recovery code when the app requires a second factor.",
  "auth_forbidden.registration_enabled":
    "Turn off sign-ups first. Under single sign-on only, people join through the identity provider.",
  "auth_forbidden.not_owner": "Only an owner can change this.",
  /** The words of the app's own second-factor settings, which its own
   *  save checks. */
  "settings.totp": "Authenticator app",
  "settings.totpLine":
    "People can add an authenticator app for a code at sign-in. Turned off, each person's app is kept and works again once it is back on.",
  "settings.requireSecondFactor": "Require a second factor",
  "settings.requireSecondFactorLine":
    "Everyone who signs in with a password also needs an authenticator app or a passkey.",
  /** Beside the rule: turning it on ends the sessions that proved no
   *  second factor at once, and turning it off restores none. */
  "settings.requireSecondFactorEnds":
    "Turning it on signs out at once everyone who signed in with a password alone, and may sign out people who came by single sign-on before an update. Turning it off again signs none of them back in. This app asks for no second factor at single sign-on: whether its provider does is set there.",
  /** The app's field error when the rule would be on with no way to
   *  enrol. */
  "settings.noWayToEnrol":
    "Turn on authenticator apps or passkeys first, or turn off Require a second factor.",
  "auth_second_factor_required.enable_without_second_factor":
    "Set up your own second factor first.",
  "log.title": "Security log",
  "log.help": "Failed sign-ins are not recorded.",
  "log.when": "When",
  "log.what": "What",
  /** The account an entry is about. */
  "log.account": "Account",
  "log.who": "Who",
  "log.where": "From where",
  "log.type": "Type",
  /** An entry's class, `change` or `session`, as its chip. */
  "log.classOf": (c: string): string =>
    c === "change" ? "Change" : c === "session" ? "Session" : c,
  /** The words of a kind of access's own, undefined for a kind it does
   *  not know. `how` words a sign-in method, as "a passkey". */
  "log.kind": logKind,
  "log.you": "You",
  "log.person": (id: number): string => `Person ${String(id)}`,
  /** A key that acted; `label` is absent on a key with none. */
  "log.key": (label: string | undefined): string =>
    label === undefined || label === "" ? "An API key" : `API key ${label}`,
  /** `channel` names the out-of-band call, such as the admin socket. */
  "log.outOfBand": (_channel: string): string => "The app's own command",
  /** An entry with no actor, such as a lock the app's sweep reported. */
  "log.nobody": "The app",
  /** Each count is already written in the page's language. */
  "log.counts": (changes: string, sessions: string): string =>
    `The log holds ${changes} changes and ${sessions} session entries.`,
  "log.evicted": (count: string): string => `${count} older entries were removed.`,
  "log.filterKind": "Kind",
  "log.everyKind": "Every kind",
  /** The kind filter's group of the app's own kinds. */
  "log.appKinds": "This app",
  "log.groupOf": (c: string): string =>
    c === "change" ? "Changes" : c === "session" ? "Sessions" : c,
  "log.filterPerson": "Account",
  "log.everyone": "Everyone",
  "log.filterKey": "API key",
  "log.anyKey": "With or without one",
  /** An API key in that list, with whose it is. */
  "log.keyOf": (label: string, username?: string): string =>
    username === undefined ? label : `${label}, ${username}`,
  "log.order": "Order",
  "log.newestFirst": "Newest first",
  "log.oldestFirst": "Oldest first",
  "log.pages": "Pages of the security log",
  "log.newer": "Newer",
  "log.older": "Older",
  "log.earlier": "Earlier",
  "log.later": "Later",
  /** The times of a page's first and last entries. */
  "log.range": (from: string, to: string): string => `${from} to ${to}`,
  "log.empty": "Nothing has happened yet.",
  "log.emptyFiltered": "Nothing matches these filters.",
  "log.clear": "Clear filters",
  "log.arrived": (n: number): string => (n === 1 ? "1 new entry" : `${String(n)} new entries`),
  "log.forbidden": "You do not have the permission to read the security log. Ask an admin.",
  "log.unknownKind": "This app does not record that kind of entry.",
  "log.badPage": "This address does not name a page of the log.",
  "log.newest": "Show the newest",
  auth_key_label_taken: (label: string): string => `You already have an API key named ${label}.`,
  body_too_large: "That was too long to send. Shorten it and try again.",
  auth_forbidden: "This is not allowed.",
  auth_right_required: "You do not have the permission to do this. Ask an admin.",
  /** The page's address is not one the app takes requests from. */
  auth_cross_origin:
    "The app does not take requests from this address. Open it at its usual address, or ask its admin.",
  auth_passkeys_unavailable: "Passkeys are turned off in this app. Use another way.",
  person_required: "Only a person's signed-in session can do this, not an API key.",

  auth_invalid_credentials: "The email address or password is wrong.",
  /** `time` is the wait, such as "0:42". */
  rate_limited: (time: string): string => `Too many attempts. Try again in ${time}.`,
  /** A rate limit whose answer gave no wait, as on a single sign-on return. */
  "generic.later": "Too many attempts. Try again in a moment.",
  auth_busy: "The server is busy. Try again in a moment.",
  accounts_unavailable: "Sign-in is unavailable right now. Try again in a few seconds.",
  "auth_username_invalid.empty": "Enter an email address.",
  "auth_username_invalid.not_an_address": "Use a mail address, such as ada@home.",
  "auth_username_invalid.too_long": "That is too long. Use a shorter one.",
  "auth_username_invalid.disallowed_character":
    "This address contains a character that cannot be used.",
  auth_origin_refused:
    "Passkeys do not work at this address. Open the app at its usual address, or ask its admin to check its public URL.",
  auth_oidc_unavailable:
    "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
  /** A single sign-on start whose return path is over access's 512 bytes. */
  "invalid_body.redirect_too_long":
    "This page's address is too long for single sign-on to return to. Open the app's home page and sign in from there.",
  /** A return whose sign-in expired, or began in another browser. */
  auth_oidc_state_lost: (provider: string): string =>
    `Your sign-in with ${provider} expired, or it began in another browser. Start again.`,
  /** Any single sign-on return that failed: the callback's redirect
   *  carries the code alone, never its reason. */
  auth_oidc_failed: "Single sign-on did not finish. Try again, or sign in another way.",
  /** A return refused with `auth_forbidden`, whose reason does not come back
   *  with it. */
  "oidc.refused": "This app did not accept this sign-in. Ask an administrator.",
  /** A single sign-on identity no account uses, where no pending link is
   *  mounted. `place` names where the person links it. */
  "oidc.not_linked": (provider: string, place: string): string =>
    `This ${provider} identity is not linked to an account here. Sign in another way, then link it in ${place}.`,

  auth_setup_token_required: "Enter the setup token.",
  "setup.tokenWrong":
    "That setup token does not work. Make a new one with the setup-token command.",
  auth_breach_check_unavailable:
    "The password check is not answering. Try again in a moment. Your password can stay as it is.",
  /** A refused new password; `min` and `max` are the answer's bounds. */
  "auth_password_rejected.too_short": (min: number, max: number): string =>
    `Use ${String(min)} to ${String(max)} characters.`,
  "auth_password_rejected.too_long": (min: number, max: number): string =>
    `Use ${String(min)} to ${String(max)} characters.`,
  "auth_password_rejected.contains_username": "Leave your email address out of the password.",
  "auth_password_rejected.contains_forbidden_word":
    'Leave the app\'s name and words like "password" out of it.',
  "auth_password_rejected.common": "That password is too common. Choose another.",
  "auth_password_rejected.breached": "That password has appeared in a data breach. Choose another.",
  "auth_password_rejected.unchanged": "That is your password now. Choose a different one.",
  auth_password_rejected: "Choose another password.",
  auth_password_owner_only:
    "Only an owner signs in to this app with a password. Use a passkey or single sign-on.",
  "auth_forbidden.no_usable_method":
    "This app allows no second factor this account can set up. Ask an administrator.",
  /** Setting up an authenticator app on an account with no password,
   *  from a `me()` read before the password went. */
  "auth_forbidden.totp_needs_password":
    "Set a password first: an authenticator app protects password sign-in.",

  "link.title": "Link this identity",
  /** `who` is the provider's name for the person, when it sent one. */
  "link.as": (provider: string, who: string | undefined): string =>
    who === undefined
      ? `You signed in with ${provider}.`
      : `You signed in with ${provider} as ${who}.`,
  "link.existing": "Link to an existing account",
  "link.existingLine": (provider: string): string =>
    `Sign in to that account here, then sign in with ${provider} once more to link it.`,
  "link.adminLine":
    "Enter the account's email address and the temporary password the app's owner gave you.",
  "link.temporary": "Temporary password",
  "link.submit": "Link account",
  "link.busy": "Linking…",
  "link.done": "Linked",
  "link.temporaryEmpty": "Enter the temporary password.",
  "link.wrong": "The email address or temporary password is wrong.",
  "link.notNow":
    "This way of linking is not available now. Sign in to the account and link from it.",
  "link.create": "Create a new account",
  "link.createLine": (provider: string): string =>
    `A new account here, signing in with ${provider}.`,
  /** This single sign-on attempt ended (`auth_not_found`): its 10 minutes
   *  passed, or a sign-in or sign-out in this browser replaced it. */
  "link.expired": (provider: string): string =>
    `Your sign-in with ${provider} ended: it timed out, or a newer sign-in in this browser replaced it. Sign in again.`,
  /** A write named the identity a newer provider sign-in in this browser
   *  replaced; the page now shows the newer one. */
  "link.replaced": "This sign-in was replaced by a newer one.",
  /** Signed in, but the link flow's start was refused. */
  "link.continue": "Continue",
  /** The browser is signed in to `username`, which the identity can link to. */
  "link.signedIn": (username: string): string => `You are signed in here as ${username}.`,
  "link.direct": (username: string): string => `Link to ${username}`,
  /** Where the page cannot link by itself: sign in, then link there. */
  "link.later": (place: string): string =>
    `Sign in to that account here, then link this identity in ${place}.`,
  /** The signed-in link refused a sign-in older than the recent window. */
  "link.notRecent": (username: string): string =>
    `Your sign-in as ${username} is too old to link this identity directly.`,
  /** A link's place while the identity's proof is not fresh. */
  "link.confirmLine": (provider: string): string =>
    `Linking needs a new sign-in with ${provider} first, to confirm this identity is yours.`,
  "link.confirm": (provider: string): string => `Confirm with ${provider}`,
  "link.confirmBusy": "Confirming…",
  /** Back from the provider with `?oidc=confirmed`: the typed values did
   *  not survive the navigation. */
  "link.confirmedAgain": (provider: string): string =>
    `${provider} confirmed this identity. Fill in the form again and send it.`,
  /** Back from a confirm whose provider sign-in was another identity. */
  "link.otherAccount": (provider: string): string =>
    `${provider} signed in a different account from the one waiting to be linked.`,
  auth_username_taken: "That address is taken. Choose another.",
  /** A single sign-on return refused the invite: used, revoked, or its
   *  name taken meanwhile. */
  "invite.gone": "This invite no longer works. Ask whoever sent it for a new one.",
  "auth_forbidden.provisioning_disabled":
    "New accounts by single sign-on are turned off. Ask an administrator.",
  /** The admission rule refuses the identity, linked to an account or not. */
  "auth_forbidden.not_admitted": "This app does not admit this account. Ask an administrator.",
  "auth_forbidden.single_owner": "This app has one owner and takes no invites.",

  "invite.title": (app: string): string => `Join ${app}`,
  "invite.provider": (provider: string): string => `Accept with ${provider}`,
  "invite.providerBusy": "Opening…",
  "invite.forward": "This invite is for you alone. Do not forward it.",
  "invite.rights": (provider: string): string =>
    `What you may do comes from ${provider} after your first sign-in.`,
  "invite.broken": "This invite link does not work. Ask whoever sent it for a new one.",
  /** The page was loaded with no token in its address, as by a reload. */
  "invite.noToken": "Open the invite link again.",
  /** Under the button for a passkey: such an account has nothing else. */
  "invite.passkeyAlone":
    "An account with a passkey alone has no recovery code. If you lose the passkey, ask the app's owner.",
  "invite.off": "This invite cannot be accepted here. Ask whoever sent it.",

  "registration.title": (app: string): string => `Create your ${app} account`,
  /** Under the approval mode, over the form. */
  "registration.approval":
    "An administrator approves each new account. You can sign in once yours is approved.",
  /** The way back to the sign-in screen, under every state. */
  "registration.signIn": "Back to sign-in",
  /** No way to create an account that this page can offer. */
  "registration.noWay": "This page cannot create an account. Ask an administrator.",
  auth_registration_closed:
    "This app is not taking new accounts. Ask an administrator for an invite.",
  "auth_registration_closed.full":
    "Too many new accounts are waiting for approval. Try again later.",

  "register.duplicate": "That passkey is already on your account.",
  "register.not-discoverable":
    "That authenticator cannot keep a passkey for this app. Try another one.",

  "passkey.timeout": outOfTime,
  "passkey.ceremony-expired": outOfTime,
  "passkey.unknown-credential":
    "That passkey is not registered here. Try another one, or sign in another way.",
  "passkey.verification-failed": "That passkey could not be checked. Try again.",
  "passkey.failed": "The passkey request did not finish. Try again, or sign in another way.",
  /** A page opened by an IP address, where no passkey works. */
  "passkey.byAddress":
    "Passkeys work only when you open the app by its name, not by an IP address.",
  /** A ceremony the browser refused for this page, which then offers no
   *  passkey: a certificate it does not trust, or a public URL that does
   *  not fit the address. */
  "passkey.refused":
    "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate.",
};

/** Every word, by its key. */
export type AccountWords = Readonly<typeof defaultAccountWords>;

/** The defaults with `overrides` on top. */
export function wordsOf(overrides: Partial<AccountWords> = {}): AccountWords {
  return { ...defaultAccountWords, ...overrides };
}
