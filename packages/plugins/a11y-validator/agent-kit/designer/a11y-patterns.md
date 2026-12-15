# Accessible Patterns for Jay-HTML

Common accessibility patterns and how to fix validation errors. Each section corresponds to an a11y-validator rule.

## Images

Every `<img>` must have an `alt` attribute.

```html
<!-- Informative image -->
<img src="product.jpg" alt="Blue running shoes, side view" />

<!-- Decorative image (empty alt) -->
<img src="divider.svg" alt="" />
```

If the image is the only content of a link or button, the `alt` text becomes the accessible name.

## Form Labels

Every form control needs an accessible name. Three valid approaches:

```html
<!-- 1. Wrapping label (simplest) -->
<label>Email <input type="email" autocomplete="email" /></label>

<!-- 2. Explicit label with for/id -->
<label for="email">Email</label>
<input type="email" id="email" autocomplete="email" />

<!-- 3. aria-label (when no visible label) -->
<input type="search" aria-label="Search products" />
```

One label per control — don't nest multiple inputs in one `<label>`.

A placeholder is not a label. Hints, error messages, `autocomplete` tokens, sign-in fields and `:user-invalid` styling: see `forms-and-autofill.md` (findings starting with `[a11y/…]`).

### Checkbox and Radio

Same rules apply:

```html
<label><input type="checkbox" /> I agree to the terms</label>

<!-- Or with for/id -->
<input type="radio" name="size" id="size-s" />
<label for="size-s">Small</label>
```

A radio or checkbox that drives CSS (tabs, toggles, show-more) must stay focusable. Hide it visually with a `.visually-hidden` class (absolute, 1px, `clip-path: inset(50%)`), never with the `hidden` attribute or `display: none`: those take it off the keyboard, and the control works only with a mouse.

```html
<!-- Invalid: keyboard users cannot reach the tab -->
<input type="radio" name="tab" id="tab-details" hidden />

<!-- Valid: focusable, invisible -->
<label><input type="radio" name="tab" class="visually-hidden" /> Details</label>
```

Show focus on the visible part (`label:has(input:focus-visible)`), since the input itself is invisible.

### ARIA Labeling

`aria-label` must not be empty. `aria-labelledby` must reference existing `id` values:

```html
<!-- Valid -->
<span id="search-label">Search</span>
<input type="text" aria-labelledby="search-label" />

<!-- Invalid: empty aria-label -->
<input type="text" aria-label="" />

<!-- Invalid: missing id -->
<input type="text" aria-labelledby="nonexistent" />
```

## Buttons

Buttons need an accessible name — text content, `aria-label`, or a child `<img>` with `alt`:

```html
<button>Add to Cart</button>
<button aria-label="Close dialog"><svg>...</svg></button>
<button><img src="close.svg" alt="Close" /></button>
```

## Nested Interactive Elements

Links and buttons cannot contain other interactive elements. Browsers restructure the DOM and screen readers announce ambiguous controls.

```html
<!-- Invalid: button inside link -->
<a href="/product">
  Product Name
  <button>Add to Cart</button>
</a>

<!-- Invalid: link inside link -->
<a href="/category">
  Category
  <a href="/subcategory">Subcategory</a>
</a>
```

### Pattern 1 — Separate the interactions

Place each interactive element as a sibling:

```html
<div class="product-card">
  <a href="/product">Product Name</a>
  <button>Add to Cart</button>
</div>
```

For nested links, flatten into a list:

```html
<nav>
  <a href="/category">Category</a>
  <a href="/subcategory">Subcategory</a>
</nav>
```

### Pattern 2 — Stretched link with `::after`

Makes the entire card clickable via CSS while the button stays independent:

```html
<article class="product-card">
  <img src="shoe.jpg" alt="Blue running shoe" />
  <h2>
    <a href="/product/123" class="stretched-link">Blue Runner X</a>
  </h2>
  <p>$89.99</p>
  <button type="button">Add to Cart</button>
</article>
```

```css
.product-card {
  position: relative;
}

.stretched-link::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
}

/* Raise button above the stretched overlay */
button {
  position: relative;
  z-index: 2;
}
```

The `::after` pseudo-element covers the card, making it clickable everywhere — except the button, which sits on a higher `z-index`. No nested interactive elements, fully accessible.

## Duplicate IDs

