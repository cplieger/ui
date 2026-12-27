# Principles

These are the decisions every part of `@cplieger/ui` follows, and what an app can rely on because of them. [The design language](design.md) covers the look, and [CONTRIBUTING.md](../CONTRIBUTING.md) the rules and checks that hold a change to these.

## The platform first

The browser's own elements do the behaviour:

- `<dialog>` for dialogs and sheets
- `popover` with CSS anchor positioning for menus, tooltips and panels
- `<details>` for sections that open and close
- native checkboxes, radios and selects for choices

A script exists only for what the platform lacks, such as a menu's keys, a toast's queue or a press under a finger. It works on the element already in the page instead of replacing it, so a piece's markup keeps working when the script has not loaded. The modules work on elements in the document. Inside a shadow root they are not supported. A feature one engine lacks is used only where its absence still leaves something usable.

## Nothing runs on import

Importing a subpath adds no listener and changes no element. An app calls an `install…` function once for a behaviour the whole page shares, or an `enhance…` function for one element. Each takes an `AbortSignal` that ends it. A page-wide install keeps one set of listeners until every caller's signal has aborted, so one part of the page ending never removes another part's behaviour.

A page that replaces a fragment on every live update aborts the old fragment's signal and enhances the new one. So every `enhance…`, `install…` and `mount…` keeps six rules:

1. A signal that has already aborted installs nothing.
2. A second call on the same element follows the module's stated contract. An enhancement on the same element replaces the first: the first ends, and the second installs anew. A page-wide install is shared, on its first call's options, until its last caller's signal aborts. A button and a context menu share one menu on purpose, and the enhancement that opened it owns the choice. A live chart takes new data through `update()` and refuses a second render, and a moving loader refuses a second call, since its 5 seconds of motion run on one clock.
3. On abort a module takes back only what it wrote. An attribute the served markup already had stays.
4. Work that finishes after the abort writes nothing: no state, no announcement, no app callback and no timer.
5. Bad markup or input throws a `TypeError` that names the module and the missing hook before the first write, so the server's HTML stays usable. A refused value that may hold a secret, such as a secret's state, is removed from the page as the throw comes, so neither the page nor the error keeps it. A loop over items the server wrote contains one bad item and goes on with the rest.
6. An app callback run from shared or timed code goes through `safely`, so one throw cannot leave the module half written or stop a timer other elements share.

Each lasting module's `<module>.lifecycle.test.ts` runs its row through these cases with `src/core/lifetime/test-helpers/table.ts`.

## Input never waits on a timer

A busy page can delay a timer by seconds. A key, a press or a dismissal therefore takes effect in the task that delivers it, and whatever closes a menu or a dialog is ready the moment it opens. A timer measures only a deliberate length of time, such as a finger held still.

## One prefix

Classes are `.cp-*` and custom properties `--cp-*`. `data-cp-*` names the state a script writes and a hook a script reads on any element, such as `data-cp-tip`. An option an author sets on a library element is a plain attribute, such as `data-tone` or `data-variant`. So is `data-theme` on `<html>`, which the theme script writes and an app may set too.

## Elements follow their container

An element sizes itself to the box it sits in, not to the window, so it works the same in a rail, a dialog, a detail panel or on a phone. No element asks which region holds it. The window sets only the frames and the overlays, by the width tiers in [Space and layout](design.md#space-and-layout). It decides where the app frame, list and detail, settings and the gate page put each region, what the header shows, and where a dialog or a toast appears.

## Steady under change

- A control never jumps when its words change. A button that confirms in place glides to its new width, and in a split button or a table's actions cell it holds its widest word, so nothing after it moves.
- Inputs and buttons share one control height, apart from `data-size="sm"` and menu items, which are smaller under a mouse and the same height under a finger. A border never adds height.
- Motion shows what changed. It stays off anything done all day, such as typing or switching tabs, and off anything that loads, as [Motion](design.md#motion) sets out.

## Colour from a few seeds

An app chooses its colour seeds, and every step, tone and harmony colour derives from them in both themes, as [Colour](design-colour.md) sets out. A state's colour comes from `data-tone`, never from a colour written in the app.

## Every input, every engine

Every element works with a finger, a mouse and a keyboard, and sizes itself for the pointer tier: the device's primary pointer, which the browser reports, or the tier the app states. CI tests each one in Chromium, Firefox and WebKit, apart from the few tests that need Chromium's DevTools protocol.

## The gallery is the finish line

`gallery/` shows each element on a card, and the card is the element's reference. A card marked Built shows its element's look and behaviour through the library's public classes and modules alone, so a change to an element in `src/` shows on its card. The sample data, the made-up server behind a callback and the frame around the card are the gallery's. A card is marked Mockup while any of its look comes from `gallery/gallery.css`, a component on it is simulated rather than the library's, or an action it shows does nothing. A change meant to leave the look alone is checked against the cards before and after.

A change to a shared value, such as a colour, a shadow or a spacing, reaches every element that uses it. Before it lands, every card is looked at in both themes, old beside new, and goes through the [checks by hand](accessibility.md#checks-by-hand).

## Apps describe, the library draws

Every UI element is built here, even when only one app uses it, so the next app finds it ready. An app keeps the code that is not UI: its data, routes, permissions and rules, and its words, which it passes to the elements as options. Its stylesheet holds only its colour seeds and its own tones and glyphs. The app also adds its logo. [testing](testing/testing.md)'s checks fail anything more in its stylesheet or on its screens.

A page is an arrangement of pieces in zones, each showing data of the app's own API. A piece is an element of this library, and a zone is a part of the page that holds pieces. An app will describe that arrangement as data, in JSON files, and a package in this repository will draw the page from it. A description will name pieces, their documented options and the fields of the API, as the app's OpenAPI document names them. It will hold no style, no markup and no code. Until that package is released, a page is put together from the library's markup and modules, as the [layouts guide](guide/layouts.md) shows.

A piece is built in a general form, for apps that do not exist yet as well. An app's need goes down these steps and stops at the first that works:

1. An existing piece is tried as it is, with its options.
2. When it almost fits, the piece gains the missing feature, for every app.
3. When neither works, a new piece is proposed. The proposal says why the first two steps do not fit, and its features come from what every app that could use it needs, never from one app's page. The maintainers of all the apps review its design before it is built, and each app that uses it tries it afterwards.

When none of the three fits, the maintainer of this repository decides whether the app gets a custom component or a library of its own.

Several forms of one thing are options of one piece. An app never overrides, wraps or restyles a piece. A difference it needs becomes a documented option that every app can use.

Overlays coordinate through the browser's top layer and the DOM. There is no central overlay stack, focus manager, portal or positioning engine. Interaction code is shared between modules only once the same failure is reproduced in two real enhancers, and that composed case becomes its test.
