/**
 * shared-words.ts — the words that come with ui: a sentence for each code that
 * every app's API can answer, and the names of the pages ui draws. An app that
 * has its own word under the same key keeps it.
 * @module
 */

const ERRORS = {
  account_mismatch: "Somebody else is signed in now. Reload the page.",
  accounts_unavailable: "The accounts cannot be read right now. Try again.",
  action_unresolved: "An earlier step on this is not over yet. Wait for it.",
  auth_bad_request: "The sign-in did not work. Sign in again.",
  auth_forbidden: "You may not do this.",
  auth_https_required: "This works only over a secure connection (https).",
  auth_invalid_credentials: "The name or the password is wrong.",
  auth_key_invalid: "This key does not work any more.",
  auth_key_required: "This works only with an API key.",
  auth_recent_auth_required: "Confirm first that it is you.",
  auth_mixed_credentials: "The server could not tell who you are. Reload the page.",
  auth_required: "Sign in first.",
  auth_right_required: "You may not do this.",
  auth_scope_required: "You may not do this.",
  auth_session_expired: "Your sign-in has ended. Sign in again.",
  auth_session_required: "Sign in first. A key is not enough here.",
  address_hidden_by_proxy:
    "The app was called by another name than the browser. The proxy has to pass on the Host header, with its port.",
  address_needs_number:
    "Open the app by its number at home, such as https://192.168.1.20:8443, to take the address away.",
  address_old_name_missing:
    "Keep the old address among the other names. You can remove it with a later save.",
  address_opened_elsewhere:
    "Add it to the other names first, and save. Then open the app by it, and save it there.",
  address_passkeys_stop: "Passkeys stop working: they belong to the old address.",
  address_passkeys_stop_count:
    "{count, plural, one {# passkey stops working: it belongs} other {# passkeys stop working: they belong}} to the old address.",
  address_people_locked_out: "Somebody has no other way in after this.",
  address_people_locked_out_count:
    "{count, plural, one {# person has} other {# people have}} no other way in after this.",
  address_shuts_this_page:
    "The app would no longer answer to the address of this page. Keep that one, or remove it from another one.",
  auth_unavailable: "Nobody can sign in right now. Try again.",
  certificate_bad_path: "Enter the full path, which begins with a slash and has no .. in it.",
  certificate_expired: "It has run out. Let the program that renews it run, and save again.",
  certificate_half: "Enter both files, the certificate and its key, or none.",
  certificate_link_broken:
    "It is a link to a file that the app cannot find. Mount the whole folder, for certbot /etc/letsencrypt.",
  certificate_malformed: "This is no certificate in PEM form, or no key without a password.",
  certificate_mismatch:
    "The key does not belong to this certificate. For certbot these are fullchain.pem and privkey.pem.",
  certificate_missing: "There is no such file. Look whether its folder is mounted into the app.",
  certificate_no_host_name: "This certificate names no address, so no browser takes it.",
  certificate_not_yet_valid: "It is not valid yet. Look whether the clock of the server is right.",
  certificate_unreadable:
    "The app cannot read it. Look whether it may, and whether the share it is on answers.",
  bad_body: "The server could not read this. Reload the page.",
  bad_header: "The server could not read this. Reload the page.",
  bad_query: "This search cannot be read. Change it and try again.",
  bad_request: "The server could not read this. Reload the page.",
  body_too_large: "This is too large.",
  cross_origin_refused: "The server does not know this address. Check how it is set up.",
  cursor_invalid: "The list has changed. It starts again from the top.",
  factors_owner_needs_one:
    "Each owner sets up an authenticator app first. When the proxy is down they get in by the number at home, and a passkey does not work there.",
  factors_people_locked_out:
    "Somebody has nothing but a password and cannot get in after this. They need a passkey first, and for that the app needs an address.",
  factors_people_locked_out_count:
    "{count, plural, one {# person has} other {# people have}} nothing but a password and cannot get in after this. They need a passkey first, and for that the app needs an address.",
  factors_sign_in_again: "Whoever signed in with a password alone signs in once more.",
  factors_yours_first: "Set up your own authenticator app first.",
  forwarded_proto_required: "The proxy does not say whether the connection is secure.",
  held_limit: "Too many windows are open. Close one.",
  host_not_allowed: "The server does not know this address. Check how it is set up.",
  http11_required: "The connection is too old for this. Check the proxy.",
  idempotency_credential_changed: "Your sign-in changed on the way. Look whether it was done.",
  idempotency_in_flight: "This is on its way already.",
  idempotency_key_invalid: "The server could not read this. Reload the page.",
  idempotency_key_required: "The server could not read this. Reload the page.",
  idempotency_key_reused: "This was sent before with other values. Reload the page.",
  idempotency_key_unsupported: "The server could not read this. Reload the page.",
  idempotency_store_full: "Too much is on its way. Try again in a moment.",
  identity_header_invalid: "The proxy does not say who you are. Check how it is set up.",
  if_match_invalid: "The server could not read this. Reload the page.",
  if_match_required: "The server could not read this. Reload the page.",
  internal_error: "Something went wrong in the server. Its log says what.",
  internal_not_run: "Something went wrong in the server. Nothing was done.",
  invalid_body: "Something here is not right yet.",
  invalid_path: "This address leads nowhere.",
  loopback_only: "This works only on the server itself.",
  mail_needs_address:
    "The app sends mails once it has an address. Until then only the test goes out.",
  mail_password_missing: "Enter the password that belongs to the user name.",
  mail_password_needs_encryption:
    "The name and the password would cross the network in the open. Choose an encryption, or leave the name empty.",
  method_not_allowed: "The server cannot do this. Reload the page.",
  non_canonical_path: "This address leads nowhere.",
  not_found: "This is not there any more.",
  outcome_unknown: "Nobody knows whether this was done. Look before you try again.",
  person_required: "Only a person can do this. A key is not enough.",
  precondition_failed: "Somebody else was faster. Look at it again.",
  provider_admits_everybody:
    "Everybody whom the login service lets through gets an account here. Name the groups that get in if that is too many.",
  provider_needed_by_mode:
    "People sign in through the login service alone, or first. Let them sign in here too, and then switch it off.",
  provider_needs_address:
    "Single sign-on needs the app's address, since the login service sends people back to it.",
  provider_new_return_address:
    "Enter the new address at the login service too. It sends people back only to one it knows, so nobody can sign in through it until then.",
  provider_people_locked_out:
    "Somebody has no other way in after this. You can give them a temporary password then.",
  provider_people_locked_out_count:
    "{count, plural, one {# person has} other {# people have}} no other way in after this. You can give them a temporary password then.",
  provider_users_for_everybody:
    "Everybody from the login service could manage the people here. Give this permission to a group.",
  rate_limited: "That was too much at once. Try again in a moment.",
  reach_addresses_unread:
    "The app cannot read the addresses of its server at the moment. Try again. Without the new proxy, everything else here can be saved now.",
  reach_certificate_needs_number:
    "Open the app by its number at home, and change the certificate there. A browser that knows this name does not take the app's own.",
  reach_gateway_trusted:
    "This is an address of the server itself or of its gateway. Trust it only when the proxy runs on the server and not in a container. Whoever comes through it can claim any address, and whoever opens the app from it without the proxy is refused. In some Docker setups that is everybody: then nobody gets in while the proxy is down, and only a command on the server helps.",
  reach_network_trusted:
    "This is a whole network, and every device in it can claim any address. Enter the address of the proxy alone if it keeps one.",
  reach_shuts_this_page:
    "The app would refuse the page you are on now. If you came through a proxy, keep it here, and let it send X-Forwarded-Proto. If you came without one, your own address is among these: enter the address of the proxy alone. Or open the app by its number at home, from a device that is not among them, and change it there.",
  right_missing: "You may not do this.",
  save_deletes: "A day from now this deletes what is older. Until then you can set it back.",
  save_deletes_count:
    "A day from now this deletes {count} of them, the oldest from {oldest_at}. Until then you can set it back.",
  sealing_key_unavailable: "The server cannot read its own key. Its log says why.",
  secret_without_key:
    "The app runs without a key it can use, so it keeps no password. Put its key file right and start it again, or begin with a new key when the file is lost for good. What brings no new password can be saved now.",
  secret_in_the_open: "Leave this out. It is a secret, and here it would be stored in the open.",
  settings_file_breaks_rule: "Something in this file breaks a rule of the app.",
  settings_file_foreign: "This is no file of settings that this app has written.",
  settings_file_newer: "This file is of a newer version of the app. Update the app first.",
  settings_file_too_old: "This file is too old for this version of the app.",
  stale_version: "Somebody else was faster. Look at it again.",
  store_corrupt: "The stored data is damaged. Restore a backup.",
  settings_invalid:
    "This version does not take a setting that is stored. Look at it and save it again.",
  store_damaged: "The stored data is damaged. Restore a backup.",
  store_full: "The disk is full. Nothing was saved.",
  store_saves_failing:
    "Nothing was saved: the disk takes no changes. Look whether it is there and in order, and whether the app may write to it. Then try again. If it stays so, restart the app.",
  store_unavailable: "The stored data cannot be reached right now. Try again.",
  timeout: "This took too long. Try again.",
  too_many_auth_failures: "Too many tries. Wait a while and try again.",
  ui_unbuilt: "This server has no pages. Install it again.",
  unsupported_media_type: "The server cannot read a file of this kind.",
  upgrade_required: "This page is older than the server. Reload it.",
  upload_over_cap: "This file is too large.",
  wire_mismatch: "This page is older than the server. Reload it.",
  websocket_required: "This address is for the live connection of the app alone.",
};

