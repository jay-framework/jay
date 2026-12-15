# 270 - Design-system settings: create a DESIGN.md

**Status: [Implemented]**

## Decisions for the Implementer (TL;DR)

- **"New DESIGN.md" / "Replace" = location + source.** Replace is allowed (Q4): same flow on an existing file,
  with a review that shows old → new token counts and the token names that disappear.
- **Location + source.** Location: the project root or an existing `src/pages/**` directory without
  a `DESIGN.md` (no new directories). Source, one of:
  1. **Copy of the nearest ancestor** — the default for a page-scoped file.
  2. **Upload** — a `.md` file from the user's machine.
  3. **Seed library** — bundled seeds shipped in the DSV package, plus a search of
     designmd.app (OpenAPI 3.1, see Q1): `GET /api/styles` to browse, `GET /api/search?q=` (≥ 2 chars) to search,
     `GET /api/styles/{slug}` → `designmd` (the full file).
- **Why a page-scoped file must not start empty:** the nearest `DESIGN.md` **replaces** its ancestors for the pages
  below it. There is no merging (`findDesignMd`, `parse-design-md.ts:131`, used by all 5 token validators). An empty
  file would silently drop every token for those pages.
- **One write path:** every source ends in the same `createDesignMd({ dir, content })` action. It validates the
  location, writes the file and regenerates the catalog (like Save, DL#269). The page gets `content` from the ancestor,
  the upload, a seed or a search result, and shows a **review step** before Create: the token counts per type, from
  `parseDesignMd`. Content that doesn't parse (no frontmatter, no tokens) is blocked, with the reason.
- **Remote search runs server-side** in a devOnly query, `searchDesignMdLibrary({ query })`. That avoids CORS, sends
  only the query text, and has a timeout. If it fails, the page says "Library unavailable" and the bundled seeds and
  upload still work.
- **Remote and uploaded content is untrusted.** The preview builders put token values into `style="…"` attributes and
  `<style>` blocks. Typography values are **not escaped** (`add-menu-item-builders.ts:150-153`), so a value with `"`
  injects HTML into the settings preview **and** the AIditor Add Menu. Fix this first (step 1): escape every
  interpolated value, and reject CSS-breaking characters (`;{}<>"`) in token values that go into CSS.
- **Empty state** (no `DESIGN.md` at all): the tree panel's **Create DESIGN.md** opens the same flow at the root, with
  the seed library selected.

## Background

DL#269 made the settings page edit every `DESIGN.md` (root + `src/pages/**`). It can only edit existing files and
tokens. DESIGN.md is a shared format with public libraries of ready-made files (e.g. designmd.app), so a new project
can start from one instead of a blank file.

## Problem

1. **Empty state is a dead end.** ✅ The settings tab is materialized even with no `DESIGN.md`
   (`generate-add-menu.ts:50`). The page then shows "No DESIGN.md found — add one…", with nothing to click.
2. **No way to scope a design system to a section** (e.g. `src/pages/shop/`) from the UI.
3. **No way to start from an existing design system** (a file the user has, or a public one).

## Prior Art / Adjacent Mechanisms

| Mechanism                                      | Solves / constrains                                                                                            |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `findDesignMd` (`parse-design-md.ts:131`)      | Constrains: nearest file wins, no merge → never start a page-scoped file empty.                                |
| `findAllDesignMdFiles` (`design-md-files.ts`)  | Reuse: where files are discovered = where they may be created.                                                 |
| `parseDesignMd`                                | Reuse for the review step and to reject content without tokens.                                                |
| `saveDesignSystemTokens` tail (DL#269)         | Same tail: write → `generateDesignSystemAgentKit` → `aiditor:addMenuCatalogChanged`.                           |
| `add-menu-item-builders.ts` `esc`              | Exists, but isn't applied to typography/component/animation CSS values → fix before ingesting untrusted files. |
| `<input type="file">` + `File.text()` in a ref | Upload needs no new framework surface: the page reads the file and sends the text to the action.               |
| Agent ("create a DESIGN.md for shop")          | Null hypothesis. Stays the path for _designing_ tokens; the UI covers create-from-existing.                    |

## Questions and Answers

**Q1. designmd.app API shape.** designmd.app reset the TLS connection from the dev machine (curl and fetch,
2026-12-13), so the shape came from the OpenAPI spec yoav pasted.
**A:** No key. `GET /api/styles?page&limit(≤50)&type` and `GET /api/search?q(≥2)&page&limit` →
`{ data: StyleSummary[], pagination: { page, limit, total, totalPages } }`. `StyleSummary`: `id, slug, title,
description, type` (required), `cover?, use_case?, era?, style_type?, keywords[]`. `GET /api/styles/{slug}` →
`StyleDetail` = summary + **`designmd`** (complete file, frontmatter + body). Errors: `{ error, code?, details? }`;
`429` = rate limit, `400` = query too short, `404` = unknown slug. API `info.license`: MIT. ⚠️ Whether MIT also covers
the DESIGN.md files themselves isn't stated; the review card shows the source URL. ⚠️ The live response is unverified
(network blocked here); the mapper ignores unknown fields and drops items without `slug`/`title`.

**Q2. "Seed of files": bundled seeds in the package, the remote library, or both?**
Proposed: both. A few bundled seeds (e.g. neutral, warm, dark, bold) in `agent-kit/design-md-seeds/*.md`. They ship
offline, are known-good against our parser, and are tested. The remote search adds breadth.
**A (yoav):** both. Seeds live in `design-md-seeds/*.md` at the package root (added to `files`), not under
`agent-kit/`, so `jay-stack agent-kit` doesn't copy them into projects.

**Q3. Default source for a new page-scoped file: copy of the ancestor, or the seed library?**
Proposed: copy (keeps validation unchanged). The seed library and upload are one click away.
**A (yoav):** parent is the default.

**Q4. Upload or apply a seed onto an _existing_ `DESIGN.md` (replace)?**
Proposed: out of scope. Replacing a design system is a refactor, and CSS would drift (DL#269 Q1). Create only.
**A (yoav):** allow replace. The review lists removed token names; after replace the status suggests
Validation tools → Send to agent (CSS drift is site validation, DL#269 Q1). Blocked while the file has unsaved edits.

**Q5. Allow creating directories?** Proposed: no — a `DESIGN.md` in a directory with no pages applies to nothing.

## Design

```mermaid
sequenceDiagram
  participant P as Settings page
  participant A as DSV actions
  participant L as designmd.app
  P->>A: searchDesignMdLibrary(query)
  A->>L: GET /api/search?q= (timeout)
  A-->>P: results (name, description, ...)
  P->>A: fetchDesignMdLibraryItem(id)  (if search has no content)
  A-->>P: content + parse summary
  Note over P: or: upload (File.text) / seed / ancestor copy
  P->>A: createDesignMd({ dir, content })
  A->>A: validate dir + parse, write, generateDesignSystemAgentKit
  A-->>P: { designMdPath, itemCount }
```

- **`lib/design-md-edit.ts`:**
  - `listNewDesignMdLocations(projectRoot): Array<{ dir: string; ancestor?: string }>` — root when it has no
    `DESIGN.md`, plus every `src/pages/**` dir without one.
  - `summarizeDesignMdContent(content): { ok: true; counts: Record<kind, number>; name?: string } | { ok: false; reason }`.
  - `createDesignMd(projectRoot, dir, content): string` — rejects an unlisted dir or content that doesn't parse.
- **`lib/design-md-library.ts`:** bundled seeds (`listSeeds()`, read from the package via
  `resolvePackagedAgentKitPath`) and `searchDesignMdLibrary(query, fetchImpl)`: the server-side fetch, with a timeout
  and a response-size cap. The response mapping is isolated in one function, since its shape is ⚠️ unverified (Q1).
- **Actions:** `loadDesignSystemTokens` also returns `newDesignMdLocations` and `seeds` (name + summary). New devOnly:
  `searchDesignMdLibrary`, `previewDesignMdContent({ content })` (summary for an upload), and
  `createDesignMd({ dir, content })`.
- **Page:** a **New DESIGN.md** panel. (1) Location `<select>`. (2) Source tabs: _Copy of `<ancestor>`_ / _Seeds_ /
  _Search library_ / _Upload_. (3) A review card: name, token counts, and the first lines of the instructions.
  (4) **Create**. Disabled while there are unsaved changes. After create: reload, select the new file, notify
  AIditor.

## Scope pre-mortem

| Not handled                             | Decision                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------- |
| Deleting / moving a DESIGN.md           | Out of scope                                                              |
| Merging page-scoped files with the root | Not changed; validator semantics (own DL)                                 |
| Converting other DESIGN.md dialects     | No: content must parse with `parseDesignMd`, else blocked with the reason |
| Updating CSS to the new tokens          | Out of scope (DL#269 Q1); run validation → Send to agent                  |

## Implementation Plan

1. **Escape preview values** in `add-menu-item-builders.ts` (typography/component/animation), and add tests with a
   hostile value (`"><img onerror=…>`, `};body{…`). This fixes the Add Menu too, independent of the rest.
2. `listNewDesignMdLocations`, `summarizeDesignMdContent`, `createDesignMd` + tests (fixture project: root +
   `src/pages/shop/` + `src/pages/shop/[slug]/`).
3. Bundled seeds + `design-md-library.ts` (search tested with a stub `fetch`; mapping finalized after Q1).
4. Actions, `plugin.yaml`, `tools.ts`; page panel + empty state; build, test, DL results.

## Verification criteria

- No `DESIGN.md`: Create from a seed → the root file exists, the tree shows it, the catalog has items.
- `src/pages/shop/DESIGN.md` from "copy" is a byte copy of the root; shop-page validator findings are unchanged.
- Upload of a file without frontmatter → blocked with a reason; nothing written.
- Library offline → the search tab shows "unavailable"; seeds and upload still work.
- A hostile token value renders as text in the preview and the Add Menu.

## Trade-offs

- Network access from a devOnly action: only the query text leaves the machine; nothing runs without a user click.
- Copies duplicate tokens; root edits later don't reach the copy. That is the existing "nearest wins" semantics, now
  visible.

## Implementation Results

**Files**

- `lib/add-menu-item-builders.ts` — `safeCssValue` / `cssDecl` / `styleAttr`: CSS values with `; { } < > \` or newlines
  are dropped, property names must be identifiers, and every attribute is escaped. This applies to every preview
  (color, spacing, rounded, typography, component, animation), so the Add Menu is fixed too.
- `lib/design-md-sources.ts` — `listDesignMdTargets`, `summarizeDesignMdContent`, `writeDesignMd`,
  `readParentDesignMd`, `readCurrentDesignMd`, `listDesignMdSeeds`, `readDesignMdSeed`; `MAX_DESIGN_MD_BYTES` (512 KB).
- `lib/design-md-library.ts` — `searchDesignMdLibrary(query, page, fetch)` (browse when the query is < 2 chars) and
  `fetchDesignMdLibraryStyle(slug, fetch)`. 8 s timeout, a response-size cap, and a slug allowlist.
- `design-md-seeds/{bold,dark,neutral,warm}.md` — shipped (`package.json` `files`).
- `lib/settings-actions.ts` — `loadDesignSystemTokens` also returns `targets` and `seeds`. New devOnly:
  `searchDesignMdLibrary` (query), `resolveDesignMdSource` and `writeDesignMdFile` (actions; POST, because an upload
  can be large).
- `lib/pages/settings/design-md-import.ts` (pure view model) + page: a **New / replace…** button in the tree head,
  **Replace…** on a selected file, and **Create DESIGN.md** in the empty state. The panel has 1. Location → 2. Start from (Copy of parent / Seeds / designmd.app / Upload) → 3. Review → Create/Replace.

**Tests:** DSV 376/376 (26 files). New: `add-menu-item-builders.test.ts` (6, hostile values),
`design-md-sources.test.ts` (12), `design-md-library.test.ts` (5, stub `fetch`),
`pages/settings/design-md-import.test.ts` (4).

**Live check** (fake-shop dev server + headless Chromium; the example was restored afterwards):

- Empty project: the editor shows "No DESIGN.md yet". **Create DESIGN.md** → root location, Seeds → Warm → review
  (8 colors · 4 typography · …) → Create → "Created DESIGN.md; Add Menu has 24 items". The tree shows the file, and a
  token preview renders.
- `src/pages/products/` → default "Copy of DESIGN.md" → Create → the file is a byte copy of the root (`cmp`).
- Replace the root with the Dark seed → review lists the removed tokens (`colors.accent, typography.caption,
rounded.pill`), and the button reads "Replace DESIGN.md".
- designmd.app tab: "designmd.app is unavailable (fetch failed)" — the network is blocked here, so a live response is
  still ⚠️ unverified. Seeds and upload still work.

### Deviations

1. **Action names and shape:** the design's `createDesignMd` / `previewDesignMdContent` / `fetchDesignMdLibraryItem`
   became `resolveDesignMdSource({ dir, source })` + `writeDesignMdFile({ dir, content })`. Resolving any source
   (parent, seed, library slug, upload) and summarizing it against the file it would replace is one server call. The
   page then writes exactly the content it reviewed.
2. **`listDesignMdTargets` lists every location** (with `exists` and `parent`), not just the free ones, because
   replace is allowed (Q4).
3. **Create/Replace is blocked while there are any unsaved token edits** (not only edits to that file), the same rule
   as Regenerate.
4. **Bugs found in the live check, fixed:** (a) handlers set `importDir` and read the `importTarget` memo in the same
   tick, before it recomputes, so the parent copy never loaded; the target is now passed explicitly. (b) The seed list
   (`overflow: auto`, a flex-column child) shrank to 0 height; `.editor-body > * { flex-shrink: 0 }`.

## Follow-up: no new project-root DESIGN.md (2026-12-13)

**yoav:** no need for a new `DESIGN.md` at the project root. `listDesignMdTargets` now lists the root only when a root
`DESIGN.md` already exists (so it can still be replaced); new files go under `src/pages/**`. The empty-state "Create
DESIGN.md" opens on `src/pages`. `writeDesignMd(projectRoot, '', …)` without an existing root file throws "Not a
DESIGN.md location". Tests updated.

## Follow-up: route labels, no designmd.app, 8 seeds that ship in dist (2026-12-14)

**yoav (dialog feedback):**

1. **Locations read as routes**, not source paths: `src/pages` → `/`, `src/pages/auth/callback` → `/auth/callback`,
   `src/pages/shop/[slug]` → `/shop/[slug]` (`routeOf` / `routeOfDesignMd` in `design-md-import.ts`). The parent tab
   ("Copy of /shop"), the parent note and the write button ("Create DESIGN.md for /auth") use routes too. An existing
   project-root file is "Project root".
2. **designmd.app is dropped.** Removed: `design-md-library.ts` (+ test), the `searchDesignMdLibrary` action, the
   `library` source type, the tab, the search UI and the review "source" link. The fetch / size-cap / third-party
   concerns from the PR #251 review go away with it.
3. **The seed list was empty in synced projects.** Seeds lived at the package root (`design-md-seeds/`, in npm
   `files`), but project syncs copy `dist/`, `plugin.yaml` and `agent-kit/` only. The build now copies them to
   `dist/design-md-seeds/`, which the walk-up lookup finds first from the bundles. `files` no longer lists the root
   folder. **Eight seeds** now: bold, dark, editorial, nature, neutral, playful, tech (uses spec color groups + `motion`)
   and warm. The test checks each is valid, has a description, and all its `{refs}` resolve.
