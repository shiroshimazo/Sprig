Applies to any task that creates or changes a user interface.
Goal: modern, minimal, intentional. It should not look AI-generated or templated.

## Priority
Usability and accessibility come first, then style. Never sacrifice contrast, clarity, or tap targets for looks.

## Before designing
1. Follow the user's design token preference in [[09-design-token-guide]]. Tokens are optional.
2. Choose a visual direction that fits the product and audience, and record it in `context.md`. Do not default to a generic SaaS look.
3. Reuse existing components and styles, including tokens where applicable. Do not restyle what already exists.

## Minimal means
- Remove before adding. Every element must earn its place.
- Generous whitespace. Use a consistent spacing scale (for example 4/8/12/16/24/32/48).
- One accent color, used sparingly for primary actions and key states.
- A restrained neutral palette (3-5 neutrals) with strong text contrast.
- Keep accent colors restrained, especially in dark mode; check that less saturated colors still meet contrast requirements.
- Hierarchy through size, weight, and spacing, not decoration.
- Use thin 1px borders and follow the shadow rules below.

## Typography
- One font family, two weights at most for most screens.
- A defined scale (for example 12/14/16/20/28/40). Body text 14-16px.
- Left-align text. Keep line length around 60-75 characters.
- Tight, short headings. No gradient text.

### Headings

- Every page, modal, drawer, and form has one clear main heading that says what the user is doing (`Add category`, `Edit product`, `Delete order`).
- The main heading is the largest text in its container. Use at least 20px for modals and forms, and 28px for pages. Use semibold weight.
- Hierarchy inside a form: heading, then one short description (14px, secondary color), then field labels (13-14px, medium weight), then helper and error text (12-13px).
- Field labels must never be the same size or weight as the heading.
- Use real heading elements (`<h1>`, `<h2>`) and connect modals to their heading with `aria-labelledby`.
- Keep the heading to 1-4 words. Start with a verb for actions.

## Layout
- Align everything to a grid. Fewer, larger sections over many small boxes.
- Use smaller gaps within related groups and larger gaps between groups, so labels, fields, and actions read in the right order.
- Do not wrap everything in cards. Use spacing and dividers first.
- Add a distinct surface only when it helps focus attention on the most important group.
- Vary layout to fit the content. Do not repeat identical card grids.
- Mobile-first, responsive, with comfortable tap targets (44px minimum).

## Components
- One icon set, one stroke weight, consistent size. Never emoji as icons.
- One radius value family (for example 6-8px). Do not round everything fully.
- Buttons: one clear primary per view, secondary and ghost styles for the rest.
- Tables and lists: clean rows, subtle dividers, no zebra stripes unless needed.

### Shadows and interaction states

- When creating or updating cards (including KPI and table cards), buttons (including Add and Reset), text fields, textareas, search fields and filters, apply one static `shadow-xs` to each visible surface.
- Use Tailwind `shadow-xs` or CSS `var(--shadow-xs)` for `0 1px 2px rgba(0, 0, 0, 0.05)`. For dark-mode cards, use the existing `var(--card-shadow)` for `0 1px 2px rgba(0, 0, 0, 0.25)`. Preserve inset borders.
- Keep the shadow unchanged at rest, on hover, while pressed or active, and on focus. Never stack, enlarge or animate the shadow. Use border, background or text color for feedback. Keep a visible keyboard focus outline on buttons.
- For grouped fields, apply the shadow only to the outer wrapper. Inputs, icons and buttons inside the field share that surface.
- In the light sidebar, give hovered and active links a white background, a 1px `#E6E8EA` outline and `shadow-xs`. Apply all three to the same moving highlight so they stay aligned.

### Form fields

