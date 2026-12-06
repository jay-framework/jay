# Changelog

## Unreleased

- **`content-visibility-without-intrinsic-size` warning (DL#249).** A CSS rule with
  `content-visibility: auto` and no `contain-intrinsic-size` (or `contain-intrinsic-*` longhand) in the
  same rule. Without a size placeholder, skipped sections collapse and the page jumps as they render.
  Suppress per page with `seo: { allow-content-visibility-without-size: true }`.
