/**
 * words.ts — every word the account screens show, with the defaults from
 * docs/design-account.md. A host overrides any of them through a screen's
 * `words` option: a key named after an answer's code, or its code and
 * reason, holds that answer's words.
 * @module
 */

import type { LogEntryView } from "./client.js";

/** How a locked method comes back: a first password, its row's Replace,
 *  a change or Replace from a browser where the method still works, a
 *  recovery code at the next sign-in, or a reset on the server. */
export type LockWay =
  | "new-password"
  | "replace"
  | "change-elsewhere"
  | "replace-elsewhere"
  | "recovery-code"
  | "server";

export interface AccountWords {
  /** A request that got no answer. */
  readonly "generic.network": string;
  /** A request the fetch instance stopped at a redirect. */
  readonly "generic.redirect": string;
  /** An answer with no words of its own. */
  readonly "generic.server": string;
  /** `auth_bad_request` with reason `malformed_json`: a body access could
   *  not read, such as one holding a lone surrogate. */
  readonly "generic.malformed": string;
  /** `auth_bad_request` with reason `mixed_credentials`: a request carrying
   *  an API key beside the session cookie. */
  readonly "generic.mixedCredentials": string;
  readonly "generic.retry": string;
  /** `auth_unavailable` on a signed-in screen. */
  readonly "generic.unavailable": string;
  /** The heading of a form's error summary. */
  readonly "form.summary": (count: number) => string;
  /** In the label of a field the submit needs that has help of its own. */
  readonly "form.requiredLabel": string;
  /** The help of a field the submit needs that has none of its own. */
  readonly "form.requiredHelp": string;
  readonly "password.show": string;
  /** The single sign-on provider's name, when the host gives none. */
  readonly provider: string;

  readonly "signIn.title": string;
  readonly "signIn.username": string;
  readonly "signIn.password": string;
  readonly "signIn.submit": string;
  readonly "signIn.busy": string;
  readonly "signIn.done": string;
  readonly "signIn.passkey": string;
  readonly "signIn.passkeyBusy": string;
  readonly "signIn.provider": (provider: string) => string;
  readonly "signIn.providerBusy": string;
  readonly "signIn.recoveryHint": string;
  /** Under `sso: "only"`, the start of a recovery by single sign-on: its
   *  return links the identity with the owner's temporary password. */
  readonly "signIn.recover": (provider: string) => string;
  readonly "signIn.recoverBusy": string;
  readonly "signIn.recoverLine": (provider: string) => string;
  /** The link to the registration screen, while registration is on. */
  readonly "signIn.register": string;
  readonly "signIn.off": string;
  /** Password sign-in was turned off while the screen was open. */
  readonly "signIn.passwordOff": string;
  readonly "signIn.usernameEmpty": string;
  readonly "signIn.passwordEmpty": string;
  /** Said when a rate limit's countdown ends. */
  readonly "signIn.again": string;
  /** The app's name, in "Open Release tracker over HTTPS", when the host
   *  gives none. */
  readonly "signIn.app": string;
  readonly "signIn.temporary": string;
  readonly "signIn.ownPassword": string;
  readonly "signIn.temporaryLabel": string;
  readonly "signIn.temporaryHelp": string;
  /** A temporary password this page withholds, since its replacement
   *  passkey cannot run here. */
  readonly "signIn.temporaryHere": string;
  readonly "auth_second_factor_required.enrol_needs_known_device": string;
  /** `auth_forbidden` `no_usable_method` on the sign-in screen, or a step
   *  holding no method this page can run. */
  readonly "signIn.noUsableMethod": string;
  /** A password sign-in refused because the second-factor rule was turned
   *  on while it ran. */
  readonly "signIn.secondFactorApplied": string;
  readonly auth_sso_only: string;
  /** Under `sso: "only"`, the one provider button. */
  readonly "sso.only": (provider: string) => string;
  readonly "sso.forLinked": (provider: string) => string;
  readonly "sso.ownerSignIn": string;
  readonly "sso.ownerLine": string;

  readonly "pending.code": string;
  readonly "pending.codeHelp": string;
  readonly "pending.continue": string;
  readonly "pending.busy": string;
  readonly "pending.done": string;
  readonly "pending.usePasskey": string;
  readonly "pending.passkeyLine": string;
  readonly "pending.passkeyBusy": string;
  readonly "pending.useRecovery": string;
  readonly "pending.useCode": string;
  readonly "pending.recovery": string;
  readonly "pending.recoveryHelp": string;
  readonly "pending.recoveryFormat": string;
  readonly "pending.choose": string;
  readonly "pending.chooseLine": string;
  readonly "pending.newPassword": string;
  readonly "pending.save": string;
  readonly "pending.saveBusy": string;
  readonly "pending.registerInstead": string;
  readonly "pending.registerPasskey": string;
  readonly "pending.enrol": string;
  readonly "pending.recovered": string;
  /** Under `pending.recovered`: the enrolment's finish ends the account's
   *  sessions on every other device. */
  readonly "pending.recoveredLine": string;
  readonly "pending.enrolLine": string;
  readonly "pending.startAgain": string;
  readonly "pending.timedOut": string;
  readonly "pending.unavailable": string;
  readonly "pending.passwordOff": string;
  readonly "pending.waiting": string;
  /** A temporary password replaced, back on the sign-in form; `method`
   *  names the credential that replaced it. */
  readonly "pending.credentialSet": (method: "password" | "passkey") => string;
  readonly "pending.newPasswordEmpty": string;
  /** `passkey`: the person can sign in with a passkey instead. */
  readonly "pending.recoveryLocked": (passkey: boolean) => string;
  readonly "auth_password_rejected.is_temporary_password": string;

  readonly "setup.title": (app: string) => string;
  readonly "setup.token": string;
  readonly "setup.tokenShow": string;
  /** Before the host command, which follows it in `<code>`. */
  readonly "setup.tokenHelp": string;
  readonly "setup.username": string;
  readonly "setup.usernameHelp": string;
  readonly "setup.password": string;
  readonly "setup.passwordHelp": (min: number, max: number) => string;
  readonly "setup.submit": string;
  readonly "setup.busy": string;
  readonly "setup.done": string;
  readonly "setup.passkey": string;
  readonly "setup.passkeyBusy": string;
  readonly "setup.tokenEmpty": string;
  readonly "setup.usernameEmpty": string;
  readonly "setup.passwordEmpty": string;
  /** When the host mounts no part that can create the first account. */
  readonly "setup.noWay": string;
  /** The passkey offer after a password setup. */
  readonly "setup.offer": string;
  readonly "setup.offerAdd": string;
  readonly "setup.offerBusy": string;
  readonly "setup.offerDone": string;
  readonly "setup.offerSkip": string;
  readonly "setup.created": string;

  readonly "stepUp.title": string;
  readonly "stepUp.password": string;
  readonly "stepUp.code": string;
  readonly "stepUp.codeHelp": string;
  readonly "stepUp.confirm": string;
  readonly "stepUp.busy": string;
  readonly "stepUp.done": string;
  readonly "stepUp.cancel": string;
  readonly "stepUp.usePassword": string;
  readonly "stepUp.useCode": string;
  readonly "stepUp.usePasskey": string;
  readonly "stepUp.passkeyBusy": string;
  readonly "stepUp.useProvider": (provider: string) => string;
  /** Single sign-on cannot leave: the tab could not keep the action for the return. */
  readonly "stepUp.noStorage": string;
  readonly "stepUp.passwordEmpty": string;
  readonly "stepUp.codeFormat": string;
  /** A wrong password: the person is signed in, so it names the password. */
  readonly "stepUp.wrong": string;
  /** A refused password while it is locked in a trust context: the answer
   *  cannot say whether it was wrong or refused for the lock. */
  readonly "stepUp.wrongOrLocked": string;
  /** Password step-up was turned off after the methods were read. */
  readonly "stepUp.passwordOff": string;
  /** `auth_second_factor_required` `second_factor_held`: a password
   *  step-up offered from a `me()` read before a second factor was held. */
  readonly "stepUp.secondFactorHeld": string;
  /** `auth_recent_auth_required` `full_sign_in` while the account's code
   *  could confirm otherwise: the dialog offers no code. */
  readonly "stepUp.fullSignIn": string;
  /** `stepUp.fullSignIn`'s case when nothing else on the account can
   *  confirm it is you here. */
  readonly "stepUp.fullSignInNone": string;
  /** The account holds no method this page can confirm with. */
  readonly "stepUp.none": string;
  readonly "stepUp.https": string;
  /** Said when a rate limit's countdown ends. */
  readonly "stepUp.again": string;
  /** A single sign-on step-up's return. */
  readonly "stepUp.returned": string;
  /** Opens again the action `label` names, which the step-up interrupted. */
  readonly "stepUp.reopen": (label: string) => string;

  readonly "auth_code_invalid.code_invalid": string;
  readonly "auth_code_invalid.code_reused": string;
  /** `passkey`: the person can sign in with a passkey instead. */
  readonly "auth_code_invalid.method_locked": (passkey: boolean) => string;
  readonly auth_totp_disabled: string;
  readonly auth_second_factor_unavailable: string;
  readonly "plain.needed": string;
  readonly "plain.open": (app: string) => string;
  /** Under "This app needs HTTPS." on a screen opened from a sent link. */
  readonly "plain.reopen": string;
  readonly "plain.hours": (n: number) => string;
  readonly "plain.minutes": (n: number) => string;

  /** `when` is the sign-in time, such as "18:40" or "14 Nov, 18:40";
   *  undefined when the identity provider stated none. */
  readonly "security.signedIn": (who: string, how: string, when: string | undefined) => string;
  /** After "Signed in as…" when the session's last step-up is later than
   *  its sign-in; `when` is worded as there. */
  readonly "security.confirmed": (when: string) => string;
  /** How this session signed in, from `session.method`. */
  readonly "security.method": (method: string, provider: string) => string;
  readonly "security.cancel": string;
  /** A write that needs a recent sign-in, named for "Confirm it is you". */
  readonly "security.recent": string;

