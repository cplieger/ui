# Icons

Which icon size to use, and what an icon needs beside it. The drawings, their stroke and the size tokens are in [Design language](../design.md#icons), and [icons](../foundations/icons.md) holds the factory and the glyphs the stylesheet paints with no script. The [inventory](inventory.md#icons) lists the classes.

## Which size

- `ui` (18px) beside a label, as in a button, a list row or a field. It is the default.
- `sm` (14px) beside small text, such as a chip's, a state's or a breadcrumb's.
- `inline` (1em) inside running text, at the size of the words around it.
- `lg` (24px) for a glyph that leads a larger block, such as a file drop area's, a confirmation dialog's or a danger figure's mark.
- `hero` (48px) for an empty state's glyph.

Only a cover's glyph is sized as a share of its box.

## What an icon needs

- An icon is decorative (`aria-hidden="true"`). The control that holds it carries the name.
- Every icon-only control, links and tabs included, has an accessible name and a tooltip with the same words, through `data-cp-tip`.
- A drawing whose name ends in `-left` or `-right` faces the other way in a right-to-left context, so pick it by the direction it means.
