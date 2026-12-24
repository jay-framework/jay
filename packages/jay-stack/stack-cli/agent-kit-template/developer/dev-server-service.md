# Dev Server Service API

The dev server exposes a `DevServerService` for design board applications, CLI tools, and plugins. It provides route listing, param discovery, and freeze management.

## Service Marker

Registered as `DEV_SERVER_SERVICE` — injectable in actions and components:

```typescript
import { DEV_SERVER_SERVICE } from '@jay-framework/dev-server';

export const listAllRoutes = makeJayAction('admin.listRoutes')
  .withServices(DEV_SERVER_SERVICE)
  .withHandler(async (_input, devServer) => {
    return devServer.listRoutes();
  });
```

## Direct Access

Also returned from `mkDevServer()` for CLI usage:

```typescript
const { service } = await mkDevServer(options);
```

## Routes

### listRoutes()

Returns all page routes in the project:

```typescript
const routes = service.listRoutes();
// [{ path: '/products/kitan/[[category]]', jayHtmlPath: '...', compPath: '...' }]
```

`devOnly: true` is set for plugin routes declared `devOnly` and for project pages with
`<meta name="jay-dev-only" />` in their `<head>`. For a project page, adding or removing the marker
on an existing page leaves `devOnly` stale until the next page is added or removed, or the dev server
restarts.

Routes come in priority order, plugin routes included. The dev server updates them by itself when a
`page.jay-html` or `page.ts` is added or removed, and then reloads the open project pages. No restart
is needed.

### refreshRoutes()

Rescans right away, instead of waiting for the file watcher, and returns the new list. Call it to use
a page right after writing it:

```typescript
await fs.writeFile(pagePath, html);
const routes = await service.refreshRoutes(); // includes the new page, which is now served
```

### onRoutesChanged(listener)

Called after pages were added, changed or removed:

```typescript
service.onRoutesChanged(() => updatePagePicker(service.listRoutes()));
```

#### Page variants

`pageVariants` lists a project page's variants: `page.<name>.jay-html` files beside `page.jay-html` that share its `page.ts`, contract and route (see [designer/page-variants.md](../designer/page-variants.md)). It is left out when a page has none, and for plugin routes. Variants are read from disk on every `listRoutes()` call, so a variant an agent just wrote shows up with no restart.

```typescript
import { PAGE_VARIANT_QUERY_PARAM } from '@jay-framework/dev-server'; // '_jay_page_variant'

const routes = service.listRoutes();
// [{ path: '/products/:slug', jayHtmlPath: '.../page.jay-html', compPath: '...',
//    pageVariants: [{ name: 'b', jayHtmlPath: '.../page.b.jay-html' }] }]

const previewUrl = `${pageUrl}?${PAGE_VARIANT_QUERY_PARAM}=${variant.name}`;
```

The param combines with the other dev params: `?_jay_embed=true&_jay_page_variant=b` in an iframe, and `?_jay_freeze=<id>&_jay_page_variant=b` for a frozen view of the variant. An unknown variant name returns 404. To check a name before writing `page.<name>.jay-html`, test it against `PAGE_VARIANT_NAME_PATTERN` (also exported from `@jay-framework/dev-server`); `jay-stack validate` uses the same pattern.

### loadRouteParams(route, onBatch)

Async generator that yields param batches from the route's `loadParams`:

```typescript
for await (const batch of service.loadRouteParams('/products/kitan/[[category]]')) {
  console.log(batch); // [{ category: 'shirts' }, { category: 'pants' }]
}
```

Returns empty if the route has no `page.ts` or no `loadParams`. Throws if the route doesn't exist.

## Freeze Management

### FreezeStore

Accessible via `service.freezeStore`:

```typescript
const store = service.freezeStore;

// Save a ViewState snapshot
const entry = await store.save('/products/kitan', viewState);

// List freezes for a route
const freezes = await store.list('/products/kitan');

// Get a specific freeze
const freeze = await store.get('abc123');

// Rename
await store.rename('abc123', 'in-stock state');

// Delete
await store.delete('abc123');
```

Freezes are saved in `.jay-workbench/freezes/<id>.json` at the project root. Commit this folder: it is how freezes reach a fresh clone or another machine. **A freeze can contain private data** — it stores the full ViewState, which can include a logged-in member's details or form input, and git history keeps it after the freeze is deleted. Prefer test data, and check new freezes before committing.

