# Changelog

## Unreleased

- **New warning `focus-non-focusable-ref` (DL#279):** the component calls `.focus()` on a ref whose element
  cannot take focus (no `tabindex`, not natively focusable). Reported at the code line; suppress with
  `// jay-allow: a11y/focus-non-focusable-ref` or `a11y: { allow-focus-non-focusable-ref: true }`.
- **`outline-none-unconditional`** (inline `style`) also fires on `summary`, `contenteditable`, `iframe` and media
  with `controls`, and no longer on a disabled control or an invalid `tabindex` (DL#279).
- **New peer dependencies (DL#284):** `@jay-framework/compiler-shared-typescript`, `@jay-framework/typescript-bridge`.
- **Docs (DL#284):** `focus-and-dialogs.md` and `swipe-gestures.md` use the new `// jay-allow: <rule>` comment.
- **`adjacent-duplicate-text` reads `aria-hidden` like `aria-hidden-focusable` (DL#267 follow-up).**
  `aria-hidden="TRUE"` or `aria-hidden=" true "` now hides the element's text, so it no longer causes
  a false "identical text" warning.

## 0.26.8 (2026-12-06)

- **Swipe and touch gesture warnings (DL#248).** `SWIPE-SNAP-OVERSCROLL` (horizontal scroll-snap
  without `overscroll-behavior-x: contain | none` under the same selector), `SWIPE-SNAP-BLOCKED` (snap with `touch-action: none`/`pan-y`, or
  overflow `visible`/`clip` on both axes) and `SWIPE-CAROUSEL-KEYBOARD` (swipe region with no keyboard
  path, carousel with no name, or `aria-roledescription` without a role). Suppress per page with
  `a11y: { allow-snap-overscroll | allow-snap-blocked | allow-carousel-keyboard: true }`. New guide:
  `agent-kit/designer/swipe-gestures.md`.
- **Form hints, autocomplete and validation styling rules (DL#245).** Each rule can be suppressed per
  page with `a11y: { allow-<rule-id>: true }`. New guide: `agent-kit/designer/forms-and-autofill.md`.
  - New **errors** (they fail `jay-stack validate`): `placeholder-as-label`, `describedby-missing-id`,
    `autocomplete-invalid`, `password-autocomplete`.
  - New **warnings**: `placeholder-format-hint`, `hint-below-field`, `autocomplete-missing`,
    `username-autocomplete`, `error-not-associated`, and in page CSS `css-invalid-early` (`:invalid`
    styled before the user types) and `css-autofill-color-only` (`:autofill` signalled by colour only).
    CSS findings name the file the rule came from, including `@import`ed files and plugin stylesheets.
    The CSS rules also read `<style>` elements in the body.
  - **Consumer impact:** existing pages that passed before can now fail validate. An input with only a
    `placeholder` and no label fails `placeholder-as-label` — add a `<label for>` or `aria-label`. An
    `aria-describedby` naming a missing id fails `describedby-missing-id` — add the id or drop the token.
    It is a warning, not an error, when the page has a component tag, headless imports or a bound id (any
    of these may render the id), and component tags themselves are not checked.
    An unknown `autocomplete` token fails `autocomplete-invalid` — use a token from the HTML autofill list.
    An empty `autocomplete=""` is accepted as not set (it is treated like a missing attribute).
    A `type="password"` field with no `autocomplete` fails `password-autocomplete` — add
    `autocomplete="current-password"` or `"new-password"`. To defer a fix, suppress the rule for that page
    with `a11y: { allow-<rule-id>: true }`.
  - `autocomplete-invalid` accepts every HTML contact field, including `tel-local-prefix` and
    `tel-local-suffix`. `error-not-associated` no longer pairs a form-wide error (outside the `<form>`,
    or next to a field already described by its own error element) with a field.
- **Keyboard focus, inert and dialogs rules (DL#244).** New warnings, each suppressible per page with
  `a11y: { allow-<rule-id>: true }` in `<script type="application/jay-validations">`:
  - `custom-modal` — `aria-modal="true"` or `role="dialog"` / `role="alertdialog"` on an element that is
    not a `<dialog>` or `[popover]`. Use `<dialog>` + `showModal()`.
  - `dialog-name` — a `<dialog>` with no non-empty `aria-label` / `aria-labelledby`.
  - `outline-without-focus-visible` — a `:focus` rule removes the outline with no `:focus-visible`
    replacement.
  - `outline-none-unconditional` — `outline: none` / zero width on focusable elements outside a focus
    state, in CSS or an inline `style`.
  - `autofocus-outside-dialog` — `autofocus` outside a `<dialog>` / `[popover]` (a single one on a form
    field is allowed).
  - New guide: `agent-kit/designer/focus-and-dialogs.md`.
- `outline-without-focus-visible`: a `transparent` `:focus-visible` outline no longer counts as a
  replacement; when the `:focus-visible` rule exists but draws no ring, the message says so.
- `custom-modal` reads the first token of `role` (`role="dialog alertdialog"`, `role=" dialog"`).
- `outline-none-unconditional` ignores `input[type=hidden]`.
- New runtime dependencies: `postcss` (`^8.5.6`) and `postcss-selector-parser` (`^7.1.0`), used to read
  page CSS.
