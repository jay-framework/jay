# 286 - Agent feedback loop speed and clean builds

## Decisions for the Implementer (TL;DR)

- **Generated files that are committed are written already formatted.** `jay-cli definitions` (`.d.ts`), the pegjs parser and the dev server's agent-kit indexes (`plugins-index.yaml`, `design-system-index.yaml`, `design-system.md`) go through prettier at generation time, so a build or dev run leaves no diff.
- **Definition writes notify the shared type analyzer** (`noteExportedTypesFileChanged`). Without it, sibling `.jay-html` files analyzed concurrently see a `.d.ts` that was missing on first read as missing forever — the flaky `scrum-board` build.
- **Opt-in source mode for tests:** `JAY_TEST_FROM_SOURCE=1` aliases runtime, compiler and jay-stack packages to `lib/` sources in each package's vitest config and in dev-server's inner Vite server. Default runs are unchanged and stay the gate.
- **hydration.test.ts is split** into four themed files over a shared harness, one browser per file, 30s hook timeouts.
- **`yarn confirm:changed`** runs the confirm stages only for packages changed since `origin/main`; root `yarn test` caps wsrun concurrency at 4.
- **Smoke-test pages are registered** — `yarn test:pages` fails when a page is not linked from the index or visited by `smoke.test.ts`.

## Background

Session analytics over a month of agent work on jay (168 sessions) showed agents spend about half their time waiting on builds and tests. An iteration chained a root or multi-package `yarn build` (~3 min) with the dev-server suite (~88s, of which `hydration.test.ts` ~85s). Recurring papercuts around it: prettier re-run after every build (generated files came out unformatted), a scrum-board example whose `definitions` step failed intermittently, and `yarn confirm` (~15 min, flaky under load) as the only gate — there is no CI test workflow.

## Problem

1. A clean build of `main` modified 10 tracked files (`expression-parser.cjs`, 9 plugin `.d.ts`); a dev-server run modified the smoke-test and design-system-demo agent-kit indexes. Agents then ran prettier and reviewed noise diffs.
2. `jay-cli definitions` on `examples/jay/scrum-board` failed 9 of 15 clean runs: `failed to find exported member TaskViewState type in module ./task.jay-html.d`.
3. A test sees upstream `@jay-framework/*` packages only through `dist/`, so every upstream edit needs a rebuild before its test means anything, and a forgotten rebuild silently tests stale code.
4. `hydration.test.ts` ran 775 tests serially in one worker, launching a Chromium per fixture mode (150 launches); its `afterAll` used vitest's 10s default and timed out under load.
5. Nothing between "one package's tests" and the 15-minute `yarn confirm`.

## Prior Art / Adjacent Mechanisms

- `.prettierignore` listed `packages/compiler/compiler/lib/expressions/expression-parser.cjs` — ✅ stale since the parser moved to `compiler-jay-html` (verified: path does not exist).
- `prettify()` in `compiler-shared/lib/prettify.ts` — ✅ already formats generated TS with the repo's prettier options; reused for definitions.
- DL#225 `AnalysisContext` / `createTypeAnalyzer` — ✅ persistent `ts.LanguageService` whose host reports version `0` for every file until `noteFileChanged`; the dev-server watcher calls it, the definitions plugin did not (`compiler-analyze-exported-types/lib/analyze-exported-types.ts`).
- DL#81 dev server test mode (`--test-mode`, `/_jay/shutdown`) — ✅ already the clean way to stop a dev server; only surfaced in CLAUDE.md here.
- wsrun 5.2.4 `--changedSince` / `--concurrency` — ✅ verified in `node_modules/wsrun/build/index.js`.

## Design

**Clean generation.** `writeDefinitionFile` (rollup-plugin) formats with `prettify`; `build:pegjs` runs prettier on its output (prettier added to compiler-jay-html devDependencies); `materializeContracts` formats the three index files with a new `prettifyDocument(code, 'yaml' | 'markdown')` (same options as `.prettierrc`).

**Externalize stack-server-build.** `dev-server` and `stack-cli` declared `@jay-framework/stack-server-build` as a dependency but left it out of `rollupOptions.external`, so each inlined its own copy. `stack-cli` imports `dev-server`, so one CLI process held two copies of its module-level state (`serverModuleCache`, `markdownModuleCache` in `generate-ssr-response.ts`), and an edit to it needed three rebuilds. Both configs now list it as external. A check of every package (runtime `@jay-framework/*` imports in `lib/` that neither appear as imports in `dist/` nor are listed in `external`) found the same mistake elsewhere, now also externalized: dev-server ← compiler-jay-stack, view-state-merge; stack-cli ← plugin-validator, compiler-inline-composition; stack-server-build ← compiler-shared, ssr-runtime; stack-client-runtime ← runtime-automation, view-state-merge; runtime-automation ← view-state-merge (both are dev-server `JAY_RUNTIME_SINGLETONS`); a11y-validator ← typescript-bridge; agent-skills ← fullstack-component; gemini-agent ← logger. ui-kit ← stack-server-runtime is listed too, but there the import is type-only.

