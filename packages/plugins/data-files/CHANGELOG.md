# Changelog

## Unreleased

- **Breaking (DL#261):** `generate-schema` infers `html-content` (was `html-string`) for values starting
  with `<`.

## 0.26.8 (2026-12-06)

- `generate-schema` prints a warning for every field it infers as `html-string` (a value starting with `<`),
  naming the data file and field (DL#242). Declare the field `string` if it is text.
