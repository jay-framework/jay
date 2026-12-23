# Design Log #283 — Dev server picks up added and removed pages

**Status:** [Design]

## Decisions for the Implementer (TL;DR)

1. **The file watcher rescans routes.** `add` / `unlink` of a `page.jay-html` or `page.ts` in the pages folder schedules one debounced `refreshRoutes()`. AIditor's explicit call keeps working.
2. **The CLI rebuilds the page router from the live route table instead of appending to it.** `attachRouteRegistrar(added => …)` becomes `onRoutesChanged(() => …)`. One mechanism fixes three things: added pages, removed pages, and route order.
3. **Routes are kept in priority order** (`sortRoutesByPriority`), at startup and after each rescan, plugin routes included. A page added at `/about` must win over an existing `/[slug]`; appending it last would not work.
4. **A rescan replaces a route whose files changed.** Same `rawRoute` but a different `compPath`, `devOnly` or `inferredParams` gets a new entry. Otherwise a page whose `page.jay-html` lands before its `page.ts` stays without a component until restart.
5. **Reload after the rescan, not before.** For an event that schedules a rescan, `jay:page-reload` is sent once the routes are registered.
6. **Rescans are serialized.** A call during a running rescan waits for it and then runs once more.
7. **Adding or removing a page reloads every open project page.** The event lists all patterns of the pages folder, because the new page may take over a URL another route served. Plugin pages such as AIditor are not listed.
8. **Error pages (`pages/404`, `pages/5xx`) are rescanned too,** on the same trigger.
9. **The CLI generates definition files on the same callback.** Both generators already skip files that are up to date.

## Background

`mkDevServer` scans routes at startup. `refreshRoutes()` rescans on request (`dev-server-service.ts:99` ✅), and only AIditor's Add Page calls it (♻️ bug report; no caller in this repo ✅). DL#276 and DL#280 both listed this gap and deferred it.

## Problem

