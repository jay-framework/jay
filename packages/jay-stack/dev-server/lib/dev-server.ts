import { Connect, ViteDevServer } from 'vite';
import { createViteServer } from './vite-factory';
import { createDevServerHooks } from './dev-server-hooks';
import {
    JayRoute,
    JayRoutes,
    routeToExpressRoute,
    scanRoutes,
    createRoute,
} from '@jay-framework/stack-route-scanner';
import {
    PAGE_VARIANT_QUERY_PARAM,
    isPageTemplate,
    listPageVariants,
    PAGE_JAY_HTML,
    pageContractPathOf,
    routeForPageVariant,
    type ServedRoute,
} from './page-variants';
import {
    DevSlowlyChangingPhase,
    SlowlyChangingPhase,
    getClientInitData,
    preparePluginClientInits,
    type PluginWithInit,
    type PluginClientInitInfo,
} from '@jay-framework/stack-server-runtime';
import { SlowRenderCache, type SlowRenderCacheEntry } from '@jay-framework/stack-server-build';
import type {
    ClientError4xx,
    HeadTag,
    PageProps,
    Redirect3xx,
    ServerError5xx,
} from '@jay-framework/fullstack-component';
import { createHash } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { RequestHandler } from 'express-serve-static-core';
import {
    renderFastChangingData,
    mergeHeadTags,
    parseCookies,
    buildErrorViewState,
    resolveErrorPageToken,
    type ErrorInfo,
    prefersMarkdown,
    prefersJson,
    describeErrorCause,
    errorJsonBody,
    JSON_CONTENT_TYPE,
    stripMarkdownSuffix,
    markdownUrlFor,
    pageLinkHeader,
    varyOnAccept,
    markdownAlternateTag,
    fallbackNotFoundMarkdown,
    MARKDOWN_CONTENT_TYPE,
} from '@jay-framework/stack-server-runtime';
import { loadPageParts } from '@jay-framework/stack-server-build';
import {
    generateClientScript,
    generateSSRPageHtml,
    generateSSRPageMarkdown,
    generateFrozenPageHtml,
    clearServerElementCache,
} from '@jay-framework/stack-server-build';
import { ProjectClientInitInfo } from '@jay-framework/stack-server-build';
import { Request, Response } from 'express';
import { DevServerOptions } from './dev-server-options';
import { ServiceLifecycleManager } from './service-lifecycle';
import { deepMergeViewStates } from '@jay-framework/view-state-merge';
import {
    createActionRouter,
    createActionResultRouter,
    actionBodyParser,
    ACTION_ENDPOINT_BASE,
    ACTION_RESULT_ENDPOINT_BASE,
} from './action-router';
import { actionRegistry, issueSeed } from '@jay-framework/stack-server-runtime';
import {
    slowRenderTransform,
    parseContract,
    HeadlessContractInfo,
    Contract,
    JAY_IMPORT_RESOLVER,
    noteExportedTypesFileChanged,
    discoverHeadlessInstances,
    assignCoordinatesToJayHtml,
    injectDevMarkers,
    type JayHtmlScript,
} from '@jay-framework/compiler-jay-html';
import {
    getServiceRegistry,
    slowRenderInstances,
    normalizeInstancePropNames,
    type HeadlessInstanceComponent,
    type InstancePhaseData,
    type ForEachHeadlessInstance,
} from '@jay-framework/stack-server-runtime';
import { LoadedPageParts, materializeContracts } from '@jay-framework/stack-server-build';
import { scanPlugins } from '@jay-framework/stack-server-runtime';
import { WithValidations } from '@jay-framework/compiler-shared';
import { getLogger, getDevLogger, type RequestTiming } from '@jay-framework/logger';
import { FreezeStore } from './freeze';
import { DevServerService, DEV_SERVER_SERVICE } from './dev-server-service';
import { registerService } from '@jay-framework/stack-server-runtime';
import { logPageReloads } from './hot-reload-log';
import { pluginClientDeps } from './plugin-client-deps';

/**
 * Percent-encode `[`/`]` in the path of asset URLs (`href`/`src`) in served HTML.
 *
 * Dynamic routes produce asset paths with literal brackets (e.g.
 * `.../pre-rendered/products/[slug]/page.css`), whether Vite serves them as
 * `/@fs/…` or root-relative. Bare brackets in a URL are rejected by some
 * dev-machine hosting proxies — the browser then sees an empty MIME type
 * ("Refused to apply style … MIME type ('')"). This mirrors the production fix
 * (DL#144/R7), which encodes brackets in *all* frontend asset paths; it is
 * deliberately NOT `/@fs/`-specific (production has no `@fs`).
 *
 * Encoding only the emitted URL is sufficient and safe: the dev servers that
 * handle these requests — Vite (`decodeURI`) and serve-static/express
 * (`decodeURIComponent`) — decode `%5B` back to `[`, and CSS/module loading
 * resolves via the plugin's `meta.originId` (not the id), so the encoded URL
 * still maps to the literal on-disk file. Only the path (before `?`) is touched,
 * so query strings (e.g. `?a[]=1`) are intact. In practice only asset URLs carry
 * brackets — resolved navigation hrefs do not — so real links are unaffected.
 * Exported so the dev-serving test guards the real behavior rather than a copy.
 */
export function encodeBracketsInAssetUrls(html: string): string {
    return html.replace(/\b(href|src)="([^"]*)"/g, (whole, attr: string, value: string) => {
        const q = value.indexOf('?');
        const pathPart = q === -1 ? value : value.slice(0, q);
        if (!pathPart.includes('[') && !pathPart.includes(']')) return whole;
        const encodedPath = pathPart.replace(/\[/g, '%5B').replace(/\]/g, '%5D');
        return `${attr}="${encodedPath}${q === -1 ? '' : value.slice(q)}"`;
    });
}

/**
 * Filesystem-safe name for the per-route debug artifact, derived from the route
 * path only (DL#229). The query string is dropped — otherwise a long query
 * (e.g. an ~800-char auth token passed by a hosting proxy) pushes the filename
 * past `NAME_MAX` (255) and `fs.writeFile` throws `ENAMETOOLONG`. Also strips
 * non-fs-safe characters and length-caps as defense-in-depth. Pure → unit-tested.
 */
