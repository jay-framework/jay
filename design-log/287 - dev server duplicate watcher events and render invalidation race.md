# 287 - Dev server duplicate watcher events and render invalidation race

## Decisions for the Implementer (TL;DR)

- **Act on each version of a file once.** The slow-render invalidation listeners and the `lib/init.ts` listener drop a watcher event when the file's size and mtime (or its absence) equal what the last handled event saw (`lib/watch-events.ts`).
- **Renders and cache invalidations do not overlap.** A `RenderGate` (`lib/render-gate.ts`) wraps the page route handlers and `errorPageHandler`; every slow-render invalidation (`clearServerElementCache` + `cache.clear` / `invalidatePageAndVariants`) runs through `gate.invalidate`, which waits for in-flight renders, and renders that start meanwhile wait for it.
- Only top-level handlers are gated — the error page rendered from a route handler's `catch` is not, or it would wait on an invalidation that waits on its own render.

## Background

Three dev-server tests failed intermittently under machine load (`page-reload`, `page-variants` "lists a variant created after startup", `route-rescan` "refreshRoutes() runs before the watcher"), failing `yarn confirm`. They were filed as pre-existing flakes in DL#286.

## Problem

Instrumented runs under CPU load (`yes` burners) showed two server defects — not test races:

1. **Duplicate events.** One `writeFileSync` produced two `change` events exactly 100ms apart (chokidar's atomic window, cf. DL#251); one `copyFileSync` produced three `add` events. Each event invalidated caches and sent a reload: `page-reload` saw `[['/shop'], ['/shop']]` for one edit. ✅ reproduced 1/2 runs with watcher logging.
2. **Invalidation under an in-flight render.** `cache.clear()` removes `build/dev/pre-rendered/` while a request is between writing `page.c.server-element.ts` and `vite.ssrLoadModule` of it (`stack-server-build/lib/generate-ssr-response.ts`) → `[SSR] Failed, falling back to client rendering: ENOENT … page.c.server-element.ts` → empty `#target`. ✅ reproduced 1/12 runs of the `page-variants` test. A user saving while a page loads gets the same client-rendered page. `route-rescan` line 180 requests a page right after adding it — the same window (⚠️ not reproduced in isolation: 0/6 before and after).

## Prior Art / Adjacent Mechanisms

- DL#251 — chokidar's atomic window; `unlink` + `add` for delete-and-recreate. Explains the 100ms duplicate; does not dedupe.
- DL#283 `HeldReloads` — holds reloads while files are added/removed and sends them after the rescan; it awaits invalidations but does not stop requests from rendering during them ("a tab reloaded halfway through lands on a 500").
- `page-reload-server.ts` filters reloads by trigger and waits `quiet()` after startup — test-side mitigations for the same events.

## Design

`changedSinceLastEvent()` returns a per-listener predicate keyed by path; signature `${mtimeMs}:${size}` or `missing`. A first event for a path always passes. A write seen mid-way (truncate, then content) has two signatures and is still handled twice — correct, the content changed.

`RenderGate.render(fn)` awaits the pending invalidation chain, then counts itself in-flight. `RenderGate.invalidate(fn)` chains after earlier invalidations, waits until in-flight renders drain, then runs `fn`. Queued renders wait for the chain, so a stream of renders cannot starve an invalidation. A failed invalidation does not block later renders. `clearServerElementCache()` moved inside the gated section: cleared before a render finished, the render would re-insert its stale module.

## Verification Criteria

- Unit tests: `test/render-gate.test.ts` (concurrency, ordering both ways, failed invalidation), `test/watch-events.test.ts` (first event, repeats, change, removal and return, per-filter state).
- Under 10 CPU burners: `page-variants` single test 0/25 failures (was 1/12); `page-reload` 0 assertion failures in 12 runs (was 2/4 under lighter load).
- dev-server 977/977 twice; full `yarn test` 74/74.

## Scope Pre-mortem

- A render that never finishes now delays invalidations behind it (renders were not bounded before either). Accept; revisit if a long-lived page request appears.
- Late startup events for files copied just before the watcher starts still invalidate once; harmless now that invalidation waits for renders.
- Actions, freezes and the CLI's own Vite instance are not gated — they do not read the pre-rendered files.

## Implementation Results

As in Verification Criteria. Claims falsified: DL#286 attributed the `page-reload` duplicate reload to "load sensitivity"; it is a duplicate watcher event the server acted on twice.
