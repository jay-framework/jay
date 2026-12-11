# 266 - Dev server optimizer reloads and cache wipe

## Decisions for the Implementer (TL;DR)

1. **Two bugs, one symptom.** AIditor "randomly" full-refreshes, or gets stuck on `504 (Outdated Optimize Dep)`. Neither is a Jay reload. Both come from Vite's dependency optimizer:
   - **A: late discovery.** The first visit to a page that imports a not-yet-optimized bare specifier (`@jay-framework/wix-stores/client`) makes Vite re-bundle and send `full-reload` to every open page.
   - **B: cache wipe.** `createViteForCli` (used by `jay-stack-cli agent-kit` / `params` / `action` / `run` / `setup`, which AIditor spawns while the dev server runs) shares `<project>/node_modules/.vite` and replaces the dev server's `deps/` with its own empty result. Every later request for a pre-bundled dep returns 504.
2. **Fix B (done):** `createViteForCli` sets `optimizeDeps: { noDiscovery: true }`. That is what turns Vite's optimizer off; `entries: []` never did.
3. **Fix A:** the dev server passes `optimizeDeps.include` to Vite at startup. The list is the Jay runtime singletons (the existing `resolve.dedupe` list, extracted to one constant) plus `<pkg>/client` for every NPM plugin whose `package.json` exports `./client`. Plugins are scanned **before** `createViteServer`.
4. **Invariant:** the list holds only specifiers Vite would discover anyway. Fix A changes _when_ they are bundled, not _what_ is bundled. Don't add anything the browser would not import.
5. **Keep the reload logging** (`dev-server/lib/hot-reload-log.ts`) for now. It wraps `vite.ws.send` and logs every `full-reload` / `jay:page-reload` with its cause, on both server and client.

## Background

The dev server runs Vite in middleware mode with `optimizeDeps.entries: []`, so Vite's startup crawl finds nothing. Bare imports in browser modules are found only when a page is first requested. The first page lands inside Vite's initial "hold until crawl end" window. Any page after that triggers a **re-optimization**. If the new bundle changes shared chunks (it does: every plugin `/client` shares the deduped `@jay-framework/*` runtime), Vite calls `fullReload()` (`vite/dist/node/chunks/dep-3O3b9SCF.js:47538`).

The CLI runs its own Vite (`createViteForCli`, `dev-server/lib/vite-factory.ts:135`) with `root: projectRoot`. Vite's `cacheDir` resolves from the nearest `package.json`, so both instances use `<project>/node_modules/.vite`.

## Problem

AIditor users see full page refreshes when navigating between routes, and sometimes a page that never loads (`504 Outdated Optimize Dep` on `.vite/deps/*.js`).

## Investigation (evidence)

| Step                                                                                                       | Observation                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Added `[HotReload]` logging (wraps `vite.ws.send`; ✅ verified `vite.environments.client.hot === vite.ws`) | First visit to a wix-stores page logs `full-reload path=* (sent by fullReload < runOptimizer)`, so the dep optimizer sent it, not Jay. Vite's own "new dependencies optimized" line was hidden because the dev server runs Vite at `warn` unless `-v`. |
| Temp `src/pages/vite.config.ts` with `include` of the 4 plugin `/client` entries                           | Reload gone, but AIditor got 504 on `fullstack-component` / `component`: those were now discovered late instead.                                                                                                                                       |
| Added the 8 runtime singletons to `include`                                                                | No reload, but 504 on every plugin `/client` file, persistently.                                                                                                                                                                                       |
| Disk: `node_modules/.vite/deps/`                                                                           | Only `_metadata.json` with `optimized: {}`, no bundles, same `hash b2e085d8 / configHash 19cddedc` on every run. Vite returns this 504 when metadata lists a file that is missing on disk (`dep-3O3b9SCF.js:16415-16420`).                             |
| `DEBUG=vite:deps` run                                                                                      | Dev server **did** commit `deps_temp_* → deps` at startup. Seconds later AIditor spawned `npx jay-stack-cli …` (the `DEP0190 shell: true` warning).                                                                                                    |
| Ran `npx jay-stack-cli agent-kit --no-references`                                                          | `vite:deps (client) Hash is consistent`. The empty metadata on disk belongs to the **CLI** Vite config, so the CLI wrote it.                                                                                                                           |
| After Fix B + temp include                                                                                 | Both problems gone (confirmed by user in the onsko example).                                                                                                                                                                                           |

