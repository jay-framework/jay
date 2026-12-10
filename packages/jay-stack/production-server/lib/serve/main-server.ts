import http from 'node:http';
import { Readable } from 'node:stream';
import path from 'node:path';
import { getLogger } from '@jay-framework/logger';
import { FilesystemArtifactStore } from './artifact-store';
import { resolvePageRequest } from './resolve-request';
import { detectDiscoveryLinks } from './markdown';
import { InstanceRenderer } from './instance-renderer';
import { fetchPageRequest } from './fetch-page-handler';
import { renderErrorPage } from './render-error-page';
import { serviceUnavailableResponse } from './service-unavailable';
import {
    isActionRequest,
    isActionResultRequest,
    fetchActionRequest,
    fetchActionResultRequest,
    registerActionsFromManifest,
} from './fetch-action-handler';
import { fetchStaticFile } from './fetch-static-handler';
import { initializeServices } from '../shared/init-services';
import { parseCookies, prefersJson } from '@jay-framework/stack-server-runtime';

export interface MainServerOptions {
    buildRoot: string;
    version: string;
    port: number;
    publicBasePath?: string;
    serveStatic?: boolean;
    testMode?: boolean;
    /** Cap on a JSON action request body in UTF-8 bytes (DL#234; default 1 MiB) */
    actionBodyLimitBytes?: number;
    /** Long-request poll budget in ms (DL#239); absent → off */
    actionPollAfterMs?: number;
    /** Max wait (ms) for the refresh of an `expired` instance (DL#226/#240); default 2000. */
    staleWaitMs?: number;
    /** Max wait (ms) of a render-on-miss before 503 (DL#227/#240); default 8000. */
    missTimeoutMs?: number;
    /** Max concurrent slow renders (DL#227/#240); default 5. */
    slowRenderConcurrency?: number;
    /** Emit the `jay-freshness` response header (DL#226/#240); default true. */
    freshnessHeader?: boolean;
}

function toFetchRequest(req: http.IncomingMessage): Request {
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
        if (value) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    }
    const init: RequestInit = { method: req.method, headers };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        init.body = Readable.toWeb(req) as ReadableStream;
        (init as any).duplex = 'half';
    }
    return new Request(url, init);
}

export async function pipeFetchResponse(
    response: Response,
    res: http.ServerResponse,
): Promise<void> {
    const headers: Record<string, string | string[]> = {};
    response.headers.forEach((value, key) => {
        if (key !== 'set-cookie') headers[key] = value;
    });
    // Headers.forEach joins repeated Set-Cookie values; each cookie needs its own header (DL#230)
    const setCookies = response.headers.getSetCookie();
    if (setCookies.length > 0) headers['set-cookie'] = setCookies;
    res.writeHead(response.status, headers);

    if (response.body) {
        const reader = response.body.getReader();
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                res.write(value);
            }
        } finally {
            reader.releaseLock();
        }
    }
    res.end();
}

