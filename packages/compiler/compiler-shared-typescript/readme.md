# @jay-framework/compiler-shared-typescript

Shared TypeScript analysis for the compiler and for validators (Design Log #284). It sits between
`compiler-shared`, which has no TypeScript dependency, and `compiler`.

- **Name binding:** `SourceFileBindingResolver` answers what an expression refers to (a parameter, an
  import, a global, a literal), through aliases, destructuring and scopes. `flattenVariable` turns the
  answer into an access path and a root.
- **Parsing:** `createTsSourceFileFromSource`, `extractImportDeclarations`, `extractImportedModules`.
- **Component code:** `SourceFileCache` parses a component's file and its relative imports once per run.
  Validators get the result as `ctx.code` (`ComponentCode`).
- **Helpers for validators:** `interactiveConstructors`, `refAccess`, `isGlobalAccess`, `isParam`, `resolveKnown`. They answer
  only when the code is certain: a reassigned variable matches nothing.
- **Suppression:** `ParsedSource.suppressions` holds the `// jay-allow: <prefix>/<rule>` comments by line.
  `jay-stack validate` applies them, so a validator only sets `rule` and `location` on its finding.