Before the temp include, bug B also caused reloads: after each wipe, the next page's deps were "new" again.

## Prior Art / Adjacent Mechanisms

| Mechanism                               | File                                                    | Effect                                                                                                                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolve.dedupe` runtime singletons     | `dev-server/lib/vite-factory.ts:93`                     | ✅ verified. Same 8 packages we must pre-bundle. Commit `3b6312548` added a comment "Explicitly include singleton packages so Vite pre-bundles them as separate entries" but never added `include`. Fix A completes that intent. |
| `scanPlugins`                           | `stack-server-runtime/lib/plugin-scanner.ts:71`         | ✅ verified. Filesystem-only (no Vite), so it can run before `createViteServer`. Already used with `includeDevDeps: true` by `scanPluginRoutes` (`dev-server.ts:207`).                                                           |
| Headless component client import        | `stack-server-build/lib/load-page-parts.ts:196`         | ✅ verified. NPM module → `` `${module}/client` ``.                                                                                                                                                                              |
| Plugin client init import               | `stack-server-runtime/lib/plugin-init-discovery.ts:308` | ✅ verified. NPM plugins → `` `${packageName}/client` `` (`resolvePluginInit` returns `module: ''` for NPM, `:166`).                                                                                                             |
| Plugin route client file (e.g. aiditor) | `load-page-parts.ts:85` `resolveClientImportPath`       | Imported by file path, served raw via `/@fs/`. Its own bare imports are the runtime singletons, covered by the core list. ⚠️ Assumed for all plugin routes; verified empirically for aiditor only.                               |
| Vite `include` of an unresolvable id    | `dep-3O3b9SCF.js:15156`                                 | ✅ verified. Only a `warn`, not a failure. We still filter by `exports['./client']` to avoid noise.                                                                                                                              |
| DL#182                                  | dev-only route client hydration import                  | Same area (browser optimizeDeps graph); constrains: `/client` is the browser-safe entry, so pre-bundling it is safe.                                                                                                             |
| DL#220                                  | `src/pages/vite.config.ts` workaround                   | Same mechanism we used for the temp experiment (Vite reads config from `root`).                                                                                                                                                  |

**Null hypothesis.** Validation can't see this (runtime timing in Vite). Agent-kit docs can't either (no author action causes it). A project-level `vite.config.ts` works, but every project would have to keep a list matching its plugins by hand. So framework code is needed. It adds no new API: it computes a Vite option we already own.

## Questions and Answers

- **Q1: Include every scanned plugin (also dev deps and plugins no page uses), or only used ones?**
  Proposed: all with a `./client` export. Unused ones cost only startup bundling (whole optimize took ~115 ms in onsko). Knowing which are used needs every page loaded, which is the problem itself.
  - **A (user):** All. A dev plugin must not cause a full page reload either.
- **Q2: Also give the CLI Vite its own `cacheDir` as defense in depth?**
  Proposed: no. With the optimizer disabled it never touches the cache (✅ verified: a marker file in `deps/` survives `createViteForCli` + close, no `vite:deps` output).
  - **A (user):** Agreed, no separate `cacheDir`.
- **Q3: Keep the `[HotReload]` logging permanently?**
  For now, yes (user). Revisit once Fix A has run in AIditor for a while.
  - **A (user):** Yes, keep it.

## Design

```ts
// dev-server/lib/vite-factory.ts
export const JAY_RUNTIME_SINGLETONS = [
    '@jay-framework/runtime', '@jay-framework/reactive', '@jay-framework/component',
    '@jay-framework/fullstack-component', '@jay-framework/stack-client-runtime',
    '@jay-framework/runtime-automation', '@jay-framework/view-state-merge', '@jay-framework/json-patch',
];

export interface CreateViteServerOptions {
    // ...
    /** Extra bare specifiers to pre-bundle at startup (plugin client entries). */
    optimizeDepsInclude?: string[];
}
// createViteServer: resolve.dedupe = JAY_RUNTIME_SINGLETONS
//                   optimizeDeps = { entries: [], include: [...JAY_RUNTIME_SINGLETONS, ...optimizeDepsInclude] }

