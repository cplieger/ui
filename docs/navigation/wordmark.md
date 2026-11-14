# wordmark

`@cplieger/ui/wordmark`

A small surprise hidden in the app's name: five quick presses on a `.cp-wordmark` flip its `.cp-mark` round once on a spring and throw stars from it. The presses fall within 1.5 seconds; a slower press starts the count again. Under reduced motion nothing plays.

```html
<a class="cp-wordmark" href="/"><span class="cp-mark" aria-hidden="true">R</span><span class="cp-hidden-narrow">Release tracker</span></a>
```

```ts
import { enhanceWordmark } from "@cplieger/ui/wordmark";

const name = document.querySelector<HTMLElement>(".cp-wordmark");
if (name !== null) {
  enhanceWordmark(name, { signal });
}
```

- `enhanceWordmark(wordmark, { signal })` listens for presses on `wordmark` until `signal` aborts. Each press still does what the wordmark does, such as going home.
- The flip turns the mark by `rotate` and the stars come from [sparkle](../core/sparkle.md), so the compositor draws both.
