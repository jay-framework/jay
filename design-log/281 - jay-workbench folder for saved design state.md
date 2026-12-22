# Design Log #281 — `.jay-workbench/` folder for saved design state

## Status

**Draft** (2026-12-22)

## Decisions for the Implementer (TL;DR)

1. Freezes move from `<buildFolder>/freezes/` to **`<project root>/.jay-workbench/freezes/<id>.json`**. The file format, the ids and the `FreezeStore` methods don't change.
2. `.jay-workbench/` is **committed to git** and is never built, served or deployed. It holds saved design state: what a person made while designing and that can't be regenerated.
3. The dev server exports one helper, `ensureWorkbenchDir(projectRoot, name)`. Editor tools use it to keep their own state in a sibling subfolder. Core knows only about `freezes/`.
4. The helper writes `README.md`, `.gitattributes` and `.gitignore` when they are missing, and never overwrites them.
5. Existing freezes are copied over on startup, **before** the build folder is wiped. If the copy fails, the old folder is kept.
6. The Vite watcher ignores the folder. A freeze must not trigger HMR.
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

## Design

```
.jay-workbench/
├── README.md         what this is, that it is committed, the private-data note
├── .gitattributes    *.json merge=binary linguist-generated
├── .gitignore        *.tmp
└── freezes/<id>.json
```

- `merge=binary` stops git from writing conflict markers into the JSON. On a conflict, keep one whole file.
- `*.tmp` keeps half-written files out of commits.

```typescript
// packages/jay-stack/dev-server/lib/workbench.ts, exported from index.ts
export const WORKBENCH_DIR = '.jay-workbench';
/** Creates the folder and its missing support files; returns the absolute subfolder path. */
export function ensureWorkbenchDir(projectRoot: string, name: string): Promise<string>;
```

`name` is a single path segment. Anything containing a separator or `..` throws.

**`FreezeStore(projectRoot)`** replaces `FreezeStore(buildFolder)`:

- `save` and `rename` call the helper, write to a `.tmp` file, then rename it.
- `get`, `list` and `delete` never create the folder, so a project with no freezes gets no `.jay-workbench/`.
- `DevServerService.freezeStore` is unchanged for its callers.

**Startup order in `mkDevServer`:**

1. Copy each `<buildFolder>/freezes/*.json` whose id is missing in the workbench.
2. Wipe the build folder, now including `freezes/`. If step 1 failed, log a warning and keep `freezes/`, so the next start retries.

**Trace of one freeze:** Alt+S → `POST /_jay/freeze` → `setupFreezeEndpoint` (`dev-server.ts:2067`) → `freezeStore.save` writes the new path → `?_jay_freeze=<id>` → `handleFrozenRequest` → `freezeStore.get` (`dev-server.ts:1525`) reads the same path. Only the store knows the location.

## Verification Criteria

1. Freeze a page, commit, clone elsewhere and start the dev server: `?_jay_freeze=<id>` renders the same state.
2. A project with freezes in `build/dev/freezes/` keeps them all after the upgrade and a second restart.
3. Saving a freeze triggers no HMR event.
4. The production build output contains nothing from `.jay-workbench/`.
5. `compare` on two trees that differ only in `.jay-workbench/` returns PUBLISH with no findings.

## Scope Pre-mortem

- **Anonymizing freeze data:** own DL (Q4).
- **Committing and pushing:** left to the developer or the editor tool. The dev server never runs git.
- **Freezes whose route was deleted:** they stay on disk, as today.
- **Other tools' subfolders:** each tool defines its own format and migration.

## Implementation Plan

1. `workbench.ts` with unit tests: empty project, existing support files kept, invalid names rejected.
2. `FreezeStore` on the project root, with atomic writes. Update the freeze tests.
3. Startup copy and wipe, with tests for the normal, id-already-present and failed-copy cases.
4. Add `**/.jay-workbench/**` to `watch.ignored` (`vite-factory.ts:85`).
5. `compare` fixture in `editing-policy`.
6. Docs: `docs/core/jay-stack.md` and the `dev-server-service.md` agent-kit templates (location, committed to git, private-data note).

## Trade-offs

- **ViewState JSON in git.** Large pages produce large files. Accepted: freezes are few and made by hand.
- **A hidden folder is easy to mistake for disposable.** The README says it isn't.