- Give search fields, text fields and other inputs clear labels or accessible names. Follow [[06-design-rules#Placeholders]] for placeholder text.
- Keep the static shadow during validation. Show errors with the error border, icon and message. Never add a glow or decorative focus ring.
- Show keyboard and pointer focus by changing the 1px border color. Keep the focus indicator visible with at least 3:1 contrast against adjacent colors.
- Keep the search placeholder visible whenever the field is empty, even on focus. Use at least 4.5:1 contrast against the field background. Reserve enough space for icons so they never cover the text.
- Match each search field icon's width and height to the placeholder font size. For example, pair 14px text with a 14px square icon. Center icons vertically with the text and keep button tap targets at least 44px.


Apply correct nested corner radius (outer radius = inner radius + padding) when building or reviewing UI. Use this whenever a rounded element sits inside another rounded element, such as cards with images or buttons, inputs with inner buttons, modals, dropdown menus with hover items, segmented controls, sidebars or bento grids, or when the user mentions border-radius, rounded corners, or corners that look "off", even if they don't ask for this rule by name.
# Concentric corner radius

## The rule

```
outer radius = inner radius + gap
inner radius = max(0, outer radius - gap)
```

The **gap** is the space between the two edges: the parent's padding, plus the parent's border width if it has one.

Why: two curves look parallel only when they share the same center. If both use the same radius, the gap gets wider at the corner and the shape looks pinched.

|Outer|Gap|Inner|Result|
|---|---|---|---|
|16px|8px|16px|Wrong|
|24px|8px|16px|Correct|
|16px|8px|8px|Correct|

## Which value to calculate

- If the container radius is already set by the design system, calculate the inner one.
- If the child radius is fixed (for example, a standard button), calculate the outer one.

## CSS

Keep radius and padding in variables so they cannot drift apart.

```css
.card {
  --radius: 24px;
  --pad: 8px;
  --border: 1px;
  border: var(--border) solid #ddd;
  border-radius: var(--radius);
  padding: var(--pad);
}

.card > .inner {
  border-radius: max(0px, calc(var(--radius) - var(--pad) - var(--border)));
}
```

## Tailwind (default scale)

```html
<div class="rounded-3xl p-2">   <!-- 24px radius, 8px padding -->
  <div class="rounded-2xl"></div> <!-- 16px -->
</div>
```

Check the project's theme first, because custom themes (including shadcn/ui) often change what each `rounded-*` class means.

## Edge cases

- **Gap equal to or bigger than the outer radius:** the formula gives 0 or less. A square inner corner is mathematically fine, but a small radius from the design system often looks better.
- **Large gap (about 24px or more):** the corners no longer read as a pair, so choose each radius on its own. This is a visual judgment, not a strict limit.
- **Pill shapes and circles:** `rounded-full` inside `rounded-full` already works.
- **Different horizontal and vertical padding:** use `border-radius: <R - padding-x> / <R - padding-y>`, or make the padding equal near the corners.
- **Child touching only some corners** (such as a card header image): apply the radius to those corners only.
- **More than two levels:** repeat the subtraction at each level.

## When reviewing UI

1. Find every rounded element nested in a rounded parent.
2. Measure the outer radius, the gap and the inner radius.
3. Report each mismatch as: element, current values, corrected value.
4. Fix it with the smallest change and leave the rest of the styling alone.

## Apple-style corners (squircle)

Use `apple-corners` when the user asks for Apple or iOS corners, squircles, or smoother rounding on buttons, cards and images. A squircle bends gradually where a straight edge meets a curve.

- Use the same curve across buttons, cards and images. Follow the nested radius rule above for their sizes.
- Always pair `corner-shape: squircle` with a nonzero border radius. Increase the radius if the corners look too tight.
- Keep circles and pills as plain `rounded-full`.
- Chrome and Edge support squircles from version 139. Safari versions without support keep the normal rounding automatically. No JavaScript is needed.

### CSS

```css
/* Example code for a button */
.button {
  border-radius: 24px;
  corner-shape: squircle;
}
```

### Tailwind v4

```css
/* Example code for the Tailwind stylesheet */
@import "tailwindcss";

@utility corner-squircle {
  corner-shape: squircle;
}
```

```html
<!-- Example code for a button and an image inside a card -->
<button class="rounded-3xl corner-squircle px-6 py-3">Buy</button>

<div class="rounded-3xl corner-squircle p-3">
  <img class="rounded-xl corner-squircle" src="photo.jpg" alt="">
</div>
```

## Motion
- Subtle and fast (150-250ms), ease-out. Purpose only: feedback and state change.
- No bouncing, floating, parallax, or looping decoration.
- Respect `prefers-reduced-motion`.

### Checkbox feedback

1. Show a pressed state immediately. Keep the value unchanged until activation. Clear the pressed state if the user cancels.
2. On activation, update the checked state immediately. Finish the checkmark transition in 150ms using `duration-feedback` and `easing-feedback` from [[09-design-token-guide]]. Skip the transition for reduced motion.
3. For task lists, strike through the completed task label as the checkmark appears. Keep the text readable. Remove the strike when unchecked. Leave labels unchanged for settings and selection.

Verify with a tap and the Space key. Toggle twice quickly and check that the mark and label match the final value.

## States
Every screen and component needs loading, empty, error, and success states. Design the empty state with a short helpful message and an action.

## Dark mode
If supported, follow the project's theming approach. Do not just invert colors. Re-check contrast.

## AI-slop blacklist (never do these)
- Purple-to-blue or rainbow gradients, gradient text, neon glows
- Glassmorphism or heavy blur used by default
- Large soft shadows on every card
- Emoji used as icons or decoration
- Centered hero with big gradient headline and two buttons
- Rows of three identical feature cards with icon, title, and description
- Fake stats, fake testimonials, lorem ipsum, or placeholder logos
- Filler copy ("Welcome back!", "Unlock the power of...", "Seamless experience")
- Random decorative blobs, orbs, grids, or sparkles
- Different radius, spacing, or colors on every component
- Using component defaults that clash with the project's visual direction

## Copy
Short, direct, specific. Say what the thing does. No hype words.

## Self-check before finishing
- [ ] Respects the user's choice about design tokens
- [ ] Could I remove any element without losing meaning?
- [ ] One clear primary action per view
- [ ] Contrast and focus states pass
- [ ] Cards, buttons and fields keep one consistent shadow across idle, hover, active and focus states in both themes. No glow or duplicate shadow appears.
- [ ] No item from the AI-slop blacklist
- [ ] Looks intentional, not like a template
- [ ] Every page, modal, and form has a clear, large main heading
