# press

`@cplieger/ui/press`

One pressed state for a mouse, a finger, a pen and the keyboard. It puts `data-cp-pressed` on the control being pressed, so a stylesheet can draw a press that also shows under a finger. `:active` alone cannot, because iOS Safari applies it only where a page listens for `touchstart`, and a quick tap in any browser holds it for a frame or two. The [buttons guide](../guide/buttons.md) says when to use it.

## Usage

```ts
import { installPress } from "@cplieger/ui/press";

const page = new AbortController();
installPress({ signal: page.signal }); // at startup
page.abort(); // removes the listeners and every data-cp-pressed they set
```

```css
.my-button:is(:active, [data-cp-pressed]) {
  transform: scale(0.97);
}
```

`@cplieger/ui/css/system` already draws its press from both, so an app on the design language only calls `installPress()`.

## API

- `installPress(opts?)` starts listening on `document`. Every call shares one set of listeners.
- `PressOptions` = `{ signal? }`, an `AbortSignal` that ends the call's hold on the listeners. Once no call holds them, they go, with every `data-cp-pressed` they set. A call without a signal holds them for the page's life. A call whose signal has already aborted installs nothing.
- An app on `@cplieger/reactive` passes its owner's `signal` (`createRoot((dispose, owner) => …)`), so the press ends with that owner.

## What it presses

- An enabled `button`, a `[role="button"]`, a `summary` and an `a[href]`, a checkbox or radio through the `label` that wraps it, from the box or from the words, and a listbox's `[role="option"]` under a pointer. `disabled` or a disabled `fieldset` takes a button or a checkbox out, and `aria-disabled="true"` takes out any of them.
- The nearest of those from the event's target. An element inside a shadow root is not supported, as [Principles](../principles.md#the-platform-first) says.

## A control that cannot act now

A control with `aria-disabled="true"` takes no click, middle click, Enter or Space. The control is the nearest, from the event's target, of a `button`, an `input` a click acts on (a button, submit, reset, image, checkbox or radio), a `summary`, an `a[href]`, or an element whose role is `button`, `link`, `checkbox`, `radio`, `switch`, `tab`, `option` or a `menuitem` role. Its own action is prevented, a link's navigation and a box's check among them, and the event stops in the document's capture phase, so none of the app's handlers on the control or above it runs. Enter in a form's field that would submit through such a button submits nothing. Whether the control can act is read at each event, so removing the attribute lets the next press through. A field that takes text keeps every click and key, and a control inside an unavailable one, such as a button in an unavailable option, is its own. Only a capture listener on the window or the document still hears the event, as the [tooltips](../overlays/tooltip.md) do to show the control's reason on a tap. [A control that cannot act now](../guide/buttons.md#a-control-that-cannot-act-now) says what the control shows.

## A mouse on a tablet

An iPad with a keyboard and a trackpad still calls a finger its main pointer, so by the media feature alone its controls would keep a finger's sizes. While `installPress()` listens, a mouse or a trackpad that moves there sets `data-cp-mouse` on `<html>`, and the stylesheet gives the mouse's sizes, and its hover where the browser reports a pointer that can hover. A tap brings the finger's back. Nothing changes its size while something is pressed or in the 300ms after it, so each click lands on what was pressed. A finger or a pen that moves changes nothing, and an app that states `data-pointer="coarse"` keeps the finger's sizes.

## When the press shows

| Input | The press shows | It ends |
| --- | --- | --- |
| Mouse | at once | when the button comes up, but not before it has shown for 150ms |
| Finger or pen | after 100ms, or at release for a quicker tap | as for a mouse |
| Space | at once, on a button, `[role="button"]`, `summary` or a checkbox or radio | when the key comes up, but not before it has shown for 150ms |
| Enter | for 150ms, on a button, `[role="button"]`, `summary` or link | on its own |

The numbers follow the platforms. Android shows a touch press after its 100ms tap timeout, and Blink holds `:active` for 150ms after a tap.

The press ends early, and shows nothing more, in three cases:

- The browser cancels the pointer, as it does when a scroll starts.
- A finger or pen travels more than 8px, Android's touch slop.
- A Space press loses focus, or the window loses focus.

A mouse dragged off its control hides the press and brings it back on return, as a native button does.

## Notes

- A component can call it for itself without stacking listeners, since a second call joins the first.
- The listeners are passive and run in the capture phase, so a handler that stops a `pointerup` does not leave a press showing, and none of them blocks scrolling.
- One press shows at a time, plus the last one finishing its 150ms.
- A key held down repeats no press, and a key with Ctrl, Alt or Meta, or one an input method sends (Safari's after the composition ends included), presses nothing.
- The guard holds while any call holds the listeners, and goes with them.
- The module installs nothing when it is imported.
