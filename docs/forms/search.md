# search

`@cplieger/ui/search`

A search field with the glass at its start and a clear button at its end, which shows only while the field holds text. The stylesheet draws the glass, and `enhanceSearch` gives an empty clear button its `x` icon span. The [forms guide](../guide/forms.md) says when to use it.

```html
<div class="cp-search">
  <input class="cp-input" type="search" placeholder="Search titles…" aria-label="Search titles">
  <button class="cp-button" data-variant="quiet" type="button" aria-label="Clear search" data-cp-tip="Clear search"></button>
</div>
```

```ts
import { enhanceSearch } from "@cplieger/ui/search";

enhanceSearch(search, { signal: page.signal });
```

- The field needs a placeholder, which is how the stylesheet tells that it is empty. While it is empty, the clear button is hidden, so it is neither reached by Tab nor heard. Name the clear button and give it the same tip, such as "Clear search".
- The field keeps 10em of room for typed text beside its glass and clear button, or the whole row when the row is narrower, so in a row that wraps what is typed stays in view and what follows the field wraps under it.
- The clear button is a field's end button, the size and place of Show on a password in a `.cp-input-wrap`. It rings at no offset, inside the field's border, so no part of its ring lies over the border. Under a finger its target reaches 44px.
- A press of the clear button empties the field, fires `input` on it as typing would, and gives focus back to it.
- A `.cp-loader` with `data-size="ui"`, or a `.cp-inline-load` holding one, placed in the `.cp-search` stands in for the glass while results load, at its size.
- `signal` removes the listener.
