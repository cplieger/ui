/**
 * words.en.ts: every fixed sentence of the pages, in English, which is the
 * source of all other languages. A note stands beside a sentence a
 * translator could take wrongly.
 * @module
 */

import { accountEnglish } from "./words.account.en.js";
import { chartsEnglish } from "./words.charts.en.js";
import { messagesEnglish } from "./words.messages.en.js";
import { settingsEnglish } from "./words.settings.en.js";
import { signInEnglish } from "./words.sign-in.en.js";

export const english = {
  ...signInEnglish,
  ...accountEnglish,
  ...chartsEnglish,
  ...messagesEnglish,
  ...settingsEnglish,
  "page.skip": "Skip to content",
  "page.main": "Main",
  "page.dark": "Dark theme",
  "page.account": "{initials}, account of {name}", // the initials are what one sees and can say
  "page.version": "Version {version}",
  "page.rights":
    "What you may do here has changed. Reload the page to go on; what you typed is then lost.",
  "page.busy": "This is under way. The window closes when the app has answered.",
  "page.ends": "You are signed out at {time}, unless you go on here.",
  "page.here": "I am still here",
  "page.about": "About: {what}",
  "page.beside": "opens in a new tab",
  "page.more": "More for {title}", // a menu of what can be done to one entry
  "page.all": "See all",
  "page.as_table": "Table view",
  "page.daily": "each day",
  "page.hourly": "each hour",
  "page.differs": "different",
  "page.name": "Name",
  "page.no_chart": "The chart did not load, so here are its numbers. Reload the page to see it.",
  "page.nothing_said": "nothing", // stands in a sentence for a value that is not there
  "page.no_code": "This part of the page did not load. Reload the page.",
  "page.of": "{have} of {all}", // 3 of 12
  "page.not_counted": "not counted",
  "page.old": "This could not be read again, so it may be old.",
  "page.newer": "This page is older than the app. Reload it to go on.",
  "page.reload": "Reload",
  "page.lost":
    "No connection to the app. What you see may be old; it is read again as soon as the app answers.",
  "page.nothing": "There is no page at this address.",
  "page.home": "Go to the start",
  "page.signed_out": "You are signed out.",
  "page.no_right": "You may not see this. It needs the permission “{permission}”.",
  "page.failed": "This did not load.",
  "page.not_loaded": "Not loaded",
  "page.again": "Try again",
  "page.back": "Back",
  "page.close": "Close",
  "page.cancel": "Cancel",
  "page.menu": "Menu",

  "list.count": "{total, plural, one {# entry} other {# entries}}",
  "list.count_part": "{total, number} of {all, number}",
  "list.loading": "Loading",
  "list.search": "Search",
  "list.search_clear": "Clear search",
  "list.sort": "Sort by",
  "list.filters": "Filters",
  "list.filters_on": "Filters, {count, number}", // how many are ticked
  "list.filters_clear": "Clear filters",
  "list.filters_done": "Show {total, plural, one {# entry} other {# entries}}",
  "list.none": "Nothing here yet.",
  "list.none_read": "What could be read has nothing for this.",
  "list.none_found": "Nothing matches.",
  "list.as_of": "As of {time}.",
  "list.missing":
    "Not everything could be read: {sources} did not answer, so entries may be missing.",
  "list.old": "This could not be read again. You see it as of {time}.",

  "form.save": "Save changes",
  "form.discard": "Discard",
  "form.both_saved":
    "Both changes are saved. Look at what stands here now: some of it is from the other one.",
  "form.unsaved": "{count, plural, one {# unsaved change} other {# unsaved changes}}",
  "form.unsaved_label": "Unsaved changes",
  "form.saved": "Saved.",
  "form.not_saved": "Your changes are still here and not saved.",
  "form.changed":
    "Somebody else saved this while you changed it. Your changes can go on top of theirs; where both changed the same thing, yours counts.",
  "form.both": "Save my changes too",
  "form.theirs": "Drop mine, show theirs",
  "form.leave": "Leave without saving?",
  "form.leave_more": "What you changed is not saved.",
  "form.leave_yes": "Leave",
  "form.leave_no": "Stay",
  "form.wrong": "{count, plural, one {One thing needs} other {# things need}} a correction",
  "form.elsewhere":
    "Somebody else saved this meanwhile. Your changes are still here and not saved yet.",
  "form.elsewhere_value": "Changed elsewhere to “{value}”",
  "form.nothing": "nothing",

  "fault.out_of_range": "Allowed is {min, number} to {max, number}.",
  "fault.length": "Use {min, number} to {max, plural, one {# character} other {# characters}}.",
  "fault.too_short": "Use at least {min, plural, one {# character} other {# characters}}.",
  "fault.too_long": "Use at most {max, plural, one {# character} other {# characters}}.",
  "fault.at_least": "At least {min, number}.",
  "fault.at_most": "At most {max, number}.",
  "fault.choose": "Choose {min} to {max}.", // several of a list may be ticked
  "fault.not_allowed": "Choose one of the values offered.",
  "fault.invalid": "It holds signs or has a form that does not work here.",
  "fault.in_the_past": "This time is over. Choose a later one.",
  "fault.shorter_than_elsewhere": "At home it cannot be shorter than elsewhere.",
  "fault.fixed": "It is set where the app is started and cannot be changed here.",
  "fault.secret_needed": "The address is a new one, so type the secret again.",
  "fault.no_login_service":
    "This cannot be a login service. It needs an https address, a client and a name.",
  "fault.needs_site": "The app must know its own https address first. Enter it in the settings.",
  "fault.no_network": "A network looks like 10.0.0.0/24, and is not the whole internet.",
  "fault.unknown_permission": "This app has no such permission.",
  "fault.not_for_keys": "No key can hold this permission.",
  "fault.holds_nothing": "Such a key could do nothing. Tick at least one permission.",
  "fault.not_yours": "You can make keys only for yourself.",
  "fault.after_the_key_that_makes_it": "A key ends no later than the key that made it.",
  "fault.too_many_generations": "Keys made by keys are too many deep here.",
  "fault.not_held_above":
    "The key it was made with may not do this. Give it to that one first, or take this one over.",
  "fault.inherits_from_themself":
    "The keys would go to the person who is removed. Take them over for somebody else first.",
  "fault.not_integer": "Enter a whole number.",
  "fault.not_boolean": "Choose yes or no.",
  "fault.not_number": "Enter a number.",
  "fault.not_time": "Enter a date and a time.",
  "fault.malformed": "This cannot be read.",
  "fault.other_type": "The file is not of the kind its name says.",

  "chips.remove": "Remove {value}",
  "chips.added": "{value} added",
  "chips.removed": "{value} removed",
  "chips.already": "{value} is already chosen",
  "chips.new": "Add “{text}”",
  "chips.full": "{max, number} chosen, the most allowed.",

  "video.play": "Play",
  "video.pause": "Pause",
  "video.seek": "Place in the video",
  "video.shift": "Move the captions, in seconds",
  "video.shift_help":
    "They move on the picture at once. Nothing changes in the file before you save.",
  "video.second_less": "−1 s",
  "video.tenth_less": "−0.1 s",
  "video.tenth_more": "+0.1 s",
  "video.second_more": "+1 s",
  "video.second_earlier": "1 second earlier",
  "video.tenth_earlier": "0.1 seconds earlier",
  "video.tenth_later": "0.1 seconds later",
  "video.second_later": "1 second later",

  "many.choose": "Choose {title}",
  "many.chosen_ones": "Chosen entries",
  "many.chosen": "{count, number} chosen",
  "many.all": "Choose all {count, number}",
  "many.loaded": "Choose the {count, number} loaded", // more match than were loaded so far
  "many.clear": "Clear",
  "many.cleared": "Nothing is chosen any more.",
  "many.do": "{word} ({count, number})", // Hide (12)
  "many.done": "{count, plural, one {# entry} other {# entries}} done.",
  "many.partly": "{done, number} done, {refused, number} not:",
  "many.stopped": "{done, number} done, then it stopped.",
  "many.unknown":
    "{count, plural, one {# got} other {# got}} no answer; the list shows what became of them.",
  "many.rest": "What was not sent is still chosen.",
  "many.one": "{name}: {why}",
  "many.more": "and {count, number} more",

  "press.waiting": "Under way",
  "press.unanswered": "Waiting for the app", // the press got no answer
  "press.no_right": "Needs the permission “{permission}”",

  "code.already_set_up": "There are accounts already.",
  "code.last_admin": "After this no admin could sign in any more. Make another one first.",
  "code.last_second_factor": "This is your only second step. Add another one first.",
  "code.last_way_in": "This is the only way you sign in. Add a password or a passkey first.",
  "code.more_than_you_hold":
    "You cannot give what you may not do yourself, nor change somebody who may do more.",
  "code.no_session": "A key is not signed in, so it cannot sign out.",
  "code.no_such_key": "This key is no longer there.",
  "code.not_your_key":
    "Only the person a key belongs to can give it more, a later end or a new secret. Take the key over first.",
  "code.person_only": "Only a person can take a key over, not another key.",
  "code.has_keys": "This person has keys. Say what becomes of each.",
  "code.no_such_passkey": "This passkey is no longer there.",
  "code.no_such_person": "This person is no longer there.",
  "code.no_such_session": "This sign-in has ended already.",
  "code.not_linked": "Your account is not connected with the login service.",
  "code.other_caller": "Somebody else is signed in here now.",
  "code.took_too_long": "The app did not get it done in time. Try again.",
  "code.changed": "This changed since you read it.",
  "code.fresh_sign_in_needed": "Sign in again to do this.",
  "code.home_unproven":
    "The app cannot see where you come from, so it takes no key without encryption. Use the https address.",
  "code.invalid_next": "The list changed. It is read from the start.",
  "code.not_found": "This is no longer there.",
  "code.non_canonical_path": "The app does not accept this address.",
  "code.permission_needed": "You may not do this. It needs the permission “{permission}”.",
  "code.repeat_differs": "The page repeated something in another form. Reload it and try again.",
  "code.too_many_repeatable": "Too much was sent at once. Try again in a few minutes.",
  "code.upgrade_needed": "This address takes another kind of connection.",
  "code.sign_in_needed": "You are signed out.",
  "code.key_in_clear": "This key must not be sent without encryption.",
  "code.tag_needed": "Read this again before you save it.",
  "code.too_large": "This is too large. At most {max_bytes, number} bytes.",
  "code.too_many_waiting": "Too many pages are open at once. At most {max, number}.",
  "code.wrong_content_type": "The app does not accept this kind of file.",
  "code.wrong_method": "The app does not know this way of asking.",
  "code.wrong_range": "The file has no such part.",
} as const;
export type LibraryWords = typeof english;
