# Design Log #283 — Dev server picks up added and removed pages

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **The file watcher rescans routes.** `add` / `unlink` of a `page.jay-html` or `page.ts` in the pages folder schedules one debounced `refreshRoutes()`. AIditor's explicit call keeps working.
2. **The CLI rebuilds the page router from the live route table instead of appending to it.** `attachRouteRegistrar(added => …)` becomes `onRoutesChanged(() => …)`. One mechanism fixes three things: added pages, removed pages, and route order.
3. **The table is built from the scan, not patched.** Project routes, then plugin routes, through `sortRoutesByPriority`; the array is refilled in place, at startup and after each rescan. A page added at `/about` must win over an existing `/[slug]`; appending it last would not work.
4. **A rescan keeps an entry only if its whole `fsRoute` is unchanged.** Otherwise a page whose `page.jay-html` lands before its `page.ts` stays without a component until restart, and a project page added over a plugin route keeps serving the plugin page.
5. **Reload after the rescan, not before.** Every `add` / `unlink` in the pages folder goes through the debounce, and while it is pending no other reload is sent either. They go out once, after the routes are registered.
6. **Rescans are serialized.** A call during a running rescan waits for it and then runs once more, so an older scan never overwrites a newer one. A failed scan is logged and does not block later ones.
7. **A changed route table reloads every open project page.** The event lists the pages-folder patterns from before **and** after the rescan: a new page may take over a URL another route served, and a removed page's own tab knows only the removed pattern. Plugin pages such as AIditor are not listed. **If the table did not change, only the DL#280 targeted reload is sent**: on macOS every delete + recreate arrives as `unlink` + `add` (DL#251), and must not reload everything.
8. **Error pages (`pages/404`, `pages/5xx`) are rescanned too,** on the same trigger.
9. **The CLI generates definition files on the same callback,** one run at a time. Both generators already skip files that are up to date.
10. **The production build sorts the merged routes too.** One line in `build-pipeline.ts`; it has the same shadowing bug as the dev server.

## Background

`mkDevServer` scans routes at startup. `refreshRoutes()` rescans on request (`dev-server-service.ts:109` ✅), and only AIditor's Add Page calls it (♻️ bug report; no caller in this repo ✅). DL#276 and DL#280 both listed this gap and deferred it.

## Problem

