# 278 - page variants in the dev server

**Status: [Design]** — 2026-12-20. **[Implemented]** 2026-12-20 (see Implementation Results).

## Decisions for the Implementer (TL;DR)

1. **A page variant is `page.<name>.jay-html` in a project page folder, next to `page.jay-html`.** It shares the folder's `page.ts`, `page.jay-contract` and route. `<name>` matches `[a-z0-9][a-z0-9-]*`. Plugin routes and error-page folders (DL#218) get no variants.
2. **View a variant with `?_jay_page_variant=<name>`. This is dev-server only.** The param is removed from `props.query`, so `page.ts` runs exactly as it does for the default page. An unknown name returns 404, and the body lists the variants that do exist.
3. **The only runtime change is one route swap in `mkRoute`.** The handler builds `{ ...route, jayHtmlPath: <variant path> }` and passes it down the existing pipeline. Every downstream cache and artifact already keys on `jayHtmlPath` or its basename, so a variant gets its own entries with no new cache code (see Trace).
4. **The page contract path comes from the default page, not the variant.** `preRenderJayHtml` currently builds the contract path as `jayHtmlPath.replace('.jay-html', '.jay-contract')`. For a variant that gives `page.b.jay-contract`, which does not exist, and the slow phase would then silently run with no contract.
5. **Selecting a variant is plain file renames by the agent, with no framework operation.** Rename `page.jay-html` → `page.<other>.jay-html`, then `page.<name>.jay-html` → `page.jay-html`. DL#251 watcher invalidation already handles both renames. The agent-kit guide documents the steps.
6. **The AIditor discovers variants through `DevServerService.listRoutes()`.** `RouteInfo` gains `pageVariants?: PageVariantInfo[]` (`{ name, jayHtmlPath }`), read from disk on every call so variants created after startup show up. The query param name is exported as `PAGE_VARIANT_QUERY_PARAM` so the AIditor builds URLs without hard-coding it.
7. **Validation first (CLAUDE.md priority):** `validate` already compiles every `.jay-html` under `src/pages` (✅ `validate.ts:2207`). It gains two rules: `PAGE-VARIANT-ORPHAN` (warning: a `page.*.jay-html` with no `page.jay-html` beside it is never served) and `PAGE-VARIANT-CONTRACT` (error: the variant's `jay-data contract=` differs from the default page's).
8. **Production ignores variants.** The route scanner matches `page.jay-html` exactly (✅ `route-scanner.ts:155`), so `build` never picks them up. This DL changes nothing there.
9. **Agent-kit:** add a new `designer/page-variants.md` covering how to create variants, how to preview them and how to select one (the renames), and link it from `designer/INSTRUCTIONS.md`. In `developer/dev-server-service.md`, document `pageVariants` and the param.

## Background

Agents (and designers) want to try several designs for one page, compare them in the browser, and keep one. Today the only way is to overwrite `page.jay-html` or to create a throwaway route. A throwaway route needs its own `page.ts`, and it changes the URL.

## Problem

There is no way to give one route and one `page.ts` more than one template and to choose which template to render.

## Prior Art / Adjacent Mechanisms

- **DL#205 region variant selection** (`as=` alias): this chooses between design variants of a _headless region_ inside one page. It does not solve this problem: it works one level below (per region, not per page) and it is permanent markup. It does constrain naming: "variant" already means contract variants (DL#128) and region variants (DL#205), so the param name says `page_variant`.
- **DL#127/#128/#179 freeze (`?_jay_freeze`)**: the precedent for a dev-only `_jay_*` query param handled at the top of `mkRoute` (✅ `dev-server.ts:737`). We follow the same pattern. Freeze and variant combine: `handleFrozenRequest` takes the route object (✅ `dev-server.ts:1443`), so passing the swapped route renders the variant frozen.
- **DL#117 fast-phase query**: `query` is passed to the fast phase as `props.query` (✅ `dev-server.ts:727-732`). The variant param must not leak into it, so that the default page and its variants are rendered with the same `props.query` input.
- **DL#251 cache invalidation on add/unlink**: any `.jay-html` change under pages clears the whole slow cache (✅ `dev-server.ts:2180-2190`). That already covers creating, editing and deleting variant files, and the selection renames from TL;DR 5.
- **Route scanner**: matches `item.name === options.jayHtmlFilename` exactly (✅ `route-scanner.ts:155`), so variants never become routes.
- **Null hypothesis: no framework change, the agent just `mv`s files.** This works for _selecting_, but you cannot see two variants without swapping files back and forth. Each swap reloads every open tab, so the options can never be open side by side. Previewing therefore needs the param. Selecting needs nothing new: the null hypothesis holds there (TL;DR 5).

