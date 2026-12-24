/**
 * words.account.en.ts: every sentence of the page of one's own account, in
 * English, which is the source of all other languages.
 * @module
 */

export const accountEnglish = {
  "own.title": "Your account",
  "own.who": "Signed in as {name}",
  "own.who_admin": "Signed in as {name}, an admin",
  "own.sign_out": "Sign out",
  "own.how": "How you sign in",
  "own.change": "Change",
  "own.add": "Add",
  "own.replace": "Replace",
  "own.remove": "Remove",
  "own.make_new": "Make a new one",
  "own.is_set": "Set up",
  "own.is_not_set": "Not set up",
  "own.password_change": "Change your password",
  "own.password_go": "Change password",
  "own.changes_sign_out": "It signs you out everywhere else.",
  "own.password_changed": "Your password is changed.",
  "own.app": "Authenticator app",
  "own.app_help": "It shows a new code every half minute.",
  "own.app_add": "Add an authenticator app",
  "own.app_remove": "Remove the authenticator app?",
  "own.app_remove_why": "You then need a passkey to sign in. It signs you out everywhere else.",
  "own.app_removed": "The authenticator app is removed.",
  "own.saved_help":
    "With your password, it lets you in when your phone is gone. A new one replaces the one you have.",
  "own.service_help": "The login service many of your apps may share.", // under its name
  "own.connect": "Connect",
  "own.disconnect": "Disconnect",
  "own.connected": "Connected",
  "own.not_connected": "Not connected",
  "own.service_end": "Disconnect {service}?",
  "own.service_end_why": "You then sign in with your password or a passkey.",
  "own.service_ended": "Disconnected.",

  "own.passkeys": "Passkeys",
  "own.passkeys_help":
    "A passkey signs you in with your fingerprint, face or screen lock, with no password.",
  "own.passkey_add": "Add this device",
  "own.passkey_added": "The passkey is added.",
  "own.passkey_remove": "Remove this passkey?",
  "own.passkey_remove_why": "{name} then no longer signs you in. It signs you out everywhere else.",
  "own.passkey_removed": "The passkey is removed.",
  "own.made": "Added {time}",
  "own.never_used": "Never used",

  "own.where": "Where you are signed in",
  "own.browser": "{browser} on {system}", // Firefox on Windows
  "own.unknown_browser": "Unknown browser",
  "own.no_address": "Address not known",
  "own.this_one": "This one",
  "own.sign_out_others": "Sign out everywhere else",
  "own.signed_out_there": "Signed out.",

  "own.keys": "Your keys",
  "own.keys_help": "A key lets a program or an agent use this app in your name.",
  "own.key": "Key",
  "own.key_facts": "{hint} · {count, plural, one {may do # thing} other {may do # things}}",
  "own.asleep": "Asleep", // since the accounts were brought back from a copy
  "own.withdraw": "Withdraw",
  "own.key_withdraw": "Withdraw this key?",
  "own.key_withdraw_why": "What uses {name} stops working at once, and so do keys made with it.",
  "own.key_withdrawn": "The key is withdrawn.",
  "own.key_make": "Make a key",
  "own.key_name": "Name",
  "own.key_name_help": "What will use it, such as a script or an agent.",
  "own.key_ends": "Ends",
  "own.key_never": "Never",
  "own.key_days": "{days, plural, one {In # day} other {In # days}}",
  "own.key_may": "It may",
  "own.key_grave": "What can do harm",
  "own.key_grave_help":
    "A key that may do one of these works only over https. Give it no more than it needs.",
  "own.key_made": "Your new key",
  "own.key_made_help": "It is shown only now. Copy it to where it will be used.",

  "may.people.read": "See who has an account and what they may do",
  "may.people.manage": "Add, change, switch off and remove people",
  "may.people.recover": "Give somebody a code when they have lost their password or second step",
  "may.people.admins": "Give others what can do harm, and change people who have it",
  "may.keys.make": "Make keys of their own",
  "may.keys.manage": "See and withdraw everybody's keys",
  "may.signin.settings": "Change how people sign in",
  "may.log.read": "Read the security log",
} as const;
