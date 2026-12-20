# Design Log #280 — Targeted page reload by route pattern

**Status:** [Design]

## Decisions for the Implementer (TL;DR)

1. **`jay:page-reload` carries route patterns, not a path prefix.** The payload is `{ routePatterns: string[], triggeredBy }`, holding the Express route patterns (`routeToExpressRoute`) of the routes whose output changed. `routePrefix` is removed, with no compatibility shim (CLAUDE.md "do not preserve backward compatibility").
2. **Each page reloads only when its own route pattern is listed.** The listener becomes `buildPageReloadHmrScript(routePattern)` and checks `data.routePatterns.includes(<its pattern>)`. Pages already embed their pattern for freeze and inspect (`routePatternLiteral`, `generate-client-script.ts:217` ✅), so this adds no new data source.
3. **The server maps a changed file to routes through the live route table, not the file path.** `setupSlowRenderCacheInvalidation` receives `routesForJayHtml(jayHtmlPath) → JayRoute[]`, which reads the live `devServerRoutes` (`dev-server.ts:1819` ✅) so routes added by a rescan are found. `getRoutePrefix` and `joinBase` are deleted.
4. **The base drops out of reload matching.** A route pattern is the same under any base, and the page compares its own pattern instead of `location.pathname`. `publicBaseUrlPath` is no longer passed to the invalidation code. This reverses DL#276 B2 (`joinBase`).
5. **Frozen full pages get their pattern too.** `generateFrozenPageHtml` takes `routePattern` next to `injectDevHmr`; the freeze handler already has `route` (`dev-server.ts:1486` area ✅).
6. **The linked-file path sends one message per change.** `fileToRoutes` stores patterns. A change sends a single `jay:page-reload` listing every pattern that uses the file, instead of one message per prefix. A file with no known route still sends `full-reload`, as today.
7. **A changed page with no route sends nothing.** No open tab can be showing it. It is logged at info level.

## Background