| Case                                             | Expected           | Today                                                                                                              |
| ------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Add `pages/foo/page.jay-html`                    | `/foo` serves      | 404 until restart (♻️ DL#276, run). Since DL#280, no reload is sent either: the file has no route yet              |
| Add `pages/about` when a root `[slug]` exists    | `/about` serves    | Even after `refreshRoutes()`, `[slug]` answers: new routes are appended (`stack-cli/lib/server.ts:124` ✅ read)    |
| Plugin route `/aiditor` with a root `[slug]`     | the plugin page    | `[slug]` answers (✅ run in DL#280). Same cause: no ordering across the merged list                                |
| Delete a page                                    | 404                | The handler stays in the Express router (✅ read), so the URL likely fails inside the old handler (⚠️ not run)     |
| Add `page.ts` to a page already in the table     | its component runs | `compPath` was resolved when the route was scanned, and a rescan skips known routes (`dev-server.ts:1941` ✅ read) |
| New page's `page.jay-html.d.ts` / contract types | generated          | Generated only at startup (`server.ts:133-143` ✅)                                                                 |

## Prior Art / Adjacent Mechanisms

| Mechanism                                                      | Solves / constrains                                                                                      |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `rescanAndMergeNewRoutes` (`dev-server.ts:1919` ✅)            | Adds and removes table entries in place. **Extended**: replace changed entries, sort.                    |
| `sortRoutesByPriority` (`route-scanner.ts` ✅)                 | Static before `[param]` before catch-all. Applied to project routes only. **Reused** on the merged list. |
| `pageRouter` (DL#218)                                          | Holds one place in the app before the 404 catch-all. **Kept**: the place stays, its content is rebuilt.  |
| Watcher `add` / `unlink` (DL#251)                              | Already received for cache invalidation. **Reused** as the trigger.                                      |
| Live route lookup (DL#280 Decision 3)                          | A reload sent after the rescan finds the new route with no further change.                               |
| Error pages reload on every event (DL#280 Decision 8)          | A tab showing the designed 404 page recovers by itself when its page is added.                           |
| Project page overrides a plugin page at the same path (DL#130) | Unchanged: `scanPluginRoutes` drops the plugin route before sorting.                                     |

## Questions and Answers

**Q1: Why not have removed handlers call `next()`, and append new ones?**
A: That fixes deletion only. Order stays wrong, and handlers pile up. Rebuilding the router is less code and covers all three cases.

**Q2: Should adding a page variant (`page.b.jay-html`) rescan?**
A: No. Variants are read from disk on each call and share the page's route (DL#278).

**Q3: What about a rename, such as selecting a variant (DL#278 Decision 5)?**
A: `page.jay-html` disappears and comes back. The debounce covers a quick `mv`. A slower one removes and re-adds the route, which ends in the same state.

**Q4: Do error pages (`pages/404`) added at runtime count?**
A: Yes (decided). They come from a separate scan into `errorRoutes`, at startup only today. The rescan updates that map in place, since `renderDevErrorPage` and DL#280's lookup hold a reference to it.

**Q5: Debounce length?**
A: Proposal: 100 ms after the last event, matching chokidar's atomic window (DL#251). A late `page.ts` is handled by Decision 4, not by a longer wait.

## Design

```ts
// dev-server-service.ts — replaces attachRouteRegistrar
/** Called after a rescan changed the route table; read `routes` for the new, ordered list. */
onRoutesChanged(listener: () => void): void;

// stack-cli/lib/server.ts
let pageRouter = buildPageRouter(routes);
service.onRoutesChanged(() => {
    pageRouter = buildPageRouter(routes);
    void generateDefinitionFiles();
});
app.use((req, res, next) => pageRouter(req, res, next));
```

- `devServerRoutes` keeps its identity: the service, `markdownTwinRewrite` and DL#280's lookup hold a reference to it. The rescan sorts it in place.
- `sortRoutesByPriority` takes `JayRoute[]`; the table holds `DevServerRoute`. Sort by `fsRoute`, exporting the comparator.

### Trace: add `pages/about/page.jay-html`, a root `[slug]` exists, a tab shows `/about`

1. chokidar `add` → `invalidateForWatchedFile` clears caches as today, but leaves the reload to the rescan.
2. After 100 ms → `refreshRoutes()` → scan → `/about` added → table sorted: `/about` before `/:slug`.
3. `onRoutesChanged` → the CLI rebuilds the router.
4. `jay:page-reload` lists every pattern of the pages folder (Decision 7). Listing only `/about` would miss the open tab: `[slug]` served it, so its pattern is `/:slug`. The tab reloads and gets the new page. A tab at `/aiditor` stays.

## Verification Criteria

- [ ] With the CLI's router wiring: write a new page without calling `refreshRoutes()` → 200. Delete it → 404.
- [ ] `/about` added next to an existing root `[slug]` → the `about` page is served, and an open `/about` tab switches to it.
- [ ] A plugin page at `/aiditor` is served with a root `[slug]` present, and does not reload when a page is added.
- [ ] `page.jay-html` first, `page.ts` one second later → the component runs.
- [ ] A tab showing the designed 404 page switches to the page once it is added.
- [ ] `pages/404` added at runtime → the next unmatched URL shows it. Removed → the plain-text 404 returns.
- [ ] `page.jay-html.d.ts` and the contract `.d.ts` appear for the new page.
- [ ] Two concurrent `refreshRoutes()` calls create no duplicate route.

## Scope Pre-mortem

- **Adding or removing the dev-only marker on an existing page** (DL#241 limitation): fixed on the next rescan through Decision 4, but editing the marker does not trigger one. Defer.
- **Plugins added at runtime**: not handled; needs a restart, as today.
- **A tab showing the plain-text 404** (no `pages/404`): it has no script, so it cannot reload. Unchanged.
- **Production route order for plugin pages against `[slug]`**: not checked. ⚠️ Check in Phase 1; if wrong, it gets its own fix.

## Implementation Plan

Phase 1. Resolve the ⚠️ claims. Extract the CLI's router wiring so a test can use it. Write the failing tests.
Phase 2. Dev server: ordered table, replaced entries, serialized rescan, `onRoutesChanged`.
Phase 3. Watcher trigger with debounce; reload after the rescan.
Phase 4. CLI: rebuilt router, definition files. Agent-kit: update the `refreshRoutes` and restart notes in `dev-server-service.md` (developer and plugin).

## Trade-offs

- **Rebuild versus append:** a rebuild costs one Express router per route change, which is negligible in dev, and removes the ordering and deletion bugs together.
- **Adding or removing a page reloads more tabs than strictly needed.** Accepted: such events are rare, and working out which URLs changed hands would duplicate the router's matching.
- **`attachRouteRegistrar` is removed.** Its only caller in this repo is the CLI (✅ grep). AIditor calls `refreshRoutes()`, which keeps its signature.
