/**
 * words.en.ts: every fixed sentence of the pages, in English, which is the
 * source of all other languages. A note stands beside a sentence a
 * translator could take wrongly.
 * @module
 */

export const english = {
  "page.skip": "Skip to content",
  "page.main": "Main",
  "page.dark": "Dark theme",
  "page.account": "Account of {name}",
  "page.version": "Version {version}",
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
  "form.unsaved": "{count, plural, one {# unsaved change} other {# unsaved changes}}",
  "form.unsaved_label": "Unsaved changes",
  "form.saved": "Saved.",
  "form.not_saved": "Your changes are still here and not saved.",
  "form.leave": "Leave without saving?",
  "form.leave_more": "What you changed is not saved.",
  "form.leave_yes": "Leave",
  "form.leave_no": "Stay",
  "form.wrong": "{count, plural, one {One thing needs} other {# things need}} a correction",
  "form.elsewhere":
    "Somebody else saved this meanwhile. Your changes are still here and not saved yet.",
  "form.elsewhere_value": "Changed elsewhere to “{value}”",
  "form.nothing": "nothing",

  "fault.missing": "This is needed.",
  "fault.out_of_range": "Allowed is {min} to {max}.",
  "fault.at_least": "At least {min}.",
  "fault.at_most": "At most {max}.",
  "fault.choose": "Choose {min} to {max}.", // several of a list may be ticked
  "fault.not_allowed": "Choose one of the values offered.",
  "fault.not_integer": "Enter a whole number.",
  "fault.not_boolean": "Choose yes or no.",
  "fault.not_number": "Enter a number.",
  "fault.not_time": "Enter a date and a time.",
  "fault.malformed": "This cannot be read.",
  "fault.other_type": "The file is not of the kind its name says.",
  "fault.other": "The page sent this in a wrong way ({code}). Reload it and try again.",

  "press.waiting": "Under way",
  "press.unanswered": "Waiting for the app", // the press got no answer
  "press.no_right": "Needs the permission “{permission}”",

  "code.changed": "This changed since you read it.",
  "code.encryption_needed":
    "This needs the encrypted address of the app, which starts with https and has the port {port, number}.",
  "code.forwarded_proto_required":
    "The proxy in front of the app does not say whether you came encrypted. Its settings need the header X-Forwarded-Proto.",
  "code.fresh_sign_in_needed": "Sign in again to do this.",
  "code.home_unproven":
    "The app cannot see where you come from, so it takes no key without encryption. Use the https address.",
  "code.host_not_allowed":
    "The app does not know the name in this address. Add the name to its settings.",
  "code.internal_error": "The app made an error. Its log says more under {request_id}.",
  "code.invalid_next": "The list changed. It is read from the start.",
  "code.invalid_request": "The app does not accept this as it is.",
  "code.not_found": "This is no longer there.",
  "code.non_canonical_path": "The app does not accept this address.",
  "code.other_site": "The app refused this because it did not come from its own page.",
  "code.other_version": "This page is older than the app. Reload it to go on.",
  "code.permission_needed": "You may not do this. It needs the permission “{permission}”.",
  "code.sign_in_needed": "You are signed out.",
  "code.key_in_clear": "This key must not be sent without encryption.",
  "code.tag_needed": "Read this again before you save it.",
  "code.too_large": "This is too large. At most {max_bytes, number} bytes.",
  "code.too_slow": "Sending took too long.",
  "code.too_many_waiting": "Too many pages are open at once. At most {max, number}.",
  "code.stopping": "The app is just stopping. Try again in a moment.",
  "code.wrong_content_type": "The app does not accept this kind of file.",
  "code.wrong_method": "The app does not know this way of asking.",
  "code.wrong_range": "The file has no such part.",
  "code.wrong_input": "The page asked in a wrong way ({path}). Reload it and try again.",
  "code.no_answer": "The app did not answer.",
  "code.wrong_answer": "The app answered in a way this page does not understand ({path}).",
  "code.unknown": "The app refused this: {code}. Its log says more under {request_id}.",
} as const;
export type LibraryWords = typeof english;