const TITLES = {
  needs: "What waits for you",
  settings: "Settings",
  account: "Account and security",
};

/** The way into the app: under access's `signin.reach`, or `settings.reach` in an
 *  app without accounts. */
const REACH = {
  "pages.of.reach": "Proxies, certificate and monitoring",
  "fields.of.reach.save.trusted_proxies": "Trusted proxies",
  "help.of.reach.save.trusted_proxies":
    "A reverse proxy in front of the app, such as Caddy: its address, 172.20.0.5, or in Docker the network it shares with the app, 172.20.0.0/16. The app then takes from it who each visitor is. If two proxies run on the same machine, let them reach each other by 127.0.0.1 or by their container names. Otherwise this app takes all their visitors for one.",
  "fields.of.reach.save.certificate_path": "Certificate file",
  "help.of.reach.save.certificate_path":
    "A certificate that another program renews, such as certbot: the path of fullchain.pem, as the app sees it. The app takes the new file by itself. Without one it has a certificate of its own.",
  "fields.of.reach.save.key_path": "Key file",
  "help.of.reach.save.key_path": "The key of that certificate, such as privkey.pem.",
  "fields.of.reach.save.monitoring_names": "Names for monitoring",
  "help.of.reach.save.monitoring_names":
    "The names by which a program such as Prometheus calls the app. A number needs none.",
};
const reachOf = (of: "signin" | "settings"): Readonly<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(REACH).map(([key, words]) => [key.replace(".of.", `.${of}.`), words]),
  );

