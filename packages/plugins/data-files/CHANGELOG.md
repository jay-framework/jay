# Changelog

## Unreleased

- **Breaking (DL#261):** `generate-schema` infers `html-content` (was `html-string`) for values starting
  with `<`.
- **Fix:** a row can link to the same item more than once, such as `author: jane` and `editor: jane`. It was
  reported as a circular reference.
- **Fix:** a description in a schema can have `: `, ` #` and line breaks. The generated contract was invalid or
  the description was cut.

## 0.26.8 (2026-12-06)

- `generate-schema` prints a warning for every field it infers as `html-string` (a value starting with `<`),
  naming the data file and field (DL#242). Declare the field `string` if it is text.
