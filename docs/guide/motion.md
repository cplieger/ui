# Motion

Which motion element plays for which change. The durations, curves and reduced-motion rules every part follows are in [Design language](../design.md#motion). Each element's page holds its API: [roll](../core/roll.md), [sparkle](../core/sparkle.md) and [view-transition](../core/view-transition.md). The [inventory](inventory.md#motion) lists the classes.

## Which motion

- Words or a number that change in place, such as a button's busy and done words or a count, roll, through [roll](../core/roll.md). A number that shrinks rolls down.
- A route change cross-fades, and a theme change from a theme toggle grows from the button, through [view-transition](../core/view-transition.md).
- A rare moment of delight, such as a finished setup or a hidden surprise, throws stars, through [sparkle](../core/sparkle.md). It never marks routine work.
- Rows that move in a live list or table glide by the list's own module, such as [held-list](../data/held-list.md), [keyed-list](../data/keyed-list.md) or [reorder](../data/reorder.md), and a section that opens and shuts glides by the stylesheet, as [disclosure](../navigation/disclosure.md) says.
- Nothing plays on load, on scroll, or on an action repeated all day, such as typing or switching tabs.