  readonly "profile.title": string;
  readonly "profile.username": string;
  readonly "profile.displayName": string;
  readonly "profile.save": string;
  readonly "profile.busy": string;
  readonly "profile.done": string;
  readonly "auth_bad_request.display_name_disallowed_character": string;
  readonly "auth_bad_request.display_name_too_long": string;

  readonly "methods.title": string;
  readonly "methods.method": string;
  readonly "methods.state": string;
  readonly "methods.actions": string;
  /** A table wider than its panel, as the region that scrolls it. */
  readonly "table.scroll": (title: string) => string;
  readonly "methods.actionsFor": (name: string) => string;
  readonly "methods.set": string;
  readonly "methods.notSet": string;
  readonly "methods.locked": string;
  /** A lock's line; `method` is the method's row name, and `way` how it
   *  comes back, absent where the person cannot act on it. */
  readonly "methods.lockedLine": (method: string, way?: LockWay) => string;
  /** The identity provider manages the person's sign-in. */
  readonly "methods.ssoOnly": (provider: string) => string;

  readonly "password.title": string;
  readonly "password.change": string;
  readonly "password.changeShort": string;
  readonly "password.set": string;
  readonly "password.setShort": string;
  readonly "password.remove": string;
  readonly "password.changeTitle": string;
  readonly "password.setTitle": string;
  readonly "password.current": string;
  readonly "password.new": string;
  readonly "password.newHelp": (min: number, max: number) => string;
  readonly "password.save": string;
  readonly "password.busy": string;
  readonly "password.done": string;
  readonly "password.currentEmpty": string;
  readonly "password.newEmpty": string;
  readonly "password.wrong": string;
  /** `password.wrong` while the password is locked in a trust context. */
  readonly "password.wrongOrLocked": string;
  readonly "password.changed": string;
  readonly "password.removeQuestion": string;
  readonly "password.removeSentence": string;
  readonly "password.removeAnswer": string;
  readonly "password.removed": string;
  readonly "password.recentSet": string;
  readonly "password.recentRemove": string;
  readonly auth_last_method: string;
  readonly "auth_last_method.last_second_factor": string;
  /** An owner's removal of the method its break-glass sign-in needs. */
  readonly "auth_last_method.owner_needs_break_glass": (method: "password" | "totp") => string;

  readonly "passkeys.title": string;
  readonly "passkeys.count": (n: number) => string;
  readonly "passkeys.add": string;
  readonly "passkeys.addShort": string;
  readonly "passkeys.addBusy": string;
  readonly "passkeys.added": string;
  readonly "passkeys.name": string;
  readonly "passkeys.created": string;
  readonly "passkeys.lastUsed": string;
  readonly "passkeys.where": string;
  readonly "passkeys.never": string;
  readonly "passkeys.synced": string;
  readonly "passkeys.device": string;
  readonly "passkeys.copied": string;
  readonly "passkeys.elsewhere": string;
  /** A passkey whose name was cleared. */
  readonly "passkeys.unnamed": string;
  readonly "passkeys.rename": string;
  readonly "passkeys.renameLabel": (name: string) => string;
  readonly "passkeys.remove": string;
  readonly "passkeys.removeLabel": (name: string) => string;
  readonly "passkeys.removeQuestion": (name: string) => string;
  readonly "passkeys.removeSentence": string;
  readonly "passkeys.removeAnswer": string;
  readonly "passkeys.removed": (name: string) => string;
  /** A person whose one way in is a single passkey. */
  readonly "passkeys.second": string;
  readonly "passkeys.recentAdd": string;
  readonly "passkeys.recentRemove": string;

  readonly "rename.empty": string;
  readonly "rename.tooLong": (max: number) => string;
  readonly "auth_bad_request.label_disallowed_character": string;

  readonly "totp.title": string;
  readonly "totp.since": (date: string) => string;
  /** Enrolled, but the app has authenticator apps turned off. */
  readonly "totp.paused": string;
  readonly "totp.pausedLine": string;
  readonly "totp.setUp": string;
  readonly "totp.setUpShort": string;
  readonly "totp.replace": string;
  readonly "totp.remove": string;
  readonly "totp.removeShort": string;
  readonly "totp.setUpTitle": string;
  readonly "totp.replaceTitle": string;
  readonly "totp.scan": string;
  readonly "totp.key": string;
  readonly "totp.code": string;
  readonly "totp.codeHelp": string;
  readonly "totp.oldCode": string;
  readonly "totp.oldCodeHelp": string;
  readonly "totp.confirm": string;
  readonly "totp.busy": string;
  readonly "totp.done": string;
  readonly "totp.loading": string;
  readonly "totp.added": string;
  readonly "totp.replaced": string;
  /** A replacement refused because the current app is locked here. */
  readonly "totp.replaceLocked": string;
  readonly "totp.removeQuestion": string;
  readonly "totp.removeSentence": string;
  readonly "totp.removeAnswer": string;
  readonly "totp.removed": string;
  readonly "totp.recentSetUp": string;
  readonly "totp.recentRemove": string;
  readonly "totp.expired": string;
  readonly "auth_code_invalid.current_code_invalid": string;

  readonly "recoveryCode.title": string;
  readonly "recoveryCode.replace": string;
  readonly "recoveryCode.replaceLabel": string;
  readonly "recoveryCode.replaceQuestion": string;
  readonly "recoveryCode.replaceSentence": string;
  readonly "recoveryCode.replaceAnswer": string;
  readonly "recoveryCode.recent": string;
  readonly "recoveryCode.shownTitle": string;
  readonly "recoveryCode.shownLine": string;
  readonly "recoveryCode.label": string;
  readonly "recoveryCode.offline": string;
  readonly "recoveryCode.saved": string;
  readonly "recoveryCode.continue": string;
  readonly "recoveryCode.saveFirst": string;

  readonly "proof.title": string;
  readonly "proof.add": string;
  readonly "proof.remove": string;
  readonly "proof.replace": string;
  readonly "proof.removeTotp": string;
  readonly "proof.usePasskey": string;
  readonly "proof.passkeyBusy": string;

  readonly "shown.warning": string;
  readonly "shown.copy": string;
  readonly "shown.copied": string;
  readonly "shown.download": string;
  readonly "shown.done": string;

  readonly "oidc.title": string;
  readonly "oidc.linkedTo": (provider: string) => string;
  readonly "oidc.notLinked": string;
  readonly "oidc.link": (provider: string) => string;
  readonly "oidc.linkBusy": string;
  readonly "oidc.unlink": string;
  readonly "oidc.unlinkLabel": (provider: string) => string;
  readonly "oidc.unlinkQuestion": (provider: string) => string;
  readonly "oidc.unlinkSentence": (provider: string) => string;
  readonly "oidc.unlinkAnswer": string;
  readonly "oidc.unlinked": (provider: string) => string;
  readonly "oidc.linked": (provider: string) => string;
  /** A link whose session signed in too long ago by its callback. */
  readonly "oidc.linkRecent": (provider: string) => string;
  /** A link or step-up whose callback came back under another session, or none. */
  readonly "oidc.sessionRequired": string;
  /** A step-up whose provider signed in an account other than the one linked here. */
  readonly "oidc.otherAccount": (provider: string) => string;
  /** A single sign-on return, `auth_second_factor_required`: the app
   *  requires a second factor and the provider reported none. */
  readonly "oidc.noSecondFactor": (provider: string) => string;
  /** A recovery's return, `auth_identity_taken`: the identity already
   *  signs in to an account. */
  readonly "oidc.identityTaken": (provider: string) => string;
  readonly auth_identity_taken: string;
  readonly auth_already_linked: string;

  readonly "arrived.session-ended": string;
  readonly "arrived.setup-complete": string;
  readonly "arrived.password-set": string;
  readonly "arrived.signed-out": string;

  readonly "sessions.title": string;
  readonly "sessions.device": string;
  readonly "sessions.method": string;
  readonly "sessions.signedIn": string;
  /** Under "Signed in" for a session whose identity provider stated no
   *  sign-in time. */
  readonly "sessions.signedInUnknown": string;
  /** Before the time of a session's last step-up, under its sign-in time
   *  when later. */
  readonly "sessions.confirmed": string;
  readonly "sessions.lastActive": string;
  readonly "sessions.address": string;
  readonly "sessions.this": string;
  /** A session whose browser the user agent does not name. */
  readonly "sessions.unknownDevice": string;
  readonly "sessions.browserOn": (browser: string, system: string) => string;
  readonly "sessions.rename": string;
  readonly "sessions.renameLabel": (name: string) => string;
  readonly "sessions.signOut": string;
  readonly "sessions.signOutLabel": (name: string) => string;
  readonly "sessions.signedOut": (name: string) => string;
  readonly "sessions.others": string;
  readonly "sessions.othersQuestion": string;
  readonly "sessions.othersSentence": string;
  readonly "sessions.othersAnswer": (n: number) => string;
  readonly "sessions.othersBusy": string;
  readonly "sessions.othersDone": string;

