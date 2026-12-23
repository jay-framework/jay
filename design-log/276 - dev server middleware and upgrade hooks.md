# Design Log #276 — Dev server middleware and upgrade hooks, and base-path fixes for dev pages

**Status:** [Implemented]

## Decisions for the Implementer (TL;DR)

1. **Two dev-only methods on `DevServerService`:** `addMiddleware(handler) → unregister` and `addUpgradeHandler(pathPrefix, handler) → unregister`. Dev tools that run inside a jay dev server (a proxy to another server, a tool UI with its own socket) register through the service they already inject (`DEV_SERVER_SERVICE`, DL#130). No production counterpart.
2. **Ordering contract (the point of the API):**
   - Registered middlewares run **before** Vite's internal middlewares (`base` strip, transform, `/@fs`, `/@vite/client`), before jay's action/result/freeze routers and before the page router. A request a middleware answers never reaches Vite.
   - A registered upgrade handler receives every upgrade whose path starts with its `pathPrefix`. Vite's HMR listener ignores that socket (it neither answers nor closes it — see 3). Upgrades outside every claimed prefix behave exactly as today (Vite HMR).
   - Overlapping prefixes: **longest matching prefix wins** (ties: first registered). Middlewares run in registration order. Unregister removes the handler from the dispatcher's own handler list — the single dispatcher stays in the Connect stack and the single upgrade listener stays on `httpServer` (no stack splicing, no listener removal). New requests/upgrades stop reaching the handler; requests already inside it and sockets already handed off are the handler's to finish — jay does not abort or close them.
   - The upgrade dispatcher acts **only on claimed paths**: an upgrade no prefix claims is left untouched (not answered, not destroyed) for Vite's listener.
   - A prefix that **claims Vite's HMR path** is **rejected**: `addUpgradeHandler` throws "prefix overlaps the dev server's HMR path". The HMR path is `config.base` joined with `hmr.path` (with jay's config just the base). Vite matches the HMR `pathname` exactly (decision 3), so the only conflict is a prefix that would capture that exact pathname: with both normalised to a trailing slash, reject when `hmrPath + '/'` (normalised) starts with the prefix. A prefix _under_ the HMR path is fine — e.g. base `/` (HMR path `/`) with prefix `/_x/` is accepted, because `/` does not start with `/_x/` and Vite never acts on `/_x/…`. Base `/_t/` with prefix `/_t/` or `/` is rejected. Normalisation: both the prefix and the HMR path are brought to **exactly one trailing slash** before comparing (`/_x` → `/_x/`, `/_x//` → `/_x/`, `/` stays `/`), and the claim test for an upgrade uses the same normalised prefix against the pathname plus `/` (so prefix `/_x` claims `/_x` and `/_x/a`, not `/_xy`). Cases: base `/` + prefix `/_x` → accepted; base `/` + prefix `/` → rejected; base `/_t/` + prefix `/_t` → rejected.
   - Handler throws: a middleware's throw is caught and passed to `next(err)`; an upgrade handler's throw is caught, logged, and the socket is destroyed.
3. **Mechanism:** Vite installs its internal middlewares inside `createServer`, before jay gets the instance, so a plain `vite.middlewares.use` would run after them. One dispatcher middleware is therefore **prepended** to `vite.middlewares.stack` (`stack.unshift({ route: '', handle })`) ⚠️ (Connect keeps a public `stack` array; verify in Phase 1 with the test below). Upgrades: **one jay dispatcher `upgrade` listener added alongside Vite's** on the same `httpServer` — no wrapping, no removal. Vite 6's HMR listener acts only when the subprotocol is `vite-hmr`/`vite-ping` **and** `pathname === hmrBase`; otherwise it returns without answering or closing the socket ✅ (`node_modules/vite/dist/node/chunks/dep-3O3b9SCF.js:32650-32662`, vite 6.4.4; attached to the `httpServer` jay passes, `vite-factory.ts:84` ✅). With the HMR-path overlap rejected (above), the two listeners never act on the same socket, so order between them does not matter.
4. **Base fixes for dev pages served under `devServer.base` (`JAY_DEV_SERVER_BASE`), found by running a site under a base:**
   - B1 **Actions:** both dev page generators — `generateClientScript` (client-only, `dev-server.ts:1251`, `:1394` ✅) and the **default SSR path** `generateSSRPageHtml` (`dev-server.ts:1362` ✅) → `generateHydrationScript` (`stack-server-build/lib/generate-ssr-response.ts:675` ✅) — share `buildScriptFragments` (`generate-client-script.ts:73`, doc `:57` ✅; called at `generate-client-script.ts:506` and `generate-ssr-response.ts:695` ✅). The base-aware fragments live there, so the dev client calls the existing `setActionCallerOptions({ baseUrl })` with the base without its trailing slash, so action and result-poll URLs carry the base. Today the dev client posts `/_jay/actions/<name>` at the root under any base ✅ (run: a page under `/_target/` posted `POST /_jay/actions/<name>`; default `baseUrl` is `''`, `stack-client-runtime/lib/action-caller.ts:271-274` ✅; no jay code calls `setActionCallerOptions`, grep of `packages/` ✅). Behind any path-routing proxy that request reaches the wrong server. Other hard-coded root `/_jay/` URLs in dev client code (grep of non-test `packages/**/*.ts` for `/_jay/` ✅): only the freeze shortcut, `fetch('/_jay/freeze')` (`generate-client-script.ts:229` ✅) — it gets the same base prefix (`<base>_jay/freeze`). `runtime-automation` makes no `/_jay/` calls ✅. The remaining hits are server-side routers (`action-router.ts:41,44`, `dev-server.ts:1992`), CLI test endpoints (`stack-cli/lib/server.ts:172,180`, mounted on the express app, outside scope) and the production server — not changed.
   - B2 **Targeted page reload:** `jay:page-reload` must match under a base. Today `routePrefix` is computed from the pages folder without the base (`getRoutePrefix`, `dev-server/lib/dev-server.ts:2045`; sent by `sendPageReload`, `:2061` ✅) and the client reloads only if `location.pathname === prefix || startsWith(prefix + '/')` (`stack-server-build/lib/generate-client-script.ts:164-172` ✅). Under base `/_target/` the pathname is `/_target/…`, so an edited page never reloads ✅ (run: editing `src/pages/page.jay-html` logged `jay:page-reload routePrefix=/`, the open page at `/_target/` did not reload in 15 s). Fix on the server: one helper `joinBase(base, routePrefix)` applied at **both** send points — `sendPageReload` (function at `dev-server.ts:2061`) and the linked-file loop (`dev-server.ts:2160-2170` ✅, which iterates precomputed prefixes from `fileToRoutes`). How the base reaches them: `setupSlowRenderCacheInvalidation` gets `publicBaseUrlPath` as a new parameter; it passes it to `sendPageReload` (new parameter) and **precomputes the joined prefix when filling `fileToRoutes`** (`watchLinkedFiles`), so the linked-file loop sends stored prefixes unchanged. `getRoutePrefix` stays base-agnostic. `describePageReload` (`hot-reload-log.ts:15-20` ✅) logs `payload.data.routePrefix`, so the log line shows the based prefix (`routePrefix=/_target`); no code change there. Existing tests run without a base, so their expected prefixes are unchanged.
5. **Not in scope:** the server side of actions under a base already works — Vite's base middleware strips the base before jay's routers, so `POST /_target/_jay/actions/<name>` answers 200 ✅ (run). No mount change.

## Background

`jay-stack dev` builds its own `express()` app and `http.createServer(app)` inside the CLI (`stack-cli/lib/server.ts:63-64` ✅), mounts the dev server's Connect app with `app.use(server)` (`:93` ✅) and then the page router (`:131` ✅). Vite runs in middleware mode with HMR on the same `httpServer` (`dev-server/lib/vite-factory.ts:83-84` ✅). jay already supports serving a site under a path prefix: `.jay` `devServer.base` / env `JAY_DEV_SERVER_BASE` (DL#240 ♻️), passed as Vite `base` (`dev-server.ts:1722-1729` ✅).

Dev tooling increasingly runs _inside_ a jay dev server as plugins (DL#171 dev-only routes, DL#128/#130 dev server service): editors, boards, inspectors. Some of them need to put another server behind the dev server's own port — for example a tool that frames a second jay site served under a base path, and must keep it same-origin with the tool's own page.

## Problem

1. Plugin code cannot add a middleware or an upgrade handler to the running dev server: the express app and `httpServer` are local to the CLI, the Vite config has a fixed plugin list (no `configureServer` for plugins), and `DevServerService` holds Vite privately (`dev-server-service.ts:37` ✅). Reaching into a private field is not an API.
2. Even a middleware added after the fact would run after Vite, which answers `/<prefix>/@vite/client`, `/<prefix>/src/…`, `/<prefix>/@fs/…` itself. And Vite's HMR listener on the shared `httpServer` sees every upgrade.
3. A site under a base is half-supported in dev: pages, assets, `/@fs` and the HMR socket work under the base ✅ (run), but client actions go to the root (B1) and edited pages never reload (B2).

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                              | Solves / constrains                                                                           |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `devServer.base` / `JAY_DEV_SERVER_BASE` (DL#240 ♻️, `dev-server.ts:1725` ✅)                          | Mounts a site under a prefix. **Reused**; B1/B2 finish it.                                    |
| `DevServerService` + `DEV_SERVER_SERVICE` (DL#128, DL#130 ♻️; registered `dev-server.ts:1863-1874` ✅) | The natural home for the hooks: dev-only, already injectable by plugin actions. **Extended.** |
| Dev-only plugin routes (DL#171 ♻️)                                                                     | Add _pages_, not raw middleware or sockets. Does not solve.                                   |
| `setActionCallerOptions({ baseUrl })` (`action-caller.ts:136` ✅)                                      | Prefixes action URLs. **Reused** for B1; no new client API.                                   |
| Targeted reload `buildPageReloadHmrScript` / `sendPageReload` (DL#251 area ✅)                         | The matcher behind B2. **Fixed**, not replaced.                                               |
| DL#220 allowed hosts                                                                                   | Cloud proxies _in front of_ the dev server; nothing behind it. Does not solve.                |

Tripwires: no prior workaround for this obstacle; no serial supersession in this area.

## Questions and Answers

**Q1: Why not a Vite plugin hook (`configureServer`) instead of a new API?**
A: jay's Vite plugin list is fixed in `vite-factory.ts`; opening it to plugins exposes the whole Vite surface and still leaves upgrade ordering to Vite. Two narrow methods state the contract jay can test.

**Q2: Express app (`app.use` before `server`) or Connect stack?**
A: The express app lives in the CLI; the service lives in `dev-server` and only sees Vite. Prepending to `vite.middlewares` keeps the hooks inside `dev-server` and works for any embedder of `mkDevServer`, not only the CLI.

**Q3: Should B2 be fixed on the client (strip `import.meta.env.BASE_URL`) or the server?**
A: Server: the server has the base (`publicBaseUrlPath`); the client script stays base-agnostic. There are exactly two senders of `jay:page-reload`: `sendPageReload` (`dev-server.ts:2058-2072`, `vite.ws.send` at `:2068` ✅) and the linked-file loop (`:2160-2170`, `vite.ws.send` at `:2165` ✅); both go through `joinBase`.

**Q4: Is B1 needed in production builds?**
A: Out of scope here (dev only). Production under a base is a separate question (Scope Pre-mortem).

## Design

### API (`dev-server/lib/dev-server-service.ts`)

```ts
export type DevMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void,
) => void;
export type DevUpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;

class DevServerService {
  /** Dev only. Runs before Vite and every jay route; call next() to pass. */
  addMiddleware(handler: DevMiddleware): () => void;
  /** Dev only. Claims upgrades whose URL path starts with pathPrefix, ahead of Vite HMR. */
  addUpgradeHandler(pathPrefix: string, handler: DevUpgradeHandler): () => void;
}
```

`req.url` seen by a middleware is the **raw** URL (base not stripped yet), because it runs before Vite's base middleware.

### Wiring (`dev-server/lib/dev-server.ts`, after `createViteServer`, `:1722`)

- `const hooks = createDevServerHooks({ middlewares: vite.middlewares, httpServer: options.httpServer, hmrPath })` → prepends one dispatcher to the Connect stack and adds one jay `upgrade` listener next to Vite's (Vite's untouched). The jay listener ignores upgrades no prefix claims. Passed to `new DevServerService(…, hooks)` (`:1863`).
- No `httpServer` (embedders without one) → `addUpgradeHandler` throws "upgrade hooks need the dev server's httpServer".

### Base fixes

- B1: new field `GenerateClientScriptOptions.baseUrlPath?: string` (`generate-client-script.ts:40` ✅), set from `publicBaseUrlPath` at all three dev call sites (`dev-server.ts:1251`, `:1362`, `:1394` ✅). `buildScriptFragments` reads it and, when the base is not `/`, emits a fragment `setActionCallerOptions({ baseUrl: '<base without trailing slash>' })` that both generators place as the **first statement after the imports**, before `clientInitExecution` (plugin/project `_clientInit`; client path `generate-client-script.ts:110-121`, SSR path `generate-ssr-response.ts:715` ✅) and before hydration — so it precedes any action call made during init or hydration. It is imported from the bare specifier `@jay-framework/stack-client-runtime`, the same specifier both modules already import (`generate-client-script.ts:519`, `generate-ssr-response.ts:702` ✅), which Vite resolves to one module instance per page for project code ⚠️. Freeze: `buildScriptFragments` also builds the freeze URL as `<base>_jay/freeze` (today `fetch('/_jay/freeze')`, `:229`).
- Shared runtime instance limit ⚠️: a prebuilt plugin package could resolve its own nested `stack-client-runtime` copy, whose action caller would not see the `baseUrl`. Phase 1 adds a plugin-package fixture (plugin action called from its `_clientInit` under a base); if it fails, record it as a known limit in Implementation Results rather than widen this DL.
- B2: `routePrefix = joinBase(publicBaseUrlPath, prefix)` at both senders (`/_target/` + `/demo` → `/_target/demo`; `/_target/` + `/` → `/_target`; `/` + `/demo` → `/demo`).

### Trace: one proxied request

0. Ordering caveat: express middlewares an embedder adds **before** `app.use(server)` still run first; the CLI adds none today (`stack-cli/lib/server.ts:93` is the first `app.use` ✅; `express.static`, markdown rewrite and page router follow at `:111,130,131`).
1. Browser `GET /_target/@vite/client` → express `app.use(server)` (`server.ts:93`) → Connect stack, first entry = jay dispatcher → registered middleware matches `/_target/` and pipes to the other server; Vite's base/transform middlewares never run.
2. Browser `GET /@vite/client` (the host's own page) → dispatcher: no handler answers → `next()` → Vite as today.
3. Host base `/` (HMR path `/`), registered prefix `/_target/` — accepted by the overlap rule (`/` does not start with `/_target/`). `upgrade /_target/?token=…` (subprotocol `vite-hmr`) → both listeners fire; Vite's returns because `pathname` `/_target/` `!== hmrBase` `/`; jay's matches `/_target/` → handler. `upgrade /?token=…` → jay's leaves it untouched (unclaimed), Vite's handles it. Under a non-root base, prefixes _below_ the base such as `/_t/x/` (base `/_t/`) are accepted on purpose: Vite only acts on the exact HMR pathname `/_t/`, so a tool may own a sub-path of the site's base.

```mermaid
flowchart LR
  R[request] --> D{jay dispatcher}
  D -- handler answers --> X[registered tool]
  D -- next --> V[Vite middlewares] --> A[jay action/freeze routers] --> P[page router]
  U[upgrade] --> L{claimed prefix?}
  L -- yes --> H[registered upgrade handler]
  L -- no --> HMR[Vite HMR]
```

## Verification Criteria

- [x] A middleware registered for `/_target/` receives `GET /_target/@vite/client`, `/_target/src/x.ts`, `/_target/@fs/<abs>`; Vite never answers them (fixture dev server, real `mkDevServer`).
- [x] Unclaimed requests still reach Vite and the page router; jay actions still work.
- [x] A `vite-hmr` upgrade on `/_x/` reaches the registered handler and the socket stays open (Vite did not close it); the host's own HMR socket on its base still connects on the same `httpServer`.
- [x] HMR overlap rule: base `/` + prefix `/_x/` or `/_x` is accepted; base `/` + prefix `/` throws; base `/_t/` + prefix `/_t/`, `/_t` or `/` throws; base `/_t/` + prefix `/_t/x/` is accepted.
- [x] An upgrade on an unclaimed path is not answered or destroyed by jay's listener (Vite handles it).
- [x] Overlapping prefixes `/_x/` and `/_x/ws/`: `/_x/ws/a` goes to the longer one regardless of registration order.
- [x] Unregister: new requests/upgrades no longer reach the handler; middlewares run in registration order.
- [x] A throwing middleware (or one calling `next(err)`) is answered 500 by the dispatcher and logged, server stays up (see Implementation Results, Deviation 1); a throwing upgrade handler logs and destroys the socket.
- [x] Under `devServer.base: /_target/`, a page's client action call posts to `/_target/_jay/actions/<name>` (and polls `/_target/_jay/…`), on **both** the SSR (default) and the client-only page paths, including a call made from a plugin `_clientInit` (project code, and the plugin-package fixture — or its recorded limit); freeze posts to `/_target/_jay/freeze`; with no base, URLs are unchanged.
- [x] Under a base, editing a page's jay-html reloads the open page at `/_target/<route>`; with no base, targeted reload works as today.
- [x] `yarn confirm` green.

## Scope Pre-mortem

- Production server hooks — not added (dev tooling only); own DL if a production embedder needs them.
- Production client under a base (action `baseUrl`) — not addressed; own DL.
- New page files added while the server runs are not routable until `refreshRoutes()` is called (no watcher calls it, `stack-cli/lib/server.ts:116` ✅, run: new page 404 until restart) — existing behaviour, not changed here; own DL if wanted.
- Route listing of a _different_ project — not a dev-server concern.

## Implementation Plan

Phase 1 — resolve ⚠️: Connect `stack` prepend (`vite.middlewares` is the Connect instance the CLI mounts with `app.use(server)`, `stack-cli/lib/server.ts:93`, so a dispatcher at the head of its stack runs first inside that mount); the `stack-client-runtime` instance (fixtures: a page-part action caller sees the `baseUrl` set by the page module on both the SSR and client-only paths; a prebuilt plugin package's action caller — pass, or recorded limit). Vite's HMR listener behaviour is ✅ already (decision 3); pin it with the `/_x/` upgrade test. Then tests (fixtures under `dev-server/test/fixtures/dev-server-hooks/`), then `createDevServerHooks` + the two service methods.
Phase 2 — B1 and B2 with tests (client script fixture output via `prettifyHtml`/full comparison; `sendPageReload` unit test for the joined prefix).
Phase 3 — agent-kit: one short section in both `stack-cli/agent-kit-template/developer/dev-server-service.md` and `stack-cli/agent-kit-template/plugin/dev-server-service.md` on the hooks and their ordering. Validation: none (no authoring mistake to catch).

## Examples

✅ Dev tool forwarding a path prefix:

```ts
const devServer = getService(DEV_SERVER_SERVICE);
const unregister = devServer.addMiddleware((req, res, next) =>
  req.url?.startsWith('/_target/') ? forward(req, res) : next(),
);
```

❌ Avoid: reaching into `devServer['vite'].middlewares.use(…)` — private, and runs after Vite answered.

## Trade-offs

- **Prepend to Connect `stack` vs a CLI-level express hook:** works for every `mkDevServer` embedder; relies on Connect's public-but-undocumented `stack` array (pinned by a test).
- **A second upgrade listener next to Vite's (not wrapping it):** no reaching into Vite's listeners; relies on Vite 6 ignoring non-HMR-path upgrades (pinned by the `/_x/` test, so a Vite upgrade that changes it fails loudly). Cost: prefixes overlapping the HMR path are unsupported.
- **Rejected: a separate front proxy process** in front of the dev server — no jay change, but a third process, a wrong printed URL and IPC for any tool that needs to act on the proxied server. _Revisit if:_ the hooks prove unstable across Vite upgrades.

## Implementation Results

**Phase 1 — ⚠️ resolved**

- Connect `stack` prepend ✅: `vite.middlewares.stack` is Connect's public array (`proto.use` pushes `{ route, handle }`, vite 6.4.4 bundle `dep-3O3b9SCF.js:19034`); `test/dev-server-hooks.test.ts` pins one dispatcher at index 0 and real requests (`/_target/@vite/client`, `/_target/src/x.ts`, `/_target/@fs/<abs>`) answered by the hook before Vite.
- Vite HMR ignoring other upgrade paths ✅ pinned: a `vite-hmr` upgrade on `/_x/` reaches the handler and stays open; the host HMR socket on `/` still gets `101` on the same `httpServer`.
- Shared `stack-client-runtime` instance ✅ for project code and for a prebuilt plugin package: `test/action-base-url.test.ts` (Playwright, real dev server under `/_target/`) sees actions from project `_clientInit`, a page part's interactive phase, and a prebuilt plugin package's `_clientInit` (installed into a temp project's `node_modules`, pre-bundled by Vite via DL#266) all post to `/_target/_jay/actions/…`, on both the SSR and client-only paths. A plugin package that ships its _own nested_ copy of `stack-client-runtime` is not tested — known limit (it would keep the default root `baseUrl`).

**Code**

- `dev-server/lib/dev-server-hooks.ts` (new): `createDevServerHooks` — one Connect dispatcher, one `upgrade` listener, overlap rule, longest-prefix claim, unregister by list edit.
- `DevServerService.addMiddleware` / `addUpgradeHandler`; `hooks` is an optional **last** constructor parameter (see Deviation 4). Types `DevMiddleware`, `DevUpgradeHandler`, `Unregister` exported from the package.
- B1: `GenerateClientScriptOptions.baseUrlPath`; `buildScriptFragments` emits `actionBaseUrlImport` / `actionBaseUrlSetup` used by both generators; freeze URL `<base>_jay/freeze`.
- B2: `joinBase` (module-private) at both senders; `setupSlowRenderCacheInvalidation` takes `publicBaseUrlPath` and precomputes joined prefixes in `fileToRoutes`.
- Agent-kit: hooks section in `developer/dev-server-service.md` and `plugin/dev-server-service.md`. Validation: none (no authoring mistake to catch).

**Deviations**

1. Middleware errors: a throw or `next(err)` is answered **500 by the dispatcher**, not passed to `next(err)`. Reason: in middleware mode Vite's error middleware logs and calls `next()` without the error (`errorMiddleware(server, allowNext=true)`, `dep-3O3b9SCF.js:17075-17080`), so a passed-on error became a 404 from the page router. Logged with `[DevServer] Dev middleware failed`.
2. Freeze URL is built in `buildFreezeScript` (via `buildAutomationWrap`, which already receives the options), not in `buildScriptFragments` — the freeze script lives there.
3. B2 test is an integration test (real dev server, spy on `vite.ws.send`, edit the page) rather than a `sendPageReload` unit test — `sendPageReload` is module-private; the integration test exercises the real sender. Red before the fix (`"/"` received, `"/_target"` expected), green after.
4. (Code review round 1) `hooks` was first added as a required positional parameter in the middle of the exported `DevServerService` constructor, which would break any external `new DevServerService(...)` call. It is now an optional last parameter; a service built without it throws a descriptive error from `addMiddleware` / `addUpgradeHandler` (`test/dev-server-service-construct.test.ts`). `mkDevServer` always passes it.

**Tests** (new): `dev-server-hooks.test.ts` 21/21, `page-reload-under-base.test.ts` 2/2, `action-base-url.test.ts` 5/5, `generate-client-script.test.ts` 18/18 (3 new cases). Red-first: B1 unit tests and B2 repro failed before the code; the B1 browser test failed on `/_target/` against the pre-change `stack-server-build` build and passed after rebuilding.

**Claims falsified**

- Decision 2 "a middleware's throw is caught and passed to `next(err)`" (and the Verification line "`next(err)` (error response)") — passing on yields a 404 in middleware mode; see Deviation 1.

**Gate:** `yarn confirm` green (rebuild + type check + all package test suites + format).

## Implementation Results — maintainer review fixes

**Fixes**

1. **Action base set before any import runs (B1).** The design placed `setActionCallerOptions` as "the first statement after the imports". ES imports run before the module body, so an action called while an imported module loads (the top level of a plugin `/client` bundle or a page part) still posted to the root. Red first: the plugin-package fixture's `bundle/client.js` now also calls `fixture.fromPluginModule` at module load; it posted `/_jay/actions/fixture.fromPluginModule` before the fix. Fix: `buildScriptFragments` returns `actionBaseUrlScript`, a separate `<script type="module">` that both generators place **before** the page script (it replaces `actionBaseUrlImport` / `actionBaseUrlSetup`). Non-async module scripts run in document order, each after its own imports, so the base is set before the page script's imports evaluate.
2. **Middleware runner calls `next` at most once** (`runMiddlewares`, `dev-server-hooks.ts`). Before: a second `next()` ran the rest of the chain twice, and a throw after `next()` answered 500 while Vite or a jay router was already handling the request. Now: a second `next()` is ignored; a throw after `next()` is logged (`Dev middleware threw after next()`) and the response is left alone. A throw or `next(err)` before passing on still answers 500 (Deviation 1).
3. **HMR-overlap error message** said "choose a prefix that does not contain it", which suggests a prefix under the HMR path is rejected. It now says the prefix must not be the HMR path or a parent of it, and gives a path under it as an example. Agent-kit guides (`developer/` and `plugin/` `dev-server-service.md`) use the same wording.

**Deviation 5** — B1 setup is its own module script before the page script, not the first statement after the page script's imports (Fix 1).

**Known gaps**

- **Freeze under a base is not tested end to end.** Unit tests pin the generated URL `<base>_jay/freeze`; the server route (`setupFreezeEndpoint`, matching `req.url === '/_jay/freeze'`) relies on Vite's base middleware having stripped the base first — the same path that serves actions (✅ for actions, ⚠️ assumed for freeze).
- **Reload scope for routes whose static prefix is `/`** (the root page, and top-level dynamic routes such as `[slug]`). This applies per route, not per file: a shared linked file (CSS, component jay-html) sends one `jay:page-reload` for each route that uses it, with that route's prefix. Without a base, prefix `/` matches only the pathname `/` (the client tests `pathname === prefix || startsWith(prefix + '/')`, and nothing starts with `//`). So an edit to `src/pages/[slug]/page.jay-html` never reloads `/foo` — this is on main today, not added here. With a base, `joinBase` gives `/_target`, which matches every page under the base: correct for `[slug]`, and a wider-than-needed reload for the root page. Not changed here; the no-base behaviour is the one to fix (own DL).

**Tests:** `dev-server-hooks.test.ts` 23/23 (2 new cases; the overlap-rule cases now assert the full message), `action-base-url.test.ts` 5/5 (the plugin case now also checks the module-load call), `page-reload-under-base.test.ts` 2/2, `dev-server-service-construct.test.ts` 2/2, `generate-client-script.test.ts` 15/15.

**Claims falsified**

- Design §Base fixes / Decision 4 B1: "the first statement after the imports … precedes any action call made during init or hydration". This is true for init and hydration, but the placement was presented as covering every call, and it misses calls made while a module loads (Fix 1).
- Implementation Results "`generate-client-script.test.ts` 18/18": the file has 15 tests, before and after this change.

> ⚠️ **Pointer (DL#280):** the "Reload scope for routes whose static prefix is `/`" gap above suggests fixing the no-base matcher. Widening prefix `/` to "reload everything" would also reload plugin pages such as AIditor at `/aiditor` on every root or `[slug]` edit. DL#280 replaces prefix matching with route patterns instead, which removes `joinBase` (B2).

> ↩️ **Reversed by DL#280** (Decision 4, B2): route patterns replace path prefixes in `jay:page-reload`, so the base no longer matters for reload matching. `joinBase`, `getRoutePrefix` and `page-reload-under-base.test.ts` are removed.
