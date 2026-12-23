# Changelog

## Unreleased

- **New package (DL#284):** the name binding resolver and TypeScript parsing helpers, moved from
  `@jay-framework/compiler`, which no longer exports them.
- `Variable.reassigned` marks variables assigned after their declaration. `flattenVariable` ignores it.
- `SourceFileBindingResolver.explain` accepts any expression. `x!` and `x satisfies T` resolve like `x`.
- Catch variables and destructured `for…of` variables are bound in their own scope; they used to resolve
  to an outer or global name.
