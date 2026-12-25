# Surfaces

Which surface holds a part of a screen, and how surfaces set off from each other. [Design language](../design.md#shape-and-depth) gives the radii and depth, [theme](../core/theme.md) stores the person's light, dark or system choice, and the [inventory](inventory.md#surfaces) lists the classes.

## Which surface

- An in-flow surface separates from its neighbour by one line, never a fill and a line together. A `.cp-panel`, a figure tile, an accordion, a list-detail's detail, a boxed list and a scroll region are each one outline with no fill, and nested cards do not exist.
- A shadow marks only an overlay a gesture opened, such as a menu, a dialog or a toast, as the [overlays guide](overlays.md) lists.
- A table wider than its box scrolls inside a `.cp-panel[data-flush]` or a `.cp-table-scroll`, which is a named stop for the keyboard only while the table overflows.
- A row of actions is a `.cp-toolbar`, and a line of facts is a `.cp-meta`.
- A state is a tinted fill, a glyph and a word. No surface, row or notice carries a coloured leading edge.
