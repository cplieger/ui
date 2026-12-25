# secret

`@cplieger/ui/secret`

A stored secret, whose value never comes back to the browser, the Show button of a password field, and a new secret shown once. The [forms guide](../guide/forms.md) says when to use it.

```html
<div class="cp-field cp-secret" data-cp-state="set">
  <span class="cp-label" id="key-l">OpenSubtitles API key</span>
  <div data-part="saved">
    <span class="cp-icon" data-cp-icon="lock" aria-hidden="true"></span><span data-part="state">Saved</span>
    <button class="cp-button" data-size="sm" type="button" aria-describedby="key-l">Replace</button>
    <button class="cp-button" data-size="sm" type="button" data-part="clear" aria-describedby="key-l">Clear</button>
    <input type="checkbox" name="clear" value="opensubtitles.key" hidden disabled>
  </div>
  <div data-part="edit">
    <div class="cp-input-wrap">
      <input class="cp-input" name="key" type="password" aria-labelledby="key-l" autocomplete="new-password" disabled>
      <button class="cp-button" data-variant="quiet" type="button" aria-label="Show OpenSubtitles API key" data-cp-tip="Show the key">
        <span class="cp-icon" data-cp-icon="eye" aria-hidden="true"></span>
        <span class="cp-icon" data-cp-icon="eye-off" data-part="on" aria-hidden="true"></span>
      </button>
    </div>
    <div><button class="cp-button" data-variant="quiet" data-size="sm" type="button" data-part="keep">Keep saved value</button></div>
  </div>
</div>
```

```ts
import { enhanceReveal, enhanceSecret } from "@cplieger/ui/secret";

const key = enhanceSecret(secret, { signal: page.signal });
enhanceReveal(showButton, keyField, { signal: page.signal });
// After a save, what it did to the secret, then the guard's new start
// from the values the answer holds.
key.saved(answer.outcome["opensubtitles.key"]);
guard.saved(answer.values);
```

- `data-cp-state` is the secret's state as the read's `secrets` object gives it for the field's path: `"set"`, `"not_set"` or `"unreadable"`, stored but its seal will not open. Any other value throws a `TypeError` and is removed, since it may be the secret itself. The words are Saved, Not set, and "Saved, but it cannot be read" in the danger tone, each with its icon, unless `words` gives others. A secret that is not set offers Set and Cancel in place of Replace and Keep saved value, and no Clear.
- Outside the field the field is disabled, so a form sends nothing for it, which the server reads as "keep". Only a replacement typed into the field sends a value. Ship the field and the checkbox `disabled`, as above, so a form sends neither before the script runs.
- A submit with the field open and empty is stopped, before any other submit listener runs, with "Type the new value, or choose Keep saved value." (or Cancel) as the field's error and focus in the field, since the server refuses an empty string and the whole save with it.
- Replace, or Set, opens the field empty with focus in it. Keep saved value, or Cancel, empties the field, firing `input` if it held text, goes back to the state and gives focus to Replace.
- Clear is a toggle, `aria-pressed`, for a secret that may be empty. It ticks the hidden `clear` checkbox, whose `value` is the field's path, so the form sends that path in `clear`, and shows "Clears when you save". A second press unticks it. Replace unticks it too, so a save never sets and clears one field. Each tick fires `input`, so [the guard](form.md#unsaved-changes) counts it. The checkbox is enabled and checked only while Clear is pressed, also when the browser restores the form or brings the page back, so a box it restored checked sends nothing. Leave Clear and the checkbox out of a required secret, which the server refuses to clear. One without the other throws a `TypeError`.
- A discard, the form's reset, puts the read's state back.
- `enhanceSecret` returns `read(state)` and `saved(outcome)`. `read(state)` shows a state a read answered and drops a typed replacement or a Clear, their defaults included, unless the person changed the field after the form's last submit, which is the save: a replacement typed or a Clear chosen while that save was busy stays, since the save did not send it. `saved(outcome)` does the same from what a save answered for the field's path: `"kept"` leaves the state, `"replaced"` reads as set and `"cleared"` as not set. Any other value throws a `TypeError`. Call either before `guard.saved(values)`, which keeps a field changed during the save as a change.
- A refused state or outcome is never repeated in the error or the page, since it may be the secret itself.
- `enhanceReveal` switches the field between `password` and `text`. The button is a `.cp-button` holding the drawing at rest followed by the one marked `data-part="on"`. It keeps its name, such as "Show password", and `aria-pressed` says whether the text shows, while the drawing marked on stands in for the one at rest. A second call on the same button replaces the first.
- Every secret the app uses is a secret field in its settings, never a value set elsewhere. The environment may seed one at first start, and the read then reports it as any other.
- `words` gives the words the script writes, each one in place of its default:

| Word | Default |
| --- | --- |
| `set` | "Saved" |
| `notSet` | "Not set" |
| `unreadable` | "Saved, but it cannot be read" |
| `clears` | "Clears when you save" |
| `replace` | "Replace" |
| `setNew` | "Set" |
| `keep` | "Keep saved value" |
| `cancel` | "Cancel" |
| `empty(keep)` | "Type the new value, or choose {keep}." |

- The Clear button's words are the app's markup.
- A secret with no `data-part="saved"`, Replace button, `data-part="keep"` or field throws a `TypeError` naming what is missing, before it writes anything. A second call on the same secret replaces the first. `data-cp-state` shows `edit` while the field is open and `clear` while Clear is pressed; when the signal aborts, or a second call replaces the first, it goes back to the secret's last state from the server, as served or as the latest `read` or `saved` gave it, so the next call reads that state.
- `signal` removes the listeners.

## Shown once

```ts
import { enhanceCopy } from "@cplieger/ui/copy";
import { shownOnce } from "@cplieger/ui/secret";

const once = shownOnce(keyElement, { dialog, signal: page.signal });
enhanceCopy(copyButton, { source: keyElement, onCopy: once.copied, signal: page.signal });
```

- A new key or link shows once, in the `.cp-code` of the panel or dialog that made it. Until `copied()` runs, Escape and a press outside shake `dialog` and keep it open, saying "Copy it first. It is not shown again." to a screen reader, while Done or Cancel still close it. It needs [`installDialogs()`](../overlays/dialog.md).
- The text is cleared when the dialog closes and when the page is hidden, so it never comes back from the back-forward cache.