/** Settings that have the same name in every app that has them. */
const SETTINGS = {
  "pages.settings.general": "General",
  "fields.settings.general.save.time_zone": "Time zone",
  "help.settings.general.save.time_zone":
    "What the app goes by when it does something at an hour of the day. Left empty, it is the clock of the server.",
  "pages.settings.log": "Log",
  "fields.settings.log.save.level": "What the log holds",
  "help.settings.log.save.level":
    "Each choice holds all of those after it as well. It counts at once, without a restart.",
  "pages.settings.backups": "When, and how many are kept",
  "fields.settings.backups.save.hour": "Hour of the nightly backup",
  "help.settings.backups.save.hour": "From 0 to 23, in the time zone of the app.",
  "fields.settings.backups.save.nightly": "Kept of those made every night",
  "help.settings.backups.save.nightly": "With 0, none is made at night.",
  "fields.settings.backups.save.by_hand": "Kept of those made by hand",
  "fields.settings.backups.save.by_key": "Kept of those made by an API key",
  "pages.signin.address": "Address",
  "fields.signin.address.save.address": "The app's address",
  "help.signin.address.save.address":
    "Where people open the app, such as https://notes.example.org. Passkeys, single sign-on and links need it. A new one begins among the other names: add it there and save, open the app by it, and the page offers to make it the address.",
  "fields.signin.address.save.aliases": "Its other names",
  "help.signin.address.save.aliases":
    "Further addresses the app answers to, such as https://notes.example.org. A new address begins here.",
  "pages.signin.factors": "What people need to sign in",
  "fields.signin.factors.save.second_factor": "Everybody needs a second factor",
  "help.signin.factors.save.second_factor":
    "An authenticator app beside the password, or a passkey. Whoever comes through single sign-on is asked for neither here. Without it, only your home network should reach the app.",
  "fields.signin.factors.save.owner_passwords_only": "Only an owner may use a password",
  "help.signin.factors.save.owner_passwords_only":
    "Everybody else signs in with a passkey or single sign-on, which a false page cannot steal. Both need the app to have an address.",
  "fields.signin.factors.save.refuse_breached": "Refuse passwords from known data leaks",
  "help.signin.factors.save.refuse_breached":
    "Each new password is looked up at haveibeenpwned.com. That service gets five characters of its hash and never the password. While it does not answer, the password is taken.",
  "pages.signin.provider": "Login service",
  "fields.signin.provider.save.enabled": "People can sign in through a login service",
  "help.signin.provider.save.enabled":
    "Such as Authentik, Authelia or Keycloak. Make a client for this app there first, with the return address above.",
  "fields.signin.provider.save.issuer": "Its address",
  "help.signin.provider.save.issuer":
    "The one it names as issuer, to the last slash, such as https://auth.example.org/application/o/notes/.",
  "fields.signin.provider.save.client_id": "Client ID",
  "fields.signin.provider.save.client_secret": "Client secret",
  "help.signin.provider.save.client_secret":
    "The login service gives it together with the client ID. Some give none.",
  "fields.signin.provider.save.name": "Its name on the sign-in page",
  "help.signin.provider.save.name": "With Authentik, the button says “Continue with Authentik”.",
  "fields.signin.provider.save.certificate": "Certificate of your own authority",
  "help.signin.provider.save.certificate":
    "Only for a login service whose certificate no browser knows: the text that begins with -----BEGIN CERTIFICATE-----.",
  "groups.signin.provider.save.people": "Who gets in",
  "groups.signin.provider.save.permissions": "What they may do",
  "fields.signin.provider.save.admit": "Groups that get in",
  "help.signin.provider.save.admit":
    "Without one, everybody gets in whom the login service lets through to this app.",
  "fields.signin.provider.save.groups_claim": "Where it names the groups",
  "help.signin.provider.save.groups_claim":
    "The claim with the groups of a person, mostly “groups”. Keycloak sends none at first: give the client the mapper “Group Membership” there, with this name and without “Full group path”.",
  "fields.signin.provider.save.new_accounts": "Whoever comes for the first time gets an account",
  "help.signin.provider.save.new_accounts":
    "Without it, people get in who were invited, or who have linked the account they have here.",
  "fields.signin.provider.save.rights": "Permissions for everybody who comes from there",
  "fields.signin.provider.save.group_rights": "More permissions for a group",
  "one.signin.provider.save.group_rights": "Group",
  "add.signin.provider.save.group_rights": "Add a group",
  "fields.signin.provider.save.group_rights.group": "Group",
  "fields.signin.provider.save.group_rights.rights": "Permissions",
  "fields.signin.provider.save.sync_rights": "Give the permissions anew at each sign-in",
  "help.signin.provider.save.sync_rights":
    "Whoever leaves a group there loses its permissions here. What you change by hand holds until the app hears of them again, at the latest at the next sign-in. An owner keeps all.",
  "fields.signin.provider.save.check_hourly": "Ask it whether people are still there",
  "help.signin.provider.save.check_hourly":
    "Whoever was taken out there is signed out here too, within an hour of use. For that, name a group under “Groups that get in”. Without a group, or without this, a sign-in through it can go on for 7 days.",
  "pages.signin.mail": "Mail server",
  "fields.signin.mail.save.enabled": "The app sends mail",
  "help.signin.mail.save.enabled":
    "People get their invitation by mail then, confirm their address, and get back in by themselves when they forgot their password. The app needs an address for it, which stands above. Until then only the test goes out.",
  "fields.signin.mail.save.host": "Server",
  "help.signin.mail.save.host": "Such as smtp.example.org.",
  "fields.signin.mail.save.encryption": "Encryption",
  "help.signin.mail.save.encryption":
    "“None” is for a server at home that takes no name. The links in the mails cross the network in the open then.",
  "values.Encryption.tls": "TLS, mostly port 465",
  "values.Encryption.starttls": "STARTTLS, mostly port 587",
  "values.Encryption.none": "None",
  "fields.signin.mail.save.port": "Port",
  "fields.signin.mail.save.from": "Sender",
  "help.signin.mail.save.from": "The address the mails come from, such as notes@example.org.",
  "fields.signin.mail.save.username": "User name",
  "help.signin.mail.save.username": "Leave it empty where the server asks for none.",
  "fields.signin.mail.save.password": "Password",
  "fields.signin.mail.save.certificate": "Certificate of your own authority",
  "help.signin.mail.save.certificate":
    "Only for a server whose certificate no browser knows: the text that begins with -----BEGIN CERTIFICATE-----.",
  "pages.signin.stay": "How long somebody stays signed in",
  "fields.signin.stay.save.trusted_days": "Days on a trusted device",
  "help.signin.stay.save.trusted_days":
    "Counted from the last use, on a device that somebody called trusted at the sign-in.",
  "fields.signin.stay.save.other_minutes": "Minutes on any other device",
  "help.signin.stay.save.other_minutes":
    "Counted from the last use. A page that stands open in front keeps its person signed in.",
  "values.LogLevel.debug": "Every step, to look for a fault",
  "values.LogLevel.info": "What the app does",
  "values.LogLevel.warn": "Warnings",
  "values.LogLevel.error": "Errors",
};

