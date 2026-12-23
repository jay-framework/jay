/**
 * DL#280 — targeted page reload by route pattern. A changed file sends one `jay:page-reload` with
 * the patterns of the routes it affects; each open tab reloads only if its own pattern is listed
 * (error pages reload on every event). Real dev server, real browser, several tabs open at once.
 */

import { mkDevServer, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import express from 'express';
import { chromium, type Browser, type Page } from 'playwright';
import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';

// @vitest-environment node

const FIXTURE_DIR = path.resolve(__dirname, 'fixtures/page-reload');
const SETTLE_TIMEOUT_MS = 10000;
const TEST_TIMEOUT_MS = 30000;
const SETUP_TIMEOUT_MS = 60000;
/** Time for an unexpected reload to show up once the expected ones have landed. */
const QUIET_MS = 500;

interface RunningServer {
    devServer: DevServer;
    httpServer: http.Server;
    baseUrl: string;
    projectDir: string;
    sentRoutePatterns: string[][];
}

/** `loads` counts Vite client connections: one per page load, so a reload adds one. */
interface Tab {
    page: Page;
    loads: number;
}

const ROOT = 'root';
const SLUG = 'slug';
const FROZEN_SLUG = 'frozen slug';
const SHOP = 'shop';
const SHOP_B = 'shop variant b';
const PLUGIN = 'plugin';
const NOT_FOUND = 'not found';

const EDITS: [file: string, patterns: string[], reloaded: string[]][] = [
    ['src/pages/page.jay-html', ['/'], [ROOT]],
    ['src/pages/[slug]/page.jay-html', ['/:slug'], [SLUG, FROZEN_SLUG]],
    ['src/pages/shop/page.jay-html', ['/shop'], [SHOP, SHOP_B]],
    ['src/pages/shop/page.b.jay-html', ['/shop'], [SHOP, SHOP_B]],
    ['src/pages/shop/page.ts', ['/shop'], [SHOP, SHOP_B]],
    ['src/pages/shop/card.jay-contract', ['/shop'], [SHOP, SHOP_B]],
    ['src/pages/404/page.jay-html', ['/_errors/404'], []],
    ['src/styles/shared.css', ['/', '/shop'], [ROOT, SHOP, SHOP_B]],
    ['src/plugins/ed/ed/style.css', ['/aiditor'], [PLUGIN]],
];

describe('targeted page reload (DL#280)', () => {
    let browser: Browser;
    beforeAll(async () => {
        browser = await chromium.launch();
    });
    afterAll(async () => browser.close());

    describe.each([
        ['SSR', '/', false],
        ['SSR', '/_target/', false],
        ['client-only', '/', true],
    ])('%s, base %s', (_mode, base, disableSSR) => {
        let server: RunningServer;
        let tabs: Record<string, Tab>;

        beforeAll(async () => {
            server = await startServer(base, disableSSR);
            tabs = await openTabs(browser, server);
            expect(await headingsOf(tabs)).toEqual({
                [ROOT]: 'Root',
                [SLUG]: 'Slug',
                [FROZEN_SLUG]: 'Slug',
                [SHOP]: 'Shop',
                [SHOP_B]: 'Shop B',
                [PLUGIN]: 'Editor',
                [NOT_FOUND]: 'Not Found',
            });
        }, SETUP_TIMEOUT_MS);
        afterAll(async () => {
            await closeTabs(tabs);
            await stopServer(server);
        }, SETUP_TIMEOUT_MS);

        it.each(EDITS)(
            'should reload only the tabs of the affected routes when %s changes',
            async (file, patterns, reloaded) => {
                const before = loadsOf(tabs);
                server.sentRoutePatterns.length = 0;

                touch(server, file);

                // An open error page reloads on every event.
                const expected = [...reloaded, NOT_FOUND].sort();
                await eventually(() => expect(reloadedSince(before, tabs)).toEqual(expected));
                await quiet();
                expect(reloadedSince(before, tabs)).toEqual(expected);
                expect(server.sentRoutePatterns.map((sent) => [...sent].sort())).toEqual([
                    patterns,
                ]);
                expect(new URL(tabs[SHOP_B].page.url()).search).toBe('?_jay_page_variant=b');
            },
            TEST_TIMEOUT_MS,
        );
    });

    describe('page lifecycle', () => {
        let server: RunningServer;
        beforeAll(async () => {
            server = await startServer('/', false);
        }, SETUP_TIMEOUT_MS);
        afterAll(async () => stopServer(server), SETUP_TIMEOUT_MS);

        it(
            'should reload a tab showing the 5xx page once the broken page is fixed',
            async () => {
                const tab = await openTab(browser, `${server.baseUrl}broken`);
                try {
                    expect(await tab.page.textContent('h1')).toBe('Server Error');
                    edit(server, 'src/pages/broken/page.ts', (source) =>
                        source.replace('BROKEN = true', 'BROKEN = false'),
                    );
                    await eventually(async () =>
                        expect(await tab.page.textContent('h1')).toBe('Fixed'),
                    );
                } finally {
                    await tab.page.close();
                }
            },
            TEST_TIMEOUT_MS,
        );

        it(
            'should reload a page added after startup, and send nothing before it has a route',
            async () => {
                const file = 'src/pages/added/page.jay-html';
                server.sentRoutePatterns.length = 0;
                fs.mkdirSync(path.join(server.projectDir, 'src/pages/added'));
                fs.copyFileSync(
                    path.join(server.projectDir, 'src/pages/page.jay-html'),
                    path.join(server.projectDir, file),
                );
                await quiet();
                expect(server.sentRoutePatterns).toEqual([]);

                await server.devServer.service.refreshRoutes();
                touch(server, file);
                await eventually(() => expect(server.sentRoutePatterns).toEqual([['/added']]));
            },
            TEST_TIMEOUT_MS,
        );
    });
});

async function openTabs(browser: Browser, server: RunningServer): Promise<Record<string, Tab>> {
    const { baseUrl } = server;
    const freeze = await server.devServer.freezeStore!.save('/foo', {}, '/:slug');
    const urls: Record<string, string> = {
        [ROOT]: baseUrl,
        [SLUG]: `${baseUrl}foo`,
        [FROZEN_SLUG]: `${baseUrl}foo?_jay_freeze=${freeze.id}`,
        [SHOP]: `${baseUrl}shop`,
        [SHOP_B]: `${baseUrl}shop?_jay_page_variant=b`,
        [PLUGIN]: `${baseUrl}aiditor`,
        [NOT_FOUND]: `${baseUrl}no/such/page`,
    };
    const tabs: Record<string, Tab> = {};
    for (const [name, url] of Object.entries(urls)) tabs[name] = await openTab(browser, url);
    await quiet();
    return tabs;
}

async function headingsOf(tabs: Record<string, Tab>): Promise<Record<string, string | null>> {
    const entries = Object.entries(tabs).map(async ([name, tab]) => [
        name,
        await tab.page.textContent('h1'),
    ]);
    return Object.fromEntries(await Promise.all(entries));
}

async function openTab(browser: Browser, url: string): Promise<Tab> {
    const page = await browser.newPage();
    const tab: Tab = { page, loads: 0 };
    page.on('console', (message) => {
        if (message.text() === '[vite] connected.') tab.loads++;
    });
    await page.goto(url);
    await eventually(() => expect(tab.loads).toBeGreaterThan(0));
    return tab;
}

async function closeTabs(tabs: Record<string, Tab> | undefined): Promise<void> {
    await Promise.all(Object.values(tabs ?? {}).map((tab) => tab.page.close()));
}

function loadsOf(tabs: Record<string, Tab>): Record<string, number> {
    return Object.fromEntries(Object.entries(tabs).map(([name, tab]) => [name, tab.loads]));
}

function reloadedSince(before: Record<string, number>, tabs: Record<string, Tab>): string[] {
    return Object.keys(tabs)
        .filter((name) => tabs[name].loads > before[name])
        .sort();
}

function edit(server: RunningServer, file: string, change: (source: string) => string): void {
    const filePath = path.join(server.projectDir, file);
    fs.writeFileSync(filePath, change(fs.readFileSync(filePath, 'utf-8')));
}

function touch(server: RunningServer, file: string): void {
    edit(server, file, (source) => source + '\n');
}

function eventually(assertion: () => void | Promise<void>): Promise<void> {
    return vi.waitFor(assertion, { timeout: SETTLE_TIMEOUT_MS, interval: 50 });
}

function quiet(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, QUIET_MS));
}

