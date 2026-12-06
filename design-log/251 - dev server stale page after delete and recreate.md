# 251 - dev server stale page after delete and recreate

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **Bug fix, no new surface.** `setupSlowRenderCacheInvalidation` in `dev-server.ts` subscribes only to chokidar `change`. Deleting and recreating a file with a gap longer than chokidar's atomic window (~100 ms) emits `unlink` then `add`, never `change`, so nothing is invalidated and the stale pre-rendered page is served until restart.
2. **Fix = run the existing handler on `add` and `unlink` too.** Extract the body of the `change` listener into a named function `invalidateForWatchedFile(changedPath)` and register it for `change`, `add` and `unlink`. All three events share the listener signature `(path, stats?)`.
3. **Keep linked files watched after `unlink`.** On `unlink` of a path in `watchedFiles`, call `vite.watcher.add(changedPath)` again (idempotent) so a recreated linked file outside the pages root still reports `add`.
4. **Out of scope: `init.ts`.** The service-reload listener (`dev-server.ts:1748`) has the same bug class but needs its own test harness (services + reload assertion); deferred, see pre-mortem.
5. **Do not** add a freshness (mtime) check to `SlowRenderCache.get` — event-driven invalidation is the existing design (DL#110).
6. **No validation, no agent-kit guide** (see Feedback Loop).
7. Tests in `packages/jay-stack/dev-server/test/recreated-page.test.ts`: recreated `page.jay-html` (exists, red), `page.ts`, and a linked CSS file outside the pages root (new fixture `recreated-linked-css/`). Today only CSS files are linked (`linkedComponentFiles` is never filled, `compiler-jay-html/lib/jay-target/jay-html-parser.ts:1406`).

## Background

The dev server pre-renders the slow phase of a page into `build/dev/pre-rendered/` (`SlowRenderCache`, DL#110) and serves that copy until a watcher event invalidates it. `setupSlowRenderCacheInvalidation` also clears the server-element cache, bumps the exported-types analysis (DL#224/#225), and sends a targeted `jay:page-reload` (DL#179).

Vite creates the chokidar watcher with default options plus `ignored: ['**/build/**']` (`vite-factory.ts:64`, `:145`). chokidar 3's `atomic` option (default `!usePolling && !useFsEvents`) folds an `unlink` + `add` within ~100 ms into one `change` — on Linux/Windows only. On macOS (fsevents) even a quick replace arrives as `unlink` + `add`. The fix covers every platform either way. Vite sets `ignoreInitial: true`, so re-`add`ing a path does not fire a spurious `add`.

## Problem

Replacements — any delete+recreate on macOS, and on other platforms ones with a longer gap such as `git checkout` / `git stash` / branch switches, agents and scripts that delete a file and write it later, tools that regenerate a folder — arrive as `unlink` + `add`. The dev server ignores both, so the old pre-rendered output for a recreated `page.jay-html`, `page.ts`, `.jay-contract`, or linked file is served until restart.

Reproduced (red): `recreated-page.test.ts` — expected `"Recreated Page"`, received `"Static Page"`.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                                                                    | Solves / constrains                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `setupSlowRenderCacheInvalidation` (`dev-server.ts:1897`), `on('change')` at `:1929`                                                         | Handler body is right for any content change; only its subscription is too narrow. ✅ verified                                                                                                                                                                                                         |
| Linked-file watching `watchLinkedFiles` (`dev-server.ts:1913–1927`, `watcher.add` at `:1919`), fed by `linkedCssFiles` (`dev-server.ts:768`) | Linked CSS outside the pages root is watched explicitly. On the node-fs watcher (Linux/Windows) chokidar closes a single-file watch on removal (Vite's bundled chokidar, `_remove` → `_closePath`), so it is re-added after `unlink` (decision 3). On macOS (fsevents) the watch survives. ✅ verified |
| Rollup plugin `watchChange` (`compiler/rollup-plugin/lib/runtime/runtime-compiler.ts:131`)                                                   | Already receives `create`/`update`/`delete` and clears `jayFileCache`. Not affected. ✅ verified                                                                                                                                                                                                       |
| `SlowRenderCache.get` (`stack-server-build/lib/slow-render-cache.ts:134`)                                                                    | No freshness check; relies on events (DL#110). Keep. ✅ verified                                                                                                                                                                                                                                       |
| `serverModuleCache` (`generate-ssr-response.ts:54`)                                                                                          | Cleared by `clearServerElementCache()`, called in every handler branch. Safe. ✅ verified                                                                                                                                                                                                              |
| `loadPageParts` (`load-page-parts.ts:106`)                                                                                                   | Reads the source file fresh per call (`:145`). Safe. ✅ verified                                                                                                                                                                                                                                       |
| `routes` (`dev-server.ts:1579`)                                                                                                              | Built at startup; a recreated file at the same path keeps its route. `rescanAndMergeNewRoutes` (`:1646–1688`) drops routes whose jay-html is missing — see pre-mortem. ✅ verified                                                                                                                     |
| `noteExportedTypesFileChanged` → `TypeAnalyzer.noteFileChanged` (`compiler-analyze-exported-types/lib/analyze-exported-types.ts:421`)        | Only bumps a version; the file is read lazily in `getScriptSnapshot`, which catches a missing file (`:383–389`). Safe on `unlink`. ✅ verified                                                                                                                                                         |
| Vite's own module graph                                                                                                                      | Vite's `onFileAddUnlink` calls `watchChange` + `moduleGraph.onFileDelete` (bundled Vite `dep-*.js`, ~`:38952–38977`). ✅ verified (code read); the `page.ts` case checks the stale SSR module is not reused.                                                                                           |

Null hypothesis: no new API, type, or mechanism — an existing handler is wired to more events.

## Questions and Answers

**Q1: On `unlink` alone, is invalidating right?**
A: Yes. The cached page has no source any more; clearing it makes the next request behave like a cold start instead of serving a ghost page. **Browser:** the `unlink` sends `jay:page-reload`, so an open tab reloads onto the error / fallback page; the following `add` sends another reload and the tab shows the new content. That brief error page is the honest state. A request in that window fails in `loadPageParts` (missing file) before `SlowRenderCache.set` runs, so no error is cached ⚠️ assumed — asserted in Phase 1 case 1 by fetching once between delete and recreate.

**Q2: Does `add` for a brand-new file cause extra work?**
A: A new `.jay-html` in the pages folder clears the cache once — the same cost as editing a page.

**Q3: Does chokidar keep watching an explicitly added file after `unlink`?**
A: Platform-dependent. On macOS (fsevents) yes — verified experimentally: unlink → add → change keep firing without a re-add. On node-fs (Linux/Windows) chokidar closes the file's watcher on removal. Decision 3 re-adds it; the re-add is async — `_addToNodeFs` stats the missing path, fails, and falls back to watching the parent dir filtered to that name — so it is safe even though `_closePath` runs after `unlink` is emitted ✅ verified (code read). **Case 3 can go red for decision 3 only on Linux** (CI `ubuntu-latest`); on macOS it guards the main fix only.

## Design

```ts
// dev-server.ts, inside setupSlowRenderCacheInvalidation
function invalidateForWatchedFile(changedPath: string) {
  /* body of the current 'change' listener, comments say "changed / added / removed" */
}
function keepLinkedFileWatched(removedPath: string) {
  if (watchedFiles.has(removedPath)) vite.watcher.add(removedPath);
}
vite.watcher.on('change', invalidateForWatchedFile);
vite.watcher.on('add', invalidateForWatchedFile);
vite.watcher.on('unlink', (removedPath) => {
  keepLinkedFileWatched(removedPath);
  invalidateForWatchedFile(removedPath);
});
```

```mermaid
flowchart LR
  A[rm file] -->|unlink| K[keep linked file watched]
  K --> H[invalidateForWatchedFile]
  B[write file] -->|add| H
  C[edit file] -->|change| H
  H --> D[clear caches + jay:page-reload]
```

## Scope pre-mortem (not handled)

- **`init.ts` delete+recreate** — same bug class in `setupServiceHotReload`; needs a services test harness. Deferred to its own small fix; recorded in the workspace notes.
- **New / deleted route folders** — not rescanned by this change. Known edge: if a `DevServerService` rescan runs between the delete and the recreate, the route is dropped until the next rescan. Separate concern.
- **Build output must stay ignored.** Render writes `.jay-html`/`.css` into `buildFolder` and `cache.clear()` deletes them; with `add`/`unlink` subscribed, those would re-trigger invalidation if watched. The default `<project>/build/dev` (`dev-server.ts:359`) is covered by Vite's `**/build/**` ignore; a custom `buildFolder` without `build` in its path under the pages root is not supported by this change.
- **Debounce** of the `unlink`+`add` pair — two invalidations and two reloads instead of one; acceptable in dev.
- **`.jay-contract` case** — same handler, separate branch (`:1997`); not given its own test because its observable output needs a matching jay-html change, which the jay-html case already covers.

## Implementation Plan

1. **Phase 1 — tests (red first)** in `recreated-page.test.ts`. Helpers take the fixture name and an optional pages subfolder (`pages/` for case 3, project root = fixture root); the new fixture has its own `tsconfig.json`. Each case copies its fixture to a temp dir under `test/`, deleting the file, waiting 1000 ms (beyond the atomic window), recreating it with new content, waiting, then fetching:
   - `1-page-static-only/page.jay-html`: `<h1>` `Static Page` → `Recreated Page` (exists). Also fetch once between delete and recreate: the heading must **not** be `Static Page` (no ghost page). The final `Recreated Page` assertion proves the in-between error was not cached.
   - `2a-page-dynamic-text/page.ts`: slow `title` `Hello Dynamic` → `Hello Recreated`, assert `<h1>`. Mandatory — it is the check for the Vite module-graph assumption.
   - New fixture `recreated-linked-css/`: `pages/page.jay-html` links `../styles/page.css` (outside `pagesRootFolder` = `pages/`, project root = fixture dir). Recreate the CSS with `color: red` → `color: blue`. Full-page SSR emits `<link rel="stylesheet" href="/@fs…?v=<md5>&direct">` (`generate-ssr-response.ts:482–497`), not inline `<style>`: assert the `?v=` hash changed (primary), then fetch that href — it serves the build-folder copy rewritten on each render (`generate-ssr-response.ts:484–486`), not `styles/page.css` — and assert the body matches `color: blue` and not `color: red`.
2. **Phase 2 — fix** per Design.
3. **Phase 3 — verify.** `yarn vitest run` in `dev-server` all green; `yarn confirm` at repo root; demo via `/demo-feature`.

## Feedback Loop (agent-kit / validation)

- **Validation:** none — a runtime watcher bug, not a project mistake `jay-stack validate` could catch.
- **Agent-kit guide:** none — after the fix, agents that delete and rewrite files just work.

## Trade-offs

- A brand-new file also clears caches; harmless in dev, simpler than telling "recreated" from "new".
- Rejected: mtime check in `SlowRenderCache.get` — duplicates DL#110's event model and adds a `stat` per request.

## Verification Criteria

- All `recreated-page.test.ts` cases green; they were red before the fix (case 3's re-watch path red-checks only on Linux CI).
- Full `dev-server` suite and `yarn confirm` green.
- Demo: running dev server, delete + recreate a page file, the browser shows the new content without restart.

## Implementation Results

- **Fix** (`packages/jay-stack/dev-server/lib/dev-server.ts`, `setupSlowRenderCacheInvalidation`): the former `change` listener body is now `invalidateForWatchedFile`, registered for `change`, `add` and `unlink`; `unlink` first calls `keepLinkedFileWatched`. No deviation from the Design.
- **Tests** (`packages/jay-stack/dev-server/test/recreated-page.test.ts`, new fixture `test/recreated-linked-css/`): the `page.jay-html` and `page.ts` cases were red before the fix (heading `Static Page` / `Hello Dynamic` served after recreate) and are green after it; for the linked-CSS case see the Correction below — 3/3, three consecutive runs on macOS. In the very first combined pre-fix run the CSS case passed once and did not reproduce in later runs; it was red in every isolated and combined run after that.
- **Review:** four independent design-review rounds; the fourth judged the log development-ready.
- **Deviation — `noteFileChanged` on a deleted file threw.** The Prior Art claim "safe on `unlink`" was wrong: `TypeAnalyzer.noteFileChanged` first calls `autoAddExtension`, which throws `File not found` for a removed file (`compiler-analyze-exported-types/lib/analyze-exported-types.ts`). The `page.ts` case surfaced it as an unhandled rejection under `yarn confirm`. Fix: when no form of the path exists, key the version bump by the path itself (`anyFormExists`); extensionless callers still resolve as before. Repro test `TypeAnalyzer.noteFileChanged › should accept a file that no longer exists` — red before, green after.
- **Code review round 1** (independent): ready to merge, no blockers. Applied: tests poll for the expected value (`vi.waitFor`, 10 s) instead of a fixed post-recreate sleep; the delete→recreate gap stays 1000 ms; the in-between fetch also asserts a non-200 status; `.catch` logging on the four cache invalidation promises.
- **Correction — linked-CSS case is not red before the fix on macOS.** Re-run against the pre-fix `dev-server.ts` with polling: the `page.jay-html` and `page.ts` cases fail, the CSS case passes. On macOS the watch survives removal and Vite's own `add` handling refreshes the CSS (each request re-reads linked CSS), so the earlier "red" was a timing artefact of the fixed 1 s wait. The case stays as an end-to-end guard for the re-watch on the node-fs watcher (Linux CI); that path is not exercised on macOS.
- **Verification:** `recreated-page.test.ts` 3/3; dev-server suite 815/815 (9 files) and `yarn confirm` green (exit 0) before review fixes, and again after them (815/815, exit 0); analyzer suite 7 passed / 4 skipped. Demo: `dev-server-recreated-page-20261201.webm` (workspace root, not committed) — smoke-test home page file removed and recreated, the running dev server serves the new heading without restart. Note: a browser tab that reloads while the file is missing lands on the error page, which has no HMR client, so it needs a manual reload after the file returns.
- **Code review round 2** (independent): ready to merge. Applied: Implementation Results wording for the CSS case, doc comment moved onto `invalidateForWatchedFile`.
- **Known pre-existing race (not fixed here):** `cache.clear()` deletes pre-rendered files (incl. `page.server-element.ts`) while a concurrent request may be rendering from them, so that request briefly gets the error page. Not new to this change, but `unlink` + `add` now trigger more invalidations, so it is hit more often. Surfaced as a 2/8 flake in the CSS case when it asserted outside the poll; the case now polls link + body together (12/12 runs green). Candidate follow-up: make invalidation and render not race (e.g. versioned pre-rendered paths).
- **Code review round 3** (independent): ready to merge, no blockers. Open suggestions, not applied here: coalesce the `unlink` + `add` double `cache.clear()` / reload (per-path debounce) to make the race above rarer; the analyzer repro test only asserts "does not throw". A suspected full-suite flake did not reproduce: dev-server suite 815/815 twice, 812/812 twice without the new file.
- **Live QA in the editor flow:** with the fix, a page deleted and recreated on disk while the editor and its artboard were open showed the new content in the artboard and on the site route without a restart; at `fe31b0f29` both kept the old page.
- **Linux verification (correction: there is no PR CI).** The repo's only workflow publishes packages, so "Linux CI" above never ran. `recreated-page.test.ts` was run on Linux (Docker `node:20`, aarch64, network off, the tree copied onto the container's own disk so the node-fs watcher is used): with the fix 3/3 in three consecutive runs; at `fe31b0f29` with the same test file all three cases red in three runs — including the linked-CSS case (the stylesheet link hash never changed). This confirms the re-watch after `unlink` (decision 3) is needed and works on the node-fs watcher.
- **Merge prep (after review round 3):** merged `main` (no conflicts). Applied two open suggestions: the analyzer test now also covers delete + recreate — `analyze` returns the recreated file's types (fixtures `test/fixtures/recreated/before.ts` / `after.ts`; red with the `noteFileChanged` calls removed); `noteExportedTypesFileChanged` in the watcher is wrapped in `try`/`catch` so an analyzer throw is logged and the cache invalidation still runs. The per-path debounce of `unlink` + `add` stays a follow-up.
