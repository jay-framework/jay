# 288 - validate crashes on for-loops and object spread

**Status:** [Implemented] (short bug-fix log, approved as short — no full review loop)

## Decisions for the Implementer (TL;DR)

1. `for (;;)` with no initializer must not crash the binding resolver: check `node.initializer` exists before `isVariableDeclarationList`.
2. An object literal with a spread (`{ ...RESTING }`), method, accessor or computed key must not leave `undefined` entries in `Variable.properties`. Skip members we cannot name. A spread makes every **earlier** named property unknown, because the spread may override it; later properties stay known.
3. A crash while analysing component code names the **source file and line**, not only the page: `CodeAnalysisError` records the node being analysed; `jay-stack validate` reports `<file>:<line>`.
4. A regression test runs the resolver and `resolveKnown` over a list of common JS/TS patterns, so the next unhandled syntax shape fails a unit test instead of a customer build.

## Background

A customer on 0.26.16 got `jay-stack validate` (and so `build:production`) failing on valid code that passed on 0.26.11:

- `Cannot read properties of undefined (reading 'kind')` — a `for (;;)` loop in a file the page imports.
- `Cannot read properties of undefined (reading 'name')` — `const state = { ...RESTING }` then `state.brand`.

Both errors were reported against the page, not the file that held the code.

## Problem

- ✅ `source-file-binding-resolver.ts` calls `isVariableDeclarationList(node.initializer)` for every `ForStatement`; `for (;;)` has no initializer, and the type guard reads `.kind` of `undefined`.
- ✅ `NameBindingResolver.resolvePropertyAccessChain` maps object-literal members to `Variable`s and returns `undefined` for anything other than a named property assignment or shorthand (spread, method, getter/setter, computed key). `flattenVariable` then calls `.find(_ => _.name …)` and reads `.name` of `undefined`. `isReassigned` in `resolve-known.ts` also walks the same list.

### Why 0.26.11 passed and 0.26.16 fails

✅ Both resolver bugs are older than 0.26.11 (the `ForStatement` branch and the object-literal mapping already existed in `@jay-framework/compiler`). They only ran on code the compiler resolved for the sandbox split. DL#284 (released in 0.26.12–0.26.16) moved the resolver into `@jay-framework/compiler-shared-typescript` and, in commit `67392763f` ("Validate component code from its syntax tree"), made `jay-stack validate` build a `SourceFileBindingResolver` for **every component file and its relative imports**, and call `resolveKnown` from the built-in code checks. That exposed the resolver to arbitrary user code for the first time.

## Design

- **Loop guard** — `isForStatement(node) && node.initializer && isVariableDeclarationList(node.initializer)`.
- **Object literal** — build `properties` with a loop: named members as today; `SpreadAssignment` clears the members collected so far; other members are skipped. No `undefined` entries. Reading an unknown member flattens to `{ path: ['brand'], root: undefined }`, so `resolveKnown` returns `undefined` (not known) — the same result as any other unresolvable value.
- **Crash location** — new `CodeAnalysisError` (in `compiler-shared-typescript/lib/sources/code-analysis-error.ts`) with the `node` being analysed and the original error as `cause`. `analyzingNode(node, fn)` wraps the resolver's per-node visit, `explain`, and `resolveKnown`; the innermost node wins. `componentCodeScanner` in `stack-cli/lib/validate.ts` catches per file and throws `Code analysis failed at <relativePath>:<line>: <original message>`; it still lands in the existing per-page catch, so the page is reported too.

## Verification Criteria

- Red-then-green unit tests for both crashes (`binding-gaps.test.ts`).
- Unit test: a crash inside resolver construction is a `CodeAnalysisError` whose node is on the right line.
- Regression test over common patterns (spread in objects/arrays/calls, `for(;;)`, `for…in/of` with and without declarations, destructuring with defaults/rest, methods/getters/computed keys, optional chaining, classes, labelled loops, `switch`, `try/catch` without binding, generators, async, template literals, tagged templates).
- `yarn confirm` passes in the touched packages.

## Implementation Plan

1. Tests (red) → 2. loop guard + object literal fix (green) → 3. `CodeAnalysisError` + validate reporting → 4. pattern regression test → 5. CHANGELOG.

## Trade-offs

- Spread drops earlier properties instead of trying to resolve the spread source: correct (never claims a stale value) and small. Resolving `...RESTING` could be added later if a validator needs it.

## Feedback loop (jay-feedback)

Neither an agent-kit guide nor a new validation: this is a crash in the validator itself, not a mistake an agent makes. The pattern regression test is the prevention.

## Implementation Results

- Tests written first and confirmed red with the customer's exact errors (7 resolver tests; the end-to-end `validate` test on the `valid-js-patterns` fixture), then green.
- Pattern regression test: `test/code-scan/common-patterns.test.ts` runs `resolveKnown` on every expression of `test/fixtures/common-patterns/patterns.ts`. Confirmed red with the object-literal fix reverted.
- Crash location checked end to end: with only the loop guard removed, `validate` reports `Code analysis failed at src/lib/carousel.ts:6: Cannot read properties of undefined (reading 'kind')` — the `for (;;)` line.
- **Deviation:** `locatingCrashes` lives in `compiler-shared-typescript` (not inline in `validate.ts`) so it is unit-tested; added `codeAnalysisLocation` so plugin-validator crashes (e.g. the a11y validator calling `resolveKnown`) also name `file:line`. It is duck-typed because a plugin may bundle its own copy of the package.
- Results: compiler-shared-typescript 245/245, stack-cli 366/366, compiler 167/167, compiler-jay-html 957/957 (+1 expected fail, 4 skipped), a11y-validator 457/457; `tsc` clean in both touched packages.
- Claims falsified: none.
- Feedback loop (jay-feedback), final: no validation (the user code was valid; the bug was in the validator). Agent-kit: `plugin/code-validators.md` now says spread properties are unknown and how a plugin validator crash names `file:line` (`analyzingNode`). The common-patterns fixture is the prevention for future syntax shapes.
- Review round 1 (non-blocking): the "Feedback loop" section above predates the final decision; the final decision is the jay-feedback line above (agent-kit note added). Trade-off: `analyzingNode` adds a try/catch per visited node in the resolver; it costs nearly nothing when nothing throws. `CodeAnalysisError.cause` is a field, not `super(msg, { cause })`, because this package's TS lib has no `ErrorOptions`.

## Rebase onto PR #276 (2026-12-27)

- **Renumbered** from DL#286 to DL#288: `main` already had DL#286 (agent feedback loop speed and clean builds).
- **Object literals now come from DL#284's follow-up (PR #276), not from this DL.** Both fixed the same `undefined` entries in `Variable.properties`; #276 merged first. Its resolver replaces this DL's `resolveObjectLiteralProperties`, and this DL's object-literal unit tests that it already covers were dropped. The customer repro (`{ ...RESTING }`), the `for (;;)` guard, `CodeAnalysisError` and the pattern fixtures are unchanged.
- ⚠️ **Correction to Decision 2 / Design "Object literal":** "skip members we cannot name" let a method, accessor or computed key leave an earlier property of the same name in place (`{ r: refs, r() {} }` resolved `o.r` to `refs`), and a duplicate key resolved to its first value. With #276, members resolve in order: a later member of the same name replaces an earlier one, a method or accessor makes its name unknown, and a spread **or a computed key** makes every earlier property unknown. ✅ `binding-gaps.test.ts` ('SourceFileBindingResolver object literals').
