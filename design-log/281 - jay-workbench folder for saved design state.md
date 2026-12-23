# Design Log #281 — `.jay-workbench/` folder for saved design state

## Status

**Implemented** (2026-12-22)

## Decisions for the Implementer (TL;DR)

1. Freezes move from `<buildFolder>/freezes/` to **`<project root>/.jay-workbench/freezes/<id>.json`**. The file format, the ids and the `FreezeStore` methods don't change.
2. `.jay-workbench/` is **committed to git** and is never part of a production build. It holds saved design state: what a person made while designing and that can't be regenerated.
3. `DevServerService` gets one method, `ensureWorkbenchDir(name)`. Editor tools use it to keep their own state in a sibling subfolder. Core knows only about `freezes/`.
4. The helper writes `README.md`, `.gitattributes` and `.gitignore` when they are missing, and never overwrites them.
5. **No migration.** Freezes in `<buildFolder>/freezes/` are not copied. The startup wipe loses its `freezes` exception, so they are deleted with the rest of the build folder.
6. The Vite watcher ignores the folder. This is a guard for projects whose pages folder is the project root; otherwise the folder is outside Vite's root and not watched anyway.
7. A freeze can contain private data, and it now reaches git. v1 only warns.

## Background

`FreezeStore` writes each freeze (DL#128) to `<buildFolder>/freezes/<id>.json` (✅ `packages/jay-stack/dev-server/lib/freeze.ts:28`), by default `build/dev/freezes/` (✅ `dev-server.ts:387`). On startup the dev server deletes everything else in that folder and skips `freezes` by name (✅ `dev-server.ts:1758-1768`).

## Problem

Freezes are made by hand but stored as build output, which projects gitignore. A fresh clone or a new development machine starts without them. Anything that points to a freeze by id, such as a design board, then breaks.

## Prior Art / Adjacent Mechanisms

| Mechanism                       | Solves / constrains                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DL#128, DL#179 page freeze      | Storage location changed here. Rendering and HMR are untouched, because they go through `FreezeStore.get`                                                     |
| DL#237 `.jay-share/`            | Sets the `.jay-<purpose>` name pattern. `.jay` is the config **file**, so a `.jay/` folder isn't possible                                                     |
| DL#231 `editing-policy compare` | Skips dot-folders (✅ `packages/plugins/editing-policy/lib/fs/scan-project.ts:21`), so design state never affects a publish decision. A fixture will pin this |
| DL#276 `addMiddleware`          | Not relevant: this is storage, not request handling                                                                                                           |

## Questions and Answers

**Q1: Why not un-ignore `build/dev/freezes/` in git?**
**A:** It would need ignore exceptions in every project, inside a folder that is wiped on startup. `build/` should stay disposable.

**Q2: Why a dot-folder?**
**A:** Tools manage it, so it shouldn't look like source next to `src/`. `compare` also skips dot-folders; a plain `workbench/` would show up as changes at publish.

**Q3: Why a shared helper and not just a path inside `FreezeStore`?**
**A:** Editor tools save state that refers to freezes, such as a board holding a freeze id. Both must travel in the same commit. One helper keeps a single definition of the folder and its support files. Null hypothesis: each tool hard-codes the path. Rejected, because the support files would then have several owners.

**Q4: Can a freeze contain private data?**
**A:** Yes. It stores the full ViewState, which can include a logged-in member's details or form input, and git history keeps it after the freeze is deleted. This risk is accepted: development normally uses test data. v1 warns in the README and the docs. A contract-level way to anonymize data when freezing is a separate task.

**Q5: Should existing freezes be migrated?**
**A:** No. They were captured while the folder was gitignored, so copying them would put old private data into git unannounced. It would also add startup code that only matters once.

**Q6: Why a service method and not a package export?**
**A:** Editor tools already inject `DEV_SERVER_SERVICE` and reach freezes through it. The service knows the project root, so a tool can't pass a wrong one.

## Design

```
.jay-workbench/
├── README.md         what this is, that it is committed, the private-data note
├── .gitattributes    *.json merge=binary
├── .gitignore        *.tmp
└── freezes/<id>.json
```

- `merge=binary` stops git from writing conflict markers into the JSON. On a conflict, keep one whole file. The files are not marked `linguist-generated`: GitHub would collapse them in pull requests, where a reviewer should see private data.
- `*.tmp` keeps half-written files out of commits.

```typescript
// packages/jay-stack/dev-server/lib/workbench.ts, internal to the package
export const WORKBENCH_DIR = '.jay-workbench';
/** Creates the folder and its missing support files; returns the absolute subfolder path. */
export function ensureWorkbenchDir(projectRoot: string, name: string): Promise<string>;

// DevServerService: the public way in
ensureWorkbenchDir(name: string): Promise<string>;
```

`name` is a single path segment. Anything containing a separator, or equal to `.` or `..`, throws. Freeze ids come from the URL, so `FreezeStore` applies the same rule to them: an invalid id is treated as not found.

**`FreezeStore(projectRoot)`** replaces `FreezeStore(buildFolder)`:

- `save` and `rename` call the helper, write to a `.tmp` file, then rename it.
- `get`, `list` and `delete` never create the folder, so a project with no freezes gets no `.jay-workbench/`.
- `DevServerService.freezeStore` is unchanged for its callers.

**Startup in `mkDevServer`:** the wipe removes everything in the build folder, with no exception for `freezes`.

**Trace of one freeze:** Alt+S → `POST /_jay/freeze` → `setupFreezeEndpoint` (`dev-server.ts:2067`) → `freezeStore.save` writes the new path → `?_jay_freeze=<id>` → `handleFrozenRequest` → `freezeStore.get` (`dev-server.ts:1525`) reads the same path. Only the store knows the location.

## Verification Criteria

1. Freeze a page, commit, clone elsewhere and start the dev server: `?_jay_freeze=<id>` renders the same state.
2. Freezes survive a dev server restart, which wipes the build folder.
3. With the pages folder set to the project root, saving a freeze causes no Vite watcher event. (Asserting "no HMR message" proves nothing: an unimported JSON file never sends one.)
4. The production build output contains nothing from `.jay-workbench/`.
5. `compare` on two trees that differ only in `.jay-workbench/` returns PUBLISH with no findings.

## Scope Pre-mortem

- **Migrating existing freezes:** not done (Q5).
- **Raw access in dev:** Vite's `/@fs/` can return a freeze's JSON, as it can for any project file. Unchanged.
- **Anonymizing freeze data:** own DL (Q4).
- **Committing and pushing:** left to the developer or the editor tool. The dev server never runs git.
- **Freezes whose route was deleted:** they stay on disk, as today.
- **Other tools' subfolders:** each tool defines its own format and migration.

## Implementation Plan

1. `workbench.ts` with unit tests: empty project, existing support files kept, invalid names rejected.
2. `FreezeStore` on the project root, with atomic writes. Add `freeze.test.ts` (none exists). Existing tests save freezes inside fixture folders, so add `.jay-workbench` to `test/.gitignore` and `test/global-teardown.ts`.
3. Remove the `freezes` exception from the startup wipe, with a restart test.
4. Add `**/.jay-workbench/**` to `watch.ignored` (`vite-factory.ts:85`), with the watcher test from criterion 3.
5. `compare` fixture in `editing-policy`.
6. Docs: `docs/core/jay-stack.md` and the `dev-server-service.md` agent-kit templates (location, committed to git, private-data note).

## Trade-offs

- **ViewState JSON in git.** Large pages produce large files. Accepted: freezes are few and made by hand.
- **A hidden folder is easy to mistake for disposable.** The README says it isn't.

## Implementation Results (2026-12-22)

All six phases are implemented. `yarn confirm` is green: 72 packages built, 73 packages tested, 6192 tests passed, 11 skipped.

| Criterion                   | Evidence                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1. Renders on a fresh clone | Partly: save, read-back and frozen rendering are each tested. The full commit → clone → render path was not run |
| 2. Survives a restart       | `dev-server/test/freeze.test.ts`                                                                                |
| 3. Not watched              | Same file; the test fails when the ignore rule is removed                                                       |
| 4. Not in production output | Manual: built `smoke-test` with a marked freeze and found no trace of it in `build/`. No automated test         |
| 5. `compare` ignores it     | `compare-workbench` fixture in `editing-policy`                                                                 |

**Deviations:** none from the design as revised before implementation (Q5, Q6). The generated `agent-kit/` copies under `examples/` were not refreshed.

**Claims falsified:** the first draft said the folder is never served (Vite's `/@fs/` can return it in dev) and that saving a freeze could trigger HMR (it sends no message). Both were corrected above before implementation.

## Implementation Results — smoke-test coverage (2026-12-23)

`examples/jay-stack/smoke-test` now exercises freezes end to end in dev mode:

- `/freeze-me/` changes state (counter, highlight) and freezes itself by POSTing its contract-typed ViewState to `/_jay/freeze`.
- `/freezes/` lists saved freezes through `DevServerService.freezeStore.list()`. It declares its own `createJayService<DevServerService>('DevServerService')` marker (markers are `Symbol.for(name)`) with a type-only import, so the dev server stays out of the page bundle; production lists none.
- Both pages are linked from the index. The example commits `.jay-workbench/` with one freeze, as a project would.
- `smoke.test.ts` `registerFreezeTests`: save over HTTP and read the file back, serve `?_jay_freeze=<id>`, 404 for an unknown id, then the browser flow through both pages. The test deletes only the freezes it created.

**Tests:** smoke suite 167/168 (dev and production modes). "the frozen copy shows the state at freeze time" fails because of bug B below; it is left red on purpose.

**Bugs found (not DL#281; out of scope here, closer to DL#280):**

- **A. A page added while `jay-stack dev` runs is 404 until restart.** Only `DevServerService.refreshRoutes()` (AIditor's Add Page) rescans routes; the watcher's `add` handler (`dev-server.ts:2202`) only clears caches and reloads. Removed routes likely stay mounted on the Express `pageRouter` (`stack-cli/lib/server.ts:124`), and page `.d.ts` files are generated only at startup. DL#280's Scope Pre-mortem already defers this.
- **B. A frozen page opened after its live page is hydrated with live data.** Vite keys inline-module html-proxy modules by the path given to `transformIndexHtml`; live and frozen requests pass the same path. The SSR path invalidates html-proxy modules first (`dev-server.ts:1484-1491`); `handleFrozenRequest` (`:1573`) and the client-only path (`:1339`) don't. Fix: invalidate in all three, and give frozen pages their own key (e.g. `<route>/__jay_frozen.html`).

**Claims falsified:** none.

**Update (2026-12-23):** "the frozen copy shows the state at freeze time" is now `it.skip` with a pointer to bug B, so the suite is green; un-skip it to verify the fix.

**Update (2026-12-23, DL#280):** bug B is fixed by DL#280 (cached inline scripts are cleared for every dev page, and each view has its own script key). The skipped step is enabled again and passes. Bug A is designed in DL#283.
