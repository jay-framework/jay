/**
 * Dev extension hooks and the dev base guard (DL#263).
 *
 * - Extension middlewares run before every Vite middleware (installed from a `configureServer`
 *   pre-hook), so they see the raw `req.url` including the dev base.
 * - Upgrade handlers are dispatched from one listener prepended to the shared HTTP server.
 * - Both are preceded by Vite's own request checks (`#` in URL, host rule), applied here first.
 * - Outside the dev base, HTTP requests get 404 (the slash-less base redirects to the base).
 */

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin, ViteDevServer } from 'vite';
import { getLogger } from '@jay-framework/logger';
import { isDevHostAllowed, type DevAllowedHosts } from './dev-host-check';

export type DevMiddleware = (
    req: IncomingMessage,
    res: ServerResponse,
    next: (err?: unknown) => void,
) => void | Promise<void>;

export type DevUpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;

interface UpgradeRegistration {
    pathPrefix: string;
    handler: DevUpgradeHandler;
}

const NO_SHARED_HTTP_SERVER =
    'addUpgradeHandler needs the dev server to be created with options.httpServer; upgrades are not available on a standalone HMR port';

export class DevExtensions {
    private middlewares: DevMiddleware[] = [];
    private upgradeHandlers: UpgradeRegistration[] = [];
    private vite?: ViteDevServer;

    private readonly base: string;

    constructor(
        base: string,
        private readonly httpServer?: Server,
    ) {
        this.base = base.endsWith('/') ? base : base + '/';
        if (httpServer) httpServer.prependListener('upgrade', this.createUpgradeDispatcher());
    }

    /** Vite plugin placing the request checks, the extension dispatcher and the base guard first. */
    vitePlugin(): Plugin {
        return {
            name: 'jay-dev-extensions',
            configureServer: (server) => {
                this.vite = server;
                server.middlewares.use(this.checkDevRequest);
                server.middlewares.use(this.dispatchExtensionMiddlewares);
                if (this.base !== '/') server.middlewares.use(this.rejectOutsideBase);
            },
        };
    }

    addMiddleware(handler: DevMiddleware): () => void {
        const entry: DevMiddleware = (req, res, next) => handler(req, res, next);
        this.middlewares.push(entry);
        return () => {
            this.middlewares = this.middlewares.filter((m) => m !== entry);
        };
    }

    addUpgradeHandler(pathPrefix: string, handler: DevUpgradeHandler): () => void {
        if (!this.httpServer) throw new Error(NO_SHARED_HTTP_SERVER);
        this.assertValidUpgradePrefix(pathPrefix);
        const entry: UpgradeRegistration = { pathPrefix, handler };
        this.upgradeHandlers.push(entry);
        return () => {
            this.upgradeHandlers = this.upgradeHandlers.filter((u) => u !== entry);
        };
    }

    private assertValidUpgradePrefix(pathPrefix: string): void {
        if (!pathPrefix.startsWith('/') || !pathPrefix.endsWith('/')) {
            throw new Error(
                `addUpgradeHandler prefix "${pathPrefix}" must start and end with "/" (e.g. "/y/")`,
            );
        }
        // The Vite HMR socket lives at the base (hmr.path is unset); a prefix covering it would steal it.
        if (this.base.startsWith(pathPrefix)) {
            throw new Error(
                `addUpgradeHandler prefix "${pathPrefix}" would capture the Vite HMR socket at "${this.base}"; use a prefix outside it`,
            );
        }
        if (this.upgradeHandlers.some((u) => u.pathPrefix === pathPrefix)) {
            throw new Error(`addUpgradeHandler prefix "${pathPrefix}" is already registered`);
        }
    }

    private allowedHosts(): DevAllowedHosts {
        return this.vite?.config.server.allowedHosts ?? [];
    }

    private additionalAllowedHosts(): string[] {
        return (
            (this.vite?.config as { additionalAllowedHosts?: string[] } | undefined)
                ?.additionalAllowedHosts ?? []
        );
    }

    private isHostAllowed(host: string | undefined): boolean {
        return isDevHostAllowed(host, this.allowedHosts(), this.additionalAllowedHosts());
    }

    /** Vite's `rejectInvalidRequestMiddleware` + `hostCheckMiddleware`, applied ahead of extensions. */
    private checkDevRequest = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.url?.includes('#')) {
            res.writeHead(400);
            res.end();
            return;
        }
        const skipHostCheck = this.allowedHosts() === true || !!this.vite?.config.server.https;
        if (!skipHostCheck && !this.isHostAllowed(req.headers.host)) {
            const hostname = req.headers.host?.replace(/:\d+$/, '');
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end(`Blocked request. This host (${JSON.stringify(hostname)}) is not allowed.`);
            return;
        }
        next();
    };

    private dispatchExtensionMiddlewares = (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void,
    ) => {
        const snapshot = [...this.middlewares];
        const runAt = (index: number): void => {
            const handler = snapshot[index];
            if (!handler) return next();
            let passedOn = false;
            const fail = (error: unknown) => {
                getLogger().error(`[DevExtensions] middleware failed: ${errorMessage(error)}`);
                if (passedOn || res.headersSent) return;
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end('Internal dev extension error');
            };
            try {
                const result = handler(req, res, (err?: unknown) => {
                    passedOn = true;
                    if (err) next(err);
                    else runAt(index + 1);
                });
                if (result && typeof result.then === 'function') result.then(undefined, fail);
            } catch (error) {
                fail(error);
            }
        };
        runAt(0);
    };

    private rejectOutsideBase = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = req.url ?? '/';
        const pathname = cleanUrl(url);
        if (pathname.startsWith(this.base)) return next();
        const slashlessBase = this.base.slice(0, -1);
        if (req.method === 'GET' && pathname === slashlessBase) {
            res.writeHead(302, { Location: this.base + url.slice(slashlessBase.length) });
            res.end();
            return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end(`Not found: ${pathname} is outside the dev server base ${this.base}`);
    };

    private createUpgradeDispatcher() {
        // A named function declaration, so it is identifiable among the server's upgrade listeners.
        const extensions = this;
        return function dispatchUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
            const registration = extensions.matchUpgrade(req.url ?? '/');
            if (!registration) return;
            // Vite's HMR `shouldHandle` has no `https` exemption, and refuses a missing Host even
            // when allowedHosts is `true` — mirror both.
            if (!extensions.isHostAllowed(req.headers.host)) {
                socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
                socket.destroy();
                return;
            }
            try {
                registration.handler(req, socket, head);
            } catch (error) {
                getLogger().error(
                    `[DevExtensions] upgrade handler for ${registration.pathPrefix} failed: ${errorMessage(error)}`,
                );
                socket.destroy();
            }
        };
    }

    private matchUpgrade(url: string): UpgradeRegistration | undefined {
        const pathname = cleanUrl(url);
        return this.upgradeHandlers
            .filter((u) => pathname.startsWith(u.pathPrefix))
            .sort((a, b) => b.pathPrefix.length - a.pathPrefix.length)[0];
    }
}

function cleanUrl(url: string): string {
    return url.replace(/[?#].*$/s, '');
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