A tool that saves its own design state (for example, a board that refers to freezes by id) keeps it in a sibling folder, so both travel in the same commit:

```typescript
const dir = await service.ensureWorkbenchDir('boards'); // <projectRoot>/.jay-workbench/boards
```

## Middleware and Upgrade Hooks (dev only)

Dev tools that put another server behind the dev server's port (a proxy, a tool UI with its own socket) register hooks on the service. There is no production counterpart.

```typescript
const unregister = devServer.addMiddleware((req, res, next) =>
  req.url?.startsWith('/_target/') ? forward(req, res) : next(),
);

const unregisterSocket = devServer.addUpgradeHandler('/_target/', (req, socket, head) => {
  forwardUpgrade(req, socket, head);
});
```

- **Middlewares run first** — before Vite (base strip, transforms, `/@fs`, `/@vite/client`), jay's action/freeze routers and the page router, in registration order. `req.url` is the raw URL (base not stripped). A throw or `next(err)` answers 500.
- **Upgrade handlers** get every upgrade whose path starts with the prefix; the longest matching prefix wins. Unclaimed upgrades go to Vite HMR as before. A throwing handler's socket is destroyed.
- **A prefix that is the HMR path or a parent of it is rejected** (the HMR path is the dev server base): base `/` accepts `/_x/` but rejects `/`; base `/_t/` rejects `/_t/` and `/`, accepts `/_t/x/`.
- `addUpgradeHandler` needs the `httpServer` passed to `mkDevServer` (the CLI passes it).
- Unregister stops new requests/upgrades; requests in flight and handed-off sockets are the handler's to finish.
- Never reach into Vite (`devServer['vite'].middlewares.use(…)`): it is private and runs after Vite answered.

## Editor Protocol

These APIs are also exposed via the editor protocol (Socket.IO) for design board applications:

| Protocol Message  | Service Method                            |
| ----------------- | ----------------------------------------- |
| `listRoutes`      | `service.listRoutes()`                    |
| `listFreezes`     | `service.freezeStore.list(route)`         |
| `renameFreeze`    | `service.freezeStore.rename(id, name)`    |
| `deleteFreeze`    | `service.freezeStore.delete(id)`          |
| `loadRouteParams` | `service.loadRouteParams(route, onBatch)` |

### Streaming Events

`loadRouteParams` streams batches via `routeParamsBatch` socket events:

```typescript
// Client sends: { type: 'loadRouteParams', route: '/products/[slug]' }
// Server responds: { type: 'loadRouteParams', success: true }
// Server emits:   { type: 'routeParamsBatch', route: '...', params: [...], hasMore: true }
// Server emits:   { type: 'routeParamsBatch', route: '...', params: [...], hasMore: true }
// Server emits:   { type: 'routeParamsBatch', route: '...', params: [], hasMore: false }
```

### Frozen Page Refresh (Dev)

In development, **full-page** frozen views (`?_jay_freeze=<id>` in iframe or tab) self-reload when jay-html or CSS changes — same `jay:page-reload` Hot Module Replacement (HMR) path as live pages. No host application wiring required. Saved ViewState is preserved across reload.

Fragment format (`format=fragment` for shadow DOM embedders) does **not** auto-reload; those hosts must re-fetch the fragment.

### Freeze Changed Event (Fragment Hosts)

The `freezeChanged` socket event was described for design board fragment refresh but is **not** emitted by the current dev server. Fragment embedders should re-fetch on file changes themselves, or wait for a future fetch-and-swap protocol. Dev full-page frozen views do not need this event.

## Iframe / Embed Mode

When a page is loaded inside an iframe with `?_jay_embed=true` (e.g., by the AIditor), the Alt+S shortcut is disabled (parent owns it). Freeze is triggered via `postMessage`:

```typescript
// Parent → iframe: request freeze
iframe.contentWindow.postMessage({ type: 'jay:requestFreeze' }, '*');

// Iframe → parent: freeze done
// { type: 'jay:freeze', id: string, route: string }
```

The parent constructs the frozen page URL:

```
route + '?_jay_freeze=' + id                        // full page
route + '?_jay_freeze=' + id + '&format=fragment'   // shadow DOM fragment
```

When the frozen page is a page variant, add the same `&_jay_page_variant=<name>`.