## Trace: one variant request through the real code

Request `GET /products/vase?_jay_page_variant=b`:

1. ✅ `mkRoute` handler (`dev-server.ts:710`) parses `query` (`:727-732`). **New:** read and delete `_jay_page_variant`, then `route = withPageVariant(route, 'b')`. This returns a copy whose `jayHtmlPath` is `<dir>/page.b.jay-html`, or a 404 if that file does not exist.
2. ✅ Freeze branch (`:737`) gets the swapped route.
3. ✅ `slowRenderCache.get(route.jayHtmlPath, params, routeDir)` (`:777`). In `computeCachePath` the file name is `basename(jayHtmlPath,'.jay-html') + paramsHash` (`slow-render-cache.ts:321-323`), so `page.b…jay-html` and `page…jay-html` are separate entries in the same route dir.
4. ✅ `preRenderJayHtml` reads `route.jayHtmlPath` (`:1557`). **Change:** contract path (`:1565`) is built from the default page path (TL;DR 4).
5. ✅ SSR: `generateSSRPageHtml` caches by full `jayHtmlPath` (`generate-ssr-response.ts:191,204`). It writes `build/pre-rendered/<routeDir>/<jayHtmlFilename-derived>.server-element.ts` (`:567-576`), which is a separate file per variant. Markdown twin: same, with its own cache (`:442,493`).
6. ✅ Client hydrate: `generateClientScript(..., jayHtmlPath, ...)` (`dev-server.ts:1394-1398`) imports the variant's compiled module. `page.ts` is the same file.
7. ✅ HMR: `sendPageReload` targets the route prefix (`dev-server.ts:2061-2073`). The browser reloads the same URL, so the variant param is kept. ⚠️ assumed: the client reload reuses `location.href`. Verify in phase 1.
8. Invalidation on `page.ts` / `page.jay-contract` change: `cache.invalidate('<dir>/page.jay-html')` (`:2203-2206`, `:2220-2223`). This reaches variants only by accident, through the prefix match `file.startsWith('page')` in `scanAndDeleteCacheFiles` (✅ `slow-render-cache.ts:349-357`). **Change:** invalidate each `page*.jay-html` in the folder on purpose.

```mermaid
flowchart LR
  R["GET /p?_jay_page_variant=b"] --> M[mkRoute: strip param,<br/>swap jayHtmlPath]
  M -->|missing file| N[404 + list of variants]
  M --> F{_jay_freeze?}
  F -->|yes| FR[handleFrozenRequest]
  F -->|no| C[slow cache keyed page.b…]
  C --> S[SSR / hydrate from page.b.jay-html<br/>same page.ts, page.jay-contract]
```

## Questions and Answers