/** What is wrong in the same way in every app that uses the same library. */
const CONDITIONS = {
  backup_failed: "The last backup failed. The app's log says why.",
  backup_folder_gone: "The folder of the backups does not answer.",
  backup_late: "The nightly backup is late.",
  backup_old_stay: "An old backup could not be removed, so the folder keeps growing.",
  data_reach_wide: "Others on the server can reach the app's data.",
  key_file_foreign:
    "The key file {path} is of another installation, so stored passwords cannot be read. Stop the app, keep a copy of this file, put the right one in its place and start the app again.",
  key_file_gone:
    "The key file {path} went away while the app runs. Write it again before the app stops, or stored passwords cannot be read any more.",
  key_file_missing:
    "The key file {path} is gone, so stored passwords cannot be read. Stop the app, put the file back and start it again.",
  key_file_older:
    "The key file {path} is one from before, and the stored passwords need that of {later_key_at}. Stop the app, keep a copy of this file, put the later one in its place and start the app again. If that one is lost for good, a command on the server lets the app go on with this one.",
  key_file_unusable:
    "The key file {path} cannot be used, so stored passwords cannot be read. The app's log says why.",
  "key_file_unusable.damaged":
    "The key file {path} is damaged, so stored passwords cannot be read. Stop the app, keep a copy of this file, put the right one in its place and start the app again.",
  "key_file_unusable.no_access":
    "The app may not read the key file {path} or not write in its folder, so stored passwords cannot be read. Look at the permissions of both, and start the app again.",
  "key_file_unusable.wrong_owner":
    "The key file {path} or its folder belongs to another user of the server, so stored passwords cannot be read. Give the folder, with all in it, to the user under which the app runs, and start the app again.",
  login_service_not_asked:
    "The login service does not let this app ask whether people are still there, so a sign-in through it ends after 7 days.",
  login_service_silent:
    "The login service has not answered for days whether people are still there. If that goes on, they are signed out. Look whether it runs.",
  login_service_unreachable:
    "Nobody can sign in through the login service right now. The app tries again by itself. “Test” on its page says more.",
  "login_service_unreachable.certificate":
    "The app does not trust the certificate of the login service, so nobody can sign in through it. Renew it there, or enter your own authority here.",
  "login_service_unreachable.client_refused":
    "The login service does not know this app, so nobody can sign in through it. Compare the client ID, the secret and the return address with those it has.",
  "login_service_unreachable.no_address":
    "The app has no address, so nobody can come back from the login service. Give it one.",
  "login_service_unreachable.secret_lost":
    "The stored secret for the login service cannot be read any more, so nobody can sign in through it. Enter it again.",
  "login_service_unreachable.unreachable":
    "The login service does not answer, so nobody can sign in through it. Look whether it runs, and whether the app can reach it. The app tries again by itself.",
  "login_service_unreachable.unreadable":
    "A stored value for the login service cannot be read any more, so nobody can sign in through it. Look at its page and save it again.",
  "login_service_unreachable.wrong_address":
    "Something else than the login service answers at its address, so nobody can sign in through it. Copy the address that it names as issuer, to the last slash.",
  mail_failing:
    "The mail server takes no mail, so nobody gets an invitation or a link for a new password. “Test” on its page says more.",
  "mail_failing.certificate":
    "The app does not trust the certificate of the mail server, so no mail goes out. Renew it there, or enter your own authority here.",
  "mail_failing.encryption_mismatch":
    "The mail server speaks another encryption at this port, so no mail goes out. Choose the other one, or the other port.",
  "mail_failing.host_unknown":
    "The name of the mail server leads nowhere, so no mail goes out. Look whether it is written right.",
  "mail_failing.relay_refused":
    "The mail server sends nothing for this app, so no mail goes out. Enter a user name and a password, or allow the app there.",
  "mail_failing.sender_refused":
    "The mail server does not take the sender, so no mail goes out. Enter an address that it knows.",
  "mail_failing.sign_in_refused":
    "The mail server refuses the user name or the password, so no mail goes out. Enter them again.",
  "mail_failing.unreachable":
    "The mail server does not answer, so no mail goes out. Look whether it runs, and whether the app can reach it at this port.",
  second_factor_off:
    "Nobody has to have a second factor, so a password alone gets in. This is for an app that only your home network reaches. Turn the second factor on under Security.",
  second_factor_off_outside:
    "{person} signed in from the internet while nobody has to have a second factor. Turn it on, or close the way in from outside.",
  store_damaged: "The stored data is damaged. Bring back a backup.",
  store_disk_low:
    "The disk is nearly full: {disk_free_bytes} are left, and an update or a backup can need {needed_bytes}.",
  store_end_unknown: "Nobody knows whether the last change was saved. Restart the app.",
  store_gone:
    "The data folder is not in its place, so nothing can be saved. Bring the disk or the folder back.",
  store_limit_near: "The stored data is near its limit: {in_use_bytes} of {max_bytes}.",
  store_limit_reached:
    "The stored data has reached its limit: {in_use_bytes} of {max_bytes}. Soon nothing more can be saved.",
  store_lost:
    "The data that was here is gone. Look whether the right disk and folder are mounted. If they are, bring a backup back, or start fresh.",
  store_log_long:
    "The disk is slow, or something reads without an end: {log_bytes} wait to be put in order.",
  store_saves_failing:
    "Nothing can be saved: the disk takes no changes. Look whether it is there and has room, and whether the app may write to it.",
  store_unavailable: "The stored data does not open. The app's log says why.",
  store_unreadable:
    "The file {id} did not open, so nothing in it can be shown or saved. The app's log says why.",
  "store_unreadable.copied":
    "The file {id} was moved or copied here before the app had closed it. If nothing used the file at that moment, and its own log lies beside it, with a name that ends in -wal, stop the app and use the command “store confirm {id}” on the server. That is also right after you have put the file back beside its log. Otherwise changes can be missing in the file, so bring a backup back.",
  "store_unreadable.damaged":
    "The file {id} is damaged, so nothing in it can be shown or saved. Bring a backup back.",
  "store_unreadable.full":
    "The disk has too little room, so the file {id} did not open. An update also needs room for a copy of it. Make room, then restart the app. Nothing in the file is lost.",
  "store_unreadable.log_alone":
    "The file {id} is gone. Its log is still there, with a name that ends in -wal, and can hold the newest changes. First copy the log to another folder and keep it. Then put back the very file that was here, no older copy and no backup, and restart the app. If that file is lost, move the log away, then bring a backup back.",
  "store_unreadable.log_missing":
    "The log of the file {id} is missing or empty. Its name ends in -wal, and it can hold the newest changes. If you still have the very log that was here, put it back beside the file and restart the app. Never take one from an older copy or a backup, since it would undo newer changes. If you opened the file with another SQLite program and closed it in order, the log is in the file now: stop the app and use the command “store confirm {id} --without-log” on the server. Otherwise the newest changes are gone, so bring a backup back.",
  "store_unreadable.missing":
    "The file {id} is not in its place. Look whether its disk is there. If somebody moved the file, put it back. Then restart the app. If the file is lost, bring a backup back.",
  "store_unreadable.newer":
    "A newer version of the app wrote the file {id}, and this one cannot open it. Install the newer version again. To stay with this one, stop the app and use the command “store back” on the server. What was saved since the update is then set aside for 30 days.",
  "store_unreadable.next_start":
    "The file {id} could not be read for a moment, so it has missed the update. Restart the app.",
  "store_unreadable.no_access":
    "The app may not open the file {id}. On the host, give the data folder and everything in it to the user the app runs as, then restart the app. Nothing in the file is lost.",
  "store_unreadable.read_only":
    "The app cannot write to the folder of the file {id}. In Docker, look whether the folder is mounted read-only, and mount it so that the app can write. If it is mounted so already, look whether its disk is in order, since a failing one takes no changes. Then restart the app.",
  tls_candidate_root_invalid: "The new certificate authority cannot be read.",
  tls_files_expiring: "Your own certificate runs out: {not_after_at}.",
  tls_files_failing:
    "Your own certificate cannot be used ({reason}). The last good one counts until it runs out or the app restarts.",
  "tls_files_failing.bad_path":
    "The paths of your own certificate and of its key have to be full ones, without “..” in them. Until then, browsers get the app's own certificate and may warn. If one lets you in no more, open the app by its number at home.",
  "tls_files_failing.expired":
    "The certificate in your file has run out. Put a renewed one there. Until then, browsers get the app's own certificate and may warn. If one lets you in no more, open the app by its number at home.",
  "tls_files_failing.half":
    "Your own certificate needs two files, and only one of them is entered. Until then, browsers get the app's own certificate and may warn. If one lets you in no more, open the app by its number at home.",
  "tls_files_failing.link_broken":
    "The file of your own certificate or of its key is a link that leads nowhere. With certbot in Docker, the app needs its whole folder, not “live” alone. The last good certificate counts until it runs out or the app restarts.",
  "tls_files_failing.malformed":
    "The file of your own certificate or of its key is damaged, or is no PEM file. A key with a password does not work. The last good certificate counts until it runs out or the app restarts.",
  "tls_files_failing.mismatch":
    "Your own certificate and its key do not belong together. With certbot, they are fullchain.pem and privkey.pem. The last good certificate counts until it runs out or the app restarts.",
  "tls_files_failing.missing":
    "The file of your own certificate or of its key is not there. In Docker, look whether its folder is mounted into the app. The last good certificate counts until it runs out or the app restarts.",
  "tls_files_failing.no_host_name":
    "The certificate in your file is for no name, such as notes.example.org, so no browser takes it. The last good one counts until it runs out or the app restarts.",
  "tls_files_failing.not_yet_valid":
    "The certificate in your file does not count yet. Look whether the clock of the server is right. The last good one counts until it runs out or the app restarts.",
  "tls_files_failing.unreadable":
    "The app cannot read the file of your own certificate or of its key. Look at the permissions of both, and whether the folder answers when it is on another machine. The last good certificate counts until it runs out or the app restarts.",
  tls_leaf_file_unwritten: "The certificate could not be written to its file.",
  tls_reissue_failed: "A new certificate could not be made. The old one is still used.",
  tls_root_expiring:
    "The app's own certificate authority runs out: {not_after_at}. Trust the next one on your devices.",
  trusted_proxies_refused: "One of the trusted proxies is not an address, so it does not count.",
  trusted_proxies_unverifiable:
    "The network of this server cannot be read, so no trusted network counts. Single addresses do.",
  host_list_empty: "The app has no valid name, so it opens only by its IP address.",
  host_list_refused: "One of the app's addresses is not valid, so it does not count.",
  host_setting_refused: "One of the app's names is not valid, so it does not count.",
  settings_invalid:
    "A stored setting is not valid any more, such as after an update. What rests on it does not run, or goes by a safe value, until somebody saves it anew.",
  settings_unconfirmed:
    "The app waits with some of its work until somebody has looked at what it does by itself.",
  open_to_strangers:
    "Somebody from the internet reached this app, and it asks nobody for a password. Close the port on your router, or set a password.",
  proxy_not_named:
    "Something at {address} passes visitors on to this app. Only if a reverse proxy of yours runs there: enter its address, or for one in Docker the network it shares with the app.",
};
/** Those that are put right where the backups are. */
export const OF_BACKUPS = Object.keys(CONDITIONS).filter((code) => code.startsWith("backup_"));

export const SHARED_WORDS: ReadonlyMap<string, string> = new Map([
  ...Object.entries(ERRORS).map(([code, words]) => [`errors.${code}`, words] as const),
  ...Object.entries({ ...SETTINGS, ...reachOf("signin"), ...reachOf("settings") }),
  ...Object.entries(CONDITIONS).map(([code, words]) => [`conditions.${code}`, words] as const),
  ...Object.entries(TITLES).map(([page, words]) => [`pages.${page}.title`, words] as const),
]);

/** Codes that say that somebody else was faster. */
export const FASTER: readonly string[] = ["stale_version", "precondition_failed"];