// dev-server/lib/plugin-client-deps.ts
/** `<pkg>/client` for each scanned NPM plugin whose package.json exports `./client`. */
export function pluginClientDeps(plugins: Map<string, ScannedPlugin>): string[];

// dev-server/lib/dev-server.ts (mkDevServer, before createViteServer)
const plugins = await scanPlugins({ projectRoot: projectRootFolder, includeDevDeps: true });
const vite = await createViteServer({ ..., optimizeDepsInclude: pluginClientDeps(plugins) });
```

Local plugins (`src/plugins/`) are skipped. They are source files under `/@fs/` and their bare imports are runtime singletons. ⚠️ assumed.

```mermaid
sequenceDiagram
    participant D as dev server
    participant V as Vite optimizer
    participant B as browser
    D->>D: scanPlugins → [...singletons, wix-*/client]
    D->>V: createServer(optimizeDeps.include)
    V->>V: bundle all once at startup
    B->>V: any page, any order
    V-->>B: deps already bundled, no re-optimize, no reload
```

## Scope Pre-mortem (not handled)

| Gap                                                                            | Decision                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project `page.ts` / component importing an arbitrary NPM lib (e.g. `date-fns`) | Defer. Still reloads on first visit. Possible follow-up: `optimizeDeps.entries` = page `.ts` files (Vite's scanner would find their bare imports). ⚠️ Scanner behavior on `.jay-html` imports is unverified. Own DL if it shows up in the `[HotReload]` log. |
| Non-plugin NPM headless module (`src="some-pkg"` in jay-html, not a plugin)    | Defer. Rare; same `entries` follow-up would cover it.                                                                                                                                                                                                        |
| `@jay-framework/secure` (sandboxed components) not in the singleton list       | Defer. Add when a sandbox project shows a `runOptimizer` reload.                                                                                                                                                                                             |
| A plugin installed while the dev server runs                                   | Out of scope. A restart is already needed to load a new plugin.                                                                                                                                                                                              |

## Implementation Plan

1. ✅ **Fix B:** `createViteForCli` → `optimizeDeps: { noDiscovery: true }` (`vite-factory.ts`).
2. ✅ **Logging:** `dev-server/lib/hot-reload-log.ts` (`logPageReloads(vite)` called in `mkDevServer`). Jay's own reload payloads carry `triggeredBy`. Client logs `[jay] page reload` / `[jay] vite full-reload` (`stack-server-build/lib/generate-client-script.ts` `buildPageReloadHmrScript`).
3. Extract `JAY_RUNTIME_SINGLETONS`; use it for `dedupe` and `include`.
4. `pluginClientDeps()` + test with fixture plugins: one with `exports['./client']`, one without, one local. Expect `toEqual(['@x/with-client/client'])`.
5. `mkDevServer`: scan plugins before `createViteServer`, pass `optimizeDepsInclude`.
6. Regression test for Fix B: `createViteForCli` on a project whose `node_modules/.vite/deps/` holds a marker file. After create + close, the marker is still there.

## Verification

- onsko example, temp `src/pages/vite.config.ts` **deleted**, `rm -rf node_modules/.vite`, `jay-stack-cli dev`:
  - open AIditor, navigate to a wix-stores page for the first time → no `[HotReload] … runOptimizer` line, no browser refresh;
  - trigger an AIditor action that spawns the CLI (agent-kit), then navigate → no 504s.
- `yarn test` in `dev-server` passes.

## Trade-offs

- Startup bundles every plugin's client entry even if no page uses it: a slightly slower cold start (~100 ms range) in exchange for no mid-session reloads.
- The singleton list now drives two Vite options. Adding a runtime package means editing one constant, which is the same maintenance as today's `dedupe`.

## Implementation Results

Plan steps 1–6 are done. Files:

| File                                                                                   | Change                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev-server/lib/vite-factory.ts`                                                       | `JAY_RUNTIME_SINGLETONS` (used for `dedupe` + `include`); `optimizeDepsInclude` option; `cacheDir`; `holdUntilCrawlEnd: false`; CLI `noDiscovery: true`                                                                           |
| `dev-server/lib/plugin-client-deps.ts`                                                 | `pluginClientDeps(plugins)`. Walks up from `plugin.yaml` to the package's own `package.json` (the yaml may sit in `dist/`) and checks `exports['./client']`                                                                       |
| `dev-server/lib/dev-server.ts`                                                         | `scanPlugins({ includeDevDeps: true, discoverTransitive: true })` before `createViteServer` (transitive: plugin client inits are imported for transitive plugins too); `logPageReloads(vite)`; `triggeredBy` on Jay's own reloads |
| `dev-server/lib/hot-reload-log.ts`, `stack-server-build/lib/generate-client-script.ts` | Reload logging, kept (Q3)                                                                                                                                                                                                         |
| `dev-server/test/plugin-client-deps.test.ts` (+ `plugin-client-deps/` fixtures)        | with `./client` / without / `plugin.yaml` in `dist/` / local plugin skipped                                                                                                                                                       |
| `dev-server/test/vite-factory.test.ts`                                                 | Fix B regression. ✅ Fails with the old `entries: []` config, passes with `noDiscovery`                                                                                                                                           |

