# output

`@cplieger/ui/output`

The lines a running job writes, such as an install, in a box of a dozen lines that follows its end. Where somebody scrolls up to read, it stays there, and a button leads back to the end.

```ts
import { output } from "@cplieger/ui/output";

const out = output(document.getElementById("output"), { name: "Output of the update", signal });
out.show(job.lines); // again with each new line, always with all of them
```

- `show(lines)` is given all lines there are. When they go on from the last ones, only the new ones are added, and those that an app has dropped at the start are taken away. What a person reads stays where it is, and what they have marked stays marked. Another text begins anew at its end.
- `name` is what a screen reader calls the box, which is a stop for the keyboard once it scrolls. New lines are not read out, since a job can write hundreds: say how the job stands in a status line beside it.
- `end` is the word of the button, by default "To the end". `signal` ends it, and a second call on the same host replaces the first.
- The text is shown as it is. Take colour codes of a terminal out before.