export function debugPageName(url: string | undefined): string {
    const routePath = (url || '/').split('?')[0];
    if (routePath === '/' || routePath === '') return 'index';
    return (
        routePath
            .replace(/^\//, '')
            .replace(/\//g, '-')
            .replace(/[^\w.-]/g, '_') // fs-safe (also turns [slug] → _slug_)
            .slice(0, 200) || 'index' // guard a path that sanitizes to empty
    );
}

/**
 * Write the generated client HTML to `build/<...>/debug/client-entry/<route>.html`
 * as a debugging aid (DL#229). Two properties matter:
 *  - **Verbose-only** (DL#83): this is a write-only aid (nothing reads it), so it
 *    runs only under `logLevel: 'verbose'` — no per-request disk I/O in normal dev.
 *  - **Best-effort**: a debug side effect must never fail a page request, so every
 *    error (ENAMETOOLONG, EACCES, ENOSPC, read-only buildFolder, …) is swallowed.
 */
async function writeDebugPage(
    options: DevServerOptions,
    url: string | undefined,
    html: string,
): Promise<void> {
    if (options.logLevel !== 'verbose' || !options.buildFolder) return;
    try {
        const clientScriptDir = path.join(options.buildFolder, 'debug', 'client-entry');
        await fs.mkdir(clientScriptDir, { recursive: true });
        await fs.writeFile(path.join(clientScriptDir, `${debugPageName(url)}.html`), html, 'utf-8');
    } catch (e) {
        getLogger().info(`[dev] debug page write skipped: ${(e as Error).message}`);
    }
}

/** Callback to register linked files for watching. Set by setupSlowRenderCacheInvalidation. */
let _watchLinkedFiles: (files: string[], route?: JayRoute) => void = () => {};

async function initRoutes(pagesBaseFolder: string): Promise<JayRoutes> {
    // DL#218 — error pages are consumed separately (Phase 5); initRoutes yields navigable routes only.
    const { routes } = await scanRoutes(pagesBaseFolder, {
        jayHtmlFilename: 'page.jay-html',
        compFilename: 'page.ts',
    });
    return routes;
}

/**
 * Scan the reserved top-level error-page folders (DL#218) into a `token → JayRoute` map. The
 * synthetic route path (`/_errors/<token>`) is never registered for navigation — it only carries
 * the jay-html/page.ts locations so the dev render pipeline can compile the page on the fly.
 */
async function initErrorPages(pagesBaseFolder: string): Promise<Map<string, JayRoute>> {
    const { errorPages } = await scanRoutes(pagesBaseFolder, {
        jayHtmlFilename: 'page.jay-html',
        compFilename: 'page.ts',
    });
    const map = new Map<string, JayRoute>();
    for (const ep of errorPages) {
        map.set(ep.token, createRoute(`/_errors/${ep.token}`, ep.jayHtmlPath, ep.compPath));
    }
    return map;
}

/**
 * Scan plugins for routes declared in plugin.yaml (DL#130).
 * Resolves jayHtml/css paths via package.json exports.
 * Skips routes that collide with existing project routes.
 */
async function scanPluginRoutes(projectRoot: string, projectRoutes: JayRoutes): Promise<JayRoutes> {
    const plugins = await scanPlugins({ projectRoot, includeDevDeps: true });
    const projectPaths = new Set(projectRoutes.map((r) => r.rawRoute));
    const pluginRoutes: JayRoutes = [];

    for (const [, plugin] of plugins) {
        if (!plugin.manifest.routes) continue;

        for (const route of plugin.manifest.routes) {
            // Skip if project already defines this route
            if (projectPaths.has(route.path)) {
                getLogger().info(
                    `[Routes] Plugin "${plugin.name}" route ${route.path} skipped — project route takes precedence`,
                );
                continue;
            }

            // Resolve jayHtml path via package.json exports
            const jayHtmlPath = resolvePluginExport(plugin.pluginPath, route.jayHtml);
            if (!jayHtmlPath) {
                getLogger().warn(
                    `[Routes] Plugin "${plugin.name}" route ${route.path}: jayHtml "${route.jayHtml}" not found`,
                );
                continue;
            }

            // Resolve component path.
            // For local plugins: component is a relative file path (e.g., ./pages/admin/page.ts)
            // For NPM plugins: component is an exported member name from the module
            const isLocalComponent = route.component.startsWith('.');
            const compPath = isLocalComponent
                ? path.resolve(plugin.pluginPath, route.component)
                : resolvePluginModule(plugin, route.devOnly === true ? './tools' : '.');
            // For NPM plugins, route.component is the export name (e.g., 'aiditorPage')
            const componentExport = isLocalComponent ? undefined : route.component;

            // Client hydration must load the browser-safe bundle, never ./tools (devOnly) or . (DL#182).
            // resolvePluginExport reads package.json exports ONLY (no index.* fallback), so a plugin
            // without a "./client" export yields undefined instead of silently resolving the server bundle.
            const clientCompPath = isLocalComponent
                ? undefined
                : resolvePluginExport(plugin.pluginPath, './client');

            if (!isLocalComponent && !clientCompPath) {
                getLogger().error(
                    `[Routes] Plugin "${plugin.name}" route ${route.path}: no "./client" export — ` +
                        `hydration cannot load a browser-safe bundle. Add "./client" to package.json exports.`,
                );
                continue; // do not register a route that would import a server bundle into the browser
            }

            pluginRoutes.push(
                createRoute(route.path, jayHtmlPath, compPath, componentExport, {
                    devOnly: route.devOnly === true,
                    clientCompPath,
                }),
            );

            getLogger().info(
                `[Routes] Plugin "${plugin.name}" provides route ${route.path}${route.devOnly ? ' (dev-only)' : ''}`,
            );
        }
    }

    return pluginRoutes;
}

/** Resolve a plugin export subpath via package.json exports. */
function resolvePluginExport(pluginPath: string, exportSubpath: string): string | undefined {
    // Normalize: strip leading ./ for export lookup
    const normalized = exportSubpath.replace(/^\.\//, '');

    const packageJsonPath = path.join(pluginPath, 'package.json');
    try {
        const packageJson = JSON.parse(fsSync.readFileSync(packageJsonPath, 'utf-8'));
        if (packageJson.exports) {
            const exportKey = './' + normalized;
            const exportValue = packageJson.exports[exportKey];
            if (exportValue) {
                const resolved =
                    typeof exportValue === 'string'
                        ? exportValue
                        : exportValue.default || exportValue.import || exportValue.require;
                if (resolved) {
                    const fullPath = path.join(pluginPath, resolved);
                    return fullPath;
                }
            }
        }
    } catch {
        /* skip */
    }

    // Fallback: try common locations
    for (const dir of ['dist', 'lib', '']) {
        const candidate = path.join(pluginPath, dir, normalized);
        try {
            fsSync.accessSync(candidate);
            return candidate;
        } catch {
            /* skip */
        }
    }
    return undefined;
}

/** Resolve the main module path for a plugin. */
function resolvePluginModule(
    plugin: {
        pluginPath: string;
        manifest: { module?: string; [key: string]: unknown };
    },
    // DL#180: dev-only route components may use the compiler, so they live behind the plugin's
    // `./tools` entry rather than the compiler-free serve entry (`.`).
    exportKey: '.' | './tools' = '.',
): string {
    // For NPM packages: read main/exports from package.json
    const pkgJsonPath = path.join(plugin.pluginPath, 'package.json');
    if (fsSync.existsSync(pkgJsonPath)) {
        try {
            const pkg = JSON.parse(fsSync.readFileSync(pkgJsonPath, 'utf-8'));
            const mainExport = pkg.exports?.[exportKey];
            const mainPath =
                typeof mainExport === 'string'
                    ? mainExport
                    : mainExport?.default || mainExport?.import || pkg.main;
            if (mainPath) {
                const resolved = path.join(plugin.pluginPath, mainPath);
                if (fsSync.existsSync(resolved)) return resolved;
            }
        } catch {
            /* fall through to manual resolution */
        }
    }

    const modulePath = plugin.manifest.module || 'index';
    for (const ext of ['.ts', '.js', '/index.ts', '/index.js']) {
        const candidate = path.join(plugin.pluginPath, modulePath + ext);
        try {
            fsSync.accessSync(candidate);
            return candidate;
        } catch {
            /* skip */
        }
    }
    // Try lib/ directory
    for (const ext of ['.ts', '.js']) {
        const candidate = path.join(plugin.pluginPath, 'lib', path.basename(modulePath) + ext);
        try {
            fsSync.accessSync(candidate);
            return candidate;
        } catch {
            /* skip */
        }
    }
    return path.join(plugin.pluginPath, modulePath);
}

type DefaultedDevServerOptions = DevServerOptions & {
    publicBaseUrlPath: string;
    pagesRootFolder: string;
};

function defaults(options: DevServerOptions): DefaultedDevServerOptions {
    // Base path comes from the caller (stack-cli resolves `.jay` devServer.base + its
    // JAY_DEV_SERVER_BASE env override, DL#240); default '/'.
    const publicBaseUrlPath = options.publicBaseUrlPath || '/';
    const projectRootFolder = options.projectRootFolder || '.';
    const pagesRootFolder = path.resolve(
        projectRootFolder,
        options.pagesRootFolder || './src/pages',
    );
    const buildFolder = options.buildFolder || path.resolve(projectRootFolder, './build/dev');
    const tsConfigFilePath =
        options.jayRollupConfig.tsConfigFilePath ||
        path.resolve(projectRootFolder, './tsconfig.json');
    return {
        publicBaseUrlPath,
        pagesRootFolder,
        projectRootFolder,
        buildFolder,
        disableSSR: options.disableSSR,
        jayRollupConfig: {
            ...(options.jayRollupConfig || {}),
            tsConfigFilePath,
            pagesRoot: pagesRootFolder,
            buildFolder,
        },
        httpServer: options.httpServer,
        allowedHosts: options.allowedHosts,
        sourceEditing: options.sourceEditing,
        actionBodyLimitBytes: options.actionBodyLimitBytes,
        actionPollAfterMs: options.actionPollAfterMs,
        site: options.site,
        markdown: options.markdown,
        markdownDiscovery: options.markdownDiscovery,
    };
}

// ============================================================================
// Markdown twins (DL#257)
// ============================================================================

/** `res.locals` flag stack-cli sets when it re-dispatched a `.md` URL to its page (DL#257). */
export const JAY_MARKDOWN_LOCAL = 'jayMarkdown';

/** Did the request negotiate markdown: a `.md` URL, or `Accept: text/markdown` over HTML? */
function wantsMarkdown(res: Response, options: DevServerOptions): boolean {
    if (options.markdown === false) return false;
    return res.locals?.[JAY_MARKDOWN_LOCAL] === true || prefersMarkdown(res.req?.headers.accept);
}

/**
 * Middleware for `.md` twin URLs (DL#257). Mount it right before the page router: `/x.md`
 * (`/index.md` → `/`) is rewritten to `/x` with markdown negotiated. Public files were served
 * before it; a static route whose path is the `.md` path itself is left alone. A dynamic route is
 * not asked — `/blog/[slug]` would otherwise take `hello.md` as a slug (prod falls through the same
 * way, as such an instance does not exist).
 */
export function markdownTwinRewrite(
    routes: () => DevServerRoute[],
    enabled: boolean = true,
): RequestHandler {
    const normalize = (p: string) => p.replace(/\/+$/, '') || '/';
    return (req, res, next) => {
        if (!enabled || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        const q = req.url.indexOf('?');
        const pathname = q < 0 ? req.url : req.url.slice(0, q);
        const pagePath = stripMarkdownSuffix(pathname);
        if (pagePath === undefined) return next();
        const isStaticRoute = (r: DevServerRoute) => !/[:*(]/.test(r.path);
        if (routes().some((r) => isStaticRoute(r) && normalize(r.path) === normalize(pathname)))
            return next();
        const search = q < 0 ? '' : req.url.slice(q);

        const oq = req.originalUrl.indexOf('?');
        const originalPath = oq < 0 ? req.originalUrl : req.originalUrl.slice(0, oq);
        if (originalPath.endsWith(pathname)) {
            const prefix = originalPath.slice(0, originalPath.length - pathname.length);
            req.originalUrl = prefix.replace(/\/$/, '') + pagePath + search;
        }
        req.url = pagePath + search;
        res.locals[JAY_MARKDOWN_LOCAL] = true;
        next();
    };
}

/**
 * The `.md` twin URL of a dev page URL (`url` has the base path removed, maybe its leading `/`).
 * A page variant's twin keeps `?_jay_page_variant=` (DL#278); `markdownTwinRewrite` passes it on.
 */
function devMarkdownUrl(url: string, options: DevServerOptions): string {
    const [pathPart, search] = url.split('?');
    const pagePath = '/' + (pathPart || '').replace(/^\/+/, '');
    const twinUrl = markdownUrlFor(pagePath, options.publicBaseUrlPath);
    const variantName = new URLSearchParams(search ?? '').get(PAGE_VARIANT_QUERY_PARAM);
    return variantName === null
        ? twinUrl
        : `${twinUrl}?${PAGE_VARIANT_QUERY_PARAM}=${encodeURIComponent(variantName)}`;
}

/**
 * `Vary: Accept` on both representations of a page; the `Link` header too, unless it is an error
 * page (`markdownUrl` absent) — an error has no markdown twin to link to.
 */
function setMarkdownTwinHeaders(
    res: Response,
    markdownUrl: string | undefined,
    options: DevServerOptions,
) {
    const vary = res.getHeader('Vary');
    res.setHeader('Vary', varyOnAccept(vary ? { Vary: String(vary) } : {}).Vary);
    if (!markdownUrl) return;
    const link = pageLinkHeader(markdownUrl, options.markdownDiscovery, options.publicBaseUrlPath);
    if (link) res.setHeader('Link', link);
}

export interface DevServerRoute {
    path: string;
    handler: RequestHandler;
    fsRoute: JayRoute;
}

export interface DevServer {
    server: Connect.Server;
    viteServer: ViteDevServer;
    routes: DevServerRoute[];
    lifecycleManager: ServiceLifecycleManager;
    freezeStore?: FreezeStore;
    /** Public API for design board applications and CLI (DL#128) */
    service: DevServerService;
    /**
     * Express handler that renders the designed error page for a status (DL#218). Mount
     * `errorPageHandler(404)` as a catch-all **after** all route registrations so unmatched paths
     * get the branded 404 instead of Express's default. Falls back to plain text when no error page
     * matches the status.
     */
    errorPageHandler: (status: number) => RequestHandler;
}

/**
 * Render the designed error page for an {@link ErrorInfo} (DL#218). Installed by `mkDevServer`
 * once the error-page routes and render dependencies exist; until then (and for projects with no
 * error pages) it emits the built-in plain-text fallback. Module-level so the request handlers and
 * exception catch below can reach it without threading render context through every signature —
 * the same pattern as `_watchLinkedFiles`.
 */
let _renderDevErrorPage: (res: Response, info: ErrorInfo) => Promise<void> = async (res, info) => {
    if (res.headersSent || sendJsonError(res, info)) return;
    res.status(info.status)
        .type('text/plain')
        .send(info.message || info.title || 'Error');
};

/**
 * The JSON error body when `Accept` prefers JSON (DL#265) — sent before markdown and the designed
 * error page. Returns whether it responded.
 */
function sendJsonError(res: Response, info: ErrorInfo): boolean {
    if (!prefersJson(res.req?.headers.accept)) return false;
    res.status(info.status)
        .set({ 'Content-Type': JSON_CONTENT_TYPE, Vary: 'Accept' })
        .send(JSON.stringify(errorJsonBody(info)));
    return true;
}

/**
 * The built-in error response: JSON when negotiated, a markdown fallback when markdown was
 * negotiated, else plain text.
 */
function sendFallbackError(res: Response, info: ErrorInfo, options: DevServerOptions): void {
    if (res.headersSent || sendJsonError(res, info)) return;
    if (wantsMarkdown(res, options)) {
        res.status(info.status)
            .set({ 'Content-Type': MARKDOWN_CONTENT_TYPE, Vary: 'Accept' })
            .send(
                fallbackNotFoundMarkdown(
                    info.status,
                    info.title,
                    options.markdownDiscovery,
                    options.publicBaseUrlPath,
                ),
            );
        return;
    }
    res.status(info.status)
        .set('Vary', 'Accept')
        .type('text/plain')
        .send(info.message || info.title || 'Error');
}

/**
 * Dev error renderer: resolve the error page by status (exact → family), compile it on the fly
 * through the normal dev render pipeline, and inject the `error` ViewState (no author phases run —
 * an error page is a pass-through, Q6). Falls back to plain text when no page matches or rendering
 * throws, so error handling can never itself crash the response.
 */
async function renderDevErrorPage(
    vite: ViteDevServer,
    options: DevServerOptions,
    errorRoutes: Map<string, JayRoute>,
    projectInit: ProjectClientInitInfo | undefined,
    allPluginsWithInit: PluginWithInit[],
    allPluginClientInits: PluginClientInitInfo[],
    res: Response,
    info: ErrorInfo,
): Promise<void> {
    const plainText = () => sendFallbackError(res, info, options);
    if (!res.headersSent && sendJsonError(res, info)) return;

    try {
        const token = resolveErrorPageToken(errorRoutes.keys(), info.status);
        if (!token) return plainText();
        const route = errorRoutes.get(token)!;

        const partsResult = await loadPageParts(
            vite,
            route,
            options.pagesRootFolder!,
            options.projectRootFolder!,
            options.jayRollupConfig,
        );
        if (!partsResult.val) {
            getLogger().warn(
                `[DevServer] Error page "${token}" failed to load: ${partsResult.validations.join('; ')}`,
            );
            return plainText();
        }

        const { parts, clientTrackByMap, usedPackages, scripts } = partsResult.val;
        const pluginsForPage = filterPluginsForPage(
            allPluginClientInits,
            allPluginsWithInit,
            usedPackages,
        );

        // An error page has no author slow/fast phase — inject the error details as the ViewState.
        const fullViewState = buildErrorViewState(info, {});

        await sendResponse(
            vite,
            res,
            info.url,
            route.jayHtmlPath,
            route.jayHtmlPath,
            parts,
            fullViewState,
            {},
            clientTrackByMap,
            projectInit,
            pluginsForPage,
            options,
            routeToExpressRoute(route),
            getRouteDir(route),
            {},
            undefined,
            undefined,
            undefined,
            scripts,
            info.status,
        );
    } catch (err: any) {
        getLogger().error(
            `[DevServer] Error page render failed (${info.status} ${info.url}): ${err?.message}`,
        );
        plainText();
    }
}

async function handleOtherResponseCodes(
    res: Response,
    renderedResult: ServerError5xx | ClientError4xx | Redirect3xx,
    url: string,
) {
    if (renderedResult.kind === `Redirect`) {
        res.status(renderedResult.status);
        res.setHeader('Location', renderedResult.location);
        res.end('redirect to ' + renderedResult.location);
        return;
    }
    // DL#218 — a component/plugin returned an error outcome: render the matching error page
    // (exact → family → plain text). `title`/`code`/`details` flow through to the page.
    // DL#265 — an unhandled exception is logged, never sent to the client.
    if (renderedResult.kind === 'ServerError' && renderedResult.cause !== undefined)
        getLogger().error(
            `[DevServer] Unhandled error rendering ${url}: ${describeErrorCause(renderedResult.cause)}`,
        );
    await _renderDevErrorPage(res, {
        status: renderedResult.status,
        url,
        message: renderedResult.message,
        title: (renderedResult as ServerError5xx | ClientError4xx).title,
        code: (renderedResult as ServerError5xx | ClientError4xx).code,
        details: (renderedResult as ServerError5xx | ClientError4xx).details,
    });
}

/**
 * Filters plugins for a page, including transitive plugin dependencies.
 *
 * When a page uses wix-stores, we also need to include wix-server-client
 * (which wix-stores depends on) in the client init.
 */
function filterPluginsForPage(
    allPluginClientInits: PluginClientInitInfo[],
    allPluginsWithInit: PluginWithInit[],
    usedPackages: Set<string>,
): PluginClientInitInfo[] {
    // Build a map of package name -> plugin info for quick lookup
    const pluginsByPackage = new Map<string, PluginWithInit>();
    for (const plugin of allPluginsWithInit) {
        pluginsByPackage.set(plugin.packageName, plugin);
    }

    // Start with usedPackages + global plugins (always loaded)
    const expandedPackages = new Set<string>(usedPackages);
    for (const plugin of allPluginsWithInit) {
        if (plugin.global) {
            expandedPackages.add(plugin.packageName);
        }
    }
    const toProcess = [...expandedPackages];

    while (toProcess.length > 0) {
        const packageName = toProcess.pop()!;
        const plugin = pluginsByPackage.get(packageName);
        if (!plugin) continue;

        // Add this plugin's dependencies that are also plugins
        for (const dep of plugin.dependencies) {
            if (pluginsByPackage.has(dep) && !expandedPackages.has(dep)) {
                expandedPackages.add(dep);
                toProcess.push(dep);
            }
        }
    }

    // Filter plugin client inits to those in the expanded set
    return allPluginClientInits.filter((plugin) => {
        const pluginInfo = allPluginsWithInit.find((p) => p.name === plugin.name);
        return pluginInfo && expandedPackages.has(pluginInfo.packageName);
    });
}

/** DL#278: 404 for an unknown page variant, naming the variants that exist. */
async function renderPageVariantNotFound(
    res: Response,
    route: JayRoute,
    variantName: string,
    url: string,
    pagesRootFolder: string,
): Promise<void> {
    const names = listPageVariants(route.jayHtmlPath, pagesRootFolder).map((v) => v.name);
    await _renderDevErrorPage(res, {
        status: 404,
        url: url.split('?')[0],
        title: 'Page variant not found',
        message:
            `No page variant "${variantName}" for ${route.rawRoute || '/'}. ` +
            `Available variants: ${names.length > 0 ? names.join(', ') : 'none'}.`,
    });
}

function mkRoute(
    route: JayRoute,
    vite: ViteDevServer,
    slowlyPhase: SlowlyChangingPhase,
    options: DefaultedDevServerOptions,
    slowRenderCache: SlowRenderCache,
    freezeStore: FreezeStore | undefined,
    projectInit?: ProjectClientInitInfo,
    allPluginsWithInit: PluginWithInit[] = [],
    allPluginClientInits: PluginClientInitInfo[] = [],
): DevServerRoute {
    const routePath = routeToExpressRoute(route);
    const handler = async (req: Request, res: Response) => {
        // Start request timing
        const timing = getDevLogger()?.startRequest(req.method, req.path);

        try {
            const url = req.originalUrl.replace(options.publicBaseUrlPath, '');
            // Merge Express params with inferred params from static override routes
            // Inferred params allow static routes like /products/ceramic-flower-vase
            // to provide { slug: 'ceramic-flower-vase' } based on sibling /products/[slug]
            const pageParams = { ...route.inferredParams, ...req.params } as Record<string, string>;
            const pageProps: PageProps = {
                language: 'en',
                url,
            };

            // Parse query parameters from request URL (DL#117).
            // Available in the fast phase only — not passed to slow phase.
            const query: Record<string, string> = {};
            const urlObj = new URL(req.originalUrl, `http://${req.headers.host}`);
            for (const [key, value] of urlObj.searchParams) {
                query[key] = value; // last value wins for repeated keys
            }

            const cookies = parseCookies(req.headers.cookie);

            // DL#278: `?_jay_page_variant=<name>` serves page.<name>.jay-html with the same page.ts,
            // contract and route. The param is removed so page.ts sees the same props.query.
            let servedRoute: ServedRoute = route;
            const variantName = query[PAGE_VARIANT_QUERY_PARAM];
            if (variantName !== undefined) {
                delete query[PAGE_VARIANT_QUERY_PARAM];
                const variantRoute = routeForPageVariant(
                    route,
                    variantName,
                    options.pagesRootFolder,
                );
                if (!variantRoute) {
                    await renderPageVariantNotFound(
                        res,
                        route,
                        variantName,
                        url,
                        options.pagesRootFolder,
                    );
                    timing?.end();
                    return;
                }
                timing?.annotate(`[VARIANT ${variantName}]`);
                servedRoute = variantRoute;
            }

            // Frozen page rendering (DL#127): serve a static SSR snapshot
            // from a saved ViewState — no component logic. Dev full-page adds HMR reload (DL#179).
            const freezeId = query['_jay_freeze'];
            if (freezeId && freezeStore) {
                timing?.annotate('[FROZEN]');
                await handleFrozenRequest(
                    vite,
                    servedRoute,
                    options,
                    freezeStore,
                    slowRenderCache,
                    freezeId,
                    pageParams,
                    query['format'] === 'fragment' ? 'fragment' : 'page',
                    res,
                    url,
                    timing,
                );
                return;
            }

            if (options.disableSSR) {
                // Client-only rendering: no SSR, no hydration
                await handleClientOnlyRequest(
                    vite,
                    servedRoute,
                    options,
                    slowlyPhase,
                    pageParams,
                    pageProps,
                    allPluginClientInits,
                    allPluginsWithInit,
                    projectInit,
                    res,
                    url,
                    timing,
                    query,
                    cookies,
                );
            } else {
                // SSR: always use full pipeline with slow render cache
                // get() reads from disk — returns undefined if file is missing or has no metadata
                const cachedEntry = await slowRenderCache.get(
                    servedRoute.jayHtmlPath,
                    pageParams,
                    getRouteDir(servedRoute),
                );

                if (cachedEntry) {
                    await handleCachedRequest(
                        vite,
                        servedRoute,
                        options,
                        cachedEntry,
                        pageParams,
                        pageProps,
                        allPluginClientInits,
                        allPluginsWithInit,
                        projectInit,
                        res,
                        url,
                        timing,
                        query,
                        cookies,
                    );
                } else {
                    await handlePreRenderRequest(
                        vite,
                        servedRoute,
                        options,
                        slowlyPhase,
                        slowRenderCache,
                        pageParams,
                        pageProps,
                        allPluginClientInits,
                        allPluginsWithInit,
                        projectInit,
                        res,
                        url,
                        timing,
                        query,
                        cookies,
                    );
                }
            }
        } catch (e) {
            vite?.ssrFixStacktrace(e);
            getLogger().error(e.stack);
            // DL#218 — uncaught exception: render the 5xx error page (stack stays in the dev log).
            const errUrl = (req.originalUrl || req.url || '/').split('?')[0];
            // DL#265 — the exception is logged above, never sent to the client.
            await _renderDevErrorPage(res, { status: 500, url: errUrl });
            timing?.end();
        }
    };
    return { path: routePath, handler, fsRoute: route };
}

/**
 * Handle request with cached pre-rendered jay-html.
 * Skips slow rendering entirely since both jay-html and carryForward are cached.
 */
async function handleCachedRequest(
    vite: ViteDevServer,
    route: JayRoute,
    options: DevServerOptions,
    cachedEntry: SlowRenderCacheEntry,
    pageParams: Record<string, string>,
    pageProps: PageProps,
    allPluginClientInits: PluginClientInitInfo[],
    allPluginsWithInit: PluginWithInit[],
    projectInit: ProjectClientInitInfo | undefined,
    res: Response,
    url: string,
    timing?: RequestTiming,
    query: Record<string, string> = {},
    cookies: Record<string, string> = {},
): Promise<void> {
    // Load page parts with cached pre-rendered jay-html content (already stripped of cache tag)
    const loadStart = Date.now();
    const pagePartsResult: WithValidations<LoadedPageParts> = await loadPageParts(
        vite,
        route,
        options.pagesRootFolder,
        options.projectRootFolder,
        options.jayRollupConfig,
        {
            preRenderedPath: cachedEntry.preRenderedPath,
            preRenderedContent: cachedEntry.preRenderedContent,
        },
    );
    timing?.recordViteSsr(Date.now() - loadStart);

    if (!pagePartsResult.val) {
        getLogger().info(pagePartsResult.validations.join('\n'));
        res.status(500).end(pagePartsResult.validations.join('\n'));
        timing?.end();
        return;
    }

    if (pagePartsResult.validations.length > 0) {
        for (const v of pagePartsResult.validations) {
            getLogger().warn(v);
        }
    }

    const {
        parts: pageParts,
        clientTrackByMap,
        usedPackages,
        linkedCssFiles,
        linkedComponentFiles,
        scripts: pageScripts,
    } = pagePartsResult.val;

    // Register linked files for watching (absolute paths from jay-html parser)
    _watchLinkedFiles([...(linkedCssFiles || []), ...(linkedComponentFiles || [])], route);

    const pluginsForPage = filterPluginsForPage(
        allPluginClientInits,
        allPluginsWithInit,
        usedPackages,
    );

    // Run fast phase — includes instance fast render (DL#109)
    const instancePhaseData = (cachedEntry.carryForward as any)?.__instances as
        InstancePhaseData | undefined;
    const forEachInstances = instancePhaseData?.forEachInstances;
    const headlessComps = pagePartsResult.val.headlessInstanceComponents;

    const fastStart = Date.now();
    const renderedFast = await renderFastChangingData(
        pageParams,
        pageProps,
        cachedEntry.carryForward,
        pageParts,
        instancePhaseData,
        forEachInstances,
        headlessComps,
        cachedEntry.slowViewState,
        query,
        cookies,
    );
    timing?.recordFastRender(Date.now() - fastStart);

    if (renderedFast.kind !== 'PhaseOutput') {
        await handleOtherResponseCodes(res, renderedFast, url);
        timing?.end();
        return;
    }

    if (renderedFast.responseHeaders) {
        for (const [key, value] of Object.entries(renderedFast.responseHeaders)) {
            res.setHeader(key, value as string);
        }
    }

    const fastViewState = renderedFast.rendered;
    const fastCarryForward = renderedFast.carryForward;

    // Head tags (DL#127): fast replaces slow entirely. If fast has none, use slow.
    const headTags =
        renderedFast.headTags ??
        mergeHeadTags((cachedEntry.carryForward as any)?.__slowHeadTags ?? []);

    // Reconstruct full slow VS including instance slow data from carryForward.
    // Page-level slow VS is in cachedEntry.slowViewState (may be empty).
    // Instance slow VS is in carryForward.__instances.slowViewStates.
    const instanceSlowViewStates = instancePhaseData?.slowViewStates;
    const fullSlowViewState =
        instanceSlowViewStates && Object.keys(instanceSlowViewStates).length > 0
            ? { ...cachedEntry.slowViewState, __headlessInstances: instanceSlowViewStates }
            : cachedEntry.slowViewState;

    // DL#144: compile from original jay-html with merged slow+fast ViewState
    const fullViewState = deepMergeViewStates(
        fullSlowViewState,
        fastViewState,
        clientTrackByMap || {},
    );
    injectJayBindings(fullViewState, pageParams, url);
    await sendResponse(
        vite,
        res,
        url,
        route.jayHtmlPath,
        route.jayHtmlPath,
        pageParts,
        fullViewState,
        fastCarryForward,
        clientTrackByMap,
        projectInit,
        pluginsForPage,
        options,
        routeToExpressRoute(route),
        getRouteDir(route),
        cachedEntry.slowViewState,
        timing,
        undefined,
        headTags,
        pageScripts,
    );
}

/**
 * Handle request with pre-rendering and caching.
 * Pre-renders the jay-html, caches it, then continues with fast rendering.
 */
async function handlePreRenderRequest(
    vite: ViteDevServer,
    route: ServedRoute,
    options: DevServerOptions,
    slowlyPhase: SlowlyChangingPhase,
    slowRenderCache: SlowRenderCache,
    pageParams: Record<string, string>,
    pageProps: PageProps,
    allPluginClientInits: PluginClientInitInfo[],
    allPluginsWithInit: PluginWithInit[],
    projectInit: ProjectClientInitInfo | undefined,
    res: Response,
    url: string,
    timing?: RequestTiming,
    query: Record<string, string> = {},
    cookies: Record<string, string> = {},
): Promise<void> {
    // First, load page parts with original jay-html to get component definitions
    const loadStart = Date.now();
    const initialPartsResult = await loadPageParts(
        vite,
        route,
        options.pagesRootFolder,
        options.projectRootFolder,
        options.jayRollupConfig,
    );
    timing?.recordViteSsr(Date.now() - loadStart);

    if (!initialPartsResult.val) {
        getLogger().info(initialPartsResult.validations.join('\n'));
        res.status(500).end(initialPartsResult.validations.join('\n'));
        timing?.end();
        return;
    }

    if (initialPartsResult.validations.length > 0) {
        for (const v of initialPartsResult.validations) {
            getLogger().warn(v);
        }
    }

    // Register linked files for watching
    const { linkedCssFiles: initCss, linkedComponentFiles: initComps } = initialPartsResult.val;
    _watchLinkedFiles([...(initCss || []), ...(initComps || [])], route);

    // Run slow phase to get slowViewState and carryForward
    // Includes key-based parts slow render + pre-render pipeline (instance slow render)
    const slowStart = Date.now();
    const renderedSlowly = await slowlyPhase.runSlowlyForPage(
        pageParams,
        pageProps,
        initialPartsResult.val.parts,
        undefined,
        undefined,
        route.jayHtmlPath,
    );

    if (renderedSlowly.kind !== 'PhaseOutput') {
        timing?.recordSlowRender(Date.now() - slowStart);
        await handleOtherResponseCodes(res, renderedSlowly, url);
        timing?.end();
        return;
    }

    // Pre-render the jay-html with slow viewState (two-pass pipeline)
    // Pass 1: page-level bindings, Pass 2: headless instance bindings
    const partKeys = initialPartsResult.val.parts.map((p) => p.key).filter((k): k is string => !!k);
    const preRenderResult = await preRenderJayHtml(
        route,
        renderedSlowly.rendered,
        initialPartsResult.val.headlessContracts,
        initialPartsResult.val.headlessInstanceComponents,
        partKeys,
        pageParams,
        pageProps,
        options.sourceEditing,
    );
    timing?.recordSlowRender(Date.now() - slowStart);

    if (!preRenderResult) {
        res.status(500).end('Failed to pre-render jay-html');
        timing?.end();
        return;
    }

    // Merge instance phase data into page carryForward so fast phase can access it
    let instancePhaseDataForCache = preRenderResult.instancePhaseData;
    if (instancePhaseDataForCache && preRenderResult.forEachInstances) {
        instancePhaseDataForCache = {
            ...instancePhaseDataForCache,
            forEachInstances: preRenderResult.forEachInstances,
        };
    } else if (preRenderResult.forEachInstances) {
        instancePhaseDataForCache = {
            discovered: [],
            carryForwards: {},
            forEachInstances: preRenderResult.forEachInstances,
        };
    }
    const carryForward = instancePhaseDataForCache
        ? { ...renderedSlowly.carryForward, __instances: instancePhaseDataForCache }
        : renderedSlowly.carryForward;

    // Cache the result (embeds metadata in file and writes to disk)
    const cachedEntry = await slowRenderCache.set(
        route.jayHtmlPath,
        pageParams,
        preRenderResult.preRenderedJayHtml,
        renderedSlowly.rendered,
        carryForward,
        getRouteDir(route),
    );
    getLogger().info(`[SlowRender] Cached pre-rendered jay-html at ${cachedEntry.preRenderedPath}`);

    // Delegate to the cached handler — it loads parts from the pre-rendered file,
    // runs the fast phase (including instance fast render), and sends the response.
    await handleCachedRequest(
        vite,
        route,
        options,
        cachedEntry,
        pageParams,
        pageProps,
        allPluginClientInits,
        allPluginsWithInit,
        projectInit,
        res,
        url,
        timing,
        query,
        cookies,
    );
}

/**
 * Handle request with SSR disabled (client-only rendering).
 * Runs slow+fast phases to compute viewState, then generates a client-only page
 * using generateClientScript (element target, no hydration).
 */
async function handleClientOnlyRequest(
    vite: ViteDevServer,
    route: JayRoute,
    options: DevServerOptions,
    slowlyPhase: SlowlyChangingPhase,
    pageParams: Record<string, string>,
    pageProps: PageProps,
    allPluginClientInits: PluginClientInitInfo[],
    allPluginsWithInit: PluginWithInit[],
    projectInit: ProjectClientInitInfo | undefined,
    res: Response,
    url: string,
    timing?: RequestTiming,
    query: Record<string, string> = {},
    cookies: Record<string, string> = {},
): Promise<void> {
    const loadStart = Date.now();
    const pagePartsResult = await loadPageParts(
        vite,
        route,
        options.pagesRootFolder,
        options.projectRootFolder,
        options.jayRollupConfig,
    );
    timing?.recordViteSsr(Date.now() - loadStart);

    if (!pagePartsResult.val) {
        getLogger().info(pagePartsResult.validations.join('\n'));
        res.status(500).end(pagePartsResult.validations.join('\n'));
        timing?.end();
        return;
    }

    if (pagePartsResult.validations.length > 0) {
        for (const v of pagePartsResult.validations) {
            getLogger().warn(v);
        }
    }

    const {
        parts: pageParts,
        serverTrackByMap,
        clientTrackByMap,
        usedPackages,
        headlessInstanceComponents,
        discoveredInstances,
        forEachInstances,
        linkedCssFiles,
        linkedComponentFiles,
        scripts: initialPageScripts,
    } = pagePartsResult.val;

    // Register linked files for watching
    _watchLinkedFiles([...(linkedCssFiles || []), ...(linkedComponentFiles || [])], route);

    const pluginsForPage = filterPluginsForPage(
        allPluginClientInits,
        allPluginsWithInit,
        usedPackages,
    );

    // Run slow phase (includes instance slow render — DL#109)
    const slowStart = Date.now();
    const renderedSlowly = await slowlyPhase.runSlowlyForPage(
        pageParams,
        pageProps,
        pageParts,
        discoveredInstances,
        headlessInstanceComponents,
        route.jayHtmlPath,
    );

    if (renderedSlowly.kind !== 'PhaseOutput') {
        timing?.recordSlowRender(Date.now() - slowStart);
        await handleOtherResponseCodes(res, renderedSlowly, url);
        timing?.end();
        return;
    }
    timing?.recordSlowRender(Date.now() - slowStart);

    // Extract instance phase data from carryForward (set by runSlowlyForPage)
    const instancePhaseData = (renderedSlowly.carryForward as any)?.__instances as
        InstancePhaseData | undefined;

    // Run fast phase (includes instance fast render — DL#109)
    const fastStart = Date.now();
    const renderedFast = await renderFastChangingData(
        pageParams,
        pageProps,
        renderedSlowly.carryForward,
        pageParts,
        instancePhaseData,
        forEachInstances,
        headlessInstanceComponents,
        renderedSlowly.rendered,
        query,
        cookies,
    );
    timing?.recordFastRender(Date.now() - fastStart);

    if (renderedFast.kind !== 'PhaseOutput') {
        await handleOtherResponseCodes(res, renderedFast, url);
        timing?.end();
        return;
    }

    if (renderedFast.responseHeaders) {
        for (const [key, value] of Object.entries(renderedFast.responseHeaders)) {
            res.setHeader(key, value as string);
        }
    }

    // Reconstruct full slow VS including instance slow data from carryForward.
    const nonCachedInstanceSlowVS = instancePhaseData?.slowViewStates;
    const fullSlowVS =
        nonCachedInstanceSlowVS && Object.keys(nonCachedInstanceSlowVS).length > 0
            ? { ...renderedSlowly.rendered, __headlessInstances: nonCachedInstanceSlowVS }
            : renderedSlowly.rendered;

    // Merge slow + fast viewState using deep merge (DL#108).
    const viewState: object = deepMergeViewStates(
        fullSlowVS,
        renderedFast.rendered,
        serverTrackByMap || {},
    );
    injectJayBindings(viewState, pageParams, url);
    const fastCF = renderedFast.carryForward;

    // Generate client-only HTML (element target, no SSR/hydration)
    const pageHtml = await generateClientScript(
        viewState,
        fastCF,
        pageParts,
        route.jayHtmlPath,
        clientTrackByMap,
        getClientInitData(),
        projectInit,
        pluginsForPage,
        {
            enableAutomation: !options.disableAutomation,
            routePattern: routeToExpressRoute(route),
            sourceFile: path.relative(options.projectRootFolder!, route.jayHtmlPath),
            baseUrlPath: options.publicBaseUrlPath,
        },
    );

    // Save generated page to build/debug for debugging — verbose-only, best-effort (DL#229).
    await writeDebugPage(options, url, pageHtml);

    const viteStart = Date.now();
    const compiledPageHtml = await transformPageHtml(vite, url, pageHtml);
    timing?.recordViteClient(Date.now() - viteStart);

    res.status(200)
        .set({ 'Content-Type': 'text/html' })
        .send(injectActionSeedScript(compiledPageHtml));
    timing?.end();
}

/**
 * The path Vite keys a page's inline scripts by. A live page, its frozen view and its variants
 * differ only in the query, so a URL with a query gets a key of its own (DL#280) — hashed, since a
 * query can be longer than a file name may be (DL#229).
 */
function inlineScriptsPath(url: string): string {
    const [pagePath, query] = url.split(/\?(.*)/s);
    if (!query) return pagePath || '/';
    const hash = createHash('sha256').update(query).digest('hex').slice(0, 16);
    return `${pagePath || '/'}__jay_${hash}.html`;
}

/**
 * Runs a page through Vite's HTML transform. The cached inline scripts are dropped first, so the
 * page runs the scripts of this render and not those of the previous one.
 */
async function transformPageHtml(vite: ViteDevServer, url: string, html: string): Promise<string> {
    for (const [id, mod] of vite.moduleGraph.idToModuleMap) {
        if (id.includes('html-proxy')) {
            vite.moduleGraph.invalidateModule(mod);
        }
    }
    return encodeBracketsInAssetUrls(await vite.transformIndexHtml(inlineScriptsPath(url), html));
}

/**
 * Send the final HTML response to the client.
 * @param jayHtmlPath - Path to the jay-html file (pre-rendered or original)
 * @param slowViewState - Optional slow ViewState (for automation when slow rendering is used)
 * @param timing - Optional request timing to record vite-client time
 */
async function sendResponse(
    vite: ViteDevServer,
    res: Response,
    url: string,
    jayHtmlPath: string,
    sourceJayHtmlPath: string,
    pageParts: any[],
    viewState: object,
    carryForward: object,
    clientTrackByMap: Record<string, string> | undefined,
    projectInit: ProjectClientInitInfo | undefined,
    pluginsForPage: PluginClientInitInfo[],
    options: DevServerOptions,
    routePattern: string,
    routeDir: string,
    slowViewState?: object,
    timing?: RequestTiming,
    preLoadedContent?: string,
    headTags?: HeadTag[],
    scripts?: JayHtmlScript[],
    statusCode: number = 200,
): Promise<void> {
    let pageHtml: string;

    // DL#219: project-relative path of the page's jay-html, so the inspector can report which file
    // the matched `lines` live in (the agent edits this file).
    const sourceFile = path.relative(options.projectRootFolder!, sourceJayHtmlPath);

    // DL#280: an error page shows in place of another page, so it reloads when any page changes.
    const isErrorPage = statusCode >= 400;

    // DL#265 — every error response varies on Accept (JSON clients get a JSON body); with markdown
    // on, setMarkdownTwinHeaders below sets it.
    if (statusCode >= 400 && options.markdown === false) res.setHeader('Vary', 'Accept');

    // DL#257 — the markdown twin: same ViewState and head tags, the markdown element instead.
    if (options.markdown !== false) {
        const markdownUrl = statusCode < 400 ? devMarkdownUrl(url, options) : undefined;
        setMarkdownTwinHeaders(res, markdownUrl, options);
        if (wantsMarkdown(res, options)) {
            try {
                const markdown = await generateSSRPageMarkdown(
                    vite,
                    preLoadedContent ?? (await fs.readFile(jayHtmlPath, 'utf-8')),
                    path.basename(jayHtmlPath),
                    path.dirname(jayHtmlPath),
                    viewState,
                    options.buildFolder!,
                    options.projectRootFolder!,
                    routeDir,
                    options.jayRollupConfig?.tsConfigFilePath,
                    undefined,
                    headTags,
                    statusCode === 200 ? { path: url, site: options.site } : undefined,
                );
                res.status(statusCode)
                    .set({ 'Content-Type': MARKDOWN_CONTENT_TYPE })
                    .send(markdown);
                timing?.end();
                return;
            } catch (err) {
                getLogger().warn(`[Markdown] Failed, serving HTML instead: ${err.message}`);
            }
        }
        if (markdownUrl) headTags = [...(headTags ?? []), markdownAlternateTag(markdownUrl)];
    }

    try {
        // SSR: compile from original jay-html with merged ViewState (DL#144)
        const jayHtmlDir = path.dirname(jayHtmlPath);
        const rawContent = preLoadedContent ?? (await fs.readFile(jayHtmlPath, 'utf-8'));
        // DL#219: SSR compiles from the original source (not the pre-rendered file), so inject the
        // source-editing markers here too. Both callers pass the original path and injectDevMarkers
        // is deterministic + idempotent, so these lines match the hydrate side's markers (from the
        // pre-rendered file, also injected from the same original) — no hydration mismatch.
        const jayHtmlContent = options.sourceEditing ? injectDevMarkers(rawContent) : rawContent;

        pageHtml = await generateSSRPageHtml(
            vite,
            jayHtmlContent,
            path.basename(jayHtmlPath),
            jayHtmlDir,
            viewState,
            jayHtmlPath,
            pageParts,
            carryForward,
            clientTrackByMap,
            getClientInitData(),
            options.buildFolder!,
            options.projectRootFolder!,
            routeDir,
            options.jayRollupConfig?.tsConfigFilePath,
            projectInit,
            pluginsForPage,
            {
                enableAutomation: !options.disableAutomation,
                slowViewState,
                routePattern,
                sourceFile,
                baseUrlPath: options.publicBaseUrlPath,
                reloadOnAnyPage: isErrorPage,
            },
            undefined,
            headTags,
            scripts,
            // DL#260: canonical / og:* defaults for successful pages only (never error responses).
            statusCode === 200 ? { path: url, site: options.site } : undefined,
        );
    } catch (err) {
        // Fall back to client-only rendering
        getLogger().warn(`[SSR] Failed, falling back to client rendering: ${err.message}`);
        pageHtml = await generateClientScript(
            viewState,
            carryForward,
            pageParts,
            jayHtmlPath,
            clientTrackByMap,
            getClientInitData(),
            projectInit,
            pluginsForPage,
            {
                enableAutomation: !options.disableAutomation,
                slowViewState,
                routePattern,
                sourceFile,
                baseUrlPath: options.publicBaseUrlPath,
                reloadOnAnyPage: isErrorPage,
            },
        );
    }

    // Save generated page to build/debug for debugging — verbose-only, best-effort (DL#229).
    await writeDebugPage(options, url, pageHtml);

    const viteStart = Date.now();
    const compiledPageHtml = await transformPageHtml(vite, url, pageHtml);
    timing?.recordViteClient(Date.now() - viteStart);

    res.status(statusCode)
        .set({ 'Content-Type': 'text/html' })
        .send(injectActionSeedScript(compiledPageHtml));
    timing?.end();
}

// ============================================================================
// Frozen page rendering (DL#127)
// ============================================================================

/**
 * Handle a frozen page request — render SSR with a saved ViewState.
 * No component logic runs. Dev full-page format injects a minimal HMR reload listener (DL#179).
 */
async function handleFrozenRequest(
    vite: ViteDevServer,
    route: JayRoute,
    options: DevServerOptions,
    freezeStore: FreezeStore,
    slowRenderCache: SlowRenderCache,
    freezeId: string,
    pageParams: Record<string, string>,
    format: 'page' | 'fragment',
    res: Response,
    url: string,
    timing?: RequestTiming,
): Promise<void> {
    const entry = await freezeStore.get(freezeId);
    if (!entry) {
        getLogger().warn(`[Freeze] Freeze "${freezeId}" not found`);
        res.status(404).send(`Freeze "${freezeId}" not found`);
        timing?.end();
        return;
    }

    const label = entry.name ? `"${entry.name}" (${freezeId})` : freezeId;
    getLogger().info(`[Freeze] Serving frozen page ${label} for ${route.rawRoute} [${format}]`);

    try {
        // Use the pre-rendered jay-html (with slowForEach items unrolled)
        // so the server element sees the same structure as the client hydrate.
        // Fall back to the original jay-html if no pre-rendered version exists.
        const routeDir = getRouteDir(route);
        const cachedEntry = await slowRenderCache.get(route.jayHtmlPath, pageParams, routeDir);
        const jayHtmlPath = cachedEntry?.preRenderedPath ?? route.jayHtmlPath;
        const jayHtmlContent =
            cachedEntry?.preRenderedContent ?? (await fs.readFile(jayHtmlPath, 'utf-8'));
        const jayHtmlFilename = path.basename(jayHtmlPath);
        const jayHtmlDir = path.dirname(jayHtmlPath);
        const sourceDir = path.dirname(route.jayHtmlPath);

        const injectDevHmr = format === 'page';
        const html = await generateFrozenPageHtml(
            vite,
            jayHtmlContent,
            jayHtmlFilename,
            jayHtmlDir,
            entry.viewState,
            options.buildFolder!,
            options.projectRootFolder!,
            routeDir,
            options.jayRollupConfig?.tsConfigFilePath,
            sourceDir,
            format,
            entry.name,
            injectDevHmr
                ? { injectDevHmr: true, routePattern: routeToExpressRoute(route) }
                : undefined,
        );

        const headers: Record<string, string> = { 'Content-Type': 'text/html' };
        if (format === 'fragment') {
            headers['Access-Control-Allow-Origin'] = '*';
        }

        if (injectDevHmr) {
            const compiledHtml = await transformPageHtml(vite, url, html);
            res.status(200).set(headers).send(compiledHtml);
        } else {
            res.status(200).set(headers).send(html);
        }
    } catch (err: any) {
        getLogger().warn(`[Freeze] Failed to render frozen page: ${err.message}`);
        res.status(500).send(`Failed to render frozen page: ${err.message}`);
    }
    timing?.end();
}

/**
 * Result of pre-rendering jay-html, including instance carryForward data.
 */
interface PreRenderResult {
    /** The fully pre-rendered jay-html content */
    preRenderedJayHtml: string;
    /** Instance data for the fast phase (discovery info + carryForwards) */
    instancePhaseData?: InstancePhaseData;
    /** ForEach instances that need per-item fast rendering */
    forEachInstances?: ForEachHeadlessInstance[];
}

// InstancePhaseData is now imported from stack-server-runtime

/**
 * Discover and slow-render headless instances from the original jay-html (DL#144).
 *
 * @param route - The route containing the jay-html path
 * @param slowViewState - The slow phase view state data (unused, kept for signature compat)
 * @param headlessContracts - Key-based headless contracts (from loadPageParts)
 * @param headlessInstanceComponents - Instance-only headless components (from loadPageParts)
 * @param partKeys - Keys from keyed page parts (plugins), used to distinguish plugin data from page-level data
 * @param pageParams - Route params for resolving instance prop bindings like `{category}`
 * @param pageProps - Page props passed to the render pipeline
 */
async function preRenderJayHtml(
    route: ServedRoute,
    slowViewState: object,
    headlessContracts: HeadlessContractInfo[],
    headlessInstanceComponents: HeadlessInstanceComponent[],
    partKeys: string[] = [],
    pageParams: Record<string, string> = {},
    pageProps: PageProps = { language: 'en', url: '' },
    sourceEditing: boolean = false,
): Promise<PreRenderResult | undefined> {
    // DL#219: inject dev-mode source-editing markers before slow-render, while line offsets
    // still map to the author's on-disk file. All downstream dev targets (hydrate + SSR) read
    // the resulting pre-rendered jay-html, so they inherit the markers. Gated behind the
    // `sourceEditing` option (default off) because the markers change rendered output — they
    // are only emitted for AIditor / source-editing sessions, not normal dev renders.
    const rawJayHtml = await fs.readFile(route.jayHtmlPath, 'utf-8');
    const jayHtmlWithTemplates = sourceEditing ? injectDevMarkers(rawJayHtml) : rawJayHtml;
    const sourceDir = path.dirname(route.jayHtmlPath);

    // slowRenderTransform still runs for the dev server's slow render cache.
    // It resolves slow text bindings and conditionals in the cached HTML file.
    // forEach unrolling was removed in DL#144.
    let contract: Contract | undefined;
    // DL#278: a page variant shares the default page's contract (page.b.jay-html → page.jay-contract).
    const contractPath = pageContractPathOf(route);
    try {
        const contractContent = await fs.readFile(contractPath, 'utf-8');
        const parseResult = parseContract(contractContent, path.basename(contractPath));
        if (parseResult.val) contract = parseResult.val;
    } catch {
        // No contract file
    }

    const result = slowRenderTransform({
        jayHtmlContent: jayHtmlWithTemplates,
        slowViewState: slowViewState as Record<string, unknown>,
        contract,
        headlessContracts,
        sourceDir,
        importResolver: JAY_IMPORT_RESOLVER,
    });

    if (!result.val) {
        if (result.validations.length > 0) {
            getLogger().error(
                `[SlowRender] Transform failed for ${route.jayHtmlPath}: ${result.validations.join(', ')}`,
            );
        }
        return undefined;
    }

    const preRenderedJayHtml = result.val.preRenderedJayHtml;
    let instancePhaseData: InstancePhaseData | undefined;
    let forEachInstances: ForEachHeadlessInstance[] | undefined;

    if (headlessInstanceComponents.length > 0) {
        const headlessContractNameSet = new Set(
            headlessInstanceComponents.map((c) => c.contractName),
        );
        const withCoords = assignCoordinatesToJayHtml(
            jayHtmlWithTemplates,
            headlessContractNameSet,
        );
        const finalDiscovery = discoverHeadlessInstances(withCoords);

        if (finalDiscovery.forEachInstances.length > 0) {
            forEachInstances = finalDiscovery.forEachInstances;
        }

        if (finalDiscovery.instances.length > 0) {
            const slowResult = await slowRenderInstances(
                finalDiscovery.instances,
                headlessInstanceComponents,
                { pageViewState: slowViewState, pageParams, pageProps },
            );
            if (slowResult) {
                instancePhaseData = slowResult.instancePhaseData;
            }

            if (!instancePhaseData) {
                const componentByContractName = new Map<string, HeadlessInstanceComponent>();
                for (const comp of headlessInstanceComponents) {
                    componentByContractName.set(comp.contractName, comp);
                }
                instancePhaseData = {
                    discovered: finalDiscovery.instances
                        .filter((i) => componentByContractName.has(i.contractName))
                        .map((i) => {
                            const comp = componentByContractName.get(i.contractName)!;
                            // Store RAW bindings so the fast phase re-resolves each prop at
                            // its own phase against the merged slow+fast scope (DL#189).
                            const rawProps = normalizeInstancePropNames(
                                Object.fromEntries(
                                    Object.entries(i.props).map(([k, v]) => [k, String(v)]),
                                ),
                                comp.contract?.props,
                            );
                            return {
                                contractName: i.contractName,
                                props: rawProps,
                                coordinate: i.coordinate,
                            };
                        }),
                    carryForwards: {},
                };
            }
        }
    }

    return { preRenderedJayHtml, instancePhaseData, forEachInstances };
}

/**
 * Materializes dynamic contracts on dev server startup.
 * This allows AI agents to discover available contracts for page generation.
 */
async function materializeDynamicContracts(
    projectRootFolder: string,
    viteServer: ViteDevServer,
): Promise<void> {
    try {
        const services = getServiceRegistry();
        const result = await materializeContracts(
            {
                projectRoot: projectRootFolder,
                outputDir: path.join(projectRootFolder, 'agent-kit', 'materialized-contracts'),
                verbose: false,
                viteServer,
            },
            services,
        );

        const dynamicCount = result.dynamicCount;
        if (dynamicCount > 0) {
            getLogger().info(`[Contracts] Materialized ${dynamicCount} dynamic contract(s)`);
        }
    } catch (error: any) {
        // Don't fail startup - just warn
        getLogger().warn(`[Contracts] Failed to materialize dynamic contracts: ${error.message}`);
    }
}

export async function mkDevServer(rawOptions: DevServerOptions): Promise<DevServer> {
    const options = defaults(rawOptions);
    const { publicBaseUrlPath, pagesRootFolder, projectRootFolder, buildFolder, jayRollupConfig } =
        options;

    // Clean build folder on startup, preserving freezes/.
    // Server elements, CSS files, and pre-rendered cache all live here and go
    // stale when package code or jay-html templates change between restarts.
    // Frozen ViewState snapshots (build/dev/freezes/) are preserved across restarts.
    if (buildFolder) {
        try {
            const entries = await fs.readdir(buildFolder).catch(() => []);
            for (const entry of entries) {
                if (entry === 'freezes') continue;
                await fs.rm(path.join(buildFolder, entry), { recursive: true, force: true });
            }
        } catch {
            // Build folder may not exist yet
        }
    }

    // Map Jay log level to Vite log level
    const viteLogLevel: 'info' | 'warn' | 'error' | 'silent' =
        options.logLevel === 'silent' ? 'silent' : options.logLevel === 'verbose' ? 'info' : 'warn';

    // Initialize service lifecycle manager
    const lifecycleManager = new ServiceLifecycleManager(projectRootFolder);

    // Set up graceful shutdown handlers
    setupGracefulShutdown(lifecycleManager);

    // Pre-bundle every plugin's client entry at startup — including dev-only plugins — so no page
    // visit makes Vite re-optimize and full-reload the browser (DL#266).
    const scannedPlugins = await scanPlugins({
        projectRoot: projectRootFolder,
        includeDevDeps: true,
        discoverTransitive: true,
    });

    const vite = await createViteServer({
        projectRoot: projectRootFolder,
        pagesRoot: pagesRootFolder,
        base: publicBaseUrlPath,
        jayRollupConfig,
        logLevel: viteLogLevel,
        httpServer: options.httpServer,
        allowedHosts: options.allowedHosts,
        optimizeDepsInclude: pluginClientDeps(scannedPlugins),
    });

    // Dev-only middleware/upgrade hooks ahead of Vite (DL#276). With jay's config the HMR path is the base.
    const hooks = createDevServerHooks({
        middlewares: vite.middlewares,
        httpServer: options.httpServer,
        hmrPath: vite.config.base,
    });

    // Log every page reload sent to the browser, with its cause
    logPageReloads(vite);

    // Set the Vite server and initialize services
    lifecycleManager.setViteServer(vite);
    await lifecycleManager.initialize();

    // Materialize dynamic contracts for agent discovery
    await materializeDynamicContracts(projectRootFolder!, vite);

    // Set up hot reload for lib/init.ts
    setupServiceHotReload(vite, lifecycleManager);

    // Set up action router for /_jay/actions/* endpoints
    setupActionRouter(vite, buildFolder!, options.actionBodyLimitBytes, options.actionPollAfterMs);

    // Scan routes, excluding any page files found inside the build folder.
    // This prevents pre-rendered cache files from being picked up as additional routes
    // when the build folder is inside the pages root (e.g., in tests).
    const projectRoutes: JayRoutes = await initRoutes(pagesRootFolder);
    const filteredProjectRoutes = buildFolder
        ? projectRoutes.filter((route) => !route.jayHtmlPath.startsWith(buildFolder))
        : projectRoutes;

    // DL#218 — reserved top-level status folders (pages/404, pages/5xx, …). Not navigable routes;
    // compiled on demand by the dev error renderer, resolved by status (exact → family).
    const errorRoutes = await initErrorPages(pagesRootFolder);

    // Scan plugin routes and merge — project routes take precedence (DL#130)
    const pluginRoutes = await scanPluginRoutes(projectRootFolder, filteredProjectRoutes);
    const routes = [...filteredProjectRoutes, ...pluginRoutes];
    const slowlyPhase = new DevSlowlyChangingPhase();

    // Create pre-rendered jay-html cache
    // Files are written to <buildFolder>/pre-rendered/
    const slowRenderCacheDir = path.join(buildFolder!, 'pre-rendered');
    const slowRenderCache = new SlowRenderCache(slowRenderCacheDir, pagesRootFolder);

    // Set up file watching for slow render cache invalidation.
    // Sets _watchLinkedFiles callback for registering CSS/component files after SSR.
    _watchLinkedFiles = setupSlowRenderCacheInvalidation(
        vite,
        slowRenderCache,
        pagesRootFolder,
        projectRootFolder,
        // Read on every change: a rescan adds and removes routes (`devServerRoutes` is declared below).
        () => [...devServerRoutes.map((route) => route.fsRoute), ...errorRoutes.values()],
    );

    // Get init info for embedding in generated pages
    const projectInit = lifecycleManager.getProjectInit() ?? undefined;
    const pluginsWithInit = lifecycleManager.getPluginsWithInit();
    const pluginClientInits = preparePluginClientInits(pluginsWithInit);

    // Install the dev error renderer (DL#218) now that render dependencies exist. The request
    // handlers and the exception catch reach it via the module-level `_renderDevErrorPage`.
    _renderDevErrorPage = (res, info) =>
        renderDevErrorPage(
            vite,
            options,
            errorRoutes,
            projectInit,
            pluginsWithInit,
            pluginClientInits,
            res,
            info,
        );

    // Set up page freeze (DL#127)
    const freezeStore = buildFolder ? new FreezeStore(buildFolder) : undefined;
    if (freezeStore) {
        setupFreezeEndpoint(vite, freezeStore);
    }

    const devServerRoutes: DevServerRoute[] = routes.map((route: JayRoute) =>
        mkRoute(
            route,
            vite,
            slowlyPhase,
            options,
            slowRenderCache,
            freezeStore,
            projectInit,
            pluginsWithInit,
            pluginClientInits,
        ),
    );

    async function rescanAndMergeNewRoutes(): Promise<DevServerRoute[]> {
        const projectRoutes: JayRoutes = await initRoutes(options.pagesRootFolder);
        const filteredProjectRoutes = options.buildFolder
            ? projectRoutes.filter((route) => !route.jayHtmlPath.startsWith(options.buildFolder!))
            : projectRoutes;
        const pluginRoutes = await scanPluginRoutes(
            options.projectRootFolder,
            filteredProjectRoutes,
        );
        const scannedJayRoutes = [...filteredProjectRoutes, ...pluginRoutes];
        const scannedRawRoutes = new Set(scannedJayRoutes.map((r) => r.rawRoute));

        for (let i = devServerRoutes.length - 1; i >= 0; i--) {
            const route = devServerRoutes[i]!;
            const fsPath = route.fsRoute.jayHtmlPath;
            const stillOnDisk =
                scannedRawRoutes.has(route.fsRoute.rawRoute) && fsSync.existsSync(fsPath);
            if (!stillOnDisk) {
                devServerRoutes.splice(i, 1);
            }
        }

        const existingRawRoutes = new Set(devServerRoutes.map((r) => r.fsRoute.rawRoute));
        const added: DevServerRoute[] = [];
        for (const jayRoute of scannedJayRoutes) {
            if (existingRawRoutes.has(jayRoute.rawRoute)) continue;
            const devRoute = mkRoute(
                jayRoute,
                vite,
                slowlyPhase,
                options,
                slowRenderCache,
                freezeStore,
                projectInit,
                pluginsWithInit,
                pluginClientInits,
            );
            devServerRoutes.push(devRoute);
            existingRawRoutes.add(jayRoute.rawRoute);
            added.push(devRoute);
        }
        return added;
    }

    const service = new DevServerService(
        devServerRoutes,
        vite,
        options.pagesRootFolder,
        options.projectRootFolder,
        options.jayRollupConfig,
        freezeStore,
        rescanAndMergeNewRoutes,
        hooks,
    );

    // Register as a Jay service so plugin actions/components can inject it (DL#130)
    registerService(DEV_SERVER_SERVICE, service);

    return {
        server: vite.middlewares,
        viteServer: vite,
        routes: devServerRoutes,
        lifecycleManager,
        freezeStore,
        service,
        errorPageHandler:
            (status: number): RequestHandler =>
            async (req: Request, res: Response) => {
                const url = (req.originalUrl || req.url || '/').split('?')[0];
                await _renderDevErrorPage(res, { status, url });
            },
    };
}

/**
 * Sets up graceful shutdown handlers for SIGTERM and SIGINT
 */
function setupGracefulShutdown(lifecycleManager: ServiceLifecycleManager): void {
    const shutdown = async (signal: string) => {
        getLogger().important(`\n${signal} received, shutting down gracefully...`);
        await lifecycleManager.shutdown();
        process.exit(0);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

/**
 * Sets up hot reload for lib/init.ts file changes
 */
function setupServiceHotReload(
    vite: ViteDevServer,
    lifecycleManager: ServiceLifecycleManager,
): void {
    const initFilePath = lifecycleManager.getInitFilePath();
    if (!initFilePath) {
        return; // No init file to watch
    }

    // Watch the init file for changes
    vite.watcher.add(initFilePath);

    vite.watcher.on('change', async (changedPath) => {
        if (changedPath === initFilePath) {
            getLogger().info('[Services] lib/init.ts changed, reloading services...');
            try {
                await lifecycleManager.reload();
                // Trigger browser reload
                vite.ws.send({
                    type: 'full-reload',
                    path: '*',
                    triggeredBy: initFilePath,
                });
            } catch (error) {
                getLogger().error(`[Services] Failed to reload services: ${error}`);
            }
        }
    });
}

/**
 * Sets up the action router for handling /_jay/actions/* requests.
 * Actions are RPC-style endpoints that can be called from the client.
 */
/** Deferral budget for the dev server (DL#239); set by setupActionRouter, read by seed injection. */
let devActionPollAfterMs: number | undefined;

/**
 * Injects the deferred-action seed into a page's <head> (DL#239) when deferral is enabled, so the
 * client can derive tickets before the hydrate script runs. No-op otherwise.
 */
function injectActionSeedScript(html: string): string {
    if (typeof devActionPollAfterMs !== 'number') return html;
    const script = `<script>window.__jay=window.__jay||{};window.__jay.actionSeed=${JSON.stringify(
        issueSeed(),
    )}</script>`;
    return html.includes('</head>') ? html.replace('</head>', `${script}</head>`) : script + html;
}

function setupActionRouter(
    vite: ViteDevServer,
    buildFolder: string,
    actionBodyLimitBytes: number | undefined,
    actionPollAfterMs: number | undefined,
): void {
    devActionPollAfterMs = actionPollAfterMs;
    // Add body parser middleware for action requests (DL#131: multipart support, DL#234: size cap)
    vite.middlewares.use(
        actionBodyParser({ buildFolder, registry: actionRegistry, actionBodyLimitBytes }),
    );

    // Deferred-result poll route must be mounted before the action router (DL#239).
    vite.middlewares.use(
        ACTION_RESULT_ENDPOINT_BASE,
        createActionResultRouter({ registry: actionRegistry, actionPollAfterMs }),
    );

    // Add action router
    vite.middlewares.use(
        ACTION_ENDPOINT_BASE,
        createActionRouter({ registry: actionRegistry, actionPollAfterMs }),
    );

    getLogger().info(`[Actions] Action router mounted at ${ACTION_ENDPOINT_BASE}`);
}

/**
 * Sets up the freeze POST endpoint for saving ViewState snapshots (DL#127).
 */
function setupFreezeEndpoint(vite: ViteDevServer, freezeStore: FreezeStore): void {
    vite.middlewares.use((req: any, res: any, next: any) => {
        if (
            req.method === 'POST' &&
            (req.url === '/_jay/freeze' || req.originalUrl === '/_jay/freeze')
        ) {
            let body = '';
            req.on('data', (chunk: any) => (body += chunk));
            req.on('end', async () => {
                try {
                    const { route, routePattern, viewState } = JSON.parse(body);
                    if (!route || !viewState) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: 'Missing route or viewState' }));
                        return;
                    }
                    const entry = await freezeStore.save(route, viewState, routePattern);
                    getLogger().info(`[Freeze] Saved freeze "${entry.id}" for ${route}`);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(entry));
                } catch (err: any) {
                    getLogger().warn(`[Freeze] Failed to save: ${err.message}`);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: err.message }));
                }
            });
        } else {
            next();
        }
    });

    getLogger().info('[Freeze] Freeze endpoint mounted at /_jay/freeze');
}