export async function startMainServer(options: MainServerOptions): Promise<void> {
    const logger = getLogger();
    const buildDir = path.join(options.buildRoot, `v${options.version}`);
    const backendDir = path.join(buildDir, 'backend');
    const frontendDir = path.join(buildDir, 'frontend');
    const artifacts = new FilesystemArtifactStore(backendDir);
    const renderer = new InstanceRenderer(artifacts, {
        concurrency: options.slowRenderConcurrency,
        missTimeoutMs: options.missTimeoutMs,
    });

    const manifest = await artifacts.readManifest();
    logger.important(
        `[Server] Loaded manifest: ${manifest.routes.length} routes, v${manifest.version}`,
    );

    await initializeServices(backendDir, process.cwd(), 'Server');

    if (manifest.actions.length > 0) {
        await registerActionsFromManifest(manifest.actions, backendDir);
    }

    const staticBaseUrl = options.publicBasePath ?? '/';
    // DL#257 — discovery files for the page `Link` header (generated at build, fixed per version).
    const discovery = detectDiscoveryLinks(options.serveStatic !== false ? frontendDir : undefined);
    const startTime = Date.now();

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url || '/', `http://${req.headers.host}`);

        try {
            if (options.testMode && url.pathname === '/_jay/health') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(
                    JSON.stringify({
                        status: 'ready',
                        port: options.port,
                        uptime: (Date.now() - startTime) / 1000,
                    }),
                );
                return;
            }

            if (options.testMode && url.pathname === '/_jay/shutdown' && req.method === 'POST') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'shutting_down' }));
                setTimeout(() => {
                    server.close();
                    process.exit(0);
                }, 100);
                return;
            }

            if (isActionResultRequest(url.pathname)) {
                const response = await fetchActionResultRequest(toFetchRequest(req), undefined, {
                    actionPollAfterMs: options.actionPollAfterMs,
                });
                await pipeFetchResponse(response, res);
                return;
            }

            if (isActionRequest(url.pathname)) {
                const fetchReq = toFetchRequest(req);
                const response = await fetchActionRequest(fetchReq, undefined, {
                    actionBodyLimitBytes: options.actionBodyLimitBytes,
                    actionPollAfterMs: options.actionPollAfterMs,
                });
                await pipeFetchResponse(response, res);
                return;
            }

            if (options.serveStatic !== false) {
                const staticResponse = await fetchStaticFile(url.pathname, frontendDir);
                if (staticResponse) {
                    await pipeFetchResponse(staticResponse, res);
                    return;
                }
            }

            const currentManifest = await artifacts.readManifest();
            const { resolved, pathname, format, errorFormat } = await resolvePageRequest(
                currentManifest,
                url.pathname,
                req.headers.accept,
                artifacts,
                renderer,
            );

            if (resolved.kind === 'redirect') {
                res.writeHead(resolved.status, { Location: resolved.location });
                res.end();
                return;
            }

            if (resolved.kind === 'unavailable') {
                // DL#227 — unknown item could not be rendered now: retryable, never cached.
                const response = serviceUnavailableResponse(
                    url.pathname,
                    resolved.retryAfterSeconds,
                    errorFormat,
                );
                await pipeFetchResponse(response, res);
                return;
            }

            if (resolved.kind === 'notFound') {
                // DL#218 — no route matched: render the 404 error page (plain-text fallback inside).
                const response = await renderErrorPage(
                    currentManifest,
                    artifacts,
                    staticBaseUrl,
                    { status: 404, url: url.pathname },
                    { format: errorFormat, discovery },
                );
                await pipeFetchResponse(response, res);
                return;
            }

            const cookies = parseCookies(req.headers.cookie);
            const pageUrl = pathname === url.pathname ? url : new URL(pathname + url.search, url);
            const response = await fetchPageRequest(
                resolved.match,
                currentManifest,
                pageUrl,
                artifacts,
                staticBaseUrl,
                cookies,
                renderer,
                {
                    actionPollAfterMs: options.actionPollAfterMs,
                    staleWaitMs: options.staleWaitMs,
                    freshnessHeader: options.freshnessHeader,
                    format,
                    errorFormat,
                    discovery,
                },
            );
            await pipeFetchResponse(response, res);
        } catch (err: any) {
            logger.error(`[Server] Error handling ${url.pathname}: ${err.message}`);
            if (err.stack) logger.error(err.stack);
            if (!res.headersSent) {
                // DL#218 — uncaught exception: render the 5xx error page (plain-text fallback inside).
                try {
                    const currentManifest = await artifacts.readManifest();
                    const response = await renderErrorPage(
                        currentManifest,
                        artifacts,
                        staticBaseUrl,
                        // DL#265 — the exception is logged above, never sent to the client.
                        { status: 500, url: url.pathname },
                        { format: prefersJson(req.headers.accept) ? 'json' : 'html' },
                    );
                    await pipeFetchResponse(response, res);
                } catch {
                    res.writeHead(500);
                    res.end('Internal Server Error');
                }
            }
        }
    });

    server.listen(options.port, () => {
        logger.important(
            `[Server] Production server listening on http://localhost:${options.port}`,
        );
        if (options.testMode) {
            logger.important(`[Server] Test mode enabled`);
            logger.important(`   Health: http://localhost:${options.port}/_jay/health`);
            logger.important(
                `   Shutdown: curl -X POST http://localhost:${options.port}/_jay/shutdown`,
            );
        }
    });
}
