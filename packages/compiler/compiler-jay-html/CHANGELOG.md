# Changelog

## Unreleased

- **Fix (DL#301):** on the server target a `when-loading` block is no longer wrapped in a
  `<div jay-async>`; the attribute goes on the block's own element. In a table the browser moved the
  wrapper out, and in a `<p>` it split the paragraph and broke hydration. Behaviour change: CSS that
  matched the wrapper no longer applies; the client target never had it.
- **Fix (DL#299):** on the server target a `when-resolved` or `when-rejected` block renders without a
  `when-loading` sibling; its content was dropped. An outcome with no block now shows nothing. Before, the
  loading content stayed in dev, and in production the response broke off.
- **New (DL#299):** two sibling blocks for the same state of one async property are a compile error on the
  server target. Only the last one was rendered.
- **Fix (DL#298):** an invalid `style` binding (`style="color: {title ^= 'x'}"`) is now a validation in the element and hydrate targets too, with the same message as the server target. Before, the client compile passed silently and only SSR failed. The hydrate target also stops dropping invalid `class`, property and attribute bindings, and validations of static or empty-rendered elements. Behaviour change: the hydrate target now also reports real errors it used to hide, such as an inline `<jay:x>` for a keyed headless import or a region that misses `$parent`, so such pages now fail the hydrate compile. A `<with-data>` subtree is validated in its accessor's scope, matching the element target; its hydrate code (adoption and refs) is unchanged.
- **Fix (DL#297):** the server and markdown targets report bindings to fields not in the contract,
  with the element target's message; such files get empty output, like other invalid bindings.
- **Fix (DL#296):** the server and markdown targets report every invalid binding in a file, not just
  the first, and keep validations found before it (e.g. an unknown field in an `if`). Each binding is
  reported once. The output stays empty while any is reported.
- **Breaking (DL#296):** `hasDynamicAttributeBindings` takes the file's `ServerValidations` as a third
  argument, and the exported `ServerTargetValidationError` and its subclasses are removed.
- **Fix (DL#277):** `headMeta.lang` holds the `lang` of the template's `<html>`, parsed like `title`.
- **New (DL#277):** a `{binding}` in `<html lang>`, `<title>`, `<meta content>` or `<link href>` that names no ViewState field is a compile error, as in the body.
- **Breaking (DL#261):** contract `dataType: html-string` is renamed to `html-content`, with no alias. An
  `html-string` contract or inline-data type fails to parse and the message names the rename. A value is
  `string | { html, markdown?, text? }`. The element, hydrate, server and slow-render targets render
  `htmlOf(v)`, and a route with `html-content` exports a generated `toClientViewState`, so the client
  `init()` payload carries only the HTML.
- **New (DL#257):** markdown server target `generateMarkdownElementFile(jayFile)`. It emits
  `renderMarkdown(vs, md)` over the content landmarks (`<main>`, `<article>`, `<aside>`, and
  `jay-markdown="include"`), with `jay-markdown="exclude"` dropping a subtree. A page without `<main>` is
  emitted whole. `html-content` emits `markdownOf(v)`. The element, hydrate and server targets strip
  `jay-markdown`.
- **Fix:** a slow-phase `html-content` binding on a page with interactive bindings no longer breaks the
  server target. An `html-content` sole child of a `forEach` item or of an `if` is no longer escaped
  (server) or rendered as text (hydrate create path).

## 0.26.8 (2026-12-06)

- **Fix (DL#253):** the SSR target no longer crashes with a `TypeError` ("doParse is not a function or
  its return value is not iterable") on an invalid binding expression (`data-x="{title ^= 'x'}"`). It now
  returns the same validation message as the element target. **Behaviour change:** an invalid binding in `class`, a
  boolean attribute/property (`disabled`, `checked`) or an `if` condition, which SSR used to render silently
  with the binding dropped, now fails the SSR compile of that file (empty output plus a validation). Only the
  first invalid binding per file is reported on the server. `$parent` in a `class` binding now fails at compile
  time instead of emitting a broken variable.
- Page CSS now marks where each part came from (DL#245): head `<style>` text starts with
  `/* jay:head-style */`, and an inlined `@import` is wrapped in `/* jay:@import <path> */` …
  `/* jay:end-@import <path> */` (was a single `/* @import <path> */`). Comments only; no style change.
- **Fix (DL#250):** static values in jay-html are now escaped correctly in the generated code for the
  element, hydrate, SSR, sandbox bridge and React targets. A `'` in a component prop or an `input value`
  (`heading="the product's"`) no longer produces code that fails to compile, and backslashes are no longer
  dropped. A backtick in a mixed template (``"{title}`s"``) and a quoted CSS string in a style
  (`font-family: 'Open Sans'; color: {c}`) now compile. SSR static attributes encode `&` and `"`. React
  static attributes containing `'` or `&` are emitted as `{"…"}`, so JSX does not decode them a second time,
  and React static style values are emitted as JS string literals.
- `parseHeadMeta` now fills the new optional `JayHtmlHeadMeta.styles` with the text of each non-empty
  `<style>` in `<head>` (DL#244), so plugin validators can read head CSS. No emitted-output change.
- **Security fix (DL#242):** slow-phase rendering now escapes resolved values. A slow text binding whose
  contract type is not `html-string` is HTML-escaped (`&`, `<`, `>`), so markup in a plain `string` no longer
  becomes live HTML in the pre-rendered page. Slow attribute values escape `&` and `"` once, so a literal
  `&amp;` next to a slow binding is kept. `html-string` slow text is still inlined raw (trusted markup).
  Pages that relied on raw markup in a `string` slow value now show it as text: declare it `html-string`
  and sanitize it at the source.
- Slow-phase attribute resolution no longer drops backslashes, in the resolved value or in the other
  attributes of the same element (`pattern="\d+"` now stays `\d+` instead of becoming `d+`).