  readonly "keys.title": string;
  readonly "keys.label": string;
  readonly "keys.key": string;
  readonly "keys.scopes": string;
  readonly "keys.expires": string;
  readonly "keys.lastUsed": string;
  readonly "keys.state": string;
  readonly "keys.never": string;
  readonly "keys.notUsed": string;
  /** A key made before labels were required. */
  readonly "keys.unnamed": string;
  readonly "keys.noScope": string;
  /** The key that minted this one, by its label. */
  readonly "keys.mintedBy": (label: string) => string;
  /** A minting key no longer in the list. */
  readonly "keys.revokedParent": (id: number) => string;
  readonly "keys.active": string;
  readonly "keys.retiring": (time: string) => string;
  readonly "keys.retiringLine": (time: string) => string;
  readonly "keys.expired": (date: string) => string;
  readonly "keys.empty": string;
  readonly "keys.create": string;
  readonly "keys.createTitle": string;
  readonly "keys.labelHelp": string;
  readonly "keys.level": string;
  readonly "keys.noLevel": string;
  readonly "keys.permissions": string;
  readonly "keys.scopeNeeded": string;
  readonly "keys.levelNeeded": string;
  readonly "keys.expiresIn": string;
  readonly "keys.days": (n: number) => string;
  readonly "keys.createSubmit": string;
  readonly "keys.createBusy": string;
  readonly "keys.created": (label: string) => string;
  readonly "keys.labelEmpty": string;
  readonly "keys.recent": string;
  readonly "keys.createdTitle": (label: string) => string;
  readonly "keys.secret": string;
  readonly "keys.rename": string;
  readonly "keys.renameLabel": (label: string) => string;
  readonly "keys.rotate": string;
  readonly "keys.rotateLabel": (label: string) => string;
  readonly "keys.rotateQuestion": (label: string) => string;
  /** `overlap` is how long the current secret keeps working, such as
   *  "1 hour". */
  readonly "keys.rotateSentence": (overlap: string) => string;
  /** Rotating a Retiring key: its older secret goes. */
  readonly "keys.rotateAgain": string;
  readonly "keys.rotateLeaked": string;
  readonly "keys.rotateAnswer": string;
  readonly "keys.rotateBusy": string;
  readonly "keys.rotateRecent": string;
  readonly "keys.rotatedTitle": (label: string) => string;
  readonly "keys.rotatedLine": (time: string) => string;
  readonly "keys.overlap": string;
  readonly "keys.revoke": string;
  readonly "keys.revokeLabel": (label: string) => string;
  /** `minted` is how many keys it minted, which go with it. */
  readonly "keys.revokeQuestion": (label: string, minted: number) => string;
  readonly "keys.revokeSentence": string;
  readonly "keys.revokeRecent": string;
  readonly "keys.revokeAnswer": string;
  readonly "keys.revoked": (label: string) => string;
  readonly "keys.gone": string;
  /** An expired key's Rotate, refused. */
  readonly "keys.expiredRefused": string;
  /** A credential beside the session failed on a key route. */
  readonly "keys.signInAgain": string;
  readonly "keys.everyTitle": string;
  readonly "keys.noneAnywhere": string;
  readonly "keys.owner": string;
  readonly "keys.invites": string;
  /** A key no other key minted, on the every-account table. */
  readonly "keys.bySession": string;
  readonly "keys.reached": string;
  /** The words after "keys.reached" that only a screen reader hears,
   *  naming the key. */
  readonly "keys.reachedKey": (label: string) => string;
  readonly "keys.reachedBy": (label: string) => string;
  readonly "keys.invitesOf": (label: string, count: number) => string;
  readonly "keys.inviteLine": (i: {
    readonly purpose: string;
    /** An invite's account. */
    readonly username: string | undefined;
    readonly role: string | undefined;
    readonly made: string;
    readonly until: string;
  }) => string;
  /** The admin's revoke: what goes with the key, and what stays. */
  readonly "keys.revokeAnySentence": (minted: number, invites: number) => string;

  readonly "users.title": string;
  readonly "users.person": string;
  readonly "users.role": string;
  readonly "users.signIn": string;
  readonly "users.state": string;
  readonly "users.roleOf": (role: string) => string;
  readonly "users.fromProvider": string;
  readonly "users.owner": string;
  readonly "users.you": string;
  readonly "users.enabled": string;
  readonly "users.disabled": string;
  readonly "users.waiting": string;
  /** A person's ways in, as one list. */
  readonly "users.ways": (ways: {
    readonly password: boolean;
    readonly passkeys: number;
    readonly totp: boolean;
    readonly oidc: string | undefined;
  }) => string;
  readonly "users.temporaryUntil": (until: string) => string;
  readonly "users.dormant": string;
  readonly "users.forbidden": string;
  readonly "users.recent": string;
  readonly "users.gone": string;
  readonly "users.approve": string;
  readonly "users.approveLabel": (name: string) => string;
  readonly "users.approved": (name: string) => string;
  readonly "users.edit": string;
  readonly "users.editTitle": (name: string) => string;
  readonly "users.editSubmit": string;
  readonly "users.editBusy": string;
  readonly "users.canSignIn": string;
  readonly "users.roleSynced": string;
  readonly "users.saved": (name: string) => string;
  readonly "users.lasts": string;
  readonly "users.hours": (hours: number) => string;
  readonly "users.makeOwner": string;
  readonly "users.makeOwnerTitle": (name: string) => string;
  readonly "users.makeOwnerSentence": string;
  readonly "users.removeOwner": string;
  readonly "users.removeOwnerTitle": (name: string) => string;
  readonly "users.removeOwnerSentence": string;
  readonly "users.ownerDone": (name: string, owner: boolean) => string;
  readonly "users.unlink": string;
  readonly "users.unlinkTitle": (name: string, provider: string) => string;
  /** What the person can do once unlinked: sign in with their own
   *  password or passkey, with their temporary password, only by linking
   *  single sign-on with it, or nothing, which the server refuses. */
  readonly "users.unlinkNext": (
    name: string,
    next: "own" | "temporary" | "admin-link" | "none",
  ) => string;
  readonly "users.unlinkAnswer": string;
  readonly "users.unlinked": (name: string, provider: string) => string;
  readonly "users.delete": string;
  readonly "users.deleteTitle": (name: string) => string;
  readonly "users.deleteSentence": string;
  readonly "users.deleteAnswer": string;
  readonly "users.deleted": (name: string) => string;
  readonly "users.add": string;
  readonly "users.addTitle": string;
  /** `invites`: the app takes invites, the way a person sets their own
   *  password. */
  readonly "users.addSentence": (invites: boolean) => string;
  readonly "users.username": string;
  readonly "users.addSubmit": string;
  readonly "users.addBusy": string;
  readonly "users.added": (name: string) => string;
  /** Under the users table: a temporary password, a second factor's reset
   *  and a new single sign-on link are the owner's, on the server's admin
   *  socket. `owner`: the viewer is an owner. */
  readonly "users.onServer": (owner: boolean) => string;
  /** `auth_last_method` on an unlink. */
  readonly "users.lastMethod": string;
  /** Above the users table, to a viewer the app's break-glass answer lists. */
  readonly "users.breakGlassYou": string;
  /** On the row of an owner the app's break-glass answer lists. */
  readonly "users.noBreakGlass": string;
  readonly "users.invite": string;
  readonly "users.inviteTitle": string;
  readonly "users.inviteSentence": string;
  readonly "users.inviteSubmit": string;
  readonly "users.inviteBusy": string;
  readonly "users.inviteShown": string;
  readonly "users.inviteLabel": string;
  readonly "users.inviteLine": (until: string) => string;
  /** `users.inviteLine` when the answer's time does not read. */
  readonly "users.inviteLineUntimed": string;
  readonly "users.invited": (username: string) => string;
  readonly "users.through": string;
  readonly "users.keyPath": (name: string) => string;
  readonly "users.keyName": (id: number) => string;
  readonly "users.reachedTitle": (label: string) => string;
  readonly "users.showAll": string;
  readonly "users.reachedNone": string;
  readonly "invites.title": string;
  readonly "invites.kind": string;
  /** The column naming the account an invite creates. */
  readonly "invites.account": string;
  readonly "invites.made": string;
  readonly "invites.until": string;
  readonly "invites.by": string;
  readonly "invites.purpose": (purpose: string) => string;
  readonly "invites.byKey": (label: string) => string;
  readonly "invites.bySession": string;
  readonly "invites.empty": string;
  readonly "auth_forbidden.owner_target": string;
  readonly "auth_forbidden.owner_role": string;
  readonly "auth_forbidden.owner_needs_break_glass": string;
  readonly "auth_forbidden.last_owner": string;

  readonly "settings.title": string;
  readonly "settings.help": string;
  readonly "settings.mode": (provider: string) => string;
  readonly "settings.modeOf": (mode: string) => string;
  readonly "settings.modeLine": (mode: string, provider: string) => string;
  readonly "settings.recent": string;
  readonly "settings.checking": string;
  /** The heading of what choosing `label` would change. */
  readonly "settings.changes": (label: string) => string;
  readonly "settings.lockedOut": (count: number) => string;
  readonly "settings.dormant": (count: number) => string;
  readonly "settings.restored": (count: number) => string;
  readonly "settings.withdrawn": (count: number) => string;
  readonly "settings.noChange": string;
  readonly "settings.apply": string;
  readonly "settings.applyBusy": string;
  readonly "settings.applyDone": string;
  readonly "settings.applied": (label: string) => string;
  /** A refusal of the readiness read: single sign-on is not set up. */
  readonly "settings.needsOidc": string;
  /** `auth_oidc_unavailable` `oidc_multi_factor_unset`, for an admin. */
  readonly "settings.multiFactorUnset": string;
  /** A refusal of the change, or of an owner's readiness read: this owner
   *  lacks the break-glass sign-in. */
  readonly "settings.needsBreakGlass": string;
  readonly "auth_forbidden.registration_enabled": string;
  readonly "auth_forbidden.not_owner": string;
  /** The words of the app's own second-factor settings, which its own
   *  save checks. */
  readonly "settings.totp": string;
  readonly "settings.totpLine": string;
  readonly "settings.requireSecondFactor": string;
  readonly "settings.requireSecondFactorLine": string;
  /** Beside the rule: turning it on ends the sessions that proved no
   *  second factor at once, and turning it off restores none. */
  readonly "settings.requireSecondFactorEnds": string;
  /** The app's field error for a `RulesError` on `OIDCMultiFactor`: the
   *  save would leave single sign-on off. */
  readonly "settings.multiFactorClaim": string;
  /** The app's field error when the rule would be on with no way to
   *  enrol. */
  readonly "settings.noWayToEnrol": string;
  readonly "auth_second_factor_required.enable_without_second_factor": string;
  readonly "log.title": string;
  readonly "log.help": string;
  readonly "log.when": string;
  readonly "log.what": string;
  /** The account an entry is about. */
  readonly "log.account": string;
  readonly "log.who": string;
  readonly "log.where": string;
  readonly "log.type": string;
  /** An entry's class, `change` or `session`, as its chip. */
  readonly "log.classOf": (logClass: string) => string;
  /** The words of a kind of access's own, undefined for a kind it does
   *  not know. `how` words a sign-in method, as "a passkey". */
  readonly "log.kind": (entry: LogEntryView, how: (method: string) => string) => string | undefined;
  readonly "log.you": string;
  readonly "log.person": (id: number) => string;
  /** A key that acted; `label` is absent on a key with none. */
  readonly "log.key": (label: string | undefined) => string;
  /** `channel` names the out-of-band call, such as the admin socket. */
  readonly "log.outOfBand": (channel: string) => string;
  /** An entry with no actor, such as a lock the app's sweep reported. */
  readonly "log.nobody": string;
  /** Each count is already written in the page's language. */
  readonly "log.counts": (changes: string, sessions: string) => string;
  readonly "log.evicted": (count: string) => string;
  readonly "log.filterKind": string;
  readonly "log.everyKind": string;
  /** The kind filter's group of the app's own kinds. */
  readonly "log.appKinds": string;
  readonly "log.groupOf": (logClass: string) => string;
  readonly "log.filterPerson": string;
  readonly "log.everyone": string;
  readonly "log.order": string;
  readonly "log.newestFirst": string;
  readonly "log.oldestFirst": string;
  readonly "log.pages": string;
  readonly "log.newer": string;
  readonly "log.older": string;
  readonly "log.earlier": string;
  readonly "log.later": string;
  /** The times of a page's first and last entries. */
  readonly "log.range": (from: string, to: string) => string;
  readonly "log.empty": string;
  readonly "log.emptyFiltered": string;
  readonly "log.clear": string;
  readonly "log.arrived": (count: number) => string;
  readonly "log.forbidden": string;
  readonly "log.unknownKind": string;
  readonly "log.badPage": string;
  readonly "log.newest": string;
  readonly auth_key_label_taken: (label: string) => string;
  /** `scope` is the scope the server named, when it named one. */
  readonly auth_unknown_scope: (scope: string | undefined) => string;
  readonly auth_body_too_large: string;
  readonly auth_forbidden: string;
  readonly person_required: string;