/**
 * Sets up file watching for slow render cache invalidation.
 *
 * When jay-html, page.ts, or contract files change, the cached pre-rendered
 * jay-html is invalidated (deleted from disk) so it will be regenerated on the next request.
 */
/**
 * Derive a route prefix from a jay-html file path for targeted reload.
 * Strips dynamic segments ([param], [[param]]) to get the static prefix.
 * Example: src/pages/products/kitan/[[category]]/page.jay-html → /products/kitan
 */
function injectJayBindings(viewState: object, params: Record<string, string>, url: string): void {
    const urlPath = url.split('?')[0];
    (viewState as any).__jay = {
        params,
        url: { path: urlPath.startsWith('/') ? urlPath : '/' + urlPath },
    };
}

function getRouteDir(route: JayRoute): string {
    return route.rawRoute.replace(/^\//, '') || 'index';
}

/**
 * The routes to reload when a file in the pages folder changes (DL#280). A page template —
 * `page.jay-html` or a page variant — affects its own folder's route. Any other `.jay-html` or
 * `.jay-contract` has no route of its own, so it affects every page in or below its folder.
 */
function routesForPageFile(routes: JayRoute[], filePath: string): JayRoute[] {
    const folder = path.dirname(filePath);
    if (isPageTemplate(filePath)) {
        const pagePath = path.join(folder, PAGE_JAY_HTML);
        return routes.filter((route) => route.jayHtmlPath === pagePath);
    }
    return routes.filter((route) => route.jayHtmlPath.startsWith(folder + path.sep));
}

/** Reloads the open pages served by the given route patterns, via a Vite custom HMR event (DL#280). */
function sendPageReload(vite: ViteDevServer, routePatterns: string[], triggeredBy: string): void {
    if (routePatterns.length === 0) {
        getLogger().info(
            `[HotReload] ${triggeredBy} changed; no route serves it, nothing to reload`,
        );
        return;
    }
    vite.ws.send({
        type: 'custom',
        event: 'jay:page-reload',
        data: { routePatterns, triggeredBy },
    });
}

function setupSlowRenderCacheInvalidation(
    vite: ViteDevServer,
    cache: SlowRenderCache,
    pagesRootFolder: string,
    projectRootFolder: string,
    liveRoutes: () => JayRoute[],
): (files: string[], route?: JayRoute) => void {
    // Track watched files (CSS, component jay-html) to avoid re-adding.
    // Vite's root is pagesRootFolder (e.g., src/pages/), so files outside it
    // (src/styles/, src/components/) are invisible to the watcher unless
    // explicitly added with absolute paths.
    const watchedFiles = new Set<string>();
    // Reverse map: linked file → patterns of the routes that use it (for targeted reload)
    const fileToRoutes = new Map<string, Set<string>>();

    /**
     * Register linked files for watching. Called after loadPageParts()
     * so we watch exactly the files referenced by jay-html pages.
     */
    const watchLinkedFiles = (files: string[], route?: JayRoute) => {
        const routePattern = route && routeToExpressRoute(route);
        for (const file of files) {
            if (!watchedFiles.has(file)) {
                watchedFiles.add(file);
                vite.watcher.add(file);
                getLogger().info(`[SlowRender] Watching: ${file}`);
            }
            if (routePattern) {
                if (!fileToRoutes.has(file)) fileToRoutes.set(file, new Set());
                fileToRoutes.get(file)!.add(routePattern);
            }
        }
    };

    // A file replaced by delete + recreate arrives as `unlink` + `add`, not `change` — always on
    // macOS (fsevents), and elsewhere when the gap exceeds chokidar's atomic window (DL#251).
    vite.watcher.on('change', invalidateForWatchedFile);
    vite.watcher.on('add', invalidateForWatchedFile);
    vite.watcher.on('unlink', (removedPath) => {
        keepLinkedFileWatched(removedPath);
        invalidateForWatchedFile(removedPath);
    });

    return watchLinkedFiles;

    /**
     * The node-fs watcher (Linux/Windows) closes a single-file watch when the file is removed;
     * re-adding watches its parent folder for the name, so a recreated linked file reports `add`.
     */
    function keepLinkedFileWatched(removedPath: string) {
        if (watchedFiles.has(removedPath)) vite.watcher.add(removedPath);
    }

    /** A page's slow render cache, plus its page variants' (DL#278): they share page.ts and the contract. */
    async function invalidatePageAndVariants(jayHtmlPath: string): Promise<void> {
        await cache.invalidate(jayHtmlPath);
        for (const variant of listPageVariants(jayHtmlPath, pagesRootFolder))
            await cache.invalidate(variant.jayHtmlPath);
    }

    function reloadPagesOf(pageFile: string, triggeredBy: string) {
        const routes = routesForPageFile(liveRoutes(), pageFile);
        sendPageReload(vite, routes.map(routeToExpressRoute), triggeredBy);
    }

    function logInvalidationFailure(error: unknown) {
        getLogger().error(`[SlowRender] Cache invalidation failed: ${error}`);
    }

    /** Invalidates caches and reloads affected pages when a source file is changed, added or removed. */
    function invalidateForWatchedFile(changedPath: string) {
        // Perf (DL#224): a change to a .ts / .d.ts / .jay-contract can alter a component's analyzed
        // exported types — directly, or transitively via an imported type. The analyzeExportedTypes
        // cache keys on the analyzed file's own mtime, which catches a direct edit but not a transitive
        // one (e.g. a regenerated contract .d.ts while the component .ts is untouched). Clear it here so
        // the next request re-analyzes. (jay-html template edits don't change exported types.)
        if (/\.(ts|tsx|jay-contract)$/.test(changedPath)) {
            // Incremental (DL#225): bump just this file's version so the LanguageService re-reads it and
            // re-checks dependents, keeping the rest of the program warm.
            // Guarded: this runs inside the chokidar listener, where a throw would skip the cache
            // invalidation below and escape the watcher.
            try {
                noteExportedTypesFileChanged(changedPath);
            } catch (error) {
                logInvalidationFailure(error);
            }
        }

        // CSS or component files linked from jay-html.
        // CSS content is inlined in the SSR output; component jay-html templates
        // are injected into pages. Both require cache invalidation on change.
        if (watchedFiles.has(changedPath)) {
            clearServerElementCache();
            cache
                .clear()
                .then(() => {
                    getLogger().info(
                        `[SlowRender] Cache cleared (linked file changed: ${changedPath})`,
                    );
                    // Send targeted reload for routes that use this file
                    const routePatterns = fileToRoutes.get(changedPath);
                    if (routePatterns) {
                        sendPageReload(vite, [...routePatterns], changedPath);
                    } else {
                        vite.ws.send({ type: 'full-reload', triggeredBy: changedPath });
                    }
                })
                .catch(logInvalidationFailure);
            return;
        }

        // Page jay-html files inside the pages folder
        if (changedPath.endsWith('.jay-html') && changedPath.startsWith(pagesRootFolder)) {
            clearServerElementCache();
            cache
                .clear()
                .then(() => {
                    getLogger().info(
                        `[SlowRender] Cache cleared (jay-html changed: ${changedPath})`,
                    );
                    reloadPagesOf(changedPath, changedPath);
                })
                .catch(logInvalidationFailure);
            return;
        }

        // Only process remaining file types in the pages folder
        if (!changedPath.startsWith(pagesRootFolder)) {
            return;
        }

        // Invalidate cache for page.ts changes (component code affects slow render)
        if (changedPath.endsWith('page.ts')) {
            // The jay-html is in the same directory as page.ts
            const dir = path.dirname(changedPath);
            const jayHtmlPath = path.join(dir, 'page.jay-html');
            clearServerElementCache();
            invalidatePageAndVariants(jayHtmlPath)
                .then(() => {
                    getLogger().info(
                        `[SlowRender] Cache invalidated for ${jayHtmlPath} (page.ts changed)`,
                    );
                    reloadPagesOf(jayHtmlPath, changedPath);
                })
                .catch(logInvalidationFailure);
            return;
        }

        // Invalidate cache for contract changes
        if (changedPath.endsWith('.jay-contract')) {
            // The jay-html has the same name as the contract
            const jayHtmlPath = changedPath.replace('.jay-contract', '.jay-html');
            clearServerElementCache();
            invalidatePageAndVariants(jayHtmlPath)
                .then(() => {
                    getLogger().info(
                        `[SlowRender] Cache invalidated for ${jayHtmlPath} (contract changed)`,
                    );
                    reloadPagesOf(jayHtmlPath, changedPath);
                })
                .catch(logInvalidationFailure);
            return;
        }
    }
}
