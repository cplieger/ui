# Settings controls

Which control a setting takes. The settings page, its saving and its words are in the [layouts guide](guide/layouts.md#settings).

## Controls

- A `.cp-switch`, a native checkbox with `role="switch"`, is for an on or off that takes effect at once. Its label names the setting and stays the same in both states. In a category with Save, the same on or off is a `.cp-checkbox`, since a switch reads as already applied.
- A `.cp-segmented` choice is for two to four short options, such as System, Light and Dark. More, or longer, options take a `.cp-select`.
- A number with a unit names the unit in its label or its help, such as "Check every (minutes)".
- A small count with a short range, such as parallel checks from 1 to 8, is a `.cp-stepper` from [stepper](forms/stepper.md).
- A radio that needs a value of its own, such as "Every 30 minutes", is a `div.cp-list-row` holding its radio and a `span[data-part="field"]`, as [choice](forms/choice.md) describes.
- A setting this page cannot change, because a file on the host the app documents or an administrator sets it, shows its value in a `.cp-set-elsewhere` line where the control would be, with a neutral `.cp-chip` naming where it is set, such as "from config.yaml", and one sentence of help on how to change it, such as "Changes only at startup: edit config.yaml and restart the server." It is never a disabled control, so its value stays readable and selectable.
- A stored secret, such as an API key, shows its state, "Saved", "Not set" or "Saved, but it cannot be read", and "Replace". Replace opens an empty field with a Show button inside it, in a `.cp-input-wrap`, and "Keep saved value" puts the saved one back. A secret that may be empty offers "Clear" too. A save sends nothing for a kept secret and the field's path in `clear` for a cleared one. [secret](forms/secret.md) drives the state, Replace, Keep saved value, Clear and the Show button.
- Several values from a fixed set, such as the subtitle formats to ignore, follow [Several from a fixed set](design-patterns.md#forms): a few, or a longer set in named groups such as text, picture and broadcast formats, are checkboxes in a `.cp-choices` with "Reset to default" at the end of the legend's line.
- A service the app reaches gets "Test connection" from [`@cplieger/ui/connection-test`](forms/connection-test.md), which marks the field at fault.