`scripts/check-externals.mjs` (`yarn check:externals`, first step of `confirm` and `confirm:changed`) keeps it that way: every `@jay-framework/*` entry in a package's `dependencies`/`peerDependencies` must be quoted in, or matched by a regex literal in, its `vite.config.ts`. It reads config text, so it needs no build and is not fooled by type-only imports. It also flagged stack-server-build ← view-state-merge (type-only today), now external.

**Analyzer notification.** `jayDefinitions` wraps each write in `writeAndNoteDefinitionFile`, which calls `noteExportedTypesFileChanged(path)` after writing.

**Source mode.** `dev-environment/test-source-resolve.ts` exports `testSourceResolve()`, used as `resolve:` in each runtime/compiler/jay-stack `vite.config.ts`. It returns `{}` unless `VITEST` and `JAY_TEST_FROM_SOURCE=1`; then it aliases each `@jay-framework/<pkg>` with `lib/index.ts` (plus `reactive/tracing`) and publishes the alias in `JAY_SOURCE_ALIAS`, which `createViteServer` reads (`testSourceAlias()`). Plugins stay on `dist/`.

**Hydration split.** `test/hydration-harness.ts` holds the helpers and `testFixture`; `hydrationSuite()` wraps a file's fixtures in `describe('hydration')` and closes the file's shared browser. Fixtures: `hydration-page` (1–4b, 9, 10, 12, 13), `hydration-headless` (5–7, 14), `hydration-headfull` (8), `hydration-async` (11). Test names are unchanged, so `-t` filters still match.

**Changed-only confirm.** `confirm:changed` = metadata check → `build:changed` → `build:check-types:changed` → `test:changed` → `scripts/format-changed.mjs` (prettier on files changed since the base ref, including uncommitted and untracked).

## Verification Criteria

- Clean build of `main` and a smoke-test dev run leave `git status` clean.
- 30 consecutive clean `definitions` runs of scrum-board pass with identical output.
- In source mode, a `throw` added to an upstream `lib/index.ts` fails dependent tests without a rebuild; without the flag the tests still pass.
- Same 775 hydration tests pass after the split.

## Scope Pre-mortem

- Source mode does not cover plugins or code run as child processes (bins) — defer; they need `dist/` by design.
- `confirm:changed` does not test dependents (`--revRecursive` pulls ~54 packages, close to the full run) — documented in CLAUDE.md; full `yarn confirm` remains.
- Tests are not yet in CI — out of scope.

## Implementation Results

- Clean build: 10 files dirtied before, 0 after. Smoke-test dev run: 2 agent-kit files dirtied before, 0 after.
- scrum-board `definitions`: 9/15 failures before; 30/30 passes with identical output after (the prettify change alone, built earlier, still failed 9/15).
- Source mode: compiler-jay-html 962 tests pass (957 + 1 expected fail + 4 skipped); dev-server 968 tests, with `page-reload` / `route-rescan` occasionally seeing an extra reload (1 of 2 reruns). Probes in `compiler-shared` and the browser-only `stack-client-runtime` failed only in source mode.
- Hydration: 775/775 pass; 4 files in parallel 36s (was ~85s); full dev-server suite 40s (was ~88s); `-t '4a. Phase-aware forEach'` 4s.
- Smoke-test `yarn test:pages`: passes on current pages, fails listing an added unregistered page; ~0.1s.

- Full `yarn test` (concurrency 4, hydration split, 30s dev-server hook timeout): 74/74 packages pass in 143s. Earlier runs at the same settings hit pre-existing load-sensitive failures in `page-variants` ("lists a variant created after startup") and, before the hook timeout, a `source-editing` `beforeAll` timeout. A clean build + full test run leaves `git status` without generated-file changes.
- `page-reload` fails 2 of 4 runs under artificial CPU load on unchanged `main` code (duplicate reload of the affected tab) — pre-existing, load sensitive in default mode too. ⚠️ Corrected by DL#287: a duplicate watcher event, fixed there with the other two flakes.
- `yarn confirm:changed` on this branch (35 changed packages): build + type check + test in ~145s; full `build:check-types` 18s.

- Externalizing stack-server-build: `dev-server/dist/index.js` 261KB → 161KB, `stack-cli/dist/index.js` 365KB → 311KB; both now import it and no longer define `serverModuleCache`. dev-server 968/968 (twice), stack-cli 365/365, smoke-test 176/176 (runs the `jay-stack-cli` bin for dev and build), fake-shop 9/9, design-system-demo 9/9.

- After externalizing all of them: no package inlines a workspace dependency (check re-run: 0 remaining). dist sizes: stack-cli 312K → 208K, dev-server 184K → 124K, stack-client-runtime 84K → 60K, stack-server-build 152K → 136K. Full `yarn test` 74/74 (156s at load average ~49); `build:check-types` and `prettier --check .` clean.

Claims falsified:Claims falsified: an earlier draft of this log attributed the extra reload seen in source mode to DL#266 late dependency discovery. `page-reload` reproduces it on `main` in default mode under load, so it is load sensitivity, not a source-mode effect.
