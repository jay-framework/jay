import type { RouteManifest } from '../types';
import type { MatchResult } from './route-matcher';
import type { ArtifactStore } from './artifact-store';
import {
    describeErrorCause,
    renderFastChangingData,
    mergeHeadTags,
    fillDefaultHeadTags,
    serializeHeadTags,
    serializeScripts,
    headMetaToHeadTags,
    resolveHtmlLang,
    getClientInitData,
    issueSeed,
    MARKDOWN_CONTENT_TYPE,
    frontmatterFromHeadTags,
    markdownAlternateTag,
    markdownUrlFor,
    pageLinkHeader,
    varyOnAccept,
    type DiscoveryLinks,
} from '@jay-framework/stack-server-runtime';
import type { HeadTag } from '@jay-framework/fullstack-component';
import { deepMergeViewStates } from '@jay-framework/view-state-merge';
import { asyncSwapScript, inlineScriptJson } from '@jay-framework/ssr-runtime';
import { buildImportMap } from './import-map';
import { renderErrorPage, type ErrorFormat } from './render-error-page';
import { getPageParts } from './page-parts';
import { getLogger } from '@jay-framework/logger';
import { classify, applyFreshness, FRESHNESS_HEADER, type FreshnessState } from './freshness';
import type { InstanceRenderer } from './instance-renderer';
import type { CacheEntry, MarkdownElementModule } from '../types';
import { renderMarkdownToStream } from '@jay-framework/ssr-runtime';

/** Default max time (ms) a request waits for the refresh of an `expired` instance (DL#226). */
export const DEFAULT_STALE_WAIT_MS = 2000;

/**
 * Per-request serving knobs resolved from `.jay` `server.*` (and its `JAY_SERVER_*` env overrides)
 * by the server bootstrap and passed in (DL#240).
 */
export interface FetchPageOptions {
    /** Long-request poll budget in ms (DL#239); absent → off. */
    actionPollAfterMs?: number;
    /** Max wait for the refresh of an `expired` instance; default {@link DEFAULT_STALE_WAIT_MS}. */
    staleWaitMs?: number;
    /** Emit the `jay-freshness` header; default `true`. */
    freshnessHeader?: boolean;
    /**
     * Which representation to render (DL#257): `markdown` when the request negotiated it
     * (`Accept: text/markdown` or a `.md` URL) and the route has a markdown element.
     */
    format?: 'html' | 'markdown';
    /** The representation of an error outcome (DL#265); defaults to `format`. */
    errorFormat?: ErrorFormat;
    /** Discovery files the site serves, for the `Link` header (DL#257). */
    discovery?: DiscoveryLinks;
}

async function waitFor<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ms);
    });
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/**
 * Decide which entry to render from (Design Log #226): `fresh` → as is; `stale` → serve now and
 * refresh in the background; `expired` → await the refresh (bounded), else serve the old data.
 * `state` is the state of the data actually served.
 */
async function resolveEntry(
    cached: CacheEntry,
    match: MatchResult,
    renderer: InstanceRenderer | undefined,
    staleWaitMs: number,
): Promise<{ entry: CacheEntry; state: FreshnessState }> {
    const now = Date.now();
    const state = classify(cached, now);
    if (state === 'fresh' || !renderer) return { entry: cached, state };

    const refresh = renderer.refresh(match.route, match.params);
    if (state === 'expired' && (refresh.kind === 'started' || refresh.kind === 'joined')) {
        const renewed = await waitFor(refresh.done, staleWaitMs);
        if (renewed) return { entry: renewed, state: 'fresh' };
    }
    return { entry: cached, state };
}

