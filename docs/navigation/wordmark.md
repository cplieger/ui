# wordmark

`@cplieger/ui/wordmark`

A small surprise hidden in the app's name: five quick presses on a `.cp-wordmark` flip its `.cp-mark` round once on a spring and throw stars from it. The presses fall within 1.5 seconds; a slower press starts the count again. Under reduced motion nothing plays. The [navigation guide](../guide/navigation.md) says when to use it.

```html
<a class="cp-wordmark" href="#overview"><span class="cp-mark" aria-hidden="true">R</span><span class="cp-hidden-narrow">Release tracker</span></a>
```

The five presses must reach the same wordmark on the page. A link that loads a new document on each press starts the count again, so the example goes home within the page, as an app with its own router does; a wordmark that loads the home page keeps working as a link and shows no flip.

A mark with a logo is named the same way: beside the written name an `<img>` takes `alt=""` and an `<svg>` `aria-hidden="true"`. A mark alone names the link, through an `<img>`'s `alt` or the link's `aria-label` with the svg `aria-hidden="true"`.

```ts
import { enhanceWordmark } from "@cplieger/ui/wordmark";

const name = document.querySelector<HTMLElement>(".cp-wordmark");
if (name !== null) {
  enhanceWordmark(name, { signal });
}
```

- `enhanceWordmark(wordmark, { signal })` listens for presses on `wordmark` until `signal` aborts. Each press still does what the wordmark does, such as going home.
- The flip turns the mark by `rotate` and the stars come from [sparkle](../core/sparkle.md), so the compositor draws both. A replay cancels only the flip, so an animation the app plays on the mark goes on.
