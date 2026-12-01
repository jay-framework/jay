# Changelog

## Unreleased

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
