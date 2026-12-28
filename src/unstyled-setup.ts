// Keeps the words only a screen reader reads out of the layout, as the style
// sheet does, for the tests that run without it. An announcement is written
// after a pause: in the layout it can move a button away between its press
// and its release.

const style = document.createElement("style");
style.textContent =
  ".cp-visually-hidden { position: absolute; overflow: hidden; inline-size: 1px; block-size: 1px; }";
document.head.append(style);
