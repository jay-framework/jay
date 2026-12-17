# Serving Modes

## Overview

The production server supports three deployment modes, all using the same build output:

| Mode             | Static files                   | Server                                                      | Use case                             |
| ---------------- | ------------------------------ | ----------------------------------------------------------- | ------------------------------------ |
| **Self-hosted**  | Server serves from `frontend/` | `jay-stack serve`                                           | Local testing, standalone deployment |
| **CDN**          | Uploaded to external CDN       | `jay-stack serve --static-base-url <url> --no-serve-static` | Production with CDN                  |
| **BaaS (fetch)** | Uploaded to CDN                | `createJayFetchHandler()`                                   | Wix, Cloudflare Workers              |

> **Do not strip HTML comments from pages.** SSR writes coordinate comments (`<!--jc:…-->`) that
> hydration uses to find dynamic text and conditionals / lists that rendered nothing. An HTML
> minifier, proxy or CDN option that removes comments breaks hydration of those nodes (the browser
> console shows `[jay hydration] coordinate comment "…" not found in DOM`). Minifying JS/CSS is fine.

## Self-Hosted (Default)

The server serves both pages and static files. No external CDN needed.

```bash
jay-stack build
jay-stack serve --port 4000
```

Static files are served from `build/v{n}/frontend/` at these URL prefixes:

- `/shared/` — framework client chunks
- `/pages/` — per-page client bundles and CSS
- `/` — public folder assets (images, fonts, JSON)

## CDN Mode

Static files are hosted on an external CDN. The server only handles page requests and actions.

```bash
jay-stack build

# Upload frontend/ to CDN
# e.g., aws s3 sync build/v1/frontend/ s3://my-bucket/app/1.0.0/

# Start server with CDN URL
jay-stack serve --port 4000 \
  --static-base-url https://cdn.example.com/app/1.0.0/ \
  --no-serve-static
```

The server generates import maps, CSS links, and client bundle URLs prefixed with `--static-base-url`. It does not serve static files itself.

## BaaS Mode (Custom Artifact Store)

For platforms where backend files are not on the local filesystem (e.g., stored in a cloud database), use `createJayFetchHandler` with a custom `ArtifactStore` and pre-imported modules:

```typescript
import { createJayFetchHandler } from '@jay-framework/jay-fetch-handler';

const handler = createJayFetchHandler({
  artifactStore: customStore, // Custom ArtifactStore implementation
  staticBaseUrl: 'https://cdn.example.com/app/1.0.0/',
  plugins: [
    // Pre-imported plugin init modules
    { name: 'my-plugin', init: myPluginInit },
  ],
  actionModules: [
    // Pre-imported action modules
    { module: myPluginModule, name: 'my-plugin' },
  ],
});

export default { fetch: handler };
```

Pre-imported modules bypass filesystem discovery — the entry file bundles everything with esbuild. See [fetch-handler.md](fetch-handler.md) for the `ArtifactStore` interface and full BaaS example.

For serve-only imports without build-time dependencies, use `@jay-framework/production-server/serve`.

## CLI Flags

### jay-stack serve

| Flag                      | Default             | Description                                                 |
| ------------------------- | ------------------- | ----------------------------------------------------------- |
| `--port <n>`              | `3000`              | Server port                                                 |
| `--version <n>`           | from package.json   | Build version to serve                                      |
| `--role <role>`           | `main`              | `main` (pages + actions) or `renderer` (webhooks + rebuild) |
| `--static-base-url <url>` | `/`                 | Base URL for all browser-facing assets                      |
| `--no-serve-static`       | (serves by default) | Disable serving static files from `frontend/`               |
| `--test-mode`             | off                 | Enable `/_jay/health` and `/_jay/shutdown` endpoints        |
| `-v, --verbose`           | off                 | Verbose logging                                             |

### jay-stack build

| Flag            | Default           | Description                      |
| --------------- | ----------------- | -------------------------------- |
| `--version <n>` | from package.json | Build version number             |
| `--no-minify`   | minified          | Disable minification (debugging) |
| `-v, --verbose` | off               | Verbose logging                  |

## Test Mode

When `--test-mode` is enabled, the server exposes:

| Endpoint         | Method | Response                                                   |
| ---------------- | ------ | ---------------------------------------------------------- |
| `/_jay/health`   | GET    | `{"status":"ready","port":4000,"uptime":5.2}`              |
| `/_jay/shutdown` | POST   | `{"status":"shutting_down"}` — gracefully stops the server |

Use for smoke tests and CI pipelines. The dev server (`jay-stack dev --test-mode`) has the same endpoints.

## Two-Server Architecture

For data-driven sites, run two servers:

```bash
# Main server — handles page requests
jay-stack serve --role main --port 4000

# Renderer server — handles webhooks and rebuilds
jay-stack serve --role renderer --port 4001
```

The renderer server listens for data change webhooks and rebuilds affected page instances. The main server picks up the updated artifacts automatically (it re-reads the manifest when `build-metadata.json` changes).

## Fresh Data and New Items

The main server keeps slow-render data fresh and serves items that did not exist at build time. Each server instance does this independently against its own artifact store (a shared store, such as Wix's data collection, is refreshed once for everyone).

**Stale-while-revalidate.** When slow render returns `ttl` / `grace` (seconds, see the developer `render-results.md` guide), the server classifies each instance as `fresh`, `stale` or `expired`:

| State     | Served                                                                        | Headers                                                    |
| --------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `fresh`   | Stored data; `max-age` / `s-maxage` clamped to the remaining TTL              | `jay-freshness: fresh, <age>ms`                            |
| `stale`   | Stored data immediately, refresh runs in the background                       | `Cache-Control: no-store`, `jay-freshness: stale, <age>ms` |
| `expired` | Waits up to `server.staleWaitMs` (2000) for the refresh, else the stored data | as `stale`, or `fresh` if the refresh finished             |

Old data is never cached by CDNs (`no-store`) so a refresh becomes visible at once; validators (`ETag` gets `-<renderedAt>` appended, `Last-Modified`) are kept so crawlers and browsers can still revalidate cheaply.

**Render on miss.** A URL that matches a route but has no instance (e.g. a product published after the build) is slow-rendered on the first request, stored, and served. If the slow render answers `notFound()` the request is a real 404 (remembered in memory for 10 minutes); if it cannot render right now the server answers `503` with `Retry-After: 2`.

**Limits.** Concurrent requests for the same instance share one slow render. At most `server.slowRenderConcurrency` (default 5) slow renders run at once across refreshes and misses; there is no queue — a refresh that finds all slots busy serves the old data, a miss answers 503. A failed refresh backs off before retrying.

These are `.jay` `server.*` settings; each also has a `JAY_SERVER_*` env override (DL#240). Full
reference, including the old→new env rename, in [configuration.md](configuration.md).

| `.jay` `server.*`       | Env override                         | Default | Meaning                                                |
| ----------------------- | ------------------------------------ | ------- | ------------------------------------------------------ |
| `slowRenderConcurrency` | `JAY_SERVER_SLOW_RENDER_CONCURRENCY` | `5`     | Max concurrent slow renders (refresh + render-on-miss) |
| `staleWaitMs`           | `JAY_SERVER_STALE_WAIT_MS`           | `2000`  | Max wait for the refresh of an `expired` instance      |
| `missTimeoutMs`         | `JAY_SERVER_MISS_TIMEOUT_MS`         | `8000`  | Max wait of a render-on-miss before 503                |
| `freshnessHeader`       | `JAY_SERVER_FRESHNESS_HEADER`        | `on`    | Set `false`/`off` to omit the `jay-freshness` header   |
