/**
 * DL#280 — targeted page reload by route pattern. A changed file sends one `jay:page-reload` with
 * the patterns of the routes it affects; each open tab reloads only if its own pattern is listed
 * (error pages reload on every event). Real dev server, real browser, several tabs open at once.
 */

import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import {
    closeTabs,
    edit,
    eventually,
    headingsOf,
    loadsOf,
    openTab,
    quiet,
    reloadedSince,
    reloadsTriggeredBy,
    SETUP_TIMEOUT_MS,
    startServer,
    stopServer,
    TEST_TIMEOUT_MS,
    touch,
    type RunningServer,
    type Tab,
} from './page-reload-server';

// @vitest-environment node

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
                server.sentReloads.length = 0;

                touch(server, file);

                // An open error page reloads on every event.
                const expected = [...reloaded, NOT_FOUND].sort();
                await eventually(() => expect(reloadedSince(before, tabs)).toEqual(expected));
                await quiet();
                expect(reloadedSince(before, tabs)).toEqual(expected);
                expect(reloadsTriggeredBy(server, path.join(server.projectDir, file))).toEqual([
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
