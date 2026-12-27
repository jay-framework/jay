# Changelog

## Unreleased

- **Fix (DL#286):** the binding resolver no longer crashes on `for (;;)` (a loop with no initializer)
  or on object literals with a spread, method, accessor or computed key. A spread makes the properties
  written before it unknown.
- **New (DL#286):** `CodeAnalysisError`, `analyzingNode`, `locatingCrashes` and `codeAnalysisLocation`:
  a crash while analysing code names the source file and line.
- **New (DL#284):** `SourceFileCache` parses a component's file and its relative imports once per run;
  `ParsedSource` gives the text, syntax tree, binding resolver, comments and `jay-allow` suppressions.
- **New (DL#284):** helpers for validators: `interactiveConstructors`, `refAccess`, `isGlobalAccess`, `isParam`, `resolveKnown`.
- **New (DL#284):** importing this package types `ctx.code` on `JayHtmlValidationContext`.
- The resolver reads ``x[`name`]`` like `x['name']`.
- **New package (DL#284):** the name binding resolver and TypeScript parsing helpers, moved from
  `@jay-framework/compiler`, which no longer exports them.
- `Variable.reassigned` marks variables assigned after their declaration. `flattenVariable` ignores it.
- `SourceFileBindingResolver.explain` accepts any expression. `x!` and `x satisfies T` resolve like `x`.
- An object literal with a method, accessor, spread, or computed or numeric key no longer makes `flattenVariable`
  throw. It failed `jay-stack validate` for the page and stopped the client/server split of the file.
- Object literal members resolve in order: a later member of the same name, a spread or a computed key
  replaces an earlier property, as at runtime.
- Catch variables and destructured `for…of` variables are bound in their own scope; they used to resolve
  to an outer or global name.
