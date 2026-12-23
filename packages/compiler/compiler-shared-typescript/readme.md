# @jay-framework/compiler-shared-typescript

Shared TypeScript analysis for the compiler and for validators (Design Log #284). It sits between
`compiler-shared`, which has no TypeScript dependency, and `compiler`.

- **Name binding:** `SourceFileBindingResolver` answers what an expression refers to (a parameter, an
  import, a global, a literal), through aliases, destructuring and scopes. `flattenVariable` turns the
  answer into an access path and a root.
- **Parsing:** `createTsSourceFileFromSource`, `extractImportDeclarations`, `extractImportedModules`.
