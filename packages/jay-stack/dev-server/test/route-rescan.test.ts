/**
 * DL#283 — the dev server picks up added, changed and removed pages by itself. Real dev server with
 * the CLI's page router, real browser. The fixture has a root `[slug]` page and a plugin page.
 */

import path from 'node:path';
import fs from 'node:fs';
import { chromium, type Browser } from 'playwright';
import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import {
    eventually,
    openTab,
    quiet,
    reloadsTriggeredBy,
    ROUTE_RESCAN,
    SETUP_TIMEOUT_MS,
    startServer,
    stopServer,
    TEST_TIMEOUT_MS,
    type RunningServer,
    type Tab,
} from './page-reload-server';

// @vitest-environment node

const PROJECT_PATTERNS = ['/', '/:slug', '/broken', '/shop'];

describe('route rescan (DL#283)', () => {
    let browser: Browser;
    let server: RunningServer;
    let tabs: Tab[];

    beforeAll(async () => {
        browser = await chromium.launch();
    });
    afterAll(async () => browser.close());
    beforeEach(async () => {
        tabs = [];
        server = await startServer('/', false);
    }, SETUP_TIMEOUT_MS);
    afterEach(async () => {
        await Promise.all(tabs.map((tab) => tab.page.close()));
        await stopServer(server);
    }, SETUP_TIMEOUT_MS);

    it('should list routes in priority order, plugin routes included', () => {
        expect(server.devServer.routes.map((route) => route.path)).toEqual([
            '/aiditor',
            '/broken',
            '/shop',
            '/:slug',
            '/',
        ]);
    });

    it(
        'should serve an added page over an existing [slug], and reload every project tab',
        async () => {
            const about = await open('about');
            const root = await open('');
            const plugin = await open('aiditor');
            expect([await heading(about), await heading(plugin)]).toEqual(['Slug', 'Editor']);

            addPage('about', 'About');

            await eventually(async () => expect(await heading(about)).toBe('About'));
            await eventually(() => expect(root.loads).toBe(2));
            await quiet();
            expect([about.loads, root.loads, plugin.loads]).toEqual([2, 2, 1]);
            expect(rescanReloads()).toEqual([[...PROJECT_PATTERNS, '/about'].sort()]);
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should return 404 for a removed page folder, and reload its tab once',
        async () => {
            fs.mkdirSync(path.join(pagesDir(), 'docs'));
            addPage('docs/intro', 'Intro');
            const variant = path.join(pagesDir(), 'docs/intro/page.b.jay-html');
            fs.writeFileSync(variant, pageSource('Intro B'));
            await eventually(async () => expect(await statusOf('docs/intro')).toBe(200));
            await quiet();
            const tab = await open('docs/intro');
            server.sentReloads.length = 0;

            fs.rmSync(path.join(pagesDir(), 'docs'), { recursive: true });

            await eventually(async () => expect(await heading(tab)).toBe('Not Found'));
            await quiet();
            expect(tab.loads).toBe(2);
            expect(await statusOf('docs/intro')).toBe(404);
            expect(rescanReloads()).toEqual([[...PROJECT_PATTERNS, '/docs/intro'].sort()]);
        },
        TEST_TIMEOUT_MS,
    );

    // Vite reloaded every tab by itself when a page in its module graph was removed: the page's own
    // tab landed on a 500 before the rescan, and the plugin page reloaded too.
    it(
        'should leave the plugin tab alone when a served page with a page.ts is removed',
        async () => {
            const shop = await open('shop');
            const plugin = await open('aiditor');
            await quiet();

            fs.rmSync(path.join(pagesDir(), 'shop'), { recursive: true });

            // The root [slug] page takes over the URL.
            await eventually(async () => expect(await heading(shop)).toBe('Slug'));
            await quiet();
            expect([shop.loads, plugin.loads]).toEqual([2, 1]);
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should run a page.ts written after its page.jay-html',
        async () => {
            addPage('late', 'Late');
            await eventually(async () => expect(await headingAt('late')).toBe('Late'));

            fs.writeFileSync(
                path.join(pagesDir(), 'late/page.ts'),
                fs.readFileSync(path.join(pagesDir(), 'broken/page.ts')),
            );

            // The copied component throws, so an error shows that it ran.
            await eventually(async () => expect(await statusOf('late')).toBe(500));
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should reload only the page itself when its file is deleted and recreated',
        async () => {
            const page = path.join(pagesDir(), 'shop/page.jay-html');
            const { watcher } = server.devServer.viteServer;

            // As macOS reports a quick replace; Linux folds it into one `change` (DL#251).
            watcher.emit('unlink', page);
            watcher.emit('add', page);

            await eventually(() => expect(reloadsTriggeredBy(server, page)).toEqual([['/shop']]));
            await quiet();
            expect(reloadsTriggeredBy(server, page, ROUTE_RESCAN)).toEqual([['/shop']]);
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should serve a project page added over a plugin page, and the plugin page once it is removed',
        async () => {
            const tab = await open('aiditor');
            addPage('aiditor', 'Override');
            await eventually(async () => expect(await heading(tab)).toBe('Override'));

            fs.rmSync(path.join(pagesDir(), 'aiditor'), { recursive: true });
            await eventually(async () => expect(await heading(tab)).toBe('Editor'));
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should reload every project tab when refreshRoutes() runs before the watcher',
        async () => {
            const tab = await open('about');
            addPage('about', 'About');

            const routes = await server.devServer.service.refreshRoutes();

            expect(routes.map((route) => route.path)).toEqual([
                '/about',
                '/aiditor',
                '/broken',
                '/shop',
                '/:slug',
                '/',
            ]);
            expect(await headingAt('about')).toBe('About');
            await eventually(async () => expect(await heading(tab)).toBe('About'));
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should pick up error pages added and removed, and recover a tab showing the 404 page',
        async () => {
            const notFound = path.join(pagesDir(), '404');
            const source = fs.readFileSync(path.join(notFound, 'page.jay-html'));
            fs.rmSync(notFound, { recursive: true });
            await eventually(async () => expect(await headingAt('no/such')).toBeUndefined());
            expect(await statusOf('no/such')).toBe(404);
            await eventually(() => expect(rescanReloads()).toEqual([['/_errors/404']]));

            fs.mkdirSync(notFound);
            fs.writeFileSync(path.join(notFound, 'page.jay-html'), source);
            await eventually(async () => expect(await headingAt('no/such')).toBe('Not Found'));
            await quiet();
            expect(rescanReloads()).toEqual([['/_errors/404'], ['/_errors/404']]);

            const tab = await open('no/such');
            fs.mkdirSync(path.join(pagesDir(), 'no'));
            addPage('no/such', 'Found');
            await eventually(async () => expect(await heading(tab)).toBe('Found'));
        },
        TEST_TIMEOUT_MS,
    );

    function pagesDir(): string {
        return path.join(server.projectDir, 'src/pages');
    }

    function pageSource(title: string): string {
        const slug = fs.readFileSync(path.join(pagesDir(), '[slug]/page.jay-html'), 'utf-8');
        return slug.replace('Slug', title);
    }

    function writePage(route: string, title: string): void {
        fs.writeFileSync(path.join(pagesDir(), route, 'page.jay-html'), pageSource(title));
    }

    function addPage(route: string, title: string): void {
        fs.mkdirSync(path.join(pagesDir(), route));
        writePage(route, title);
    }

    async function open(route: string): Promise<Tab> {
        const tab = await openTab(browser, server.baseUrl + route);
        tabs.push(tab);
        return tab;
    }

    function heading(tab: Tab): Promise<string | null> {
        return tab.page.textContent('h1');
    }

    async function headingAt(route: string): Promise<string | undefined> {
        const html = await (await fetch(server.baseUrl + route)).text();
        return html.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1];
    }

    async function statusOf(route: string): Promise<number> {
        const response = await fetch(server.baseUrl + route);
        await response.text();
        return response.status;
    }

    function rescanReloads(): string[][] {
        return reloadsTriggeredBy(server, ROUTE_RESCAN);
    }
});