Each `id` must be unique in the document. Duplicate IDs break `<label for>`, `aria-labelledby`, and anchor links.

```html
<!-- Invalid -->
<label for="name">Name</label>
<input id="name" type="text" />
<input id="name" type="text" />
<!-- duplicate! -->

<!-- Fix: use unique ids -->
<input id="first-name" type="text" />
<input id="last-name" type="text" />
```

## Media Autoplay

Media with `autoplay` must also have `muted`:

```html
<video autoplay muted loop>
  <source src="hero.mp4" type="video/mp4" />
</video>
```

## ARIA Roles

Use valid WAI-ARIA roles. Common roles: `button`, `link`, `navigation`, `search`, `dialog`, `alert`, `status`, `tab`, `tabpanel`, `menu`, `menuitem`.

```html
<div role="navigation" aria-label="Main">...</div>
<div role="search">...</div>
```

For `role="dialog"` / `aria-modal`, use a real `<dialog>` instead — see `focus-and-dialogs.md`.

Non-interactive elements with `tabindex="0"` must have a role:

```html
<!-- Invalid: focusable but no role -->
<div tabindex="0">Click me</div>

<!-- Fix: add a role -->
<div tabindex="0" role="button">Click me</div>
```

## Tabindex

Avoid positive `tabindex` — it disrupts natural tab order. Use `tabindex="0"` to add an element to the tab order, or `tabindex="-1"` for programmatic focus only.

```html
<!-- Avoid -->
<button tabindex="3">Third</button>

<!-- Prefer: let DOM order determine tab order -->
<button>First</button>
<button>Second</button>
```

Focus rings, roving tabindex, `autofocus`, dialogs and popovers: see `focus-and-dialogs.md`.

## aria-hidden on Focusable Elements

`aria-hidden="true"` hides an element and everything inside it from screen readers, but **not** from the keyboard. A keyboard user can still Tab to a link or button inside it, and the screen reader announces nothing. The validator reports an error (WCAG 4.1.2) for every link, button, form control, `summary`, `contenteditable`, `iframe`, `video[controls]` or `tabindex="0"` element inside `aria-hidden="true"`.

```html
<!-- Invalid: the button itself is hidden -->
<button aria-hidden="true" ref="close">✕</button>

<!-- Invalid: carousel clone still in the tab order -->
<div class="slide clone" aria-hidden="true">
  <a href="/p/1">Product</a>
</div>

<!-- Invalid: aria-hidden is permanent, hidden is a condition, so the open drawer is silent -->
<nav aria-hidden="true" hidden="!isOpen">
  <a href="/a">A</a>
</nav>
```

Fixes:

```html
<!-- Hide only the decorative glyph and name the button -->
<button aria-label="Close" ref="close"><span aria-hidden="true">✕</span></button>

<!-- Hide a whole region from both screen readers and the keyboard -->
<div class="slide clone" inert>
  <a href="/p/1">Product</a>
</div>

<!-- Let one condition drive the whole state -->
<nav hidden="!isOpen">
  <a href="/a">A</a>
</nav>
```

Not reported, because the element is not in the tab order: `tabindex="-1"`, a static `disabled` control, a control inside a static `<fieldset disabled>` (except inside its first `<legend>`), anything inside `inert`, and anything inside a static `hidden`.

Boolean attributes with a value are Jay conditions (`disabled="isLoading"`, `hidden="!isOpen"`): they may be false, so they do **not** silence the error. A bound `aria-hidden="{collapsed}"` is not checked.

Known limit: a `hidden` element that CSS shows anyway (`.panel { display: flex }` overrides `[hidden]`) is treated as hidden. Do not restyle `display` on elements you hide with `hidden`.

A focus sentinel (`<div tabindex="0" aria-hidden="true">` that moves focus on arrival) is reported too: use `<dialog>` with `showModal()` instead of a hand-rolled focus trap (`focus-and-dialogs.md`), or suppress the rule with `a11y: { allow-aria-hidden-focusable: true }` in `<script type="application/jay-validations">`.

## Viewport Zoom

Don't disable user zooming:

```html
<!-- Invalid -->
<meta name="viewport" content="user-scalable=no" />
<meta name="viewport" content="maximum-scale=1" />

<!-- Valid -->
<meta name="viewport" content="width=device-width, initial-scale=1" />
```
