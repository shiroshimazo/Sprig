# Design tokens

Design tokens are optional. Follow the user's instructions and any preference in `context.md`. Reuse existing project styles for routine changes.

When a new interface needs styling and no preference or theme exists, ask once before choosing values:

> Would you like to provide your own design tokens, have me suggest a set for approval, or continue without tokens?

- **Provide my own** — Wait for the user's values or theme file before styling.
- **Suggest a set** — Adapt the examples below to the project and get approval before applying them.
- **Skip tokens** — Use consistent styles and existing components without creating a token file or requiring token definitions.

Keep the choice for the project unless the user changes it. The examples below apply only when requested.

## Colors

| Token | Light | Dark if supported | Use |
| --- | --- | --- | --- |
| surface | #FFFFFF | #111827 | Forms and tables |
| background | #F8FAFC | #0F172A | Page |
| text | #111827 | #F8FAFC | Primary content |
| muted | #475569 | #CBD5E1 | Hints and secondary text |
| border | #64748B | #94A3B8 | Control boundaries |
| accent | #1D4ED8 | #93C5FD | Actions, links and focus borders |
| on-accent | #FFFFFF | #0F172A | Text on accent fills |
| error | #B91C1C | #FCA5A5 | Error messages and invalid fields |
| success | #166534 | #86EFAC | Successful operations |
| warning | #92400E | #FCD34D | Warnings |

Pair status colors with text. Check each actual text and background pair for at least 4.5 to 1 contrast for normal text. Check large text, essential boundaries and focus indicators for at least 3 to 1.

## Shared scales

| Tokens | Starting values |
| --- | --- |
| font-family | System sans-serif |
| type-helper, type-label, type-body, type-form, type-page | 12, 14, 16, 20, 28 px equivalents in rem |
| weight-body, weight-label, weight-heading | 400, 500, 600 |
| space-1 through space-7 | 4, 8, 12, 16, 24, 32, 48 px |
| radius-control, radius-panel | 6, 8 px |
| border-width, target-min | 1, 44 px |
| shadow-overlay | 0 2px 8px rgb(0 0 0 / 12%) |
| duration-feedback, easing-feedback | 150ms, ease-out |

Disable nonessential motion for reduced motion preferences. Follow [[08-visual-style-rules]] for nested corners, focus and component states.