Targeted reload (DL#74 file watching, DL#179 frozen pages, DL#251 delete and recreate) sends `jay:page-reload { routePrefix }` after the slow-render cache is invalidated. Vite's own update for `.jay-html`, `.jay-contract` and `page.ts` is suppressed by the `jay-stack-hmr` plugin (`vite-factory.ts:93-103` ✅), so this event is the **only** reload a page gets for those files.

The prefix is computed from the file path. `getRoutePrefix` (`dev-server.ts:2060` ✅) keeps the folders up to the first dynamic segment. The listener (`generate-client-script.ts:187` ✅) reloads when `pathname === prefix || pathname.startsWith(prefix + '/')`.

## Problem

A prefix built from a path cannot say which **route** changed. Found while reviewing PR #262 (DL#276):

| Changed page                                             | Prefix sent                            | Should reload     | Actually reloads                                                                                |
| -------------------------------------------------------- | -------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| `pages/page.jay-html` (root)                             | `/`                                    | `/`               | `/` ✓                                                                                           |
| `pages/[slug]/page.jay-html`                             | `/`                                    | `/foo`, `/bar`, … | `/` only ✗ (✅ code read, ⚠️ not run)                                                           |
| same, under base `/_target/` (DL#276)                    | `/_target`                             | `/_target/foo`    | every page under the base, the root page's edits included (✅ `page-reload-under-base.test.ts`) |
| a plugin route's linked CSS (e.g. AIditor at `/aiditor`) | `/../…` (path relative to `pagesRoot`) | `/aiditor`        | nothing (⚠️ assumed: `getRoutePrefix` on a path outside `pagesRoot`)                            |

Widening the root case ("prefix `/` reloads everything") was rejected: AIditor is a plugin page at `/aiditor` on the same dev server and HMR socket (DL#130), so every root or `[slug]` edit would reload the editor itself and lose its state. A path matcher cannot tell `/aiditor` from `/foo`. Both match `/:slug` by shape, and only the server's router knows the static plugin route wins.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                                                                       | Solves / constrains                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `routeToExpressRoute` (`route-scanner/lib/route-to-express-route.ts:3` ✅)                                                                      | Canonical pattern string per route (`/`, `/:slug`, `/products{/:category}`). **Reused** as the identity.                                       |
| `routePattern` embedded in dev pages (`GenerateClientScriptOptions.routePattern`, set at `dev-server.ts:1265` and passed to `sendResponse`, ✅) | Already used by freeze (`generate-client-script.ts:256`) and embed messages (`:398`, `:414`). **Reused**; the listener reads the same literal. |
| `devServerRoutes` (`dev-server.ts:1819` ✅), updated by `rescanAndMergeNewRoutes`                                                               | The live route table, with plugin routes included. **Reused** for file → route lookup.                                                         |
| `getRoutePrefix` / `joinBase` (`dev-server.ts:2060`, `:2077` ✅)                                                                                | The mechanism being replaced. Deleted.                                                                                                         |
| DL#276 B2                                                                                                                                       | Patched the prefix for a base. Its cause was the same as this DL's: matching on paths. **Reversed** here (Decision 4).                         |
| DL#278 page variants (PR #263, unmerged)                                                                                                        | `page.<name>.jay-html` shares its route. If it lands first, `routesForJayHtml` must map a variant file to its route (Scope Pre-mortem).        |

Tripwires: DL#276 B2 and this DL work around the same obstacle, path-prefix matching. This DL removes the obstacle instead of adding a second workaround (CLAUDE.md "Name the shared cause").

## Questions and Answers

**Q1: Why not keep prefixes and make the client smarter (strip the base, special-case `/`)?**
A: The client lacks the information: `/aiditor` versus `/:slug` depends on route precedence, which only the server's route table has. Any client rule either misses `[slug]` pages or reloads AIditor.

**Q2: Why send patterns rather than jay-html paths?**
A: A page knows its pattern but not, in a frozen or plugin page, a meaningful project-relative jay-html path. Patterns are also what freeze and embed messages already use, and they are stable under a base.

**Q3: Several routes can share one jay-html (plugin routes) or one linked file. One message or many?**
A: One message with all patterns (Decision 6). It is simpler to log and test.

**Q4: Does `disableAutomation` matter?**
A: Today the listener is emitted only inside the freeze script, and `buildAutomationWrap` returns before it when automation is off (`generate-client-script.ts:446` ✅). So with automation off, no page gets targeted reload at all. That is pre-existing and out of scope (Scope Pre-mortem), but the implementation must not make it worse.

## Design

### Server (`dev-server/lib/dev-server.ts`)

```ts
type RoutesForJayHtml = (jayHtmlPath: string) => JayRoute[];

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

- `setupSlowRenderCacheInvalidation(vite, cache, pagesRootFolder, projectRootFolder, routesForJayHtml)`. The `publicBaseUrlPath` parameter added by DL#276 is removed.
- `mkDevServer` passes `(p) => devServerRoutes.filter((r) => r.fsRoute.jayHtmlPath === p).map((r) => r.fsRoute)`. The setup call (`:1786`) runs before `devServerRoutes` is declared (`:1819`), so the closure reads it lazily. ⚠️ Verify there's no temporal-dead-zone issue: the callback runs only from the watcher, after setup.
- The jay-html, page.ts and contract branches (`:2210`, `:2236`, `:2260`) call `sendPageReload(vite, routesForJayHtml(jayHtmlPath), changedPath)`.
- `watchLinkedFiles(files, route)` stores `routeToExpressRoute(route)` in `fileToRoutes`. The linked-file branch (`:2192`) sends one message with `[...patterns]`.
- `describePageReload` (`hot-reload-log.ts:15-20` ✅) logs `routePatterns=/:slug,/aiditor`.

### Client (`stack-server-build`)

```ts
export function buildPageReloadHmrScript(routePattern: string): string {
  return `
      if (import.meta.hot) {
        import.meta.hot.on('jay:page-reload', (data) => {
          if (data.routePatterns.includes(${JSON.stringify(routePattern)})) { … reload … }
        });
        …
      }`;
}
```

- `buildFreezeScript` already has `routePattern` (it is optional today). The listener is emitted only when a pattern is known. Every dev page passes one (`dev-server.ts:1265`, `sendResponse`) ⚠️ verify there is no caller without it.
- `generateFrozenPageHtml(…, options?: { injectDevHmr?: boolean; routePattern?: string })`. `injectDevHmr` requires `routePattern`.

### Trace: edit `pages/[slug]/page.jay-html`, tabs open at `/foo` and `/aiditor`

1. chokidar `change` → `invalidateForWatchedFile` → jay-html branch (`dev-server.ts:2210`) → cache cleared.
2. `routesForJayHtml(changedPath)` → the `[slug]` route → `sendPageReload` → `{ routePatterns: ['/:slug'] }`.
3. Tab `/foo` (embedded pattern `'/:slug'`) → listed → reloads. Tab `/aiditor` (pattern `'/aiditor'`) → not listed → stays.
4. Same edit under base `/_target/`: the payload is identical. Tab `/_target/foo` has pattern `'/:slug'` → reloads.

```mermaid
sequenceDiagram
  participant W as watcher
  participant S as dev server
  participant F as tab /foo (/:slug)
  participant A as tab /aiditor
  W->>S: change [slug]/page.jay-html
  S->>S: routesForJayHtml → ['/:slug']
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
- [ ] A CSS file linked from two routes sends one message listing both patterns. A plugin route's linked CSS reloads that plugin page.
- [ ] A page added after startup and picked up by a rescan reloads on edit.
- [ ] `routePrefix` appears nowhere in `packages/` (grep).
- [ ] `yarn confirm` green.

## Scope Pre-mortem

- **No targeted reload with `disableAutomation`** (Q4): pre-existing; defer, and give it its own DL if wanted.
- **Page variants (DL#278)**: if PR #263 merges first, `routesForJayHtml` must also match `page.<name>.jay-html` to its route. Whichever PR lands second handles it.
- **Plugin route jay-html edits**: the jay-html branch only handles files under `pagesRootFolder` (`:2210`), so editing a plugin page's own template sends nothing. Not changed here; the lookup makes a later fix trivial.
- **New page files not routable until `refreshRoutes()`** (noted in DL#276): unchanged. Decision 7 keeps such edits silent rather than wrong.

## Implementation Plan

Phase 1. Resolve ⚠️: the plugin-route prefix claim (run it), the lazy `devServerRoutes` closure, and that every `buildFreezeScript` / `generateFrozenPageHtml` caller has a pattern. Write the tests first: a reload test with real `mkDevServer` plus Playwright (fixture project with `/`, `/[slug]`, a static route and a plugin route), the frozen page case, and the linked-file case. Replace `page-reload-under-base.test.ts`.
Phase 2. Server: `routesForJayHtml`, `sendPageReload`, `fileToRoutes` patterns; delete `getRoutePrefix` and `joinBase`; update the log line.
Phase 3. Client: `buildPageReloadHmrScript(routePattern)`; frozen page option. Update the `generate-client-script` tests with full comparisons.
Phase 4. Append `↩️ Reversed by DL#280: route patterns replace prefixes; the base no longer matters` to DL#276 Decision 4 B2 and its index line. Agent-kit: no change (internal protocol).

## Examples

✅ After: `[slug]` edit → `{ routePatterns: ['/:slug'] }`; `/foo` reloads, `/aiditor` stays.

❌ Before: `[slug]` edit → `{ routePrefix: '/' }`; `/foo` stays stale. Under a base, the root edit reloads every page, AIditor's target frames included.

## Trade-offs

- **Exact match versus prefix:** a prefix could over-reload "child" pages that share a layout file. Exact patterns never do, because shared files are reported per route through `fileToRoutes`, which lists every route that uses them.
- **Protocol break:** `routePrefix` consumers outside this repo (if any) break. Accepted: an experimental framework, and the event is dev-internal.
- _Revisit if:_ a page legitimately needs a reload for a route other than its own (for example, a host page embedding another route as a fragment). That case belongs to `freezeChanged`-style host signals (DL#179 Phase 2), not to this event.
