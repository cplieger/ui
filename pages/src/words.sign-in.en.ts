/**
 * words.sign-in.en.ts: every sentence of the sign-in, in English, which is
 * the source of all other languages.
 * @module
 */

export const signInEnglish = {
  "sign.title": "Sign in to {app}",
  "sign.title_again": "Sign in again",
  "sign.why_ended": "Your sign-in has ended. What you typed is still here.",
  "sign.why_fresh": "This needs a sign-in from the last few minutes.",
  "sign.name": "Name",
  "sign.password": "Password",
  "sign.password_help": "If you were given a one-time code, type it here.",
  "sign.code_seen": "This is a one-time code. You choose a password in the next step.",
  "sign.show": "Show password",
  "sign.go": "Sign in",
  "sign.next": "Continue",
  "sign.passkey": "Use a passkey",
  "sign.service": "Sign in with {service}", // the login service's name
  "sign.own": "Sign in with a name and password", // folded away where a login service is used
  "sign.not_you": "Signing in as {name}. <other>Not you?</other>",
  "sign.in_tab": "Sign in in the new tab, then come back here. What you typed stays.",
  "sign.no_tab":
    "The browser did not open a new tab for the login service. Allow it for this page and try again.",
  "sign.maybe_changed":
    "It is not known whether your new password and second step are saved. Try to sign in with them first, then as before.",
  "sign.first":
    "Nobody has an account yet. The first one is made on the server: the command <command>people.first</command> takes a name and answers a one-time code. Sign in here with that name, and the code as the password.",

  "sign.second_title": "Enter the code of your app",
  "sign.second": "Code",
  "sign.second_help": "Your authenticator app shows six digits.",
  "sign.lost": "I do not have my phone",
  "sign.saved_title": "Use your recovery code",
  "sign.saved": "Recovery code",
  "sign.saved_help":
    "You wrote it down when you set up your sign-in. It works once, then you add a new app.",
  "sign.passkey_title": "Confirm with your passkey",
  "sign.lost_passkey": "I cannot use my passkey",
  "sign.passkey_none": "No passkey was used.",

  "sign.join_title": "Set up your sign-in",
  "sign.new_password": "New password",
  "sign.new_password_help":
    "At least {min} characters. Several words are good, and your browser can make one for you.",
  "sign.factor_title": "Add a second step",
  "sign.factor": "Second step",
  "sign.factor_why": "With it, a stolen password alone lets nobody in.",
  "sign.make_passkey": "Use this device",
  "sign.make_passkey_help": "Your fingerprint, face or screen lock then signs you in (a passkey).",
  "sign.passkey_made": "This device is ready. Continue to finish.",
  "sign.by_app": "Use an authenticator app instead",
  "sign.scan": "Scan this with your authenticator app, or type the text into it.",
  "sign.open_app": "Open it in the app on this device",
  "sign.secret": "Text for the app",
  "sign.new_code": "Code the app shows now",
  "sign.join_service": "Use my account at {service}",

  "sign.keep_title": "Keep this recovery code",
  "sign.keep":
    "It lets you in when you have lost your phone. It is shown only now, so write it down or save it in your password manager.",
  "sign.copy": "Copy",
  "sign.copied": "Copied",
  "sign.copy_by_hand": "Selected. Press {keys} to copy.",
  "sign.kept": "I have kept it",
  "sign.keep_lost":
    "You are signed in, but the app's answer with your recovery code did not arrive. Make a new one in your account.",

  "fault.required": "This is needed.",
  "fault.missing": "This is needed.",
  "fault.too_short": "Use at least {min} characters.",
  "fault.too_long": "Use at most {max} characters.",
  "fault.common": "Many people use this password, so it is guessed first. Choose another one.",
  "fault.contains_username": "Leave your name out of the password.",
  "fault.contains_forbidden_word": "Leave the name of the app out of the password.",
  "fault.other": "The page sent this in a wrong way ({code}). Reload it and try again.",

  "code.wrong_sign_in":
    "The name or the password is not right. After several wrong tries the app waits a while, even for the right one.",
  "code.wrong_second_factor": "This code is wrong or was used already. Wait for the next one.",
  "code.wrong_passkey": "This passkey is not known here, or it took too long. Try again.",
  "code.passkeys_unavailable": "Passkeys do not work at this address.",
  "code.enrolment_over":
    "That took too long. Here is a new one: add it to your app and delete the old one.",
  "code.busy": "Many people sign in at this moment. Try again.",
  "code.use_login_service": "Only admins sign in here. Use the login service.",
  "code.no_login_service": "This app uses no login service.",
  "code.login_service_failed": "The sign-in with the login service did not work. Try again.",
  "code.login_service_down": "The login service does not answer. Try again later.",
  "code.not_known_here": "The login service knows you, but you have no account here. Ask an admin.",
  "code.identity_taken": "This account at the login service belongs to somebody else here.",
  "code.name_taken": "Somebody or something has this name already.",
  "code.not_set_up": "Nobody has an account yet.",
  "code.two_credentials": "The browser sent a key and a sign-in at once.",
  "code.key_too_strong_for_http":
    "This key was sent without encryption, so others may have read it. Make a new one.",
  "code.encryption_needed":
    "This needs the encrypted address of the app, which starts with https and has the port {port, number}.",
  "code.forwarded_proto_required":
    "The proxy in front of the app does not say whether you came encrypted. Its settings need the header X-Forwarded-Proto.",
  "code.host_not_allowed":
    "The app does not know the name in this address. Add the name to its settings.",
  "code.internal_error": "The app made an error. Its log says more under {request_id}.",
  "code.invalid_request": "The app does not accept this as it is.",
  "code.other_site": "The app refused this because it did not come from its own page.",
  "code.other_version": "This page is older than the app. Reload it to go on.",
  "code.stopping": "The app is just stopping. Try again in a moment.",
  "code.too_slow": "Sending took too long.",
  "code.no_answer": "The app did not answer.",
  "code.wrong_answer": "The app answered in a way this page does not understand ({path}).",
  "code.wrong_input": "The page asked in a wrong way ({path}). Reload it and try again.",
  "code.unknown": "The app refused this: {code}. Its log says more under {request_id}.",
} as const;
