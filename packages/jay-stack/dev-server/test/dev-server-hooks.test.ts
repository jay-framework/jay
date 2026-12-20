/**
 * DL#276 — dev-only middleware and upgrade hooks on DevServerService.
 * Unit tests drive createDevServerHooks directly; integration tests use a real mkDevServer
 * mounted the way stack-cli mounts it, to pin the ordering against Vite.
 */

import { mkDevServer, type DevServer } from '../lib';
import { createDevServerHooks } from '../lib/dev-server-hooks';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import type { Connect } from 'vite';
import express from 'express';
import { describe, it, expect, afterEach, vi } from 'vitest';

// @vitest-environment node

const FIXTURE_DIR = path.resolve(__dirname, 'fixtures/dev-server-hooks/hooks-page');

describe('createDevServerHooks', () => {
    describe('HMR overlap rule', () => {
        it.each([
            ['/', '/_x/'],
            ['/', '/_x'],
            ['/_t/', '/_t/x/'],
        ])('base %s accepts prefix %s', (hmrPath, prefix) => {
            const hooks = hooksFor(hmrPath);
            expect(() => hooks.addUpgradeHandler(prefix, () => {})).not.toThrow();
        });

        it.each([
            ['/', '/'],
            ['/_t/', '/_t/'],
            ['/_t/', '/_t'],
            ['/_t/', '/'],
        ])('base %s rejects prefix %s', (hmrPath, prefix) => {
            const hooks = hooksFor(hmrPath);
            expect(() => hooks.addUpgradeHandler(prefix, () => {})).toThrow(
                `addUpgradeHandler: prefix "${prefix}" would capture the dev server's HMR path "${hmrPath}" — the prefix must not be the HMR path or a parent of it (a path under it, like "${hmrPath}x/", is fine)`,
            );
        });
    });

    it('throws on addUpgradeHandler without an httpServer', () => {
        const hooks = createDevServerHooks({ middlewares: fakeConnect(), hmrPath: '/' });
        expect(() => hooks.addUpgradeHandler('/_x/', () => {})).toThrow(
            /upgrade hooks need the dev server's httpServer/,
        );
    });

    it('prepends a single dispatcher to the Connect stack', () => {
        const connect = fakeConnect([{ route: '', handle: () => {} }]);
        const existing = connect.stack[0];
        const hooks = createDevServerHooks({ middlewares: connect, hmrPath: '/' });
        hooks.addMiddleware((_req, _res, next) => next());
        hooks.addMiddleware((_req, _res, next) => next());
        expect(connect.stack).toHaveLength(2);
        expect(connect.stack[1]).toBe(existing);
    });

    it('runs middlewares in registration order and stops calling an unregistered one', () => {
        const connect = fakeConnect();
        const hooks = createDevServerHooks({ middlewares: connect, hmrPath: '/' });
        const calls: string[] = [];
        const unregisterFirst = hooks.addMiddleware((_req, _res, next) => {
            calls.push('first');
            next();
        });
        hooks.addMiddleware((_req, _res, next) => {
            calls.push('second');
            next();
        });

        const done = vi.fn();
        dispatchRequest(connect, done);
        unregisterFirst();
        dispatchRequest(connect, done);

        expect(calls).toEqual(['first', 'second', 'second']);
        expect(done).toHaveBeenCalledTimes(2);
        expect(done).toHaveBeenNthCalledWith(1);
    });

    it.each([
        [
            'throws',
            () => {
                throw new Error('boom');
            },
        ],
        [
            'calls next(err)',
            (_req: unknown, _res: unknown, next: (err?: unknown) => void) =>
                next(new Error('boom')),
        ],
    ])('answers 500 without passing on when a middleware %s', (_label, middleware) => {
        const connect = fakeConnect();
        const hooks = createDevServerHooks({ middlewares: connect, hmrPath: '/' });
        hooks.addMiddleware(middleware);
        const next = vi.fn();
        const res = fakeResponse();
        dispatchRequest(connect, next, res);
        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(500);
        expect(res.ended).toBe(true);
    });

    it('passes on once when a middleware calls next() twice', () => {
        const connect = fakeConnect();
        const hooks = createDevServerHooks({ middlewares: connect, hmrPath: '/' });
        hooks.addMiddleware((_req, _res, next) => {
            next();
            next();
        });
        const next = vi.fn();
        dispatchRequest(connect, next);
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('leaves the response to the rest of the chain when a middleware throws after next()', () => {
        const connect = fakeConnect();
        const hooks = createDevServerHooks({ middlewares: connect, hmrPath: '/' });
        hooks.addMiddleware((_req, _res, next) => {
            next();
            throw new Error('boom');
        });
        const next = vi.fn();
        const res = fakeResponse();
        dispatchRequest(connect, next, res);
        expect(next).toHaveBeenCalledTimes(1);
        expect(res.statusCode).toBe(200);
        expect(res.ended).toBe(false);
    });

    it('routes an upgrade to the longest matching prefix regardless of registration order', () => {
        const httpServer = http.createServer();
        const hooks = createDevServerHooks({
            middlewares: fakeConnect(),
            httpServer,
            hmrPath: '/',
        });
        const received: string[] = [];
        hooks.addUpgradeHandler('/_x/ws/', () => received.push('long'));
        hooks.addUpgradeHandler('/_x/', () => received.push('short'));

        emitUpgrade(httpServer, '/_x/ws/a');
        emitUpgrade(httpServer, '/_x/other');
        emitUpgrade(httpServer, '/_xy');

        expect(received).toEqual(['long', 'short']);
    });

    it('stops routing upgrades to an unregistered handler and leaves the socket untouched', () => {
        const httpServer = http.createServer();
        const hooks = createDevServerHooks({
            middlewares: fakeConnect(),
            httpServer,
            hmrPath: '/',
        });
        const handler = vi.fn();
        const unregister = hooks.addUpgradeHandler('/_x/', handler);
        unregister();
        const socket = emitUpgrade(httpServer, '/_x/a');
        expect(handler).not.toHaveBeenCalled();
        expect(socket.destroyed).toBe(false);
    });

    it('destroys the socket when an upgrade handler throws', () => {
        const httpServer = http.createServer();
        const hooks = createDevServerHooks({
            middlewares: fakeConnect(),
            httpServer,
            hmrPath: '/',
        });
        hooks.addUpgradeHandler('/_x/', () => {
            throw new Error('boom');
        });
        const socket = emitUpgrade(httpServer, '/_x/a');
        expect(socket.destroyed).toBe(true);
    });
});

describe('DevServerService hooks on a real dev server', () => {
    let server: RunningServer | undefined;

    afterEach(async () => {
        if (!server) return;
        await stopServer(server);
        server = undefined;
    });

    it.each([
        '/_target/@vite/client',
        '/_target/src/x.ts',
        `/_target/@fs${FIXTURE_DIR}/page.jay-html`,
    ])('answers %s from a registered middleware before Vite', async (requestPath) => {
        server = await startServer();
        server.devServer.service.addMiddleware((req, res, next) => {
            if (!req.url?.startsWith('/_target/')) return next();
            res.end(`proxied ${req.url}`);
        });
        const response = await fetch(server.url + requestPath);
        expect(await response.text()).toBe(`proxied ${requestPath}`);
    });

    it('still serves unclaimed requests through Vite and the page router', async () => {
        server = await startServer();
        server.devServer.service.addMiddleware((req, res, next) =>
            req.url?.startsWith('/_target/') ? res.end('proxied') : next(),
        );
        const page = await fetch(server.url + '/');
        expect(page.status).toBe(200);
        expect((await page.text()).match(/<h1>([^<]*)<\/h1>/)?.[1]).toBe('Hooks Page');
        const viteClient = await fetch(server.url + '/@vite/client');
        expect(viteClient.status).toBe(200);
        expect(viteClient.headers.get('content-type')).toMatch(/javascript/);
    });

    it('turns a throwing middleware into an error response and keeps serving', async () => {
        server = await startServer();
        server.devServer.service.addMiddleware((req, _res, next) => {
            if (req.url === '/_boom') throw new Error('boom');
            next();
        });
        expect((await fetch(server.url + '/_boom')).status).toBe(500);
        expect((await fetch(server.url + '/')).status).toBe(200);
    });

    it('hands a vite-hmr upgrade on a claimed prefix to the handler, and keeps the host HMR socket', async () => {
        server = await startServer();
        const handed: Duplex[] = [];
        server.devServer.service.addUpgradeHandler('/_x/', (_req, socket) => {
            handed.push(socket);
            socket.write(
                'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
            );
        });

        const claimed = await rawUpgrade(server.port, '/_x/?token=t');
        expect(claimed.statusLine).toBe('HTTP/1.1 101 Switching Protocols');
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(handed).toHaveLength(1);
        expect(claimed.socket.destroyed).toBe(false);
        expect(handed[0].destroyed).toBe(false);
        claimed.socket.destroy();
        handed[0].destroy();

        const token = server.devServer.viteServer.config.webSocketToken;
        const host = await rawUpgrade(server.port, `/?token=${token}`);
        expect(host.statusLine).toBe('HTTP/1.1 101 Switching Protocols');
        host.socket.destroy();
    });
});

interface RunningServer {
    devServer: DevServer;
    httpServer: http.Server;
    url: string;
    port: number;
}

/** Mounts the dev server the way stack-cli does: `app.use(server)` then the page routes. */
async function startServer(): Promise<RunningServer> {
    const app = express();
    const httpServer = http.createServer(app);
    const devServer = await mkDevServer({
        pagesRootFolder: FIXTURE_DIR,
        projectRootFolder: FIXTURE_DIR,
        jayRollupConfig: {
            tsConfigFilePath: path.resolve(__dirname, '../../../tsconfig.json'),
        } as JayRollupConfig,
        httpServer,
    });
    app.use(devServer.server);
    for (const route of devServer.routes) app.get(route.path, route.handler);
    httpServer.listen(0);
    await new Promise<void>((resolve) => httpServer.on('listening', resolve));
    const port = (httpServer.address() as net.AddressInfo).port;
    return { devServer, httpServer, url: `http://localhost:${port}`, port };
}

async function stopServer(server: RunningServer): Promise<void> {
    await server.devServer.viteServer.close();
    server.httpServer.closeAllConnections();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    clearServerElementCache();
}

function hooksFor(hmrPath: string) {
    return createDevServerHooks({
        middlewares: fakeConnect(),
        httpServer: http.createServer(),
        hmrPath,
    });
}

function fakeConnect(stack: Connect.ServerStackItem[] = []): Connect.Server {
    return { stack } as unknown as Connect.Server;
}

function dispatchRequest(
    connect: Connect.Server,
    next: (err?: unknown) => void,
    res: http.ServerResponse = fakeResponse(),
): void {
    const dispatcher = connect.stack[0].handle as Connect.NextHandleFunction;
    dispatcher({ url: '/' } as Connect.IncomingMessage, res, next);
}

function fakeResponse(): http.ServerResponse & { ended: boolean } {
    const res = {
        statusCode: 200,
        headersSent: false,
        ended: false,
        end: () => (res.ended = true),
    };
    return res as unknown as http.ServerResponse & { ended: boolean };
}

function emitUpgrade(httpServer: http.Server, url: string): net.Socket {
    const socket = new net.Socket();
    httpServer.emit('upgrade', { url, headers: {} }, socket, Buffer.alloc(0));
    return socket;
}

/** Sends a raw `vite-hmr` WebSocket upgrade and resolves with the first response line. */
function rawUpgrade(
    port: number,
    urlPath: string,
): Promise<{ statusLine: string; socket: net.Socket }> {
    return new Promise((resolve, reject) => {
        const socket = net.connect(port, 'localhost', () => {
            socket.write(
                [
                    `GET ${urlPath} HTTP/1.1`,
                    `Host: localhost:${port}`,
                    'Upgrade: websocket',
                    'Connection: Upgrade',
                    'Sec-WebSocket-Version: 13',
                    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
                    'Sec-WebSocket-Protocol: vite-hmr',
                    '',
                    '',
                ].join('\r\n'),
            );
        });
        socket.once('data', (chunk) =>
            resolve({ statusLine: chunk.toString().split('\r\n')[0], socket }),
        );
        socket.once('error', reject);
    });
}