export async function fetchPageRequest(
    match: MatchResult,
    manifest: RouteManifest,
    requestUrl: URL,
    artifacts: ArtifactStore,
    staticBaseUrl: string,
    cookies: Record<string, string> = {},
    renderer?: InstanceRenderer,
    serveOptions: FetchPageOptions = {},
): Promise<Response> {
    const { route, instance } = match;
    const {
        actionPollAfterMs,
        staleWaitMs = DEFAULT_STALE_WAIT_MS,
        freshnessHeader = true,
        format = 'html',
        errorFormat = format,
        discovery = {},
    } = serveOptions;
    const t0 = Date.now();

    let tCache = 0,
        tParts = 0;
    const [storedEntry, pageParts] = await Promise.all([
        artifacts.readCacheData(instance.cachePath).then((r) => {
            tCache = Date.now() - t0;
            return r;
        }),
        getPageParts(route, artifacts).then((r) => {
            tParts = Date.now() - t0;
            return r;
        }),
    ]);
    // On the expired path this awaits the stale re-render (up to staleWaitMs) — the dominant
    // cost of a refresh request (DL#226); measure it so the timing log accounts for `total`.
    const tBeforeResolve = Date.now();
    const { entry: cached, state: freshnessState } = await resolveEntry(
        storedEntry,
        match,
        renderer,
        staleWaitMs,
    );
    const tData = Date.now();

    const query = Object.fromEntries(requestUrl.searchParams.entries());
    const cf = cached.carryForward as any;

    const fastResult = await renderFastChangingData(
        match.params,
        { language: 'en', url: requestUrl.pathname },
        cached.carryForward,
        pageParts.parts,
        cf.__instances,
        pageParts.forEachInstances,
        pageParts.headlessInstanceComponents,
        cached.slowViewState,
        query,
        cookies,
    );
    const tFast = Date.now();

    if (fastResult.kind === 'Redirect') {
        return new Response(null, {
            status: fastResult.status,
            headers: { Location: fastResult.location },
        });
    }
    if (fastResult.kind === 'ServerError' || fastResult.kind === 'ClientError') {
        // DL#218 — a component/plugin returned an error outcome: render the matching error page
        // (exact → family → plain text). `title`/`code`/`details` flow through to the page.
        // DL#265 — an unhandled exception is logged, never sent to the client.
        if (fastResult.kind === 'ServerError' && fastResult.cause !== undefined)
            getLogger().error(
                `[Server] Unhandled error rendering ${requestUrl.pathname}: ${describeErrorCause(fastResult.cause)}`,
            );
        return renderErrorPage(
            manifest,
            artifacts,
            staticBaseUrl,
            {
                status: fastResult.status,
                url: requestUrl.pathname,
                title: (fastResult as any).title,
                message: fastResult.message,
                code: (fastResult as any).code,
                details: (fastResult as any).details,
            },
            { format: errorFormat, discovery },
        );
    }

    const fastViewState = fastResult.rendered || {};
    const fastCarryForward = fastResult.carryForward || {};

    // Reconstruct full slow VS including instance slow data from carryForward.
    const instanceSlowVS = cf.__instances?.slowViewStates;
    const fullSlowViewState =
        instanceSlowVS && Object.keys(instanceSlowVS).length > 0
            ? { ...cached.slowViewState, __headlessInstances: instanceSlowVS }
            : cached.slowViewState;

    const fullViewState = deepMergeViewStates(
        fullSlowViewState,
        fastViewState,
        route.trackByMap || {},
    );
    (fullViewState as any).__jay = {
        params: match.params,
        url: { path: requestUrl.pathname },
    };

    // Merge head tags: site identity (DL#213), component tags (defaults), then jay-html <head>
    // (template wins silently, DL#148).
    const headTagSources: HeadTag[][] = [];
    if (manifest.siteHeadTags && manifest.siteHeadTags.length > 0)
        headTagSources.push(manifest.siteHeadTags);
    const slowHeadTags = cf.__slowHeadTags;
    if (slowHeadTags) headTagSources.push(...slowHeadTags);
    if (fastResult.headTags) headTagSources.push(fastResult.headTags);
    const templateHeadTags = headMetaToHeadTags(route.headMeta, fullViewState);
    const mergedHeadTags =
        headTagSources.length > 0 || templateHeadTags.length > 0
            ? mergeHeadTags(headTagSources, templateHeadTags)
            : [];
    // Fill canonical / og:* gaps from the request path and site config (DL#260).
    const headTags = fillDefaultHeadTags(mergedHeadTags, {
        path: requestUrl.pathname,
        site: manifest.siteDefaults,
    });
    // DL#257 — the markdown twin: `Vary: Accept` and the discovery `Link` header on both
    // representations, the `<link rel="alternate">` head tag on the HTML one.
    const markdownUrl = route.markdownElementPath ? markdownUrlFor(match.pathname) : undefined;
    const linkHeader = pageLinkHeader(markdownUrl, discovery);
    const representationHeaders = (headers: Record<string, string>) => {
        const withVary = markdownUrl ? varyOnAccept(headers) : headers;
        return linkHeader ? { ...withVary, Link: linkHeader } : withVary;
    };
    if (markdownUrl) headTags.push(markdownAlternateTag(markdownUrl));

    if (format === 'markdown' && route.markdownElementPath) {
        const markdownElement: MarkdownElementModule = await artifacts.loadModule(
            route.markdownElementPath,
        );
        const headers = applyFreshness(
            fastResult.responseHeaders || {},
            cached,
            freshnessState,
            Date.now(),
            { freshnessHeader },
        );
        // Streamed block by block (DL#257, "Streaming"): a large page is never held whole.
        const markdownEncoder = new TextEncoder();
        const body = new ReadableStream({
            async start(controller) {
                const write = (s: string) => controller.enqueue(markdownEncoder.encode(s));
                write(frontmatterFromHeadTags(headTags));
                const error = await renderMarkdownToStream(
                    markdownElement.renderMarkdown,
                    fullViewState,
                    write,
                );
                controller.close();
                if (error) console.error(`[Markdown] ${match.pathname}:`, error);
                console.log(`GET ${match.pathname} [markdown] ${Date.now() - t0}ms`);
            },
        });
        return new Response(body, {
            headers: representationHeaders({
                'Content-Type': MARKDOWN_CONTENT_TYPE,
                ...markdownETag(headers),
            }),
        });
    }

    const hasCustomTitle = headTags.some((t) => t.tag?.toLowerCase() === 'title');
    const titleTag = hasCustomTitle ? '' : '    <title>Vite + TS</title>\n';
    const preconnectTags = headTags.filter(
        (t) => t.tag === 'link' && t.attrs?.rel === 'preconnect',
    );
    const otherHeadTags = headTags.filter(
        (t) => !(t.tag === 'link' && t.attrs?.rel === 'preconnect'),
    );
    const preconnectHtml =
        preconnectTags.length > 0 ? serializeHeadTags(preconnectTags) + '\n' : '';
    const headTagsHtml = otherHeadTags.length > 0 ? serializeHeadTags(otherHeadTags) + '\n' : '';

    // Passthrough scripts from the jay-html template (jay-script="allow", DL#149 Phase 2).
    const headScriptsHtml = serializeScripts(route.scripts, 'head');
    const bodyScriptsHtml = serializeScripts(route.scripts, 'body');

    const serverElementPath = route.serverElementPath || instance.serverElementPath;
    const tLoadStart = Date.now();
    const serverElement = await artifacts.loadServerElement(serverElementPath);
    const tLoad = Date.now();
    const asyncPromises: Promise<string>[] = [];

    const importMap = buildImportMap(manifest.sharedManifest, staticBaseUrl);
    if (route.routeHydratePath) {
        importMap['jay-route-hydrate'] = `${staticBaseUrl}${route.routeHydratePath}`;
    }
    const clientBundleUrl = route.routeClientBundlePath
        ? `${staticBaseUrl}${route.routeClientBundlePath}`
        : `${staticBaseUrl}${instance.clientBundlePath}`;
    const sharedPreloads = route.sharedDeps
        ? route.sharedDeps.map((dep) => importMap[dep]).filter(Boolean)
        : Object.values(importMap);
    const preloadUrls = [...sharedPreloads, clientBundleUrl];
    const modulePreloads = preloadUrls
        .map((url) => `    <link rel="modulepreload" href="${url}" />`)
        .join('\n');
    const cssUrl = instance.clientCssPath ? `${staticBaseUrl}${instance.clientCssPath}` : '';
    const cssPreload = cssUrl ? `    <link rel="preload" href="${cssUrl}" as="style" />` : '';
    const cssLink = cssUrl ? `    <link rel="stylesheet" href="${cssUrl}" />` : '';

    const cssImportPreloads = (route.cssImports ?? [])
        .map((url) => `    <link rel="preload" href="${url}" as="style" />`)
        .join('\n');

    const encoder = new TextEncoder();
    // DL#226 — compute the freshness-adjusted response headers once, up front, so the access log can
    // report the same jay-freshness value the response carries.
    const responseHeaders = applyFreshness(
        fastResult.responseHeaders || {},
        cached,
        freshnessState,
        Date.now(),
        { freshnessHeader },
    );
    const freshnessLog = responseHeaders[FRESHNESS_HEADER];
    const stream = new ReadableStream({
        async start(controller) {
            const write = (s: string) => controller.enqueue(encoder.encode(s));

            // Deferred-action seed (DL#239): the client derives tickets from it, so it must be in
            // the page before the hydrate script runs. Only when long-request polling is enabled.
            const seedScript =
                typeof actionPollAfterMs === 'number'
                    ? `<script>window.__jay=window.__jay||{};window.__jay.actionSeed=${inlineScriptJson(issueSeed())}</script>`
                    : '';
            const headParts = [headTagsHtml, modulePreloads, cssLink, headScriptsHtml, seedScript]
                .filter(Boolean)
                .join('\n');
            write(`<!doctype html>
<html lang="${resolveHtmlLang(route.headMeta, fullViewState)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
${titleTag}${[preconnectHtml, cssPreload, cssImportPreloads]
                .filter(Boolean)
                .map((l) => l + '\n')
                .join(
                    '',
                )}    <script type="importmap">${inlineScriptJson({ imports: importMap })}</script>
${headParts}
  </head>
  <body>
    <div id="target">`);

            const tSsrStart = Date.now();
            serverElement.renderToStream(fullViewState, {
                write: (chunk: string) => write(chunk),
                onAsync: (promise, id, templates) => {
                    asyncPromises.push(
                        promise.then(
                            (val) => asyncSwapScript(id, templates.resolved(val)),
                            (err) => asyncSwapScript(id, templates.rejected(err)),
                        ),
                    );
                },
            });
            const tSsr = Date.now();

            write('</div>');

            const asyncScripts = (await Promise.all(asyncPromises)).filter((s) => s).join('');
            if (asyncScripts) write(asyncScripts);

            const clientInitData = getClientInitData();
            // DL#261: the client gets only the HTML of html-content values.
            const toClient = serverElement.toClientViewState ?? ((vs: object) => vs);
            const clientSlowVS = toClient(fullSlowViewState);
            const clientFastVS = toClient(fastViewState);
            const initArgs = route.routeClientBundlePath
                ? `${inlineScriptJson(clientSlowVS)}, ${inlineScriptJson(clientFastVS)}, ${inlineScriptJson(fastCarryForward)}, ${inlineScriptJson(clientInitData)}`
                : `${inlineScriptJson(clientFastVS)}, ${inlineScriptJson(fastCarryForward)}, ${inlineScriptJson(clientInitData)}`;
            const tTotal = Date.now() - t0;
            const tLoadMs = tLoad - tLoadStart;
            const serverTiming = {
                cache: tCache,
                parts: tParts,
                refresh: tData - tBeforeResolve,
                data: tData - t0,
                fast: tFast - tData,
                load: tLoadMs,
                ssr: tSsr - tSsrStart,
                total: tTotal,
            };

            write(`
    <script>console.log('[jay] server: cache=${serverTiming.cache}ms parts=${serverTiming.parts}ms refresh=${serverTiming.refresh}ms fast=${serverTiming.fast}ms load=${serverTiming.load}ms ssr=${serverTiming.ssr}ms total=${serverTiming.total}ms${freshnessLog ? ` freshness=${freshnessLog}` : ''}')</script>
    <script type="module">
      import { init } from '${clientBundleUrl}';
      const _t=performance.now();
      await init(${initArgs});
      console.log('[jay] hydrate: '+(performance.now()-_t).toFixed(1)+'ms');
    </script>${bodyScriptsHtml ? '\n    ' + bodyScriptsHtml : ''}
  </body>
</html>`);
            controller.close();

            const timingParts = [
                `cache: ${tCache}ms`,
                `parts: ${tParts}ms`,
                `refresh: ${serverTiming.refresh}ms`,
                `fast: ${serverTiming.fast}ms`,
                `load: ${tLoadMs}ms`,
                `ssr: ${serverTiming.ssr}ms`,
            ];
            if (freshnessLog) timingParts.push(`${freshnessLog}`);
            console.log(`GET ${match.pathname} [${timingParts.join(' | ')}] ${tTotal}ms`);
        },
    });

    return new Response(stream, {
        headers: representationHeaders({
            'Content-Type': 'text/html; charset=utf-8',
            ...responseHeaders,
        }),
    });
}

/** The markdown representation gets its own entity tag: same data, different bytes (DL#257). */
function markdownETag(headers: Record<string, string>): Record<string, string> {
    const key = Object.keys(headers).find((k) => k.toLowerCase() === 'etag');
    if (!key) return headers;
    const etag = headers[key];
    const md = etag.endsWith('"') ? `${etag.slice(0, -1)}-md"` : `${etag}-md`;
    return { ...headers, [key]: md };
}