### Deviation 1: `cacheDir: <projectRoot>/node_modules/.vite`

Not in the design. The dev-server test suite became flaky (main: 3/3 green; this branch: 1–2 random failures per run: hydration timeout, recreated-page CSS 404). Cause: test fixtures have no `package.json`, so Vite's default `cacheDir` (nearest `package.json` above `root`) is `dev-server/node_modules/.vite` for **every** fixture. Parallel test workers start servers with different config hashes, and each one wipes the others' deps. This is bug B again. Before Fix A, `include` was empty, so nothing worth wiping was ever written.

Pinning `cacheDir` to the project root gives every project its own cache. ✅ For a real project this is the same folder as Vite's default (its `package.json` is at `projectRoot`). `createViteForCli` is unchanged. With the optimizer off, it never touches the cache.

### Deviation 2: `holdUntilCrawlEnd: false`

Not in the design. With Fix A in place, `dev-server.test.ts` hung (60 s) on the first request of the 2nd/3rd dev server created in one process. `DEBUG=vite:deps` showed that server's optimize run bundled but never reached "static imports crawl ended". Its temp dir was discarded and the request waited on it forever. It was timing dependent (2 tests pass, 3 fail). ✅ Without `include` the file passes; with `holdUntilCrawlEnd: false` it passes. ⚠️ The exact Vite-internal cause is not pinned down.

Rationale: holding requests until the crawl ends exists to catch deps nobody listed, so they are bundled in the first run. We now list them up front, so holding gains little.

Cost: a dep **not** in the list (scope pre-mortem row 1, a project page importing an arbitrary npm lib) now triggers a reload even when first imported by the first page after startup, not only by later pages. The `[HotReload]` log will show it (`runOptimizer`).

### Test fixture changes

- Linked workspace packages used to be served raw (`/@fs/…/runtime/dist/index.js`). Now that they are in `include`, Vite pre-bundles them even when linked, which matches an npm-installed project. 50 `expected-hydrate.ts` fixtures now expect `/node_modules/.vite/deps/@jay-framework_runtime.js` (and `…_stack-client-runtime.js` for headless pages). 8k/8n have `pagesRoot` in a subdir, so the cache is outside Vite's `root` and served as `/@fs./node_modules/.vite/deps/…`.
- `hydration.test.ts` `canonicalizePaths` strips the `?v=<hash>` from `.vite/deps` URLs. `dev-server.test.ts` `clearScriptForTest` maps `.vite/deps/@jay-framework_<name>.js?v=…` back to `@jay-framework/<name>`.
- `global-teardown.ts` also removes each fixture's `node_modules` (Vite's cache).

### Test results

- `dev-server`: 828/828 passing, 3 consecutive full runs.
- `stack-server-build`: 64/64.

### Still to verify

Live check in the onsko example (see Verification): temp `src/pages/vite.config.ts` deleted, cache cleared, first visit to a stores page plus an AIditor CLI-spawning action → no `[HotReload] … runOptimizer` and no 504s.

### Live verification (2026-12-11)

✅ Confirmed by user in the onsko example with the temp `src/pages/vite.config.ts` removed: no optimizer full-reload when first visiting plugin pages, and no 504s after AIditor spawns the CLI. `yarn confirm` passes.
