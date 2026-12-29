import type { RouteManifest, ErrorPageEntry, MarkdownElementModule } from '../types';
import type { ArtifactStore } from './artifact-store';
import {
    mergeHeadTags,
    serializeHeadTags,
    serializeScripts,
    headMetaToHeadTags,
    resolveHtmlLang,
    getClientInitData,
    buildErrorViewState,
    resolveErrorPageToken,
    type ErrorInfo,
    MARKDOWN_CONTENT_TYPE,
    fallbackNotFoundMarkdown,
    frontmatterFromHeadTags,
    errorJsonResponse,
    type DiscoveryLinks,
} from '@jay-framework/stack-server-runtime';
import type { HeadTag } from '@jay-framework/fullstack-component';
import { asyncSwapScript, inlineScriptJson, renderMarkdownBody } from '@jay-framework/ssr-runtime';
import { buildImportMap } from './import-map';
import { getLogger } from '@jay-framework/logger';

/** Which representation of an error to send: negotiated from `Accept` (DL#257, DL#265). */
export type ErrorFormat = 'html' | 'markdown' | 'json';

export interface ErrorPageOptions {
    /**
     * `markdown` → the error page's markdown element, else a markdown fallback (DL#257).
     * `json` → a JSON error body, never the designed page (DL#265).
     */
    format?: ErrorFormat;
    /** Discovery files the site serves, linked from the markdown fallback (DL#257). */
    discovery?: DiscoveryLinks;
}

/**
 * Render a designed error page for a 4xx/5xx outcome (DL#218). Resolves the page by status
 * (exact → family) from `manifest.errorPages`; when none matches — or when rendering throws —
 * falls back to the built-in plain-text response. A JSON-negotiated request gets a JSON body
 * (DL#265). The response always carries `info.status`.
 *
 * Error pages are a pass-through: no fast render runs; the framework injects the `error` ViewState
 * (`buildErrorViewState`). Interactivity (hydration) still works via the compiled client bundle.
 */
export async function renderErrorPage(
    manifest: RouteManifest,
    artifacts: ArtifactStore,
    staticBaseUrl: string,
    info: ErrorInfo,
    options: ErrorPageOptions = {},
): Promise<Response> {
    if (options.format === 'json') return errorJsonResponse(info);
    const markdown = options.format === 'markdown';
    const plainText = () =>
        markdown
            ? new Response(fallbackNotFoundMarkdown(info.status, info.title, options.discovery), {
                  status: info.status,
                  headers: { 'Content-Type': MARKDOWN_CONTENT_TYPE, Vary: 'Accept' },
              })
            : new Response(info.message || info.title || 'Error', {
                  status: info.status,
                  headers: { 'Content-Type': 'text/plain; charset=utf-8', Vary: 'Accept' },
              });

    const errorPages = manifest.errorPages;
    if (!errorPages) return plainText();
    const token = resolveErrorPageToken(Object.keys(errorPages), info.status);
    if (!token) return plainText();
    const entry = errorPages[token];

    try {
        if (markdown) {
            if (!entry.markdownElementPath) return plainText();
            return await markdownErrorPage(entry, manifest, artifacts, info);
        }
        return await streamErrorPage(entry, manifest, artifacts, staticBaseUrl, info);
    } catch (err: any) {
        getLogger().error(
            `[Server] Error page "${token}" render failed (${info.status} ${info.url}): ${err?.message}`,
        );
        return plainText();
    }
}

function errorHeadTags(
    entry: ErrorPageEntry,
    manifest: RouteManifest,
    fullViewState: object,
): HeadTag[] {
    // Head tags: site identity (DL#213) then the error template's <head> resolved against error VS.
    const headTagSources: HeadTag[][] = [];
    if (manifest.siteHeadTags && manifest.siteHeadTags.length > 0)
        headTagSources.push(manifest.siteHeadTags);
    const templateHeadTags = headMetaToHeadTags(entry.headMeta, fullViewState);
    return headTagSources.length > 0 || templateHeadTags.length > 0
        ? mergeHeadTags(headTagSources, templateHeadTags)
        : [];
}

/** The markdown body of a designed error page (DL#257 TL;DR 5). */
async function markdownErrorPage(
    entry: ErrorPageEntry,
    manifest: RouteManifest,
    artifacts: ArtifactStore,
    info: ErrorInfo,
): Promise<Response> {
    const slowViewState = entry.slowCache?.slowViewState ?? {};
    const fullViewState = buildErrorViewState(info, slowViewState);
    const markdownElement: MarkdownElementModule = await artifacts.loadModule(
        entry.markdownElementPath!,
    );
    const body =
        frontmatterFromHeadTags(errorHeadTags(entry, manifest, fullViewState)) +
        (await renderMarkdownBody(markdownElement.renderMarkdown, fullViewState));
    return new Response(body, {
        status: info.status,
        headers: { 'Content-Type': MARKDOWN_CONTENT_TYPE, Vary: 'Accept' },
    });
}

