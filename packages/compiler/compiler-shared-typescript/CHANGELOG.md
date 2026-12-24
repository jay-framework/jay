# Changelog

## Unreleased

- **New (DL#284):** `SourceFileCache` parses a component's file and its relative imports once per run;
  `ParsedSource` gives the text, syntax tree, binding resolver, comments and `jay-allow` suppressions.
- **New (DL#284):** helpers for validators: `interactiveConstructors`, `refAccess`, `isGlobalAccess`, `isParam`, `resolveKnown`.
- **New (DL#284):** importing this package types `ctx.code` on `JayHtmlValidationContext`.
- The resolver reads ``x[`name`]`` like `x['name']`.
- **New package (DL#284):** the name binding resolver and TypeScript parsing helpers, moved from
  `@jay-framework/compiler`, which no longer exports them.
- `Variable.reassigned` marks variables assigned after their declaration. `flattenVariable` ignores it.
- `SourceFileBindingResolver.explain` accepts any expression. `x!` and `x satisfies T` resolve like `x`.
- Catch variables and destructured `for…of` variables are bound in their own scope; they used to resolve
  to an outer or global name.
