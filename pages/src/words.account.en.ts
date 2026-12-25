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
  "own.key_grave_help":
    "A key that may do one of these works only over https. Give it no more than it needs.",
  "own.key_made": "Your new key",
  "key.is_off": "Switched off",
  "key.whose": "Belongs to {name}",
  "key.from": "made with the key {name}",
  "key.another": "of somebody else",
  "key.not_mine":
    "This key is not yours, so you can only take something away from it. To give it more, take it over below.",
  "key.off": "Switched off",
  "key.off_help":
    "What uses it is refused until you switch it on again, and so are keys made with it.",
  "key.may": "What it may do",
  "key.first_grave":
    "With the first of what can do harm the key gets a new secret, because the old one could be sent without encryption. What is taken away is also taken from keys made with it.",
  "key.secrets": "Its secret",
  "key.secrets_help":
    "The secret is what a program sends. The app keeps no copy, so it can be shown only when it is new.",
  "key.used": "last used {time}",
  "key.used_from": "last used {time} from {from}",
  "key.ends_at": "ends {time}",
  "key.secret_of": "The new secret of {name}",
  "key.new_secret": "Give it a new secret",
  "key.new_secret_ask": "Give {name} a new secret?",
  "key.new_secret_why": "Its name and what it may do stay as they are.",
  "key.keep_old": "Let the present one work for one more day",
  "key.keep_old_help":
    "So nothing stops while you change it. Untick this when somebody else may know it.",
  "key.with_that_one": "With the key it was made with",
  "key.unused_secret":
    "The newest secret was never used. With another one, the older one, which may still be at work, ends at once.",
  "key.answer_lost":
    "The answer got lost, so nobody has seen a new secret. If one stands below as new, the older one works until the time beside it: make another one in peace, then change the program at once.",
  "key.others":
    "{count, plural, one {# key that was made with it comes along and keeps its present secret} other {# keys that were made with it come along and keep their present secrets}}. Give those new secrets too, if somebody may know them.",
  "key.has_new_secret": "The key has a new secret.",
  "key.take_over": "Take it over",
  "key.take_over_help": "It is yours then, with every key made with it.",
  "key.take_over_ask": "Take over {name}?",
  "key.take_over_why":
    "It then acts in your name and no longer in that of {name}. It keeps only what it could do until now.",
  "key.free_help": "It then no longer ends with the key it was made with.",
  "key.free_why": "It then stands by itself, and no longer ends with the key it was made with.",
  "key.fresh": "Give it a new secret",
  "key.fresh_help":
    "Whoever knows the old one could else act in your name. The old one ends at once.",
  "key.taken_over": "The key is yours now.",
  "key.no_longer": "When it is not needed any more",
  "key.take_or_end": "Take it over, or withdraw it",
  "key.withdraw_help": "It ends for good, with every key made with it.",
  "own.key_made_help": "It is shown only now. Copy it to where it will be used.",

  "may.ordinary": "Everyday",
  "may.grave": "Can do harm",
  "may.people.read": "See who has an account and what they may do",
  "may.people.manage": "Add, change, switch off and remove people",
  "may.people.recover": "Give somebody a code when they have lost their password or second step",
  "may.people.admins": "Give others what can do harm, and change people who have it",
  "may.only_looks": "Tick only what looks and changes nothing",
  "may.only_looks_done": "Only what changes nothing is ticked.",
  "may.keys.make": "Make and change keys of their own",
  "may.keys.manage": "See everybody's keys, and take from them",
  "may.signin.settings": "Change how people sign in",
  "may.log.read": "Read the security log",
} as const;