**Q1: Param name: `_jay_page_variant` or the shorter `_jay_variant`?** Proposed: `_jay_page_variant`, because "variant" alone is ambiguous with contract variants (DL#128).
**A:** `_jay_page_variant`.

**Q2: When selecting, the old default is renamed. Should it swap to the selected variant's name, or get a fixed name like `page.prev.jay-html`?** Proposed: swap, so that running select again undoes it and no new name has to be invented. Add an optional `--keep-as <name>` that gives the old default a different name.
**A:** Moot. There is no select operation (TL;DR 5). The agent runs the `mv` commands and chooses the old default's new name.

**Q3: Should the variant stick across navigation (a cookie) so that links inside the page stay on variant `b`?** Proposed: no. A variant belongs to one page, and other pages usually have no `b`. A sticky choice would 404 or silently fall back.
**A:** Agreed, no stickiness.

**Q4: Should the dev server also expose selection over HTTP (for example `POST /_jay/page-variant/select`) so a design-tool picker can call it?** Proposed: not in this DL. The CLI is enough for agents. Add an endpoint when a UI consumer exists.
**A:** Agreed. With Q2's answer, there is no select operation to expose. Discovery for the AIditor is through `listRoutes()` (TL;DR 6).

**Q5: Can a variant use different headless components from the default page?** Yes, the variant's own `<head>` imports are used at render time. Route-level `inferredParams` (DL#156) and `jay-dev-only` (DL#241) are still read from `page.jay-html` only (✅ `route-scanner.ts:156`). This is documented in the guide and not validated.

## Design

### Runtime (`dev-server.ts`)

```ts
const PAGE_VARIANT_PARAM = '_jay_page_variant';
const PAGE_VARIANT_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Variant file for a project route, or undefined when name is invalid or the file is missing. */
export function pageVariantPath(route: JayRoute, name: string): string | undefined;
/** Names of the `page.<name>.jay-html` siblings of a route's page.jay-html. */
export function listPageVariants(route: JayRoute): Promise<string[]>;
```

- Only project routes (not `packageName`, not plugin routes) are eligible. A variant param on any other route returns 404.
- `preRenderJayHtml(route, …)` gains `contractJayHtmlPath: string`. The caller passes the unswapped route's `jayHtmlPath`.
- Watcher: when `page.ts` or `page.jay-contract` changes, invalidate every `page*.jay-html` in that folder.

### Dev server service (`dev-server-service.ts`): the AIditor API

```ts
export const PAGE_VARIANT_QUERY_PARAM = '_jay_page_variant';

export interface PageVariantInfo {
  /** `b` for `page.b.jay-html`. Preview URL: `<route>?_jay_page_variant=<name>`. */
  name: string;
  jayHtmlPath: string;
}

export interface RouteInfo {
  path: string;
  jayHtmlPath: string;
  compPath: string;
  devOnly?: boolean;
  /** Page variants beside `jayHtmlPath` (DL#278). Omitted when there are none or the route is a plugin route. */
  pageVariants?: PageVariantInfo[];
}
```

- `listRoutes()` stays synchronous (✅ `dev-server-service.ts:75`, current consumers call it without `await`). It lists each project route's folder with `readdirSync`. That costs one directory read per route per call, and it means a variant the agent just wrote shows up on the next `listRoutes()` with no restart or `refreshRoutes()`.
- `refreshRoutes()` returns `listRoutes()` (✅ `:60-71`), so it carries variants too.
- Both the dev server and the service use the same `listPageVariants` helper, so the list the AIditor sees and the variants the server accepts can never disagree.
- Both `PAGE_VARIANT_QUERY_PARAM` and `PageVariantInfo` are exported from `@jay-framework/dev-server` (`lib/index.ts`).
- When the AIditor previews a variant inside its iframe, it adds `_jay_page_variant` next to `_jay_embed=true`. Freeze also works there: the `jay:freeze` message reports `route`, and the AIditor appends the same variant param to the frozen URL.

### Validation (`validate.ts`)

| Rule                    | Level   | Fires when                                                                                     |
| ----------------------- | ------- | ---------------------------------------------------------------------------------------------- |
| `PAGE-VARIANT-ORPHAN`   | warning | `page.<name>.jay-html` with no sibling `page.jay-html`                                         |
| `PAGE-VARIANT-CONTRACT` | error   | the variant's `application/jay-data` `contract=` resolves to a different file than the default |
| `PAGE-VARIANT-NAME`     | error   | `page.<x>.jay-html` where `<x>` breaks the name grammar                                        |

## Verification Criteria

1. With `page.jay-html` and `page.b.jay-html` in one folder, `GET /route` serves the default and `GET /route?_jay_page_variant=b` serves b. Both hydrate and are interactive, with the same `page.ts` running.
2. Alternating requests to the two URLs never serve one template's cached output for the other.
3. Editing `page.b.jay-html` reloads an open variant tab, and it stays on b.
4. `props.query` in the fast phase does not contain `_jay_page_variant`.
5. `?_jay_page_variant=zzz` → 404 whose body names the variants that exist.
6. After the agent renames `page.jay-html` → `page.a.jay-html` and `page.b.jay-html` → `page.jay-html`, `GET /route` serves the former b with no restart, and `?_jay_page_variant=a` serves the former default.
7. `listRoutes()` reports `pageVariants: [{ name: 'b', … }]` for the route, and a variant file created after startup appears on the next call.
8. `?_jay_freeze=<id>&_jay_page_variant=b` renders variant b frozen.

## Scope Pre-mortem

- **Error pages** (`pages/404/page.b.jay-html`): not served as variants. Deferred.
- **Plugin routes**: no variants (their jay-html is in a package). Not planned.
- **Side-by-side comparison UI** (iframes of each variant): deferred. The URLs make it easy to build later.
- **`build` warning about leftover variants**: deferred. Variants are inert in production, and `PAGE-VARIANT-ORPHAN` covers the risky case.
- **Variant-specific `inferredParams`** (Q5): not supported.

## Implementation Plan

1. **Tests first (dev-server):** a fixture page folder with `page.jay-html`, `page.b.jay-html`, `page.ts` and `page.jay-contract`. Tests: param selects b, unknown name returns 404 with the list, param stripped from query, contract resolved from the default page, separate cache entries.
2. **Runtime:** `pageVariantPath` / `listPageVariants`, the swap in `mkRoute`, the `preRenderJayHtml` contract parameter, and explicit invalidation. Resolve the ⚠️ in Trace step 7.
3. **Dev server service:** `RouteInfo.pageVariants`, `PAGE_VARIANT_QUERY_PARAM` and exports, with a test on `listRoutes()` including a variant added after construction.
4. **Validation:** the three rules, with fixtures.
5. **Agent-kit:** `designer/page-variants.md`, a link from `INSTRUCTIONS.md`, and a mention in `developer/dev-server-service.md` next to `_jay_freeze`.
6. **Smoke test (written with step 1, run last; CLAUDE.md Creating #15, because rendering several targets — SSR, hydrate, markdown — can go wrong without any error):**
   - Add `examples/jay-stack/smoke-test/src/pages/phases/page.b.jay-html`. It binds the same `page.jay-contract` (`slowTitle`, `fastMessage`, `clickCount`, `clickButton`) with different markup, for example a `variant-b` class on the wrapper and a different heading tag, so the test can tell the two variants apart.
   - Add to `describe('dev mode')` in `test/smoke.test.ts`:
     - `/phases/?_jay_page_variant=b` serves the b markup with the slow and fast values filled in.
     - In the browser, clicking `clickButton` on the variant increments the count, so it hydrates and is interactive. There are no `[jay hydration]` warnings.
     - `/phases/` still serves the default markup.
     - `/phases/?_jay_page_variant=zzz` returns 404.
   - Add to `describe('production self-hosted')`: `/phases/?_jay_page_variant=b` serves the default markup, because production ignores variants (TL;DR 8).
   - `yarn validate` in smoke-test still passes with the variant present.

## Examples

✅ Two designs for one route:

```
src/pages/products/[slug]/
├── page.jay-contract
├── page.ts
├── page.jay-html        ← served at /products/vase
└── page.b.jay-html      ← served at /products/vase?_jay_page_variant=b
```

❌ `page.B.jay-html`, `page.b.v2.jay-html` (fails the name grammar). ❌ `page.b.jay-html` with `contract="./other.jay-contract"`.

## Trade-offs

- **Query param vs a separate URL segment:** the param keeps the route, relative links and `page.ts` params identical. Its cost is that links don't keep the variant (Q3).
- **Agent renames vs a select command:** no new CLI surface, and the agent picks the old default's name. The cost is that a careless rename order (`page.b` → `page` first) overwrites the default. The guide spells out the order.

## Implementation Results

2026-12-20.

### What was built

- **`dev-server/lib/page-variants.ts`** (new): `PAGE_VARIANT_QUERY_PARAM`, `PageVariantInfo`, `ServedRoute`, `hasPageVariants`, `listPageVariants`, `routeForPageVariant`, `pageContractPathOf`. The dev server, the watcher and `DevServerService` all use this one module, so the variants that are served and the variants that are listed always match.
- **`dev-server.ts`**:
  - `mkRoute` reads and deletes `_jay_page_variant`, swaps the route through `routeForPageVariant`, and passes `servedRoute` to every downstream handler.
  - An unknown or invalid name goes to `renderPageVariantNotFound`, which returns 404 with the message `Available variants: …`.
  - `preRenderJayHtml` takes its contract path from `pageContractPathOf`.
  - On a `page.ts` or contract change, the watcher calls `invalidatePageAndVariants`.
- **`dev-server-service.ts`**: `RouteInfo.pageVariants`, read from disk on every `listRoutes()` call. `PAGE_VARIANT_QUERY_PARAM` and `PageVariantInfo` are exported from the package index.
- **`stack-cli/lib/validate.ts`**: `checkPageVariants` implements `PAGE-VARIANT-NAME`, `PAGE-VARIANT-ORPHAN` and `PAGE-VARIANT-CONTRACT`. It runs over the pages `.jay-html` list that `validateJayFiles` already collects.
- **Agent-kit**:
  - New `designer/page-variants.md`, linked from `designer/INSTRUCTIONS.md` (workflow step 7 and the reference table).
  - `developer/dev-server-service.md` documents `pageVariants`, the param, and how it combines with `_jay_embed` and `_jay_freeze`.
  - The generated agent-kit copies under `examples/` are not refreshed here. They are refreshed in separate commits (see `87eeb44e0`).
- **Smoke test**: `examples/jay-stack/smoke-test/src/pages/phases/page.b.jay-html` and `registerPageVariantTests` (dev mode), plus a production check that the param is ignored.

### Deviations

1. **The contract path rides on the route, not as a new `preRenderJayHtml` parameter** (Design said `contractJayHtmlPath: string`). `routeForPageVariant` returns a `ServedRoute` (`JayRoute & { pageContractPath?: string }`), and `preRenderJayHtml` reads `pageContractPathOf(route)`. Why: `handlePreRenderRequest` already passes `route` along, so this adds no argument to a 15-argument positional signature. `ServedRoute` is local to dev-server; the shared `JayRoute` type is unchanged.
2. **Helpers take a jay-html path, not a route** (`listPageVariants(jayHtmlPath, pagesRoot)`), so the watcher can use them. It only has the changed file's path.
3. **No `jay-stack page-variant` CLI.** This was decided in Q&A (Q2 and TL;DR 5) before implementation started.

### Claims checked during implementation

- ✅ Trace step 7 (⚠️ before): HMR reload keeps the variant. `buildPageReloadHmrScript` calls `window.location.reload()` (`stack-server-build/lib/generate-client-script.ts:172`), which keeps the query string.
- ✅ `loadPageParts` resolves the page contract from the jay-html's own `jay-data contract=` attribute through `parseJayFile` (`load-page-parts.ts:147-157`), not from the file name. So `preRenderJayHtml` (TL;DR 4) is the only place where the contract was derived from the file name.

### Claims falsified

- **TL;DR 4, "the slow phase would then silently run with no contract", was overstated.** Without the fix, `slowRenderTransform` gets no contract. Every binding then counts as non-slow (`isSlowPhase`, `slow-render-transform.ts:192-196`), so slow bindings stay unresolved in the **pre-rendered** variant file. The visible page was still correct in our fixture: the SSR compile reads the original jay-html, whose `jay-data` attribute names the contract, and it renders the merged ViewState. Hydration was also clean. The defect only shows in the slow-render cache artifact: `{title}` is left in `build/dev/pre-rendered/index/page.b.jay-html` and is not frozen to its value. The fix stays, and the test `pre-renders the variant with the page contract` pins it: it fails without the fix and passes with it.

### Known gaps found

- **The design-system scorecard counts a variant's elements** as part of the page tree (smoke-test: 359 → 364 elements with `page.b.jay-html`). This is report-only and changes no errors or warnings. Deferred.

### Test results

- `dev-server` `test/page-variants.test.ts`: 14/14. Full dev-server suite: 858/858 (12 files).
- `stack-cli` `test/validate-page-variants.test.ts`: 2/2. Full stack-cli suite: 341/341 (18 files).
- `smoke-test` `yarn validate`: passes, with no new warnings from the variant.
- `smoke-test` `yarn test`: 161/161 (dev mode, production self-hosted and CDN). That includes the 6 page-variant dev tests and the production check that the param is ignored.

### Review fixes (2026-12-20, after rebase on main)

1. **The markdown twin link keeps the variant.** `devMarkdownUrl` dropped the query string, so a variant's `Link` header and `<link rel="alternate">` pointed to the default page's twin. It now keeps `?_jay_page_variant=<name>`. `markdownTwinRewrite` already passed the query on to the page (✅ `dev-server.ts` `markdownTwinRewrite`: `req.url = pagePath + search`), so `/x.md?_jay_page_variant=b` renders the variant's markdown. Test: `links the variant to its own markdown twin`.
2. **One name grammar.** `PAGE_VARIANT_NAME_PATTERN` is exported from `@jay-framework/dev-server`, and `validate.ts` imports it instead of keeping its own copy. stack-cli already depended on dev-server (✅ `stack-cli/package.json`).
3. **No non-null assertions.** `DefaultedDevServerOptions` now also types `pagesRootFolder: string`. `mkRoute` takes the defaulted options, and `renderPageVariantNotFound` takes `pagesRootFolder` directly.
4. **Agent-kit:** `designer/page-variants.md` states that plugin routes return 404 for the param, that a repeated param keeps its last value, and that the markdown twin keeps the param. `developer/dev-server-service.md` mentions `PAGE_VARIANT_NAME_PATTERN`.

⚠️ Correction (Q4): "The CLI is enough for agents" is stale. Q2 / TL;DR 5 settled on no CLI command, so selection is the two renames, and there is nothing to expose over HTTP either.