async function streamErrorPage(
    entry: ErrorPageEntry,
    manifest: RouteManifest,
    artifacts: ArtifactStore,
    staticBaseUrl: string,
    info: ErrorInfo,
): Promise<Response> {
    const slowViewState = entry.slowCache?.slowViewState ?? {};
    const fullViewState = buildErrorViewState(info, slowViewState);

    const headTags = errorHeadTags(entry, manifest, fullViewState);
    const hasCustomTitle = headTags.some((t) => t.tag?.toLowerCase() === 'title');
    const titleTag = hasCustomTitle ? '' : `    <title>${info.status} Error</title>\n`;
    const preconnectTags = headTags.filter(
        (t) => t.tag === 'link' && t.attrs?.rel === 'preconnect',
    );
    const otherHeadTags = headTags.filter(
        (t) => !(t.tag === 'link' && t.attrs?.rel === 'preconnect'),
    );
    const preconnectHtml =
        preconnectTags.length > 0 ? serializeHeadTags(preconnectTags) + '\n' : '';
    const headTagsHtml = otherHeadTags.length > 0 ? serializeHeadTags(otherHeadTags) + '\n' : '';

    const headScriptsHtml = serializeScripts(entry.scripts, 'head');
    const bodyScriptsHtml = serializeScripts(entry.scripts, 'body');

    const serverElement = await artifacts.loadServerElement(entry.serverElementPath);
    const asyncPromises: Promise<string>[] = [];

    const importMap = buildImportMap(manifest.sharedManifest, staticBaseUrl);
    if (entry.routeHydratePath) {
        importMap['jay-route-hydrate'] = `${staticBaseUrl}${entry.routeHydratePath}`;
    }
    const clientBundleUrl = entry.routeClientBundlePath
        ? `${staticBaseUrl}${entry.routeClientBundlePath}`
        : '';
    const sharedPreloads = entry.sharedDeps
        ? entry.sharedDeps.map((dep) => importMap[dep]).filter(Boolean)
        : Object.values(importMap);
    const preloadUrls = clientBundleUrl ? [...sharedPreloads, clientBundleUrl] : [];
    const modulePreloads = preloadUrls
        .map((url) => `    <link rel="modulepreload" href="${url}" />`)
        .join('\n');
    const cssUrl = entry.routeCssPath ? `${staticBaseUrl}${entry.routeCssPath}` : '';
    const cssPreload = cssUrl ? `    <link rel="preload" href="${cssUrl}" as="style" />` : '';
    const cssLink = cssUrl ? `    <link rel="stylesheet" href="${cssUrl}" />` : '';
    const cssImportPreloads = (entry.cssImports ?? [])
        .map((url) => `    <link rel="preload" href="${url}" as="style" />`)
        .join('\n');

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
        async start(controller) {
            const write = (s: string) => controller.enqueue(encoder.encode(s));

            const headParts = [headTagsHtml, modulePreloads, cssLink, headScriptsHtml]
                .filter(Boolean)
                .join('\n');
            write(`<!doctype html>
<html lang="${resolveHtmlLang(entry.headMeta, fullViewState)}">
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

            write('</div>');

            const asyncScripts = (await Promise.all(asyncPromises)).filter((s) => s).join('');
            if (asyncScripts) write(asyncScripts);

            // An error page has no fast/slow split — the whole error VS hydrates as fastViewState.
            if (clientBundleUrl) {
                const clientInitData = getClientInitData();
                // DL#261: the client gets only the HTML of html-content values.
                const clientVS = serverElement.toClientViewState?.(fullViewState) ?? fullViewState;
                const initArgs = `${inlineScriptJson({})}, ${inlineScriptJson(clientVS)}, ${inlineScriptJson({})}, ${inlineScriptJson(clientInitData)}`;
                write(`
    <script type="module">
      import { init } from '${clientBundleUrl}';
      await init(${initArgs});
    </script>`);
            }
            if (bodyScriptsHtml) write('\n    ' + bodyScriptsHtml);
            write(`
  </body>
</html>`);
            controller.close();
        },
    });

    return new Response(stream, {
        status: info.status,
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            // Every error response varies on Accept: JSON clients get a JSON body (DL#265).
            Vary: 'Accept',
        },
    });
}
