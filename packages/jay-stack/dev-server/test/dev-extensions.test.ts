/**
 * DL#263 V6 — dev extension hooks (`DevServerService.addMiddleware` / `addUpgradeHandler`), the
 * pre-Vite request checks that precede them, and the outside-base guard.
 *
 * Host-check expectations are never hand-written: each row is compared with the answer of a bare
 * Vite control server configured with the same `allowedHosts` (and, for upgrades, the same base).
 */

import { mkDevServer, type DevServer } from '../lib';
import { createServer as createBareViteServer, type ViteDevServer } from 'vite';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import express from 'express';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// @vitest-environment node

const FIXTURE_DIR = path.resolve(__dirname, './simple-page');
const BASE = '/x/';

interface JayTestServer {
    port: number;
    httpServer: http.Server;
    devServer: DevServer;
    close: () => Promise<void>;
}

type AllowedHosts = string[] | true | undefined;

async function startJayServer(
    opts: { allowedHosts?: AllowedHosts; withHttpServer?: boolean } = {},
): Promise<JayTestServer> {
    const withHttpServer = opts.withHttpServer ?? true;
    const app = express();
    const httpServer = http.createServer({ requireHostHeader: false }, app);
    const buildFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'jay-dl251-'));
    const devServer = await mkDevServer({
        pagesRootFolder: FIXTURE_DIR,
        projectRootFolder: FIXTURE_DIR,
        buildFolder,
        publicBaseUrlPath: BASE,
        jayRollupConfig: {
            tsConfigFilePath: path.resolve(__dirname, '../../../tsconfig.json'),
        } as JayRollupConfig,
        logLevel: 'silent',
        httpServer: withHttpServer ? httpServer : undefined,
        allowedHosts: opts.allowedHosts,
    });
    app.use(devServer.server);
    app.use((req, res) => {
        res.status(200).type('text/plain').send(`app:${req.url}`);
    });
    // Upgraded sockets leave Node's connection tracking, so closeAllConnections misses them.
    const openSockets = new Set<net.Socket>();
    httpServer.on('connection', (socket) => {
        openSockets.add(socket);
        socket.on('close', () => openSockets.delete(socket));
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = (httpServer.address() as net.AddressInfo).port;
    return {
        port,
        httpServer,
        devServer,
        close: async () => {
            openSockets.forEach((socket) => socket.destroy());
            httpServer.closeAllConnections();
            await new Promise((resolve) => httpServer.close(resolve));
            await devServer.viteServer.close();
            fs.rmSync(buildFolder, { recursive: true, force: true });
        },
    };
}

/** A bare Vite (no jay) with the same allowedHosts and base — the source of expected answers. */
async function startControlVite(allowedHosts: AllowedHosts): Promise<{
    port: number;
    close: () => Promise<void>;
}> {
    const httpServer = http.createServer({ requireHostHeader: false });
    const vite: ViteDevServer = await createBareViteServer({
        configFile: false,
        root: fs.mkdtempSync(path.join(os.tmpdir(), 'jay-dl251-control-')),
        base: BASE,
        appType: 'custom',
        logLevel: 'silent',
        optimizeDeps: { noDiscovery: true, entries: [] },
        server: {
            middlewareMode: true,
            hmr: { server: httpServer },
            ...(allowedHosts !== undefined && { allowedHosts }),
        },
    });
    httpServer.on('request', (req, res) =>
        vite.middlewares(req, res, () => {
            res.statusCode = 200;
            res.end('passed');
        }),
    );
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    return {
        port: (httpServer.address() as net.AddressInfo).port,
        close: async () => {
            httpServer.closeAllConnections();
            await new Promise((resolve) => httpServer.close(resolve));
            await vite.close();
        },
    };
}

interface RawExchange {
    data: string;
    closed: boolean;
    socket: net.Socket;
}

/** Send raw bytes; resolve when the peer closes or after `waitMs` of no close. */
function rawExchange(port: number, request: string, waitMs = 1500): Promise<RawExchange> {
    return new Promise((resolve) => {
        const socket = net.connect(port, '127.0.0.1');
        let data = '';
        let settled = false;
        const settle = (closed: boolean) => {
            if (settled) return;
            settled = true;
            resolve({ data, closed, socket });
        };
        socket.on('data', (chunk) => (data += chunk.toString('latin1')));
        socket.on('close', () => settle(true));
        socket.on('error', () => settle(true));
        socket.write(request);
        setTimeout(() => settle(false), waitMs);
    });
}

function hostLine(host: string | null): string {
    return host === null ? '' : `Host: ${host}\r\n`;
}

function httpGet(pathAndQuery: string, host: string | null): string {
    return `GET ${pathAndQuery} HTTP/1.1\r\n${hostLine(host)}Connection: close\r\n\r\n`;
}

function upgradeRequest(
    pathAndQuery: string,
    host: string | null,
    protocol: string | null = null,
): string {
    return (
        `GET ${pathAndQuery} HTTP/1.1\r\n${hostLine(host)}` +
        'Connection: Upgrade\r\nUpgrade: websocket\r\n' +
        'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n' +
        (protocol ? `Sec-WebSocket-Protocol: ${protocol}\r\n` : '') +
        '\r\n'
    );
}

function statusOf(exchange: RawExchange): number | 'no-response' {
    const match = exchange.data.match(/^HTTP\/1\.1 (\d{3})/);
    return match ? Number(match[1]) : 'no-response';
}

async function httpStatus(port: number, pathAndQuery: string, host = 'localhost') {
    const exchange = await rawExchange(port, httpGet(pathAndQuery, host));
    return { status: statusOf(exchange), data: exchange.data };
}

function bodyOf(data: string): string {
    return data.slice(data.indexOf('\r\n\r\n') + 4);
}

function headerOf(data: string, name: string): string | undefined {
    const head = data.slice(0, data.indexOf('\r\n\r\n'));
    const line = head
        .split('\r\n')
        .find((l) => l.toLowerCase().startsWith(name.toLowerCase() + ':'));
    return line?.slice(name.length + 1).trim();
}

/** Accept the upgrade with a minimal 101 so the probe can tell "handler ran" from a refusal. */
function acceptingUpgradeHandler(calls: string[]) {
    return (req: http.IncomingMessage, socket: net.Socket) => {
        calls.push(req.url!);
        socket.end('HTTP/1.1 101 Switching Protocols\r\n\r\n');
    };
}

describe('dev extension hooks (DL#263)', () => {
    let server: JayTestServer;

    beforeAll(async () => {
        server = await startJayServer();
    });
    afterAll(async () => {
        await server.close();
    });

    describe('addMiddleware', () => {
        it('runs before Vite and the base guard, sees the raw URL, can end the response, and stops after unregister', async () => {
            const seenUrls: string[] = [];
            const unregister = server.devServer.service.addMiddleware((req, res, next) => {
                seenUrls.push(req.url!);
                if (req.url === '/outside') {
                    res.statusCode = 200;
                    res.end('extension');
                    return;
                }
                next();
            });

            const inBase = await httpStatus(server.port, '/x/hello');
            const outside = await httpStatus(server.port, '/outside');
            unregister();
            const outsideAfterUnregister = await httpStatus(server.port, '/outside');

            expect(bodyOf(inBase.data)).toEqual('app:/hello');
            expect(outside.status).toEqual(200);
            expect(bodyOf(outside.data)).toEqual('extension');
            expect(outsideAfterUnregister.status).toEqual(404);
            expect(seenUrls).toEqual(['/x/hello', '/outside']);
        });

        it('answers 500 when a middleware throws synchronously or rejects', async () => {
            const unregisterSync = server.devServer.service.addMiddleware(() => {
                throw new Error('sync boom');
            });
            const syncThrow = await httpStatus(server.port, '/x/hello');
            unregisterSync();

            const unregisterAsync = server.devServer.service.addMiddleware(async () => {
                throw new Error('async boom');
            });
            const asyncReject = await httpStatus(server.port, '/x/hello');
            unregisterAsync();

            expect([syncThrow.status, asyncReject.status]).toEqual([500, 500]);
        });

        it('does not run a middleware added while a request is already in flight', async () => {
            let releaseGate: () => void = () => {};
            const gate = new Promise<void>((resolve) => (releaseGate = resolve));
            let gateEntered: () => void = () => {};
            const entered = new Promise<void>((resolve) => (gateEntered = resolve));
            const lateCalls: string[] = [];

            const unregisterGate = server.devServer.service.addMiddleware(
                async (req, _res, next) => {
                    if (req.url === '/x/gated') {
                        gateEntered();
                        await gate;
                    }
                    next();
                },
            );
            const inFlight = httpStatus(server.port, '/x/gated');
            await entered;
            const unregisterLate = server.devServer.service.addMiddleware((req, _res, next) => {
                lateCalls.push(req.url!);
                next();
            });
            releaseGate();
            await inFlight;
            await httpStatus(server.port, '/x/after');
            unregisterGate();
            unregisterLate();

            expect(lateCalls).toEqual(['/x/after']);
        });
    });

    describe('request checks ahead of the extensions', () => {
        it('answers 400 for a URL containing #', async () => {
            const exchange = await rawExchange(server.port, httpGet('/x/a#b', 'localhost'));
            expect(statusOf(exchange)).toEqual(400);
        });

        it('answers 403 for a disallowed Host before any extension middleware runs', async () => {
            const seenUrls: string[] = [];
            const unregister = server.devServer.service.addMiddleware((req, _res, next) => {
                seenUrls.push(req.url!);
                next();
            });
            const refused = await httpStatus(server.port, '/x/hello', 'evil.example');
            unregister();

            expect(refused.status).toEqual(403);
            expect(headerOf(refused.data, 'Content-Type')).toEqual('text/plain');
            expect(seenUrls).toEqual([]);
        });
    });

    describe('outside-base guard', () => {
        it('404s outside the base and redirects the slash-less base keeping the query', async () => {
            const root = await httpStatus(server.port, '/');
            const page = await httpStatus(server.port, '/hello');
            const slashless = await httpStatus(server.port, '/x?a=1');

            expect([root.status, page.status]).toEqual([404, 404]);
            expect(headerOf(root.data, 'Content-Type')).toEqual('text/plain');
            expect(slashless.status).toEqual(302);
            expect(headerOf(slashless.data, 'Location')).toEqual('/x/?a=1');
        });
    });

    describe('addUpgradeHandler', () => {
        it('hands a matching upgrade to its handler while Vite HMR on the base still connects', async () => {
            const calls: string[] = [];
            const unregister = server.devServer.service.addUpgradeHandler(
                '/y/',
                acceptingUpgradeHandler(calls),
            );
            const handled = await rawExchange(server.port, upgradeRequest('/y/?t=1', 'localhost'));
            const hmr = await rawExchange(
                server.port,
                upgradeRequest('/x/', 'localhost', 'vite-hmr'),
                500,
            );
            hmr.socket.destroy();
            unregister();

            expect(statusOf(handled)).toEqual(101);
            expect(calls).toEqual(['/y/?t=1']);
            expect(statusOf(hmr)).toEqual(101);
        });

        it('matches prefixes by whole segments and leaves unmatched upgrades to Vite', async () => {
            const calls: string[] = [];
            const unregister = server.devServer.service.addUpgradeHandler(
                '/y/',
                acceptingUpgradeHandler(calls),
            );
            const sibling = await rawExchange(
                server.port,
                upgradeRequest('/yy/', 'localhost'),
                500,
            );
            const outsideBase = await rawExchange(
                server.port,
                upgradeRequest('/zz/', 'localhost'),
                500,
            );
            sibling.socket.destroy();
            outsideBase.socket.destroy();
            unregister();

            expect(calls).toEqual([]);
            expect([sibling.closed, outsideBase.closed]).toEqual([false, false]);
            expect([sibling.data, outsideBase.data]).toEqual(['', '']);
        });

        it('validates prefixes and supports unregister', () => {
            const service = server.devServer.service;
            const noop = () => {};
            expect(() => service.addUpgradeHandler('/', noop)).toThrow();
            expect(() => service.addUpgradeHandler('/x/', noop)).toThrow();
            expect(() => service.addUpgradeHandler('/y', noop)).toThrow();
            expect(() => service.addUpgradeHandler('y/', noop)).toThrow();

            const unregister = service.addUpgradeHandler('/y/', noop);
            expect(() => service.addUpgradeHandler('/y/', noop)).toThrow();
            unregister();
            unregister();
            const unregisterAgain = service.addUpgradeHandler('/y/', noop);
            unregisterAgain();
        });

        it('refuses a disallowed Host with exactly a 403 status line and does not call the handler', async () => {
            const calls: string[] = [];
            const unregister = server.devServer.service.addUpgradeHandler(
                '/y/',
                acceptingUpgradeHandler(calls),
            );
            const refused = await rawExchange(server.port, upgradeRequest('/y/', 'evil.example'));
            unregister();

            expect(refused.data).toEqual('HTTP/1.1 403 Forbidden\r\n\r\n');
            expect(refused.closed).toEqual(true);
            expect(calls).toEqual([]);
        });

        it('destroys only the socket of a throwing handler', async () => {
            const heldSockets: Array<{ destroy(): void }> = [];
            const unregisterHolder = server.devServer.service.addUpgradeHandler(
                '/z/',
                (_req, socket) => {
                    heldSockets.push(socket);
                },
            );
            const unregisterThrower = server.devServer.service.addUpgradeHandler('/y/', () => {
                throw new Error('upgrade boom');
            });
            const held = rawExchange(server.port, upgradeRequest('/z/', 'localhost'), 800);
            const thrown = await rawExchange(server.port, upgradeRequest('/y/', 'localhost'));
            const heldResult = await held;
            heldSockets.forEach((socket) => socket.destroy());
            heldResult.socket.destroy();
            unregisterHolder();
            unregisterThrower();

            expect(thrown.closed).toEqual(true);
            expect(heldResult.closed).toEqual(false);
        });

        it('is the first upgrade listener, ahead of Vite HMR, with no hmr.path', async () => {
            const listeners = server.httpServer.listeners('upgrade');
            expect(listeners.length).toEqual(2);
            expect(listeners[0].name).toEqual('dispatchUpgrade');
            expect(server.devServer.viteServer.config.server.hmr).toEqual(
                expect.not.objectContaining({ path: expect.anything() }),
            );

            const order: string[] = [];
            const viteListener = listeners[1] as (...args: unknown[]) => void;
            server.httpServer.removeListener('upgrade', viteListener);
            const recordingViteListener = (...args: unknown[]) => {
                order.push('vite');
                viteListener(...args);
            };
            server.httpServer.on('upgrade', recordingViteListener);
            const unregister = server.devServer.service.addUpgradeHandler('/y/', (_req, socket) => {
                order.push('jay');
                socket.destroy();
            });
            await rawExchange(server.port, upgradeRequest('/y/', 'localhost'));
            unregister();
            server.httpServer.removeListener('upgrade', recordingViteListener);
            server.httpServer.on('upgrade', viteListener);

            expect(order).toEqual(['jay', 'vite']);
        });
    });
});

describe('dev extension hooks without a shared httpServer (DL#263)', () => {
    it('addUpgradeHandler throws and addMiddleware still works', async () => {
        const server = await startJayServer({ withHttpServer: false });
        try {
            expect(() => server.devServer.service.addUpgradeHandler('/y/', () => {})).toThrow(
                'addUpgradeHandler needs the dev server to be created with options.httpServer; upgrades are not available on a standalone HMR port',
            );
            const unregister = server.devServer.service.addMiddleware((req, res, next) => {
                if (req.url !== '/outside') return next();
                res.end('extension');
            });
            const answered = await httpStatus(server.port, '/outside');
            unregister();
            expect(bodyOf(answered.data)).toEqual('extension');
        } finally {
            await server.close();
        }
    });
});

describe('dev host check matches Vite (DL#263)', () => {
    const hostRows: Array<string | null> = [
        'localhost:5173',
        '127.0.0.1:5173',
        '[::1]:5173',
        'app.localhost:5173',
        'sub.example.com',
        'example.com',
        'evil.example',
        ':5173',
        '',
        null, // missing Host header
    ];
    const settings: Array<{ name: string; allowedHosts: AllowedHosts }> = [
        { name: 'unset', allowedHosts: undefined },
        { name: "['.example.com']", allowedHosts: ['.example.com'] },
        { name: 'true', allowedHosts: true },
    ];

    describe.each(settings)('allowedHosts $name', ({ allowedHosts }) => {
        let jay: JayTestServer;
        let control: Awaited<ReturnType<typeof startControlVite>>;
        const upgradeCalls: string[] = [];

        beforeAll(async () => {
            jay = await startJayServer({ allowedHosts });
            control = await startControlVite(allowedHosts);
            jay.devServer.service.addMiddleware((req, res, next) => {
                if (req.url !== '/x/probe') return next();
                res.statusCode = 200;
                res.end('passed');
            });
            jay.devServer.service.addUpgradeHandler('/y/', acceptingUpgradeHandler(upgradeCalls));
        });
        afterAll(async () => {
            await jay.close();
            await control.close();
        });

        it.each(hostRows)('HTTP Host %j: jay refuses exactly when Vite refuses', async (host) => {
            const viteAnswer = statusOf(await rawExchange(control.port, httpGet('/x/probe', host)));
            const jayAnswer = statusOf(await rawExchange(jay.port, httpGet('/x/probe', host)));
            expect(jayAnswer === 403).toEqual(viteAnswer === 403);
        });

        it.each(hostRows)(
            'upgrade Host %j: jay refuses exactly when Vite refuses',
            async (host) => {
                const viteExchange = await rawExchange(
                    control.port,
                    upgradeRequest('/x/', host, 'vite-hmr'),
                    500,
                );
                viteExchange.socket.destroy();
                const viteAccepted = statusOf(viteExchange) === 101;
                const jayExchange = await rawExchange(jay.port, upgradeRequest('/y/', host));
                const jayAccepted = statusOf(jayExchange) === 101;
                expect(jayAccepted).toEqual(viteAccepted);
            },
        );
    });
});
