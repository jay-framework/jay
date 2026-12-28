/**
 * Page variants (DL#278): `page.<name>.jay-html` next to `page.jay-html`, served by the dev server
 * with `?_jay_page_variant=<name>`. Same route, same page.ts, same page.jay-contract.
 */

import { mkDevServer, PAGE_VARIANT_QUERY_PARAM, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'path';
import fs from 'fs';
import http from 'node:http';
import jsBeautify from 'js-beautify';
import { chromium } from 'playwright';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';

// @vitest-environment node

const FIXTURE = 'page-variants';
/** Outside the fixture, which is copied as the pages root. */
const EXPECTED_DIR = 'page-variants-expected';
const SETTLE_TIMEOUT_MS = 10000;
const TEST_TIMEOUT_MS = 40000;

interface RunningServer {
    devServer: DevServer;
    httpServer: http.Server;
    url: string;
    pagesDir: string;
}

describe('page variants (DL#278)', () => {
    describe('serving', () => {
        let server: RunningServer;
        beforeAll(async () => {
            server = await startServer();
        }, 30000);
        afterAll(async () => stopServer(server));

        it('exports the query param name', () => {
            expect(PAGE_VARIANT_QUERY_PARAM).toBe('_jay_page_variant');
        });

        it('serves page.jay-html when no variant is asked for', async () => {
            const html = await fetchText(`${server.url}/`);
            expectTargetMatchesFixture(html, 'expected-default-ssr.html');
        });

        it('serves page.b.jay-html for ?_jay_page_variant=b, slow phase resolved with the page contract', async () => {
            const html = await fetchText(`${server.url}/?_jay_page_variant=b`);
            expectTargetMatchesFixture(html, 'expected-b-ssr.html');
        });

        it('pre-renders the variant with the page contract (slow bindings resolved)', async () => {
            await fetchText(`${server.url}/?_jay_page_variant=b`);
            const preRendered = fs
                .readFileSync(
                    path.join(server.pagesDir, 'build/dev/pre-rendered/index/page.b.jay-html'),
                    'utf-8',
                )
                .split(server.pagesDir)
                .join('<pages>');
            const fixturePath = path.join(
                __dirname,
                EXPECTED_DIR,
                'expected-b-pre-rendered.jay-html',
            );
            if (process.env.UPDATE_FIXTURES === '1') fs.writeFileSync(fixturePath, preRendered);
            expect(preRendered).toEqual(fs.readFileSync(fixturePath, 'utf-8'));
        });

        it('removes the variant param from props.query', async () => {
            const html = await fetchText(`${server.url}/?_jay_page_variant=b&color=red`);
            expect(queryTextOf(html)).toBe('keys:color');
        });

        it('keeps each design when requests alternate between default and variant', async () => {
            for (let round = 0; round < 2; round++) {
                expect(designOf(await fetchText(`${server.url}/`))).toBe('default-design');
                expect(designOf(await fetchText(`${server.url}/?_jay_page_variant=b`))).toBe(
                    'variant-b',
                );
            }
        });

        it('returns 404 naming the existing variants for an unknown variant', async () => {
            const response = await fetch(`${server.url}/?_jay_page_variant=zzz`);
            expect(response.status).toBe(404);
            expect(await response.text()).toMatch(/Available variants: b\b/);
        });

        it('links the variant to its own markdown twin', async () => {
            const defaultResponse = await fetch(`${server.url}/`);
            const variantResponse = await fetch(`${server.url}/?_jay_page_variant=b`);
            expect(markdownLinkOf(defaultResponse)).toBe('/index.md');
            expect(markdownLinkOf(variantResponse)).toBe('/index.md?_jay_page_variant=b');
        });

        it('returns 404 for a variant name outside the grammar', async () => {
            const response = await fetch(`${server.url}/?_jay_page_variant=..%2Fpage`);
            expect(response.status).toBe(404);
        });

        it('renders the variant frozen when combined with _jay_freeze', async () => {
            const entry = await server.devServer.freezeStore!.save('/', {
                title: 'Frozen Title',
                queryKeys: 'frozen',
                count: 9,
            });
            const html = await fetchText(
                `${server.url}/?_jay_freeze=${entry.id}&_jay_page_variant=b`,
            );
            expect(designOf(html)).toBe('variant-b');
        });

        it('reports page variants in listRoutes()', () => {
            const [route] = server.devServer.service.listRoutes();
            expect(route.pageVariants).toEqual([
                { name: 'b', jayHtmlPath: path.join(server.pagesDir, 'page.b.jay-html') },
            ]);
        });

        it(
            'hydrates the variant and runs the shared page.ts interactive phase',
            async () => {
                const browser = await chromium.launch();
                try {
                    const page = await browser.newPage();
                    const hydrationWarnings: string[] = [];
                    page.on('console', (msg) => {
                        if (msg.text().startsWith('[jay hydration]'))
                            hydrationWarnings.push(msg.text());
                    });
                    await page.goto(`${server.url}/?_jay_page_variant=b`);
                    await page.waitForFunction(() => Boolean((window as any).__jay?.automation), {
                        timeout: 5000,
                    });
                    await page.click('.variant-b button');
                    await vi.waitFor(async () =>
                        expect(await page.textContent('.variant-b .count')).toBe('6'),
                    );
                    expect(hydrationWarnings).toEqual([]);
                } finally {
                    await browser.close();
                }
            },
            TEST_TIMEOUT_MS,
        );
    });

    describe('file changes', () => {
        let server: RunningServer | undefined;
        afterEach(async () => {
            if (server) await stopServer(server);
            server = undefined;
        });

        it(
            'lists a variant created after startup',
            async () => {
                server = await startServer();
                fs.copyFileSync(
                    path.join(server.pagesDir, 'page.b.jay-html'),
                    path.join(server.pagesDir, 'page.c.jay-html'),
                );
                const [route] = server.devServer.service.listRoutes();
                expect(route.pageVariants).toEqual([
                    { name: 'b', jayHtmlPath: path.join(server.pagesDir, 'page.b.jay-html') },
                    { name: 'c', jayHtmlPath: path.join(server.pagesDir, 'page.c.jay-html') },
                ]);
                expect(designOf(await fetchText(`${server.url}/?_jay_page_variant=c`))).toBe(
                    'variant-b',
                );
            },
            TEST_TIMEOUT_MS,
        );

        it(
            'invalidates the variant slow render when page.ts changes',
            async () => {
                server = await startServer();
                const variantUrl = `${server.url}/?_jay_page_variant=b`;
                expect(headingOf(await fetchText(variantUrl), 'h2')).toBe('Variant Title');

                const pageTs = path.join(server.pagesDir, 'page.ts');
                fs.writeFileSync(
                    pageTs,
                    fs.readFileSync(pageTs, 'utf-8').replace('Variant Title', 'Changed Title'),
                );
                await eventually(async () =>
                    expect(headingOf(await fetchText(variantUrl), 'h2')).toBe('Changed Title'),
                );
            },
            TEST_TIMEOUT_MS,
        );

        it(
            'serves the selected variant as the default after the agent renames the files',
            async () => {
                server = await startServer();
                expect(designOf(await fetchText(`${server.url}/`))).toBe('default-design');

                const dir = server.pagesDir;
                fs.renameSync(path.join(dir, 'page.jay-html'), path.join(dir, 'page.a.jay-html'));
                fs.renameSync(path.join(dir, 'page.b.jay-html'), path.join(dir, 'page.jay-html'));

                await eventually(async () => {
                    expect(designOf(await fetchText(`${server!.url}/`))).toBe('variant-b');
                    expect(designOf(await fetchText(`${server!.url}/?_jay_page_variant=a`))).toBe(
                        'default-design',
                    );
                });
                const [route] = server.devServer.service.listRoutes();
                expect(route.pageVariants).toEqual([
                    { name: 'a', jayHtmlPath: path.join(dir, 'page.a.jay-html') },
                ]);
            },
            TEST_TIMEOUT_MS,
        );
    });
});

async function startServer(): Promise<RunningServer> {
    const pagesDir = fs.mkdtempSync(path.join(__dirname, 'tmp-page-variants-'));
    fs.cpSync(path.resolve(__dirname, FIXTURE), pagesDir, { recursive: true });
    const express = await import('express');
    const app = express.default();
    const httpServer = http.createServer(app);
    const devServer = await mkDevServer({
        pagesRootFolder: pagesDir,
        projectRootFolder: pagesDir,
        jayRollupConfig: {
            tsConfigFilePath: path.join(pagesDir, 'tsconfig.json'),
        } as JayRollupConfig,
        httpServer,
    });
    for (const route of devServer.routes) app.get(route.path, route.handler);
    app.use(devServer.viteServer.middlewares);
    httpServer.listen(0);
    await new Promise<void>((resolve) => httpServer.on('listening', resolve));
    const address = httpServer.address();
    const port = typeof address === 'object' && address ? address.port : 3000;
    return { devServer, httpServer, url: `http://localhost:${port}`, pagesDir };
}

async function stopServer(server: RunningServer): Promise<void> {
    // Vite first: it ends the HMR sockets, which `httpServer.close` would wait for.
    await server.devServer.viteServer.close();
    server.httpServer.closeAllConnections();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    clearServerElementCache();
    fs.rmSync(server.pagesDir, { recursive: true, force: true });
}

function eventually(assertion: () => Promise<void>): Promise<void> {
    return vi.waitFor(assertion, { timeout: SETTLE_TIMEOUT_MS, interval: 200 });
}

async function fetchText(url: string): Promise<string> {
    return (await fetch(url)).text();
}

/** Normalized inner HTML of `<div id="target">`, one element per line. */
function targetOf(html: string): string {
    const match = html.match(/<div id="target">([\s\S]*?)<\/div>\s*\n?\s*<script/);
    return normalizeHtml(match?.[1] ?? '');
}

function normalizeHtml(html: string): string {
    return jsBeautify.html(
        html
            .split('\n')
            .map((l) => l.trim())
            .join(' '),
        { indent_size: 2, inline: [] },
    );
}

/** Compare the page's `#target` SSR with a fixture; `UPDATE_FIXTURES=1` rewrites the fixture. */
function expectTargetMatchesFixture(html: string, fileName: string): void {
    const fixturePath = path.join(__dirname, EXPECTED_DIR, fileName);
    const actual = targetOf(html);
    if (process.env.UPDATE_FIXTURES === '1') fs.writeFileSync(fixturePath, actual);
    expect(actual).toEqual(normalizeHtml(fs.readFileSync(fixturePath, 'utf-8')));
}

/** Which design rendered: the class on the page's top-level wrapper. */
function designOf(html: string): string | undefined {
    return html.match(/class="(default-design|variant-b)"/)?.[1];
}

/** The `rel="alternate"; type="text/markdown"` target in the response's `Link` header. */
function markdownLinkOf(response: Response): string | undefined {
    return response.headers
        .get('link')
        ?.match(/<([^>]*)>;\s*rel="alternate";\s*type="text\/markdown"/)?.[1];
}

function queryTextOf(html: string): string | undefined {
    return html.match(/class="query"[^>]*>([^<]*)</)?.[1];
}

function headingOf(html: string, tag: string): string | undefined {
    return html.match(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`))?.[1];
}