/** Mounts like stack-cli: Vite's Connect app, the page routes, then the 404 page. */
async function startServer(base: string, disableSSR: boolean): Promise<RunningServer> {
    // The copy sits next to the fixture so its tsconfig and workspace packages still resolve.
    const projectDir = fs.mkdtempSync(path.join(path.dirname(FIXTURE_DIR), 'tmp-page-reload-'));
    fs.cpSync(FIXTURE_DIR, projectDir, { recursive: true });
    const app = express();
    const httpServer = http.createServer(app);
    const devServer = await mkDevServer({
        publicBaseUrlPath: base,
        disableSSR,
        projectRootFolder: projectDir,
        pagesRootFolder: path.join(projectDir, 'src/pages'),
        jayRollupConfig: {
            tsConfigFilePath: path.join(projectDir, 'tsconfig.json'),
        } as JayRollupConfig,
        httpServer,
    });
    const sentRoutePatterns: string[][] = [];
    const { ws } = devServer.viteServer;
    const send = ws.send.bind(ws) as (...args: unknown[]) => void;
    ws.send = ((...args: any[]) => {
        if (args[0]?.event === 'jay:page-reload')
            sentRoutePatterns.push(args[0].data.routePatterns);
        send(...args);
    }) as typeof ws.send;

    app.use(devServer.server);
    const pageRouter = express.Router();
    // Plugin route first: registered in order, a root `[slug]` page would shadow it.
    const isPlugin = (route: { path: string }) => Number(route.path === '/aiditor');
    for (const route of [...devServer.routes].sort((a, b) => isPlugin(b) - isPlugin(a)))
        pageRouter.get(route.path, route.handler);
    app.use(pageRouter);
    app.use(devServer.errorPageHandler(404));
    httpServer.listen(0);
    await new Promise<void>((resolve) => httpServer.on('listening', resolve));
    const { port } = httpServer.address() as net.AddressInfo;
    await quiet(); // the watcher's initial scan, so an edit is reported as `change`
    const baseUrl = `http://localhost:${port}${base}`;
    return { devServer, httpServer, baseUrl, projectDir, sentRoutePatterns };
}

async function stopServer(server: RunningServer | undefined): Promise<void> {
    if (!server) return;
    await server.devServer.viteServer.close();
    server.httpServer.closeAllConnections();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    clearServerElementCache();
    fs.rmSync(server.projectDir, { recursive: true, force: true });
}