  readonly auth_invalid_credentials: string;
  /** `time` is the wait, such as "0:42". */
  readonly auth_rate_limited: (time: string) => string;
  /** A rate limit whose answer gave no wait, as on a single sign-on return. */
  readonly "auth_rate_limited.later": string;
  readonly auth_busy: string;
  readonly auth_unavailable: string;
  readonly auth_username_invalid: string;
  readonly "auth_username_invalid.empty": string;
  readonly "auth_username_invalid.disallowed_character": string;
  readonly auth_origin_refused: string;
  readonly auth_oidc_unavailable: string;
  /** Single sign-on is off while the app requires a second factor and
   *  names no multi-factor claim from the provider. */
  readonly "auth_oidc_unavailable.oidc_multi_factor_unset": string;
  /** A single sign-on start whose return path is over access's 512 bytes. */
  readonly "auth_bad_request.redirect_too_long": string;
  /** Any single sign-on return that failed: the callback's redirect
   *  carries the code alone, never its reason. */
  readonly auth_oidc_failed: string;
  /** A single sign-on identity no account uses, where no pending link is
   *  mounted. `place` names where the person links it. */
  readonly "oidc.not_linked": (provider: string, place: string) => string;

  readonly auth_setup_token_required: string;
  readonly auth_token_invalid: string;
  readonly auth_breach_check_unavailable: string;
  /** A refused new password; `min` and `max` are the answer's bounds. */
  readonly "auth_password_rejected.too_short": (min: number, max: number) => string;
  readonly "auth_password_rejected.too_long": (min: number, max: number) => string;
  readonly "auth_password_rejected.contains_username": string;
  readonly "auth_password_rejected.contains_forbidden_word": string;
  readonly "auth_password_rejected.common": string;
  readonly "auth_password_rejected.breached": string;
  readonly auth_password_rejected: string;
  readonly "auth_forbidden.no_usable_method": string;
  /** Setting up an authenticator app on an account with no password,
   *  from a `me()` read before the password went. */
  readonly "auth_forbidden.totp_needs_password": string;

  readonly "link.title": string;
  /** `who` is the provider's name for the person, when it sent one. */
  readonly "link.as": (provider: string, who: string | undefined) => string;
  readonly "link.existing": string;
  readonly "link.existingLine": (provider: string) => string;
  readonly "link.adminLine": string;
  readonly "link.username": string;
  readonly "link.temporary": string;
  readonly "link.submit": string;
  readonly "link.busy": string;
  readonly "link.done": string;
  readonly "link.usernameEmpty": string;
  readonly "link.temporaryEmpty": string;
  readonly "link.wrong": string;
  readonly "link.notNow": string;
  readonly "link.create": string;
  readonly "link.createLine": (provider: string) => string;
  /** This single sign-on attempt ended (`auth_not_found`): its 10 minutes
   *  passed, or a sign-in or sign-out in this browser replaced it. */
  readonly "link.expired": (provider: string) => string;
  /** A write named the identity a newer provider sign-in in this browser
   *  replaced; the page now shows the newer one. */
  readonly "link.replaced": string;
  /** Signed in, but the link flow's start was refused. */
  readonly "link.continue": string;
  /** The browser is signed in to `username`, which the identity can link to. */
  readonly "link.signedIn": (username: string) => string;
  readonly "link.direct": (username: string) => string;
  /** The signed-in link refused a sign-in older than the recent window. */
  readonly "link.notRecent": (username: string) => string;
  /** A link's place while the identity's proof is not fresh. */
  readonly "link.confirmLine": (provider: string) => string;
  readonly "link.confirm": (provider: string) => string;
  readonly "link.confirmBusy": string;
  /** A pending submit refused with `oidc_assurance`, over Confirm. */
  readonly "link.noSecondFactor": (provider: string) => string;
  /** Back from the provider with `?oidc=confirmed`: the typed values did
   *  not survive the navigation. */
  readonly "link.confirmedAgain": (provider: string) => string;
  /** Back from a confirm whose provider sign-in was another identity. */
  readonly "link.otherAccount": (provider: string) => string;
  readonly auth_username_taken: string;
  /** A single sign-on return refused the invite: used, revoked, or its
   *  name taken meanwhile. */
  readonly "auth_token_invalid.invite": string;
  readonly "auth_forbidden.provisioning_disabled": string;
  /** The admission rule refuses the identity, linked to an account or not. */
  readonly "auth_forbidden.not_admitted": string;
  readonly "auth_forbidden.single_owner": string;

  readonly "invite.title": (app: string) => string;
  readonly "invite.provider": (provider: string) => string;
  readonly "invite.providerBusy": string;
  readonly "invite.forward": string;
  readonly "invite.role": (provider: string) => string;
  readonly "invite.broken": string;
  readonly "invite.off": string;

  readonly "registration.title": (app: string) => string;
  /** Under the approval mode, over the form. */
  readonly "registration.approval": string;
  /** The way back to the sign-in screen, under every state. */
  readonly "registration.signIn": string;
  /** No way to create an account that this page can offer. */
  readonly "registration.noWay": string;
  readonly auth_registration_closed: string;
  readonly auth_registration_full: string;

  readonly "register.duplicate": string;
  readonly "register.not-discoverable": string;

  readonly "passkey.timeout": string;
  readonly "passkey.ceremony-expired": string;
  readonly "passkey.unknown-credential": string;
  readonly "passkey.verification-failed": string;
  readonly "passkey.failed": string;
  /** A page that cannot run passkeys, so it offers none. */
  readonly "passkey.untrusted": string;
  /** A ceremony the browser refused for this page, which then offers no
   *  passkey: a certificate it does not trust, or a public URL that does
   *  not fit the address. */
  readonly "passkey.refused": string;
}

const outOfTime = "The passkey request ran out of time. Try again.";

const LOCK_WAYS: Readonly<Record<LockWay, string>> = {
  "new-password": "Set a new password to turn it back on.",
  replace: "Replace it to turn it back on.",
  "change-elsewhere":
    "Change it in a browser where it still works to turn it back on, or ask the owner to reset it on the server.",
  "replace-elsewhere":
    "Replace it in a browser where it still works to turn it back on, or ask the owner to reset it on the server.",
  "recovery-code": "Next time you sign in, use your recovery code to set up a new one.",
  server: "Ask the owner to reset it on the server.",
};
const ROLE: Readonly<Record<string, string>> = { admin: "an admin", user: "a user" };
const roleOf = (role: string): string => (Object.hasOwn(ROLE, role) ? (ROLE[role] ?? role) : role);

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

/** Every kind access logs, from its docs/security-log.md and the
 *  second-factor, owner and link kinds. */
