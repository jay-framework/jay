# Design Log #280 — Targeted page reload by route pattern

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **`jay:page-reload` carries route patterns, not a path prefix.** The payload is `{ routePatterns: string[], triggeredBy }`, holding the Express route patterns (`routeToExpressRoute`) of the routes whose output changed. `routePrefix` is removed, with no compatibility shim (CLAUDE.md "do not preserve backward compatibility").
2. **Each page reloads only when its own route pattern is listed.** The listener becomes `buildPageReloadHmrScript(routePattern)` and checks `data.routePatterns.includes(<its pattern>)`. Pages already embed their pattern for freeze and inspect (`routePatternLiteral`, `generate-client-script.ts:217` ✅), so this adds no new data source.
3. **The server maps a changed file to routes through the live route table.** `setupSlowRenderCacheInvalidation` receives `routesForPageFile(filePath) → JayRoute[]`, which reads the live `devServerRoutes` (`dev-server.ts:1883` ✅), so routes added by a rescan are found, plus `errorRoutes` (`:1836` ✅). It has two rules: `page.jay-html` and its variants (`page.<name>.jay-html`, DL#278) map to that folder's route; any other `.jay-html` / `.jay-contract` in the pages folder maps to every route in or below its folder. `getRoutePrefix` and `joinBase` are deleted.
4. **The base drops out of reload matching.** A route pattern is the same under any base, and the page compares its own pattern instead of `location.pathname`. `publicBaseUrlPath` is no longer passed to the invalidation code. This reverses DL#276 B2 (`joinBase`).
5. **Frozen full pages get their pattern too.** `generateFrozenPageHtml` takes `routePattern` next to `injectDevHmr`; the freeze handler already has `route` (`dev-server.ts:1512` ✅).
6. **The linked-file path sends one message per change.** `fileToRoutes` stores patterns. A change sends a single `jay:page-reload` listing every pattern that uses the file, instead of one message per prefix. A file with no known route still sends `full-reload`, as today.
7. **A changed file with no route sends nothing.** It is logged at info level.
8. **Error pages reload on every `jay:page-reload`.** A tab showing `pages/5xx` or `pages/404` embeds `/_errors/<token>` (`dev-server.ts:205` ✅), not the pattern of the page that failed. Matching patterns only would leave it stuck after the page is fixed or recreated. An error page holds no state worth keeping, so it skips the check.

## Background

Targeted reload (DL#74 file watching, DL#179 frozen pages, DL#251 delete and recreate) sends `jay:page-reload { routePrefix }` after the slow-render cache is invalidated. Vite's own update for `.jay-html`, `.jay-contract` and `page.ts` is suppressed by the `jay-stack-hmr` plugin (`dev-server/lib/vite-factory.ts:94` ✅), so this event is the **only** reload a page gets for those files.

The prefix is computed from the file path. `getRoutePrefix` (`dev-server.ts:2124` ✅) keeps the folders up to the first dynamic segment. The listener (`generate-client-script.ts:187` ✅) reloads when `pathname === prefix || pathname.startsWith(prefix + '/')`.

## Problem

A prefix built from a path cannot say which **route** changed. Found while reviewing PR #262 (DL#276):

| Changed page                                             | Prefix sent                            | Should reload     | Actually reloads                                                                                |
| -------------------------------------------------------- | -------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| `pages/page.jay-html` (root)                             | `/`                                    | `/`               | `/` ✓                                                                                           |
| `pages/[slug]/page.jay-html`                             | `/`                                    | `/foo`, `/bar`, … | `/` only ✗ (✅ run: `/:slug` page open, event sent `/`)                                         |
| same, under base `/_target/` (DL#276)                    | `/_target`                             | `/_target/foo`    | every page under the base, the root page's edits included (✅ `page-reload-under-base.test.ts`) |
| a plugin route's linked CSS (e.g. AIditor at `/aiditor`) | `/../…` (path relative to `pagesRoot`) | `/aiditor`        | nothing (✅ run: a local plugin's CSS sent `/../plugins/ed/ed`)                                 |

Widening the root case ("prefix `/` reloads everything") was rejected: AIditor is a plugin page at `/aiditor` on the same dev server and HMR socket (DL#130), so every root or `[slug]` edit would reload the editor itself and lose its state. A path matcher cannot tell `/aiditor` from `/foo`. Both match `/:slug` by shape, and only the server knows which route served the page.

> ⚠️ Found while verifying: today a root `pages/[slug]` **shadows** `/aiditor`. Plugin routes are appended after project routes and registered in that order (`stack-cli/lib/server.ts:121` ✅ read; ✅ run with the same order in a test server). This is a separate bug and does not affect this design: each page embeds the pattern of the route that served it. The tests must register the plugin route first until it is fixed.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                                                                       | Solves / constrains                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `routeToExpressRoute` (`route-scanner/lib/route-to-express-route.ts:3` ✅)                                                                      | Canonical pattern string per route (`/`, `/:slug`, `/products{/:category}`). **Reused** as the identity.                                                                                                                    |
| `routePattern` embedded in dev pages (`GenerateClientScriptOptions.routePattern`, set at `dev-server.ts:1328` and passed to `sendResponse`, ✅) | Already used by freeze (`generate-client-script.ts:256`) and embed messages (`:398`, `:414`). **Reused**; the listener reads the same literal.                                                                              |
| `devServerRoutes` (`dev-server.ts:1883` ✅), updated by `rescanAndMergeNewRoutes`                                                               | The live route table, with plugin routes included. **Reused** for file → route lookup.                                                                                                                                      |
| `getRoutePrefix` / `joinBase` (`dev-server.ts:2124`, `:2141` ✅)                                                                                | The mechanism being replaced. Deleted.                                                                                                                                                                                      |
| DL#276 B2                                                                                                                                       | Patched the prefix for a base. Its cause was the same as this DL's: matching on paths. **Reversed** here (Decision 4).                                                                                                      |
| DL#278 page variants (merged)                                                                                                                   | `page.<name>.jay-html` is not in the route table; it shares the default page's route and embeds the same pattern (✅ run). An exact path lookup would find no route, so Decision 3 maps it to its folder's `page.jay-html`. |

Tripwires: DL#276 B2 and this DL work around the same obstacle, path-prefix matching. This DL removes the obstacle instead of adding a second workaround (CLAUDE.md "Name the shared cause").

## Questions and Answers

**Q1: Why not keep prefixes and make the client smarter (strip the base, special-case `/`)?**
A: The client lacks the information: `/aiditor` versus `/:slug` depends on route precedence, which only the server's route table has. Any client rule either misses `[slug]` pages or reloads AIditor.

**Q2: Why send patterns rather than jay-html paths?**
A: A page knows its pattern but not, in a frozen or plugin page, a meaningful project-relative jay-html path. Patterns are also what freeze and embed messages already use, and they are stable under a base.

**Q3: Several routes can share one jay-html (plugin routes) or one linked file. One message or many?**
A: One message with all patterns (Decision 6). It is simpler to log and test.

**Q4: Why the folder rule for files that are not page templates?**
A: A `.jay-html` or `.jay-contract` next to a page (e.g. `pages/shop/card.jay-contract`) reloads `/shop` today (✅ run). It has no route of its own, Vite's update for it is suppressed, and `linkedComponentFiles` is always empty (`jay-html-parser.ts:1509` ✅), so nothing else would reload the page. The folder rule keeps today's reach and also covers `[slug]` pages. Plugin pages live outside the pages folder and stay untouched.

**Q5: Does `disableAutomation` matter?**
A: Today the listener is emitted only inside the freeze script, and `buildAutomationWrap` returns before it when automation is off (`generate-client-script.ts:446` ✅). So with automation off, no page gets targeted reload at all. That is pre-existing and out of scope (Scope Pre-mortem), but the implementation must not make it worse.

## Design

### Server (`dev-server/lib/dev-server.ts`)

```ts
type RoutesForPageFile = (filePath: string) => JayRoute[];

/** Routes to reload for a changed file in the pages folder. */
function routesForPageFile(routes: JayRoute[], filePath: string): JayRoute[] {
  const folder = path.dirname(filePath);
  if (isPageTemplate(filePath)) {
    // page.jay-html or page.<name>.jay-html: a variant shares its folder's route (DL#278)
    const pagePath = path.join(folder, 'page.jay-html');
    return routes.filter((r) => r.jayHtmlPath === pagePath);
  }
  return routes.filter((r) => r.jayHtmlPath.startsWith(folder + path.sep));
}

function sendPageReload(vite: ViteDevServer, routes: JayRoute[], triggeredBy: string): void {
  if (routes.length === 0) {
    getLogger().info(`[HotReload] ${triggeredBy} changed; no route serves it, nothing to reload`);
    return;
  }
  vite.ws.send({
    type: 'custom',
    event: 'jay:page-reload',
    data: { routePatterns: routes.map(routeToExpressRoute), triggeredBy },
  });
}
```

- `isPageTemplate` goes in `page-variants.ts`, next to `VARIANT_FILE_PATTERN`. It checks the name only, never the disk, because a deleted variant (`unlink`) must still map to its route.
- `setupSlowRenderCacheInvalidation(vite, cache, pagesRootFolder, projectRootFolder, routesForPageFile)`. The `publicBaseUrlPath` parameter added by DL#276 is removed.
- `mkDevServer` passes `(p) => routesForPageFile([...devServerRoutes.map((r) => r.fsRoute), ...errorRoutes.values()], p)`. The setup call (`:1850`) runs before `devServerRoutes` is declared (`:1883`), so the closure reads it lazily. ✅ No temporal-dead-zone issue: there is no `await` between the two lines, so no watcher event can run in between.
- The jay-html, page.ts and contract branches (`:2281`, `:2307`, `:2330`) call `sendPageReload(vite, routesForPageFile(jayHtmlPath), changedPath)`.
- `watchLinkedFiles(files, route)` stores `routeToExpressRoute(route)` in `fileToRoutes`. The linked-file branch (`:2263`) sends one message with `[...patterns]`.
- `describePageReload` (`hot-reload-log.ts:15-20` ✅) logs `routePatterns=/:slug,/aiditor`.

### Client (`stack-server-build`)

```ts
/** `reloadOnAnyPage`: error pages reload on every event (Decision 8). */
export function buildPageReloadHmrScript(routePattern: string, reloadOnAnyPage = false): string {
  const matches = reloadOnAnyPage
    ? 'true'
    : `data.routePatterns.includes(${JSON.stringify(routePattern)})`;
  return `
      if (import.meta.hot) {
        import.meta.hot.on('jay:page-reload', (data) => {
          if (${matches}) { … reload … }
        });
        …
      }`;
}
```

- `buildFreezeScript` already has `routePattern` (it is optional today). The listener is emitted only when a pattern is known. ✅ Every dev page passes one: the client-only page (`dev-server.ts:1328`) and every `sendResponse` call (`:1035`; error pages `:627`).
- `sendResponse` sets the new `GenerateClientScriptOptions.reloadOnAnyPage` when it renders an error page (`renderDevErrorPage`). A page that merely returns a 4xx/5xx status goes through the same renderer.
- `generateFrozenPageHtml(…, options?: { injectDevHmr?: boolean; routePattern?: string })`. `injectDevHmr` requires `routePattern`.

### Trace: edit `pages/[slug]/page.jay-html`, tabs open at `/foo` and `/aiditor`

1. chokidar `change` → `invalidateForWatchedFile` → jay-html branch (`dev-server.ts:2281`) → cache cleared.
2. `routesForPageFile(changedPath)` → the `[slug]` route → `sendPageReload` → `{ routePatterns: ['/:slug'] }`.
3. Tab `/foo` (embedded pattern `'/:slug'`) → listed → reloads. Tab `/aiditor` (pattern `'/aiditor'`) → not listed → stays.
4. Same edit under base `/_target/`: the payload is identical. Tab `/_target/foo` has pattern `'/:slug'` → reloads.

```mermaid
sequenceDiagram
  participant W as watcher
  participant S as dev server
  participant F as tab /foo (/:slug)
  participant A as tab /aiditor
  W->>S: change [slug]/page.jay-html
  S->>S: routesForPageFile → ['/:slug']
  S-->>F: jay:page-reload {routePatterns:['/:slug']}
  S-->>A: same
  F->>F: listed → reload
  A->>A: not listed → stay
```

## Verification Criteria

- [ ] Editing `pages/[slug]/page.jay-html` reloads an open `/foo` and leaves an open `/aiditor`-style plugin page untouched (real browser, SSR and client-only).
- [ ] Editing the root page reloads `/` only: not `/foo`, not the plugin page.
- [ ] Under base `/_target/`, the same two cases behave identically (replaces `page-reload-under-base.test.ts`).
- [ ] A frozen full page (`?_jay_freeze=`) of `/:slug` reloads on a `[slug]` edit (DL#179 still holds).
- [ ] A CSS file linked from two routes sends one message listing both patterns. A **local** plugin route's linked CSS reloads that plugin page (Vite's watcher ignores `node_modules`).
- [ ] Editing `page.b.jay-html` reloads an open `?_jay_page_variant=b` tab, which stays on b (DL#278 criterion 3 still holds).
- [ ] Editing `pages/shop/card.jay-contract` reloads `/shop`.
- [ ] With `pages/5xx` or `pages/404` present: break or delete a page, then fix it. The tab showing the error page reloads. Editing the error page reloads it too.
- [ ] A page added after startup and picked up by a rescan reloads on edit.
- [ ] `routePrefix`, `getRoutePrefix` and `joinBase` appear nowhere in `packages/` (grep).
- [ ] `yarn confirm` green.

## Scope Pre-mortem

- **No targeted reload with `disableAutomation`** (Q5): pre-existing; defer, and give it its own DL if wanted.
- **Root `[slug]` shadows plugin routes**: separate dev-server bug (see Problem), filed on its own.
- **npm plugin CSS**: files in `node_modules` are not watched, so their edits still send nothing. Unchanged.
- **Plugin route jay-html edits**: the jay-html branch only handles files under `pagesRootFolder` (`:2281`), so editing a plugin page's own template sends nothing. Not changed here; the lookup makes a later fix trivial.
- **New page files not routable until `refreshRoutes()`** (noted in DL#276): unchanged. Decision 7 keeps such edits silent rather than wrong.

## Implementation Plan

Phase 1. Tests first: a reload test with real `mkDevServer` plus Playwright (fixture project with `/`, `/[slug]`, a static route with a variant and a co-located contract, a `404` page and a local plugin route registered before `/[slug]`), the frozen page case, and the linked-file case. Replace `page-reload-under-base.test.ts`. The design-time ⚠️ claims are already resolved above.
Phase 2. Server: `isPageTemplate`, `routesForPageFile`, `sendPageReload`, `fileToRoutes` patterns; delete `getRoutePrefix` and `joinBase`; update the log line.
Phase 3. Client: `buildPageReloadHmrScript(routePattern)`; `reloadOnAnyPage`; frozen page option. Update `generate-client-script.test.ts:38` and `dev-server.test.ts:238-310` (both call the changed functions and use `toContain` on code) with full comparisons.
Phase 4. Append `↩️ Reversed by DL#280: route patterns replace prefixes; the base no longer matters` to DL#276 Decision 4 B2 and its index line. Agent-kit: no change (internal protocol).

## Examples

✅ After: `[slug]` edit → `{ routePatterns: ['/:slug'] }`; `/foo` reloads, `/aiditor` stays.

❌ Before: `[slug]` edit → `{ routePrefix: '/' }`; `/foo` stays stale. Under a base, the root edit reloads every page, AIditor's target frames included.

## Trade-offs

- **Exact match versus prefix:** a prefix could over-reload "child" pages that share a layout file. Exact patterns never do, because shared files are reported per route through `fileToRoutes`, which lists every route that uses them.
- **Protocol break:** `routePrefix` consumers outside this repo (if any) break. Accepted: an experimental framework, and the event is dev-internal.
- _Revisit if:_ a page legitimately needs a reload for a route other than its own (for example, a host page embedding another route as a fragment). That case belongs to `freezeChanged`-style host signals (DL#179 Phase 2), not to this event.

## Implementation Results

Implemented as designed, with these additions and deviations:

1. **Shared inline scripts (new finding, fixed here).** Vite serves a page's inline scripts as html-proxy modules keyed by path and position, without the query. Only `sendResponse` dropped the cached ones. A frozen page opened after its live page could therefore run the live page's first script: under a base it had no reload listener, so the DL#179 criterion failed. With `disableSSR`, `?_jay_page_variant=b` showed the default page. All three paths now go through one helper, `transformPageHtml`.
2. **`sendPageReload` takes patterns, not routes,** so the linked-file branch and the page-file branches share it. `setupSlowRenderCacheInvalidation` takes `liveRoutes: () => JayRoute[]`; `routesForPageFile` is a plain function next to it.
3. **`generateFrozenPageHtml` options** are `{ injectDevHmr: true; routePattern: string }`, so the type enforces that a pattern is given.
4. **`reloadOnAnyPage`** is set from `statusCode >= 400` in `sendResponse`. Only error pages are sent with such a status.

**Tests:** `page-reload.test.ts` 29/29: nine edits, each checked against seven open tabs in a real browser, for SSR, SSR under `/_target/`, and client-only; plus the 5xx-page-then-fix and page-added-after-startup cases. It replaces `page-reload-under-base.test.ts`. Red before the change, except the 5xx case, which passed before: it guards against the regression Decision 8 describes. Other suites: all other dev-server tests pass, `stack-server-build` 70/70, `stack-cli` 341/341. Type checks pass for these three packages. The full `yarn confirm` was not run.

**Verification criteria:** all covered by the tests above except `yarn confirm`. `routePrefix`, `getRoutePrefix` and `joinBase` no longer appear in `packages/`. For error pages, the break-then-fix (5xx) and edit-the-404-page cases are tested; delete-then-recreate with a 404 page is not tested separately.

**Claims falsified:** "the static plugin route wins" over a root `[slug]` page (see Problem). Decision 7 as first written, "no open tab can be showing it": error pages and variants can.

### Addendum: each view of a page has its own inline scripts

Clearing the cached inline scripts (item 1 above) was not enough. A live page, its frozen view and its variants still shared one html-proxy key, so views loading at the same time could swap scripts. This DL makes that likelier, because one edit reloads all of them together. `inlineScriptsPath` now gives any URL with a query its own key: a hash of the query, as a query can exceed the file name limit (DL#229).

`inline-scripts.test.ts` 2/2: the frozen state survives when the live page was opened first (fails with the clearing turned off: `Count: 5` instead of `Count: 9`), and three views rendered before any script is requested each get their own script (failed before this addendum).

**Not handled:** two tabs at the exact same URL with different cookies still share a key.

**Follow-up:** pages added while the server runs, and route order, are DL#283.

**After merging main (DL#281):** the smoke-test step "the frozen copy shows the state at freeze time", skipped there because of this bug, is enabled and passes. Full rebuild, type checks and tests pass for all packages (smoke test 168/168, production half on another port because 4000 was taken). This closes the open `yarn confirm` criterion, apart from its formatting step, which was checked on the changed files.

> ⚠️ **Correction (DL#283):** Background and Q4 say Vite's own update for `.jay-html`, `.jay-contract` and `page.ts` is suppressed. That held for edits only: `handleHotUpdate` does not run for added or removed files, so removing a served page made Vite reload every tab. DL#283 moved `jay-stack-hmr` to the `hotUpdate` hook, which covers all three.
