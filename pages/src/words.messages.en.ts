/**
 * words.messages.en.ts: the sentences of the messages an app has for people.
 * An app adds its own: `message.<kind>` for each kind, with `{name}` for a
 * value and no plural in it, and `message.<kind>.name` for the choice.
 * @module
 */

export const messagesEnglish = {
  "message.title": "Messages",
  "message.unseen": "Messages, {count, plural, one {# new} other {# new}}",
  "message.none": "There are no messages. What is worth knowing comes here and stays for 30 days.",
  "message.count": "{total, plural, one {# message} other {# messages}} of the last 30 days",
  "message.newest": "The newest {shown, number} of {total, number} messages of the last 30 days",
  "message.new": "New",
  "MessageLevel.urgent": "Urgent",
  "MessageLevel.important": "Important",
  "MessageLevel.ordinary": "Ordinary",
  "message.open": "Open",
  "message.dismiss": "Close",
  "message.many": "{count, plural, one {# new message} other {# new messages}}",
  // For the browser's own messages.
  "message.other": "There is something new.",
  "message.more": "There are more messages.",
  "message.try": "Messages arrive here.",
  "message.over": "Over: {text}", // what a message was about has ended, in a chat

  "message.which": "What you want to hear",
  "message.which_help": "Here in the app, and as messages of your browsers.",
  "MessageChoice.all": "Everything usual",
  "MessageChoice.important": "Only what is important",
  "MessageChoice.urgent": "Only what is urgent",
  "MessageChoice.own": "Custom",
  "message.always": "always",
  "message.saved": "Saved.",

  "message.where": "When the app is not open",
  "message.where_help":
    "A browser can show messages although the app is closed. It shows only what you have not seen here.",
  "message.here": "This browser",
  "message.here_on": "shows messages",
  "message.here_off": "shows none",
  "message.start": "Show messages here",
  "message.stop": "Stop",
  "message.test": "Send one now",
  "message.private": "Without names", // on a locked screen somebody else could read them
  "message.private_help": "The message says what kind of thing happened, and names nothing.",
  "message.no_browser": "This browser cannot show messages of an app that is closed.",
  "message.no_home":
    "On this device it works once the app is on the Home Screen: press Share, then Add to Home Screen, and open it from there.",
  "message.no_secure": "This works only under the app's https address.",
  "message.blocked":
    "This browser blocks messages of this app. Allow them in its settings for this page, then come back.",
  "message.not_allowed": "The browser was not allowed to show messages, so nothing changed.",
  "message.not_added": "The browser did not take it: {why}",
  "message.started": "This browser shows messages now.",
  "message.stopped":
    "This browser shows no messages of the closed app any more. In the app you still get them.",
  "message.not_stopped":
    "Neither the browser nor the app did it, so messages may still be shown here. Try again.",
  "MessageTry.sent": "Sent. It arrives within a few seconds.",
  "MessageTry.gone": "This browser takes no messages any more. Switch them on again.",
  "MessageTry.failed": "The browser's service did not take it. Try again later.",
  "message.added": "since {time}",
  "message.remove": "Remove",
  "message.unknown_browser": "Unknown browser",
  "code.message_device_not_found":
    "This browser shows no messages any more. It may have been removed.",
  "code.messages_for_people": "Only a person has messages, not a key of the app.",
  "code.messages_need_sign_in":
    "Only a person who is signed in can choose the browsers, not a key of the app.",
  "code.message_devices_full":
    "Messages go to as many browsers as one person can have. Remove one you no longer use, then try again.",
} as const;
