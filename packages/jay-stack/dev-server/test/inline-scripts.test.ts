/**
 * DL#280 — each view of a page runs its own inline script. Vite serves inline scripts as html-proxy
 * modules keyed by path and position, so the live page, its frozen view and its variants (same path,
 * different query) used to share them: a frozen page opened after its live page was hydrated with
 * live data, and views loading together could swap scripts.
 */

import { mkDevServer, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import express from 'express';
import { chromium } from 'playwright';
import { describe, it, expect, afterEach, beforeEach } from 'vitest';

// @vitest-environment node

const FIXTURE_DIR = path.resolve(__dirname, 'page-variants');
const TEST_TIMEOUT_MS = 30000;
const HYDRATION_SETTLE_MS = 500;
const FROZEN_STATE = { title: 'Frozen Title', queryKeys: 'frozen', count: 9 };

interface RunningServer {
    devServer: DevServer;
    httpServer: http.Server;
    url: string;
    projectDir: string;
}

describe('inline scripts of pages at one path (DL#280)', () => {
    let server: RunningServer;
    let frozenUrl: string;

    beforeEach(async () => {
        server = await startServer();
        const freeze = await server.devServer.freezeStore!.save('/', FROZEN_STATE);
        frozenUrl = `${server.url}/?_jay_freeze=${freeze.id}`;
    }, TEST_TIMEOUT_MS);
    afterEach(async () => stopServer(server), TEST_TIMEOUT_MS);

    it(
        'should keep the frozen state when the live page was opened first',
        async () => {
            const browser = await chromium.launch();
            try {
                const live = await browser.newPage();
                await live.goto(server.url);
                await live.waitForFunction(() => Boolean((window as any).__jay?.automation));

                const frozen = await browser.newPage();
                const hydrationWarnings: string[] = [];
                frozen.on('console', (message) => {
                    if (message.text().startsWith('[jay hydration]'))
                        hydrationWarnings.push(message.text());
                });
                await frozen.goto(frozenUrl);
                await new Promise((resolve) => setTimeout(resolve, HYDRATION_SETTLE_MS));

                expect(await frozen.textContent('.count')).toBe('Count: 9');
                expect(hydrationWarnings).toEqual([]);
            } finally {
                await browser.close();
            }
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should serve each view its own script when all are rendered before any script is requested',
        async () => {
            const urls = [server.url, `${server.url}/?_jay_page_variant=b`, frozenUrl];
            const alone: string[] = [];
            for (const url of urls) alone.push(await scriptsOf(server, await fetchText(url)));

            const pages: string[] = [];
            for (const url of urls) pages.push(await fetchText(url));
            const together = await Promise.all(pages.map((html) => scriptsOf(server, html)));

            expect(together).toEqual(alone);
            expect(new Set(together).size).toBe(urls.length);
        },
        TEST_TIMEOUT_MS,
    );
});

async function fetchText(url: string): Promise<string> {
    return (await fetch(url)).text();
}

async function scriptsOf(server: RunningServer, html: string): Promise<string> {
    const sources = [...html.matchAll(/src="([^"]*html-proxy[^"]*)"/g)].map(([, src]) => src);
    const scripts = sources.map((src) => fetchText(server.url + src.replace(/&amp;/g, '&')));
    return (await Promise.all(scripts)).join('\n');
}

async function startServer(): Promise<RunningServer> {
    // The copy sits next to the fixture so its tsconfig and workspace packages still resolve.
    const projectDir = fs.mkdtempSync(path.join(__dirname, 'tmp-inline-scripts-'));
    fs.cpSync(FIXTURE_DIR, projectDir, {
        recursive: true,
        filter: (source) => !['build', 'node_modules'].includes(path.basename(source)),
    });
    const app = express();
    const httpServer = http.createServer(app);
    const devServer = await mkDevServer({
        pagesRootFolder: projectDir,
        projectRootFolder: projectDir,
        jayRollupConfig: {
            tsConfigFilePath: path.join(projectDir, 'tsconfig.json'),
        } as JayRollupConfig,
        httpServer,
    });
    app.use(devServer.server);
    for (const route of devServer.routes) app.get(route.path, route.handler);
    httpServer.listen(0);
    await new Promise<void>((resolve) => httpServer.on('listening', resolve));
    const { port } = httpServer.address() as net.AddressInfo;
    return { devServer, httpServer, url: `http://localhost:${port}`, projectDir };
}

async function stopServer(server: RunningServer): Promise<void> {
    await server.devServer.viteServer.close();
    server.httpServer.closeAllConnections();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    clearServerElementCache();
    fs.rmSync(server.projectDir, { recursive: true, force: true });
}