function logKind(e: LogEntryView, how: (method: string) => string): string | undefined {
  const by =
    e.method === "password" || e.method === "passkey" || e.method === "oidc"
      ? ` with ${how(e.method)}`
      : "";
  const sso = how("oidc");
  switch (e.kind) {
    case "signed_in":
      return `Signed in${by}`;
    case "stepped_up":
      return `Confirmed a recent sign-in${by}`;
    case "session_revoked": {
      const n = e.session_ids?.length ?? 1;
      if (e.detail === "signed_in_again") {
        return "Signed out by a fresh sign-in";
      }
      return n > 1 ? `Signed out ${String(n)} sessions` : "Signed out";
    }
    case "user_sessions_revoked":
      return "Signed out everywhere else";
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
    case "key_revoked":
      return "API key revoked";
    case "user_created":
      return e.role === undefined ? "Account created" : `Account created as ${roleOf(e.role)}`;
    case "user_disabled":
      return "Account turned off";
    case "user_enabled":
      return "Account turned back on";
    case "user_deleted":
      return "Account deleted";
    case "role_changed":
      return e.role === undefined ? "Role changed" : `Role changed to ${e.role}`;
    case "invite_issued":
      return e.role === undefined ? "Invite issued" : `Invite issued for ${roleOf(e.role)}`;
    case "method_locked":
      if (e.method === undefined) {
        return "Locked after failed attempts";
      }
      return `${lockOf(e.method)} turned off after too many failed attempts${
        e.trusted === true
          ? " from a known device"
          : e.trusted === false
            ? " from unknown devices"
            : ""
      }`;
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
    case "registration_expired":
      return "Waiting account removed";
    case "owner_set":
      return "Made an owner";
    case "owner_removed":
      return "No longer an owner";
    case "oidc_not_admitted":
      return `${sso} sign-in not admitted`;
    case "role_synced":
      return e.role === undefined ? `Role set by ${sso}` : `Role set by ${sso} to ${e.role}`;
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

export const defaultAccountWords: AccountWords = {
  "generic.network": "The app is not answering. Check your connection, then try again.",
  "generic.redirect":
    "The app sent this request to another address, so it was not sent on. Ask the app's admin.",
  "generic.server": "The server could not do this. Try again in a moment.",
  "generic.malformed":
    "The app could not read what was sent. Check for unusual characters, then try again.",
  "generic.mixedCredentials":
    "A script on this page sent an API key along with your sign-in, so the app refused it. Ask the app's admin.",
  "generic.retry": "Retry",
  "generic.unavailable": "The app cannot do this right now. Try again in a few seconds.",
  "form.summary": (count) => `${String(count)} fields need a fix`,
  "form.requiredLabel": "(Required)",
  "form.requiredHelp": "Required.",
  "password.show": "Show password",
  provider: "single sign-on",

  "signIn.title": "Sign in",
  "signIn.username": "Username",
  "signIn.password": "Password",
  "signIn.submit": "Sign in",
  "signIn.busy": "Signing in…",
  "signIn.done": "Signed in",
  "signIn.passkey": "Sign in with a passkey",
  "signIn.passkeyBusy": "Waiting for your passkey…",
  "signIn.provider": (provider) => `Continue with ${provider}`,
  "signIn.providerBusy": "Opening…",
  "signIn.recoveryHint": "Lost access? Ask the app's owner for a temporary password.",
  "signIn.recover": (provider) => `Recover with ${provider}`,
  "signIn.recoverBusy": "Opening…",
  "signIn.recoverLine": (provider) =>
    `With a temporary password from the app's owner, link your ${provider} sign-in to your account.`,
  "signIn.register": "Create an account",
  "signIn.off": "Sign-in is turned off. Ask the app's admin.",
  "signIn.passwordOff": "Password sign-in is turned off. Sign in another way.",
  "signIn.usernameEmpty": "Enter your username.",
  "signIn.passwordEmpty": "Enter your password.",
  "signIn.again": "You can sign in again.",
  "signIn.app": "the app",
  "signIn.temporary": "Use a temporary password",
  "signIn.ownPassword": "Use your own password",
  "signIn.temporaryLabel": "Temporary password",
  "signIn.temporaryHelp": "The app's owner gave it to you. You choose your own password next.",
  "signIn.temporaryHere":
    "A temporary password works only when the app is opened at its HTTPS hostname.",
  "auth_second_factor_required.enrol_needs_known_device":
    "Set up a second factor from a device you have signed in on before, or ask the app's owner for a temporary password.",
  "signIn.noUsableMethod": "This account cannot finish signing in to this app. Ask an admin.",
  "signIn.secondFactorApplied":
    "This app now requires a second factor. Sign in again to use or set up one.",
  auth_sso_only: "Use your organisation's sign-in.",
  "sso.only": (provider) => `Sign in with ${provider}`,
  "sso.forLinked": (provider) => `Accounts linked to ${provider} sign in with it.`,
  "sso.ownerSignIn": "Owner sign-in",
  "sso.ownerLine": "For the app's owners.",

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
  "pending.newPassword": "New password",
  "pending.save": "Save password",
  "pending.saveBusy": "Saving…",
  "pending.registerInstead": "Register a passkey instead",
  "pending.registerPasskey": "Register a passkey",
  "pending.enrol": "Set up a second factor",
  "pending.recovered": "You used your recovery code. Set up a new authenticator",
  "pending.recoveredLine": "Finishing this signs you out on every other device.",
  "pending.enrolLine": "This app asks for a second factor after your password.",
  "pending.startAgain": "Start again",
  "pending.timedOut": "This sign-in timed out. Start again.",
  "pending.unavailable":
    "Sign-in with an authenticator app is unavailable right now. Try again later, or use a passkey or your recovery code.",
  "pending.passwordOff": "Password sign-in is off in this app. Register a passkey instead.",
  "pending.waiting":
    "Your account is waiting for an administrator's approval. You can sign in once it is approved.",
  "pending.credentialSet": (method) =>
    method === "passkey"
      ? "Your passkey is registered. Sign in with it."
      : "Your new password is set. Sign in with it.",
  "pending.newPasswordEmpty": "Enter a password.",
  "pending.recoveryLocked": (passkey) =>
    passkey
      ? "Too many wrong recovery codes. Sign in with a passkey, or ask the app's owner to reset your second factor."
      : "Too many wrong recovery codes. Ask the app's owner to reset your second factor.",
  "auth_password_rejected.is_temporary_password":
    "This is the temporary password you were given. Choose your own.",

  "setup.title": (app) => `Set up ${app}`,
  "setup.token": "Setup token",
  "setup.tokenShow": "Show setup token",
  "setup.tokenHelp": "Run this on the app's host to print it:",
  "setup.username": "Username",
  "setup.usernameHelp": "Letters, digits, dots, dashes and underscores. No spaces.",
  "setup.password": "Password",
  "setup.passwordHelp": (min, max) =>
    `${String(min)} to ${String(max)} characters. A few unrelated words make a strong one.`,
  "setup.submit": "Create account",
  "setup.busy": "Creating account…",
  "setup.done": "Account created",
  "setup.passkey": "Create with a passkey",
  "setup.passkeyBusy": "Waiting for your passkey…",
  "setup.tokenEmpty": "Enter the setup token.",
  "setup.usernameEmpty": "Enter a username.",
  "setup.passwordEmpty": "Enter a password.",
  "setup.noWay": "This page cannot create the first account. Ask the app's admin.",
  "setup.offer":
    "Add a passkey to sign in without typing your password. You can also add one later.",
  "setup.offerAdd": "Add a passkey",
  "setup.offerBusy": "Waiting for your passkey…",
  "setup.offerDone": "Passkey added",
  "setup.offerSkip": "Skip",
  "setup.created": "Your account is ready.",

  "stepUp.title": "Confirm it is you",
  "stepUp.password": "Password",
  "stepUp.code": "Code",
  "stepUp.codeHelp": "Enter the 6-digit code from your authenticator app.",
  "stepUp.confirm": "Confirm",
  "stepUp.busy": "Confirming…",
  "stepUp.done": "Confirmed",
  "stepUp.cancel": "Cancel",
  "stepUp.usePassword": "Use your password",
  "stepUp.useCode": "Use your authenticator app",
  "stepUp.usePasskey": "Use a passkey",
  "stepUp.passkeyBusy": "Waiting for your passkey…",
  "stepUp.useProvider": (provider) => `Use ${provider}`,
  "stepUp.noStorage":
    "This browser tab cannot keep the action while you sign in elsewhere. Allow this site's storage, or confirm another way.",
  "stepUp.passwordEmpty": "Enter your password.",
  "stepUp.codeFormat": "Enter the 6 digits from your authenticator app.",
  "stepUp.wrong": "The password is wrong.",
  "stepUp.wrongOrLocked":
    "The password is wrong, or it was turned off in this browser after many failed attempts.",
  "stepUp.passwordOff": "Password sign-in is turned off. Confirm it is you another way.",
  "stepUp.secondFactorHeld": "Step up with your code or passkey.",
  "stepUp.fullSignIn":
    "A code from your authenticator app is not enough for this. Confirm it is you another way.",
  "stepUp.fullSignInNone":
    "A code from your authenticator app is not enough for this. Sign out, then sign in again to do it.",
  "stepUp.none":
    "Nothing on this account can confirm it is you here. Sign out, then sign in again.",
  "stepUp.https": "Confirming it is you needs HTTPS. Open the app over HTTPS to do this.",
  "stepUp.again": "You can try again.",
  "stepUp.returned": "Identity confirmed.",
  "stepUp.reopen": (label) => `Continue: ${label}`,

  "auth_code_invalid.code_invalid": "That code is not right.",
  "auth_code_invalid.code_reused":
    "That code was already used. Wait for the next one. If you did not just sign in elsewhere, someone else may have, and you should change your password.",
  "auth_code_invalid.method_locked": (passkey) =>
    passkey
      ? "Too many wrong codes. Sign in with a passkey, or ask the app's owner to reset your authenticator app."
      : "Too many wrong codes. Ask the app's owner to reset your authenticator app.",
  auth_totp_disabled: "Authenticator apps were just turned off in this app.",
  auth_second_factor_unavailable:
    "Codes from an authenticator app cannot be checked right now. Try again later, or confirm it is you another way.",

  "plain.needed": "This app needs HTTPS.",
  "plain.open": (app) => `Open ${app} over HTTPS`,
  "plain.reopen": "Then open the link you were sent again, with https:// in place of http://.",
  "plain.hours": (n) => (n === 1 ? "1 hour" : `${String(n)} hours`),
  "plain.minutes": (n) => (n === 1 ? "1 minute" : `${String(n)} minutes`),

  "security.signedIn": (who, how, when) =>
    when === undefined
      ? `Signed in as ${who} with ${how}. Sign-in time unknown.`
      : `Signed in as ${who} with ${how} at ${when}.`,
  "security.confirmed": (when) => `Last confirmed at ${when}.`,
  "security.method": (method, provider) => {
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
  "security.recent": "This change needs a recent sign-in.",

  "profile.title": "Profile",
  "profile.username": "Username",
  "profile.displayName": "Display name",
  "profile.save": "Save profile",
  "profile.busy": "Saving…",
  "profile.done": "Saved",
  "auth_bad_request.display_name_disallowed_character":
    "Some characters cannot be used in a name, such as emoji made of several symbols.",
  "auth_bad_request.display_name_too_long": "Use at most 128 characters.",

  "methods.title": "Sign-in methods",
  "methods.method": "Method",
  "methods.state": "State",
  "methods.actions": "Actions",
  "table.scroll": (title) => `${title}, table`,
  "methods.actionsFor": (name) => `Actions for ${name}`,
  "methods.set": "Set",
  "methods.notSet": "Not set",
  "methods.locked": "Turned off",
  "methods.lockedLine": (method, way) =>
    `${method} was turned off after many failed attempts.${way === undefined ? "" : ` ${LOCK_WAYS[way]}`}`,
  "methods.ssoOnly": (provider) => `${provider} manages how you sign in.`,

  "password.title": "Password",
  "password.change": "Change password…",
  "password.changeShort": "Change…",
  "password.set": "Set a password…",
  "password.setShort": "Set…",
  "password.remove": "Remove password…",
  "password.changeTitle": "Change password",
  "password.setTitle": "Set a password",
  "password.current": "Current password",
  "password.new": "New password",
  "password.newHelp": (min, max) =>
    `${String(min)} to ${String(max)} characters. A few unrelated words make a strong one.`,
  "password.save": "Save password",
  "password.busy": "Saving…",
  "password.done": "Saved",
  "password.currentEmpty": "Enter your current password.",
  "password.newEmpty": "Enter a new password.",
  "password.wrong": "The current password is wrong.",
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
  auth_last_method: "Add a passkey or link single sign-on before you remove this.",
  "auth_last_method.last_second_factor":
    "This app requires a second factor. Set up another one before you remove this.",
  "auth_last_method.owner_needs_break_glass": (method) =>
    method === "password"
      ? "As an owner, you sign in with your password while the app's proxy is down, so it stays."
      : "As an owner, you sign in with your password and authenticator app while the app's proxy is down. Get a new recovery code before you remove it.",

  "passkeys.title": "Passkeys",
  "passkeys.count": (n) => (n === 1 ? "1 passkey" : `${String(n)} passkeys`),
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
  "passkeys.unnamed": "Unnamed passkey",
  "passkeys.rename": "Rename…",
  "passkeys.renameLabel": (name) => `Rename ${name}`,
  "passkeys.remove": "Remove…",
  "passkeys.removeLabel": (name) => `Remove ${name}`,
  "passkeys.removeQuestion": (name) => `Remove ${name}?`,
  "passkeys.removeSentence": "You can no longer sign in with it.",
  "passkeys.removeAnswer": "Remove passkey",
  "passkeys.removed": (name) => `${name} removed.`,
  "passkeys.second": "Add a second passkey in case you lose this one.",
  "passkeys.recentAdd": "Adding a passkey needs a recent sign-in.",
  "passkeys.recentRemove": "Removing a passkey needs a recent sign-in.",

  "rename.empty": "Give it a name.",
  "rename.tooLong": (max) => `Use at most ${String(max)} characters.`,
  "auth_bad_request.label_disallowed_character":
    "Some characters cannot be used in a name, such as emoji made of several symbols.",

  "totp.title": "Authenticator app",
  "totp.since": (date) => `Set up ${date}`,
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
  "proof.usePasskey": "Use a passkey",
  "proof.passkeyBusy": "Waiting for your passkey…",

  "shown.warning": "Copy it now. It will not be shown again.",
  "shown.copy": "Copy",
  "shown.copied": "Copied",
  "shown.download": "Download",
  "shown.done": "Done",

  "oidc.title": "Single sign-on",
  "oidc.linkedTo": (provider) => `Linked to ${provider}`,
  "oidc.notLinked": "Not linked",
  "oidc.link": (provider) => `Link ${provider}`,
  "oidc.linkBusy": "Opening…",
  "oidc.unlink": "Unlink…",
  "oidc.unlinkLabel": (provider) => `Unlink ${provider}…`,
  "oidc.unlinkQuestion": (provider) => `Unlink ${provider}?`,
  "oidc.unlinkSentence": (provider) => `You will no longer sign in here with ${provider}.`,
  "oidc.unlinkAnswer": "Unlink",
  "oidc.unlinked": (provider) => `${provider} is unlinked.`,
  "oidc.linked": (provider) => `${provider} is linked. You can sign in with it.`,
  "oidc.linkRecent": (provider) =>
    `Linking ${provider} needs a recent sign-in. Choose Link ${provider} again to confirm it is you.`,
  "oidc.sessionRequired":
    "Someone signed in on this browser before single sign-on finished, so nothing changed. Try again.",
  "oidc.otherAccount": (provider) =>
    `${provider} signed in a different account from the one linked to yours. Sign out of ${provider}, then try again.`,
  "oidc.noSecondFactor": (provider) =>
    `${provider} did not report a second factor for this sign-in, and this app requires one. Try again, and use your second factor at ${provider}.`,
  "oidc.identityTaken": (provider) =>
    `This ${provider} account already signs in to an account here. Sign in with ${provider} instead.`,
  auth_identity_taken: "That identity is linked to another account.",
  auth_already_linked: "Your account already has a single sign-on identity. Unlink it first.",

  "arrived.session-ended": "Your session ended. Sign in to continue.",
  "arrived.setup-complete": "Setup is already done. Sign in.",
  "arrived.password-set": "Password set. Sign in with it.",
  "arrived.signed-out": "You signed out.",

  "sessions.title": "Sessions",
  "sessions.device": "Device",
  "sessions.method": "Signed in with",
  "sessions.signedIn": "Signed in",
  "sessions.signedInUnknown": "Unknown",
  "sessions.confirmed": "Last confirmed",
  "sessions.lastActive": "Last active",
  "sessions.address": "Address",
  "sessions.this": "This device",
  "sessions.unknownDevice": "A browser",
  "sessions.browserOn": (browser, system) => `${browser} on ${system}`,
  "sessions.rename": "Rename…",
  "sessions.renameLabel": (name) => `Rename ${name}`,
  "sessions.signOut": "Sign out",
  "sessions.signOutLabel": (name) => `Sign out ${name}`,
  "sessions.signedOut": (name) => `${name} is signed out.`,
  "sessions.others": "Sign out everywhere else…",
  "sessions.othersQuestion": "Sign out everywhere else?",
  "sessions.othersSentence": "Every other device signed in as you is signed out. This one stays.",
  "sessions.othersAnswer": (n) =>
    n === 1 ? "Sign out 1 other session" : `Sign out ${String(n)} other sessions`,
  "sessions.othersBusy": "Signing out…",
  "sessions.othersDone": "Every other session is signed out.",

  "keys.title": "API keys",
  "keys.label": "Label",
  "keys.key": "Key",
  "keys.scopes": "Scopes",
  "keys.expires": "Expires",
  "keys.lastUsed": "Last used",
  "keys.state": "State",
  "keys.never": "Never",
  "keys.notUsed": "Not yet",
  "keys.unnamed": "Unnamed key",
  "keys.noScope": "None",
  "keys.mintedBy": (label) => `Minted by ${label}`,
  "keys.revokedParent": (id) => `revoked key ${String(id)}`,
  "keys.active": "Active",
  "keys.retiring": (time) => `Retiring until ${time}`,
  "keys.retiringLine": (time) =>
    `The old key works until this machine first uses the new one, or until ${time}.`,
  "keys.expired": (date) => `Expired ${date}`,
  "keys.empty": "No API keys yet.",
  "keys.create": "Create key…",
  "keys.createTitle": "Create an API key",
  "keys.labelHelp": "Name what will use it, such as backup script.",
  "keys.level": "Access level",
  "keys.noLevel": "No level",
  "keys.permissions": "Extra permissions",
  "keys.scopeNeeded": "Choose a level or a permission.",
  "keys.levelNeeded": "Choose a level.",
  "keys.expiresIn": "Expires",
  "keys.days": (n) => `In ${String(n)} days`,
  "keys.createSubmit": "Create key",
  "keys.createBusy": "Creating…",
  "keys.created": (label) => `${label} is ready to use.`,
  "keys.labelEmpty": "Give the key a name.",
  "keys.recent": "Creating a key needs a recent sign-in.",
  "keys.createdTitle": (label) => `New key for ${label}`,
  "keys.secret": "API key",
  "keys.rename": "Rename…",
  "keys.renameLabel": (label) => `Rename ${label}`,
  "keys.rotate": "Rotate…",
  "keys.rotateLabel": (label) => `Rotate ${label}…`,
  "keys.rotateQuestion": (label) => `Rotate ${label}?`,
  "keys.rotateSentence": (overlap) =>
    `A new secret replaces the current one, shown once. The current secret keeps working until this machine first uses the new one, or for ${overlap}.`,
  "keys.rotateAgain": "The secret from the last rotation stops working at once.",
  "keys.rotateLeaked": "Lost or leaked? Revoke it instead.",
  "keys.rotateAnswer": "Rotate key",
  "keys.rotateBusy": "Rotating…",
  "keys.rotateRecent": "Rotating a key needs a recent sign-in.",
  "keys.rotatedTitle": (label) => `New secret for ${label}`,
  "keys.rotatedLine": (time) =>
    `The old secret stops working at ${time}, or as soon as the new one is used.`,
  "keys.overlap": "1 hour",
  "keys.revoke": "Revoke…",
  "keys.revokeLabel": (label) => `Revoke ${label}…`,
  "keys.revokeQuestion": (label, minted) =>
    minted === 0
      ? `Revoke ${label}?`
      : `Revoke ${label} and the ${minted === 1 ? "key" : `${String(minted)} keys`} it minted?`,
  "keys.revokeSentence":
    "Anything using it stops working at once, both its current and its previous secret.",
  "keys.revokeAnswer": "Revoke key",
  "keys.revokeRecent": "Revoking a key needs a recent sign-in.",
  "keys.revoked": (label) => `${label} is revoked.`,
  "keys.gone": "This key is gone.",
  "keys.expiredRefused": "This key has expired. Revoke it, or create a new one.",
  "keys.signInAgain": "Your sign-in did not check out. Sign in again, then try once more.",
  "keys.everyTitle": "Every API key",
  "keys.noneAnywhere": "Nobody has an API key yet.",
  "keys.owner": "Belongs to",
  "keys.invites": "Live invites",
  "keys.bySession": "Made in a signed-in session",
  "keys.reached": "People it reached",
  "keys.reachedKey": (label) => `, ${label}`,
  "keys.reachedBy": (label) => `Show the people ${label} reached`,
  "keys.invitesOf": (label, count) =>
    `${count === 1 ? "1 live invite" : `${String(count)} live invites`} from ${label} and the keys it minted`,
  "keys.inviteLine": ({ purpose, username, role, made, until }) =>
    `${purpose === "setup" ? "Setup link" : purpose === "invite" ? "Invite" : purpose}${
      username === undefined ? "" : ` for ${username}`
    }${
      role === undefined
        ? ""
        : ` as ${role === "admin" ? "Admin" : role === "user" ? "User" : role}`
    }, made ${made}, works until ${until}`,
  "keys.revokeAnySentence": (minted, invites) => {
    const many = minted > 0;
    return [
      `Anything using ${many ? "them" : "it"} stops working at once, current and previous secrets alike.`,
      ...(invites === 0
        ? []
        : [
            `${many ? "Their" : "Its"} ${invites === 1 ? "unused invite stops" : `${String(invites)} unused invites stop`} working too.`,
          ]),
      `People ${many ? "they" : "it"} added or changed stay, with any password a key set: disable them in the users list, or have the owner issue a temporary password on the server.`,
    ].join(" ");
  },
  "users.title": "Users",
  "users.person": "Person",
  "users.role": "Role",
  "users.signIn": "Signs in with",
  "users.state": "State",
  "users.roleOf": (role) => (role === "admin" ? "Admin" : role === "user" ? "User" : role),
  "users.fromProvider": "from the identity provider",
  "users.owner": "Owner",
  "users.you": "You",
  "users.enabled": "Enabled",
  "users.disabled": "Disabled",
  "users.waiting": "Waiting for approval",
  "users.ways": ({ password, passkeys, totp, oidc }) => {
    const ways = [
      ...(password ? ["Password"] : []),
      ...(passkeys === 0 ? [] : [passkeys === 1 ? "1 passkey" : `${String(passkeys)} passkeys`]),
      ...(totp ? ["Authenticator app"] : []),
      ...(oidc === undefined ? [] : [oidc]),
    ];
    return ways.length === 0 ? "No way in yet" : ways.join(", ");
  },
  "users.temporaryUntil": (until) => `Temporary password until ${until}`,
  "users.dormant": "Local sign-in dormant",
  "users.forbidden": "Only an administrator can see the users.",
  "users.recent": "Changing people needs a recent sign-in.",
  "users.gone": "This person is gone.",
  "users.approve": "Approve",
  "users.approveLabel": (name) => `Approve ${name}`,
  "users.approved": (name) => `${name} can sign in now.`,
  "users.edit": "Edit…",
  "users.editTitle": (name) => `Edit ${name}`,
  "users.editSubmit": "Save",
  "users.editBusy": "Saving…",
  "users.canSignIn": "Can sign in",
  "users.roleSynced": "The identity provider sets the role again at their next sign-in.",
  "users.saved": (name) => `${name} is saved.`,
  "users.lasts": "Works for",
  "users.hours": (hours) =>
    hours % 24 === 0 && hours > 24
      ? `${String(hours / 24)} days`
      : hours === 1
        ? "1 hour"
        : `${String(hours)} hours`,
  "users.makeOwner": "Make owner",
  "users.makeOwnerTitle": (name) => `Make ${name} an owner?`,
  "users.makeOwnerSentence":
    "An owner is always an admin, keeps their own sign-in under every single sign-on rule, and only an owner can change them.",
  "users.removeOwner": "Remove owner",
  "users.removeOwnerTitle": (name) => `Remove ${name} as an owner?`,
  "users.removeOwnerSentence": "They stay an admin.",
  "users.ownerDone": (name, owner) =>
    owner ? `${name} is an owner.` : `${name} is no longer an owner.`,
  "users.unlink": "Unlink single sign-on…",
  "users.unlinkTitle": (name, provider) => `Unlink ${name} from ${provider}?`,
  "users.unlinkNext": (name, next) =>
    next === "own"
      ? `It signs them out everywhere. ${name} then signs in with their own password or passkey.`
      : next === "temporary"
        ? `It signs them out everywhere. ${name} then signs in with their temporary password.`
        : next === "admin-link"
          ? `It signs them out everywhere. ${name} then signs in only by linking single sign-on with their temporary password.`
          : `It works only while ${name} keeps another way to sign in. The owner replaces a link on the server.`,
  "users.unlinkAnswer": "Unlink",
  "users.unlinked": (name, provider) => `${name} is unlinked from ${provider}.`,
  "users.delete": "Delete…",
  "users.deleteTitle": (name) => `Delete ${name}?`,
  "users.deleteSentence": "Their account goes for good, and nothing signed in as them works.",
  "users.deleteAnswer": "Delete user",
  "users.deleted": (name) => `${name} is deleted.`,
  "users.add": "Add user…",
  "users.addTitle": "Add a user",
  "users.addSentence": (invites) =>
    `The account has no way to sign in until the owner issues it a temporary password on the server.${invites ? " To let the person choose their own password, invite them instead." : ""}`,
  "users.username": "Username",
  "users.addSubmit": "Add user",
  "users.addBusy": "Adding…",
  "users.added": (name) => `${name} is added.`,
  "users.onServer": (owner) =>
    owner
      ? "To issue a temporary password, reset a second factor or replace a single sign-on link, use the app's admin socket on the server."
      : "To issue a temporary password, reset a second factor or replace a single sign-on link, ask the owner to reset the account on the server.",
  "users.lastMethod":
    "This account would have no way to sign in. The owner replaces its link on the server.",
  "users.breakGlassYou":
    "Add a password and, where the app requires a second factor, an authenticator app, so you can sign in while the proxy is down. Until then, a temporary password issued on the server's admin socket gets you in.",
  "users.noBreakGlass":
    "No sign-in while the proxy is down: needs a temporary password from the server",
  "users.invite": "Invite…",
  "users.inviteTitle": "Invite someone",
  "users.inviteSentence":
    "The link lets one person make the account with this name and role. Send it only to them.",
  "users.inviteSubmit": "Make the link",
  "users.inviteBusy": "Making…",
  "users.inviteShown": "Invite link",
  "users.inviteLabel": "Invite link",
  "users.inviteLine": (until) =>
    `Send this link to the person you invite. It works once, until ${until}.`,
  "users.inviteLineUntimed": "Send this link to the person you invite. It works once.",
  "users.invited": (username) => `The invite link for ${username} is made.`,
  "users.through": "Through key",
  "users.keyPath": (name) => `Keys that last acted on ${name}`,
  "users.keyName": (id) => `key ${String(id)}`,
  "users.reachedTitle": (label) => `Users reached through ${label}`,
  "users.showAll": "Show all users",
  "users.reachedNone": "No one was reached through this key.",
  "invites.title": "Waiting invites",
  "invites.kind": "Kind",
  "invites.account": "Account",
  "invites.made": "Made",
  "invites.until": "Works until",
  "invites.by": "Made by",
  "invites.purpose": (purpose) =>
    purpose === "invite" ? "Invite" : purpose === "setup" ? "Setup link" : purpose,
  "invites.byKey": (label) => `Key ${label}`,
  "invites.bySession": "A signed-in admin",
  "invites.empty": "No invite is waiting.",
  "auth_forbidden.owner_target": "Only an owner can change an owner.",
  "auth_forbidden.owner_role": "An owner is always an admin. Remove them as an owner first.",
  "auth_forbidden.owner_needs_break_glass":
    "An owner needs a password, with an authenticator app or a recovery code when the app requires a second factor.",
  "auth_forbidden.last_owner": "This is the last owner. Make someone else an owner first.",
  "settings.title": "Single sign-on",
  "settings.help": "Owners keep their own password and passkeys under every choice.",
  "settings.mode": (provider) => `How people sign in with ${provider}`,
  "settings.modeOf": modeOf,
  "settings.modeLine": (mode, provider) =>
    mode === "alongside"
      ? `A person linked to ${provider} signs in with it, or with their own password or passkey.`
      : mode === "for_linked"
        ? `A person linked to ${provider} signs in only with it. Their own password and passkeys rest, and come back under Alongside.`
        : mode === "only"
          ? `Everyone signs in with ${provider}. A person not linked yet links once, with a temporary password from the owner.`
          : "",
  "settings.recent": "Changing how people sign in needs a recent sign-in.",
  "settings.checking": "Checking who this changes…",
  "settings.changes": (label) => `Choosing ${label}:`,
  "settings.lockedOut": (n) =>
    n === 1
      ? "1 account is not linked yet and could not sign in"
      : `${String(n)} accounts are not linked yet and could not sign in`,
  "settings.dormant": (n) =>
    n === 1
      ? "1 account's local sign-in turns dormant"
      : `${String(n)} accounts' local sign-in turns dormant`,
  "settings.restored": (n) =>
    n === 1
      ? "1 account gets its local sign-in back"
      : `${String(n)} accounts get their local sign-in back`,
  "settings.withdrawn": (n) =>
    n === 1
      ? "1 temporary password is withdrawn"
      : `${String(n)} temporary passwords are withdrawn`,
  "settings.noChange": "Nobody's sign-in changes.",
  "settings.apply": "Apply",
  "settings.applyBusy": "Applying…",
  "settings.applyDone": "Applied",
  "settings.applied": (label) => `${label} is on.`,
  "settings.needsOidc": "Set up single sign-on first.",
  "settings.multiFactorUnset":
    "Single sign-on is off: the app requires a second factor, and its settings name no multi-factor claim from the identity provider. Set that claim, or turn off Require a second factor.",
  "settings.needsBreakGlass":
    "Add a password to your own account first, with an authenticator app or a recovery code when the app requires a second factor.",
  "auth_forbidden.registration_enabled":
    "Turn off sign-ups first. Under single sign-on only, people join through the identity provider.",
  "auth_forbidden.not_owner": "Only an owner can change this.",
  "settings.totp": "Authenticator app",
  "settings.totpLine":
    "People can add an authenticator app for a code at sign-in. Turned off, each person's app is kept and works again once it is back on.",
  "settings.requireSecondFactor": "Require a second factor",
  "settings.requireSecondFactorLine":
    "Everyone who signs in with a password also needs an authenticator app or a passkey.",
  "settings.requireSecondFactorEnds":
    "Turning it on signs out at once everyone who signed in with a password alone, or by single sign-on without a second factor. Turning it off again signs none of them back in.",
  "settings.multiFactorClaim":
    "With a second factor required, single sign-on needs the identity provider's multi-factor claim. Set that claim first.",
  "settings.noWayToEnrol":
    "Turn on authenticator apps or passkeys first, or turn off Require a second factor.",
  "auth_second_factor_required.enable_without_second_factor":
    "Set up your own second factor first.",
  "log.title": "Security log",
  "log.help": "Failed sign-ins are not recorded.",
  "log.when": "When",
  "log.what": "What",
  "log.account": "Account",
  "log.who": "Who",
  "log.where": "From where",
  "log.type": "Type",
  "log.classOf": (c) => (c === "change" ? "Change" : c === "session" ? "Session" : c),
  "log.kind": logKind,
  "log.you": "You",
  "log.person": (id) => `Person ${String(id)}`,
  "log.key": (label) => (label === undefined || label === "" ? "A key" : `Key ${label}`),
  "log.outOfBand": () => "The app's own command",
  "log.nobody": "The app",
  "log.counts": (changes, sessions) =>
    `The log holds ${changes} changes and ${sessions} session entries.`,
  "log.evicted": (count) => `${count} older entries were removed.`,
  "log.filterKind": "Kind",
  "log.everyKind": "Every kind",
  "log.appKinds": "This app",
  "log.groupOf": (c) => (c === "change" ? "Changes" : c === "session" ? "Sessions" : c),
  "log.filterPerson": "Account",
  "log.everyone": "Everyone",
  "log.order": "Order",
  "log.newestFirst": "Newest first",
  "log.oldestFirst": "Oldest first",
  "log.pages": "Pages of the security log",
  "log.newer": "Newer",
  "log.older": "Older",
  "log.earlier": "Earlier",
  "log.later": "Later",
  "log.range": (from, to) => `${from} to ${to}`,
  "log.empty": "Nothing has happened yet.",
  "log.emptyFiltered": "Nothing matches these filters.",
  "log.clear": "Clear filters",
  "log.arrived": (n) => (n === 1 ? "1 new entry" : `${String(n)} new entries`),
  "log.forbidden": "Only an administrator can read the security log.",
  "log.unknownKind": "This app does not record that kind of entry.",
  "log.badPage": "This address does not name a page of the log.",
  "log.newest": "Show the newest",
  auth_key_label_taken: (label) => `You already have a key named ${label}.`,
  auth_unknown_scope: (scope) =>
    scope === undefined ? "This app has no such scope." : `This app has no scope named ${scope}.`,
  auth_body_too_large: "That was too long to send. Shorten it and try again.",
  auth_forbidden: "This is not allowed.",
  person_required: "Only a person's signed-in session can do this, not an API key.",

  auth_invalid_credentials: "The username or password is wrong.",
  auth_rate_limited: (time) => `Too many attempts. Try again in ${time}.`,
  "auth_rate_limited.later": "Too many attempts. Try again in a moment.",
  auth_busy: "The server is busy. Try again in a moment.",
  auth_unavailable: "Sign-in is unavailable right now. Try again in a few seconds.",
  auth_username_invalid: "Use letters, digits, dots, dashes and underscores.",
  "auth_username_invalid.empty": "Enter your username.",
  "auth_username_invalid.disallowed_character":
    "This username contains a character that cannot be used.",
  auth_origin_refused:
    "Passkeys do not work at this address. Open the app at its usual address, or ask its admin to check its public URL.",
  auth_oidc_unavailable:
    "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
  "auth_oidc_unavailable.oidc_multi_factor_unset":
    "Single sign-on is off: this app requires a second factor, and its admin has not set how the identity provider reports one. Sign in another way.",
  "auth_bad_request.redirect_too_long":
    "This page's address is too long for single sign-on to return to. Open the app's home page and sign in from there.",
  auth_oidc_failed: "Single sign-on did not finish. Try again, or sign in another way.",
  "oidc.not_linked": (provider, place) =>
    `This ${provider} identity is not linked to an account here. Sign in another way, then link it in ${place}.`,

  auth_setup_token_required: "Enter the setup token.",
  auth_token_invalid: "That setup token does not work. Make a new one with the command above.",
  auth_breach_check_unavailable:
    "The password check is not answering. Try again in a moment. Your password can stay as it is.",
  "auth_password_rejected.too_short": (min, max) =>
    `Use ${String(min)} to ${String(max)} characters.`,
  "auth_password_rejected.too_long": (min, max) =>
    `Use ${String(min)} to ${String(max)} characters.`,
  "auth_password_rejected.contains_username": "Leave your username out of the password.",
  "auth_password_rejected.contains_forbidden_word":
    'Leave the app\'s name and words like "password" out of it.',
  "auth_password_rejected.common": "That password is too common. Choose another.",
  "auth_password_rejected.breached": "That password has appeared in a data breach. Choose another.",
  auth_password_rejected: "Choose another password.",
  "auth_forbidden.no_usable_method":
    "This app allows no second factor this account can set up. Ask an administrator.",
  "auth_forbidden.totp_needs_password":
    "Set a password first: an authenticator app protects password sign-in.",

  "link.title": "Link this identity",
  "link.as": (provider, who) =>
    who === undefined
      ? `You signed in with ${provider}.`
      : `You signed in with ${provider} as ${who}.`,
  "link.existing": "Link to an existing account",
  "link.existingLine": (provider) =>
    `Sign in to that account here, then sign in with ${provider} once more to link it.`,
  "link.adminLine":
    "Enter the account's username and the temporary password the app's owner gave you.",
  "link.username": "Username",
  "link.temporary": "Temporary password",
  "link.submit": "Link account",
  "link.busy": "Linking…",
  "link.done": "Linked",
  "link.usernameEmpty": "Enter a username.",
  "link.temporaryEmpty": "Enter the temporary password.",
  "link.wrong": "The username or temporary password is wrong.",
  "link.notNow":
    "This way of linking is not available now. Sign in to the account and link from it.",
  "link.create": "Create a new account",
  "link.createLine": (provider) => `A new account here, signing in with ${provider}.`,
  "link.expired": (provider) =>
    `Your sign-in with ${provider} ended: it timed out, or a newer sign-in in this browser replaced it. Sign in again.`,
  "link.replaced": "This sign-in was replaced by a newer one.",
  "link.continue": "Continue",
  "link.signedIn": (username) => `You are signed in here as ${username}.`,
  "link.direct": (username) => `Link to ${username}`,
  "link.notRecent": (username) =>
    `Your sign-in as ${username} is too old to link this identity directly.`,
  "link.confirmLine": (provider) =>
    `Linking needs a new sign-in with ${provider} first, to confirm this identity is yours.`,
  "link.confirm": (provider) => `Confirm with ${provider}`,
  "link.confirmBusy": "Confirming…",
  "link.noSecondFactor": (provider) =>
    `${provider} did not report a second factor for this sign-in, and this app requires one. Confirm with ${provider}, and use your second factor there.`,
  "link.confirmedAgain": (provider) =>
    `${provider} confirmed this identity. Fill in the form again and send it.`,
  "link.otherAccount": (provider) =>
    `${provider} signed in a different account from the one waiting to be linked.`,
  auth_username_taken: "That username is taken. Choose another.",
  "auth_token_invalid.invite": "This invite no longer works. Ask whoever sent it for a new one.",
  "auth_forbidden.provisioning_disabled":
    "New accounts by single sign-on are turned off. Ask an administrator.",
  "auth_forbidden.not_admitted": "This app does not admit this account. Ask an administrator.",
  "auth_forbidden.single_owner": "This app has one owner and takes no invites.",

  "invite.title": (app) => `Join ${app}`,
  "invite.provider": (provider) => `Accept with ${provider}`,
  "invite.providerBusy": "Opening…",
  "invite.forward": "This invite is for you alone. Do not forward it.",
  "invite.role": (provider) => `Your role comes from ${provider} after your first sign-in.`,
  "invite.broken": "This invite link does not work. Ask whoever sent it for a new one.",
  "invite.off": "This invite cannot be accepted here. Ask whoever sent it.",

  "registration.title": (app) => `Create your ${app} account`,
  "registration.approval":
    "An administrator approves each new account. You can sign in once yours is approved.",
  "registration.signIn": "Back to sign-in",
  "registration.noWay": "This page cannot create an account. Ask an administrator.",
  auth_registration_closed:
    "This app is not taking new accounts. Ask an administrator for an invite.",
  auth_registration_full: "Too many new accounts are waiting for approval. Try again later.",

  "register.duplicate": "That passkey is already on your account.",
  "register.not-discoverable":
    "That authenticator cannot keep a passkey for this app. Try another one.",

  "passkey.timeout": outOfTime,
  "passkey.ceremony-expired": outOfTime,
  "passkey.unknown-credential":
    "That passkey is not registered here. Try another one, or sign in another way.",
  "passkey.verification-failed": "That passkey could not be checked. Try again.",
  "passkey.failed": "The passkey request did not finish. Try again, or sign in another way.",
  "passkey.untrusted":
    "Passkeys work only when the app is opened at its HTTPS hostname, so this page does not offer them.",
  "passkey.refused":
    "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate.",
};

/** The defaults with `overrides` on top. */
export function wordsOf(overrides: Partial<AccountWords> = {}): AccountWords {
  return { ...defaultAccountWords, ...overrides };
}
