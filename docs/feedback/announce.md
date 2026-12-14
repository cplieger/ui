# announce

`@cplieger/ui/announce`

Says a message to a screen reader without showing it, for a change the eye sees but a reader would not hear, such as a list that filtered or a row that moved. The [status guide](../guide/status.md) says when to use it.

```ts
import { announce, installAnnouncer } from "@cplieger/ui/announce";

installAnnouncer({ signal: page.signal }); // at startup
announce("33 entries match");
announce("Sonarr stopped answering", "assertive");
announce(input.value, "polite", { from: stepper }); // a reading of one element's state
```

- A modal dialog makes everything outside it inert, live regions included. So `announce` writes to a polite and an assertive region inside the topmost modal dialog, and to the page's pair when none is open. Any modal dialog works, whoever opened it.
- `installAnnouncer` makes the page's pair, and gives each dialog its pair before it opens, since a reader can miss a region made in the same change that fills it. A dialog's close empties its regions, so an old message is not read again when it next opens.
- The region is emptied and written 100ms later, so the same message twice is written twice. A different message at the same politeness within those 100ms joins the first as its own sentence and the pause starts again, so both reach the region in one update. The same message twice within them is written once. The tests check what reaches the region in Chromium, Firefox and WebKit. What a given screen reader then speaks, and when, is its own, and a reader can be set to skip live regions.
- `from` names what says the message, such as the element whose state it reads. A message with the same `from` within the pause replaces the waiting one, at either politeness, instead of joining it, so a held key reads only its last stop. Pass it for a reading of current state (a value, a place, a sort order), never for an event such as a removed row, which must not drop the one before it. Without `from`, each message is its own source. The chart, stepper, reorder and sortable table pass their element. A modal dialog that opens during the pause takes the waiting words with it, and one that closes during it hands its waiting words to the modal under it, or to the page. The modal on top is the one opened last, whatever the DOM order. A dialog or region removed during the pause hands its words on the same way, and a region removed from the pair is made again.
- With no announcer installed and no dialog open, `announce` does nothing.