| Case                                             | Expected                    | Today                                                                                                                                                                                     |
| ------------------------------------------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add `pages/foo/page.jay-html`                    | `/foo` serves               | 404 until restart (♻️ DL#276, run); with a root `[slug]`, that page answers instead (✅ run). Since DL#280, no reload is sent either: the file has no route yet                           |
| Add `pages/about` when a root `[slug]` exists    | `/about` serves             | Even after `refreshRoutes()`, `[slug]` answers: new routes are appended (`stack-cli/lib/server.ts:124` ✅ run)                                                                            |
| Plugin route `/aiditor` with a root `[slug]`     | the plugin page             | `[slug]` answers (✅ run in DL#280). Same cause: no ordering across the merged list                                                                                                       |
| Delete a page                                    | 404                         | **500**, also after `refreshRoutes()` (✅ run): the handler stays in the Express router and its file is gone                                                                              |
| Add `page.ts` to a page already in the table     | its component runs          | `compPath` stays empty after `refreshRoutes()` (✅ run): a rescan skips known routes (`dev-server.ts:1941`)                                                                               |
| Add `pages/aiditor` over a plugin's `/aiditor`   | the project page (DL#130)   | The plugin page stays after `refreshRoutes()` (✅ run). Same skip: only `rawRoute` is compared                                                                                            |
| Delete a page folder                             | one reload, to the 404 page | Four reloads at once, one per removed file (✅ run). They land on the 500; without a designed 5xx page the tab gets plain text with no script and never recovers (⚠️ not run)             |
| Production: plugin route with a root `[slug]`    | the plugin page             | Project routes come first, unsorted (`build-pipeline.ts:328` ✅ read), and the server takes the first match (`route-matcher.ts:26` ✅ read). `[slug]` answers unless it returns not-found |
| New page's `page.jay-html.d.ts` / contract types | generated                   | Generated only at startup (`server.ts:133-143` ✅)                                                                                                                                        |

## Prior Art / Adjacent Mechanisms

| Mechanism                                                      | Solves / constrains                                                                                                                     |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `rescanAndMergeNewRoutes` (`dev-server.ts:1916` ✅)            | Adds and removes table entries in place. **Rewritten**: refill from the sorted scan, reusing unchanged entries.                         |
| `sortRoutesByPriority` (`route-scanner.ts` ✅)                 | Static before `[param]` before catch-all. Applied to project routes only, in dev and production. **Reused** on the merged list in both. |
| `pageRouter` (DL#218)                                          | Holds one place in the app before the 404 catch-all. **Kept**: the place stays, its content is rebuilt.                                 |
| Watcher `add` / `unlink` (DL#251)                              | Already received for cache invalidation. **Reused** as the trigger.                                                                     |
| Live route lookup (DL#280 Decision 3)                          | A reload sent after the rescan finds the new route with no further change.                                                              |
| Error pages reload on every event (DL#280 Decision 8)          | A tab showing the designed 404 page recovers by itself when its page is added.                                                          |
| Project page overrides a plugin page at the same path (DL#130) | `scanPluginRoutes` drops the plugin route before sorting. Holds at startup only today; Decision 4 makes it hold after a rescan.         |

## Questions and Answers

**Q1: Why not have removed handlers call `next()`, and append new ones?**
A: That fixes deletion only. Order stays wrong, and handlers pile up. Rebuilding the router is less code and covers all three cases.

**Q2: Should adding a page variant (`page.b.jay-html`) rescan?**
A: No. Variants are read from disk on each call and share the page's route (DL#278).

**Q3: What about a rename, such as selecting a variant (DL#278 Decision 5)?**
A: `page.jay-html` disappears and comes back. The debounce covers a quick `mv`: the table is unchanged, so only that page reloads. A slower one removes and re-adds the route, which ends in the same server state; an open tab recovers only if the project has a designed 404 page (Scope Pre-mortem).

**Q4: Do error pages (`pages/404`) added at runtime count?**
A: Yes (decided). They come from a separate scan into `errorRoutes`, at startup only today. The rescan updates that map in place, since `renderDevErrorPage` and DL#280's lookup hold a reference to it. A changed error page adds only its own `/_errors/<token>` pattern to the reload, not every project page: tabs showing an error page reload on every event (DL#280 Decision 8).

**Q5: Debounce length?**
A: Proposal: 100 ms after the last event, matching chokidar's atomic window (DL#251). A late `page.ts` is handled by Decision 4, not by a longer wait.

**Q6: Reload everything on the file event, or on a table change?**
A: On a table change. An event does not say whether a page was added or merely rewritten (Decision 7). The reload is sent by the rescan itself, not by the watcher: when AIditor calls `refreshRoutes()` first, the watcher's own rescan finds nothing changed.

**Q7: Does the production ordering fix belong here?**
A: Yes (decided). Same cause, same function, one line. Dev and production must agree on which page serves a URL.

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

```ts
// dev-server.ts — one rescan (serialized; the watcher and refreshRoutes() both end up here)
const before = projectPatterns(devServerRoutes);
const scanned = sortRoutesByPriority([...projectRoutes, ...pluginRoutes]);
const next = scanned.map((r) => unchangedEntry(devServerRoutes, r) ?? mkRoute(r, …));
const changed = !sameEntries(devServerRoutes, next);
devServerRoutes.splice(0, devServerRoutes.length, ...next); // same array, no await since the scan
if (changed) notifyRoutesChanged(); // the CLI rebuilds its router before any tab reloads
sendPageReload(vite, changed ? union(before, projectPatterns(next)) : heldPatterns, triggeredBy);

// production-build/lib/builder/build-pipeline.ts
const allRoutes = sortRoutesByPriority(
    [...routes, ...pluginRoutes].filter((route) => !route.devOnly),
);
```

- `devServerRoutes` keeps its identity: the service, `markdownTwinRewrite` and DL#280's lookup hold a reference to it.
- `unchangedEntry` compares the whole `fsRoute` by value (`rawRoute`, `jayHtmlPath`, `compPath`, `devOnly`, `inferredParams`, …).
- Sorting the scan, not the old table, keeps ties right: the sort is stable, so a project `/[slug]` stays ahead of a plugin `/[page]`. `sortRoutesByPriority` is used as is; no comparator export.
- `projectPatterns` lists routes whose `jayHtmlPath` is in the pages folder.
- `heldPatterns` are the DL#280 patterns of the files that changed while the rescan was pending, plus those of added, changed or removed error pages. Held patterns are also sent when a scan fails. With `changed`, they are added to the union.
- The rescan scans the pages folder once and takes both `routes` and `errorPages` from it; startup scans it twice today.
- Only a file named exactly `page.jay-html` or `page.ts` needs a rescan. Other added or removed files in the pages folder only have their reload held.
- `service.refreshRoutes()` keeps its signature. It rejects if its scan fails; the watcher catches and logs.

### Trace: add `pages/about/page.jay-html`, a root `[slug]` exists, a tab shows `/about`

1. chokidar `add` → `invalidateForWatchedFile` clears caches as today, but holds the reload.
2. After 100 ms → rescan → the table is refilled: `/about` before `/:slug`.
3. `onRoutesChanged` → the CLI rebuilds the router.
4. `jay:page-reload` lists every pattern of the pages folder. Listing only `/about` would miss the open tab: `[slug]` served it, so its pattern is `/:slug`. The tab reloads and gets the new page. A tab at `/aiditor` stays.

### Trace: delete `pages/shop/`, a tab shows `/shop`

1. `unlink` for each file → caches cleared, reloads held.
2. Rescan → `/shop` leaves the table → the CLI rebuilds the router.
3. The event lists `/shop` from the old table. The tab reloads once and gets a 404, or the `[slug]` page if one exists.

## Verification Criteria

- [ ] With the CLI's router wiring: write a new page without calling `refreshRoutes()` → 200. Delete it → 404, and a tab open on it reloads once.
- [ ] `/about` added next to an existing root `[slug]` → the `about` page is served, and an open `/about` tab switches to it.
- [ ] A plugin page at `/aiditor` is served with a root `[slug]` present, and does not reload when a page is added.
- [ ] `page.jay-html` first, `page.ts` one second later → the component runs.
- [ ] Delete and recreate a page's `page.jay-html` within the debounce, as `unlink` + `add` → only that page's tabs reload. (Linux folds a quick replace into `change`, so the test emits the two events on the watcher.)
- [ ] A project page added over a plugin route is served; deleted, the plugin page returns.
- [ ] Call `refreshRoutes()` right after writing a page → all project tabs still reload.
- [ ] A tab showing the designed 404 page switches to the page once it is added.
- [ ] `pages/404` added at runtime → the next unmatched URL shows it. Removed → the plain-text 404 returns.
- [ ] `page.jay-html.d.ts` and the contract `.d.ts` appear for the new page.
- [ ] Two overlapping `refreshRoutes()` calls: the table ends up matching the newest state on disk. A failing scan does not block the next one.
- [ ] Production build: with a root `[slug]`, a plugin's static route comes first in the manifest and is served.

## Scope Pre-mortem

- **Adding or removing the dev-only marker on an existing page** (DL#241 limitation): fixed on the next rescan through Decision 4, but editing the marker does not trigger one. Defer. The same goes for editing the params in a page's headless script tags (`inferredParams`, DL#156).
- **Plugins added at runtime**: not handled; needs a restart, as today.
- **A tab showing the plain-text 404 or 500** (no designed error page): it has no script, so it cannot reload. Unchanged. Reachable by a delete + recreate slower than the debounce.
- **A `.jay-contract` added after the last route change**: its `.d.ts` is generated on the next route change or restart. Defer.
- **Order of sitemap and llms.txt entries** follows the manifest, so plugin routes move within them. Accepted: the order carries no meaning.

## Implementation Plan

Phase 1. Extract the CLI's router wiring (`buildPageRouter`) so a test can use it. Write the failing tests. In `page-reload.test.ts`, drop the plugin-first workaround in `startServer` and replace the "send nothing before it has a route" test, which asserts the old behavior.
Phase 2. Production: sort the merged routes, with a test. Independent of the other phases.
Phase 3. Dev server: table refilled from the sorted scan, serialized rescan, error pages, `onRoutesChanged`, reload from the rescan.
Phase 4. Watcher: debounce, held reloads.
Phase 5. CLI: rebuilt router, definition files. Agent-kit: `dev-server-service.md` (developer and plugin) and the restart notes in `routing.md` (designer and developer); say that plugin routes follow the same route priority.

## Trade-offs

- **Rebuild versus append:** a rebuild costs one Express router per route change, which is negligible in dev, and removes the ordering and deletion bugs together.
- **Holding reloads delays them by 100 ms** for added and removed files. Plain edits (`change`) are still sent at once unless a rescan is pending.
- **Adding or removing a page reloads more tabs than strictly needed.** Accepted: such events are rare, and working out which URLs changed hands would duplicate the router's matching.
- **`attachRouteRegistrar` is removed.** Its only caller in this repo is the CLI (✅ grep). AIditor calls `refreshRoutes()`, which keeps its signature.

---

## Implementation Results

All phases implemented.

| Part                                                    | Where                                                                      |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| Live table, serialized rescan, router rebuilt on change | `dev-server/lib/route-table.ts` (`RouteTable`, `livePageRouter`)           |
| Debounce, held reloads                                  | `dev-server/lib/held-reloads.ts` (`HeldReloads`)                           |
| One scan for routes and error pages, sorted             | `scanAllRoutes` in `dev-server.ts`                                         |
| `onRoutesChanged`, `refreshRoutes`                      | `dev-server-service.ts`                                                    |
| Production order                                        | `mergeProductionRoutes` in `production-build/lib/builder/plugin-routes.ts` |
| Definition files, one run at a time                     | `stack-cli/lib/server.ts`                                                  |

### Finding: Vite reloaded every tab on its own

Deleting a page that had been served made Vite send `full-reload path=*` at once: the page's tab landed on the 500 before the rescan, and plugin pages reloaded too. `jay-stack-hmr` suppressed Vite's updates with `handleHotUpdate`, which Vite calls for `update` only. It now uses `hotUpdate`, which also covers added and removed files.

Skipping Vite's update also skips its module invalidation: on `change` Vite invalidates before the hook, on add/unlink only after it. Without it, a recreated `page.ts` kept running its old code (caught by the DL#251 test), so the hook invalidates the file's modules itself.

### Deviations

- **`livePageRouter` lives in the dev server**, not the CLI, so its tests use the real wiring. The caller passes `express.Router`, which avoids a new dependency.
- **`onRoutesChanged` accepts several listeners:** the router and the definition files each register one.
- **The reload is held even when `refreshRoutes()` finds the change,** if added or removed files are still settling.
- **The production sort is a named function** so it can be tested without a full build.

### Tests

- `route-rescan.test.ts` (new, 9, real browser), `route-table.test.ts` (new, 5), `plugin-routes.test.ts` (+1). `page-reload.test.ts` uses the real router; its plugin-first workaround and its "send nothing before it has a route" test are gone.
- Real CLI, by hand: page added → served, `.d.ts` files written; page removed → the root `[slug]` answers; `/aiditor` served with a root `[slug]`.
- Full suites: dev-server 949/949, stack-cli 341/341, production-build 126/126. Type checks pass.
- Not run: a production build with a plugin route and a root `[slug]`, end to end. The merged order is tested; that the manifest keeps it and the server takes the first match is read in code (`build-pipeline.ts`, `route-matcher.ts`).

### Claims falsified

- DL#280 (Background, Q4): "Vite's own update for page files is suppressed" held for edits only, not for added or removed files.

### Finding: reloads from the fixture copy itself

Under the full monorepo `yarn test`, `route-rescan.test.ts` saw `['/_errors/5xx']` before the expected `['/_errors/404']`, in a test that touched only `404/`. The tests copy the fixture and start the watcher right after, then wait `QUIET_MS` (500ms). Under load, the watcher reported a fixture file after that wait, and the server reloaded its route. The tests passed when run on their own (3/3).

Clearing the recorded reloads once the server is up (`startServer`, v0.26.14) misses an event that arrives after the clear. The tests now record each reload's `triggeredBy` (held reloads join theirs with `, `), and assert only on reloads the test caused: `reloadsTriggeredBy(server, ...)` with `route rescan` or the path the test touched (`test/page-reload-server.ts`). A late fixture event that lands inside a held batch shares its trigger and is not filtered. That needs the event to arrive within the batch's settle window, and has not been seen. `route-rescan.test.ts` + `page-reload.test.ts`: 37/37.

A run that fails in `startServer` after copying the fixture leaves its `tmp-*` copy behind, since `stopServer` never gets the server. `test/global-teardown.ts` now also removes every `tmp-*` folder in `test/` and `test/fixtures/` at the end of the run.
