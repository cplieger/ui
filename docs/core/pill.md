# pill

`@cplieger/ui/pill`

Slides one raised pill under the chosen segment of a `.cp-segmented`, the selected tab of a `.cp-tabs` tablist, the current link of a `nav.cp-tabs` or the current destination of the header's `.cp-nav` in its bottom bar, on a spring, instead of each choice filling on its own. The pill lands without motion when the page first draws and when the group resizes, and slides when the choice changes. Under reduced motion it moves at once, since the choice's own state already says which is chosen. The [navigation guide](../guide/navigation.md) says when to use it.

```ts
import { enhancePill } from "@cplieger/ui/pill";

enhancePill(document.querySelector(".cp-segmented")!, { signal: page.signal });
```

- The segmented choice works without it: the chosen segment then fills itself. So do tabs and the bottom bar.
- On the header's `.cp-nav` the pill shows only under 40rem, where the nav is the bottom bar, as the destination's own inset mark. At full width each link keeps its own fill.
- It follows a radio's `change`, a tab's `aria-selected` and a link's `aria-current`, whatever script sets the attribute. [tabs](../navigation/tabs.md) adds it to its strip.
- On a segmented choice the pill follows any change on the page, so it hides when another control clears the choice, as a typed date clears a date range's quick range, and it follows a form's reset.
- A page can be served with the group's `<span class="cp-pill" aria-hidden="true">` already in it as its first child, so the choices draw over it before any script runs. `enhancePill` then places and moves that pill rather than adding a second, and moves it to the front if it was served elsewhere in the group.
- A second call on one group replaces the first, so the group keeps one pill. Aborting `signal` removes a pill it added and puts a served pill back as it came. A group whose children an app rebuilt without the pill is enhanced again with a new `signal`.
