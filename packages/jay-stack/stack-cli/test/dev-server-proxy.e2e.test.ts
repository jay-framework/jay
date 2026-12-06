/**
 * DL#251 V7 — a dev server reverse-proxies `/x/*` (HTTP via `addMiddleware`, WebSocket upgrades via
 * `addUpgradeHandler`) to a second `jay-stack dev` started with `JAY_DEV_SERVER_BASE=/x/`. A browser
 * loads the page through the first server; editing the second project's `.jay-html` reloads it over
 * the proxied HMR socket.
 *
 * The second server runs the built CLI (`dist/index.js`) in a child process, as a user would.
 */

// @vitest-environment node

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import express from 'express';
import { chromium, type Browser } from 'playwright';
import { mkDevServer, type DevServer } from '@jay-framework/dev-server';
import { copyFixtureProject } from './dev-server-fixture';

const CLI_ENTRY = path.resolve(__dirname, '../dist/index.js');

interface BackendServer {
    port: number;
    child: ChildProcess;
}

function startBackend(projectDir: string): Promise<BackendServer> {
    const child = spawn(process.execPath, [CLI_ENTRY, 'dev', '--path', projectDir], {
        env: { ...process.env, JAY_DEV_SERVER_BASE: '/x/' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    return new Promise((resolve, reject) => {
        let output = '';
        const onData = (chunk: Buffer) => {
            output += chunk.toString();
            const match = output.match(/Dev Server: http:\/\/localhost:(\d+)\/x\//);
            if (match) resolve({ port: Number(match[1]), child });
        };
        child.stdout!.on('data', onData);
        child.stderr!.on('data', onData);
        child.on('exit', (code) => reject(new Error(`backend exited (${code}):\n${output}`)));
    });
}

function proxyHttpTo(backendPort: number) {
    return (req: http.IncomingMessage, res: http.ServerResponse, next: () => void) => {
        if (!req.url!.startsWith('/x/')) return next();
        const upstream = http.request(
            {
                host: '127.0.0.1',
                port: backendPort,
                method: req.method,
                path: req.url,
                headers: req.headers,
            },
            (upstreamRes) => {
                res.writeHead(upstreamRes.statusCode!, upstreamRes.headers);
                upstreamRes.pipe(res);
            },
        );
        upstream.on('error', () => {
            res.statusCode = 502;
            res.end();
        });
        req.pipe(upstream);
    };
}

function proxyUpgradeTo(backendPort: number) {
    return (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
        const upstream = net.connect(backendPort, '127.0.0.1', () => {
            const headerLines: string[] = [];
            for (let i = 0; i < req.rawHeaders.length; i += 2) {
                headerLines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
            }
            upstream.write(
                `${req.method} ${req.url} HTTP/1.1\r\n${headerLines.join('\r\n')}\r\n\r\n`,
            );
            upstream.write(head);
            upstream.pipe(socket);
            socket.pipe(upstream);
        });
        upstream.on('error', () => socket.destroy());
        socket.on('error', () => upstream.destroy());
    };
}

describe('dev server behind a reverse proxy (DL#251 V7)', () => {
    let backendDir: string;
    let frontDir: string;
    let backend: BackendServer;
    let front: { port: number; httpServer: http.Server; devServer: DevServer };
    let browser: Browser;

    beforeAll(async () => {
        backendDir = copyFixtureProject('dev-server-proxy-backend');
        frontDir = copyFixtureProject('dev-server-proxy-backend');
        backend = await startBackend(backendDir);

        const app = express();
        const httpServer = http.createServer(app);
        const devServer = await mkDevServer({
            pagesRootFolder: path.join(frontDir, 'src/pages'),
            projectRootFolder: frontDir,
            jayRollupConfig: { tsConfigFilePath: path.join(frontDir, 'tsconfig.json') },
            logLevel: 'silent',
            httpServer,
        });
        app.use(devServer.server);
        devServer.service.addMiddleware(proxyHttpTo(backend.port));
        devServer.service.addUpgradeHandler('/x/', proxyUpgradeTo(backend.port) as never);
        await new Promise<void>((resolve) => httpServer.listen(0, resolve));
        front = { port: (httpServer.address() as net.AddressInfo).port, httpServer, devServer };

        browser = await chromium.launch();
    }, 90_000);

    afterAll(async () => {
        await browser?.close();
        backend?.child.kill('SIGTERM');
        if (front) {
            front.httpServer.closeAllConnections();
            await new Promise((resolve) => front.httpServer.close(resolve));
            await front.devServer.viteServer.close();
        }
        for (const dir of [backendDir, frontDir]) {
            if (dir) fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('loads /x/ through the proxy and reloads over the proxied HMR socket on a .jay-html edit', async () => {
        const page = await browser.newPage();
        const socketUrls: string[] = [];
        page.on('websocket', (ws) => socketUrls.push(ws.url().split('?')[0]));
        const navigations: string[] = [];

        await page.goto(`http://localhost:${front.port}/x/`);
        const heading = page.locator('[data-testid="v7"]');
        expect(await heading.textContent()).toEqual('Before');
        await page.waitForFunction(() => document.querySelector('[data-testid="v7"]') !== null);
        await expect
            .poll(() => socketUrls, { timeout: 10_000 })
            .toEqual([`ws://localhost:${front.port}/x/`]);

        await page.evaluate(() => ((window as any).__v7Marker = true));
        page.on('framenavigated', (frame) => navigations.push(frame.url()));
        const jayHtmlPath = path.join(backendDir, 'src/pages/page.jay-html');
        fs.writeFileSync(
            jayHtmlPath,
            fs.readFileSync(jayHtmlPath, 'utf-8').replace('>Before<', '>After<'),
        );

        await page.waitForFunction(
            () =>
                (window as any).__v7Marker === undefined &&
                document.querySelector('[data-testid="v7"]')?.textContent === 'After',
            undefined,
            { timeout: 10_000 },
        );
        expect(await page.evaluate(() => window.location.pathname)).toEqual('/x/');
        expect(navigations.length > 0).toEqual(true);
    }, 60_000);
});
