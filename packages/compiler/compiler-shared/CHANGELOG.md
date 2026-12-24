# Changelog

## Unreleased

- **New (DL#284):** `JayHtmlValidationFinding.rule` and `.location` (`CodeLocation`), for a finding in component
  code. A warning with both can be suppressed with `// jay-allow: <rule>`.
- **Breaking (DL#284):** no longer re-exports `@jay-framework/typescript-bridge` and has no TypeScript
  dependency. Import `ts` / `tsBridge` from `@jay-framework/typescript-bridge`.
- **New (DL#277):** `JayHtmlHeadMeta.lang`, kept by `servedHeadMeta`.
- **Breaking (DL#261):** `JayHtmlString` / `isHtmlStringType` → `JayHtmlContent` (TS `HtmlContent`) /
  `isHtmlContentType`, plus `typeUsesHtmlContent`. New imports: `Import.htmlContent`, `htmlOfServer` and
  `markdownOfServer`.

## 0.26.8 (2026-12-06)

- New export `maskSource(source)` (DL#252): returns the source with comments, strings, template
  literals and regex literals blanked out, same length and line breaks, so text checks can match code
  only. Moved from `@jay-framework/stack-cli` (INP check, DL#249) so plugins can use it; stack-cli
  behaviour is unchanged.
