# Changelog

## Unreleased

- **New (DL#257):** markdown twin landmark rules.
  - The missing-`<main>` warning now says the markdown twin will repeat the site chrome.
  - New warnings: more than one `<main>`, `<main>` under `if`/`forEach`, and an `<aside>` outside `<main>`
    with no `jay-markdown` mark.
  - An invalid `jay-markdown` value is an error.

## 0.26.8 (2026-12-06)

- **`content-visibility-without-intrinsic-size` warning (DL#249).** A CSS rule with
  `content-visibility: auto` and no `contain-intrinsic-size` (or `contain-intrinsic-*` longhand) in the
  same rule. Without a size placeholder, skipped sections collapse and the page jumps as they render.
  Suppress per page with `seo: { allow-content-visibility-without-size: true }`.
