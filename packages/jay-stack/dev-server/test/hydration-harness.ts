/**
 * Hydration test harness — DL#104
 *
 * Validates SSR rendering and hydration using Playwright + fixture comparison.
 *
 * Layer 1: HTTP fetch SSR HTML → toEqual against expected-ssr.html fixture
 * Layer 2: Playwright navigates to page → waits for jay:automation-ready → validates DOM
 *
 * The fixtures are split across several `hydration-*.test.ts` files so vitest runs them in parallel
 * workers. Each file wraps its fixtures in `hydrationSuite`, which shares one browser per file.
 */

import { mkDevServer, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'path';
import fs from 'fs';
import http from 'node:http';
import { prettify } from '@jay-framework/compiler-shared';
import jsBeautify from 'js-beautify';
import { chromium, type Browser, type Page } from 'playwright';

/** Normalize HTML for stable comparison — one element per line */
function normalizeHtml(html: string): string {
    return jsBeautify.html(
        html
            .split('\n')
            .map((l) => l.trim())
            .join(' '),
        { indent_size: 2, inline: [] },
    );
}

/** Extract the inner HTML of <div id="target">...</div> */
function extractTargetContent(html: string): string {
    const match = html.match(/<div id="target">([\s\S]*?)<\/div>\s*\n?\s*<script/);
    if (match) return match[1];
    const match2 = html.match(/<div id="target">([\s\S]*?)<\/div>/);
    return match2 ? match2[1] : '';
}

/** Re-throw an error with the #target innerHTML appended for debugging. */
async function dumpTargetContent(page: Page, error: unknown): Promise<never> {
    let targetHTML: string;
    try {
        targetHTML = await page.evaluate(
            () => document.getElementById('target')?.innerHTML ?? '(no #target)',
        );
    } catch {
        targetHTML = '(could not read page)';
    }
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`${msg}\n\n#target innerHTML:\n${targetHTML}`);
}

/**
 * Wait for hydration to complete (automation API available).
 * Collects page errors and throws with diagnostics if hydration doesn't complete.
 * Uses a hard JS timeout to handle Vite reload loops where Playwright's
 * waitForFunction restarts on each navigation and never fires its own timeout.
 */
async function waitForHydration(page: Page) {
    const errors: string[] = [];
    const handler = (err: Error) => errors.push(err.message);
    page.on('pageerror', handler);

    let hardTimer: ReturnType<typeof setTimeout>;
    try {
        await Promise.race([
            page.waitForFunction(() => Boolean((window as any).__jay?.automation), {
                timeout: 5000,
            }),
            new Promise<never>((_, reject) => {
                hardTimer = setTimeout(
                    () => reject(new Error('waitForHydration hard timeout')),
                    6000,
                );
            }),
        ]);
    } catch (e) {
        const errorInfo = errors.length ? `\nPage errors:\n  ${errors.join('\n  ')}` : '';
        const playwrightError = e instanceof Error ? e.message : String(e);
        throw new Error(
            `Hydration did not complete within 5s.${errorInfo}\nPlaywright: ${playwrightError}`,
        );
    } finally {
        clearTimeout(hardTimer!);
        page.off('pageerror', handler);
    }
}

/** Strip `// @ts-ignore` lines (used in fixtures to suppress import errors) */
function stripTsDirectives(code: string): string {
    return code.replace(/\/\/ @ts-ignore\n/g, '');
}

/** Strip .ts extensions from import paths (Vite resolves to .ts in dev mode) */
function stripTsExtensionsFromImports(code: string): string {
    return code.replace(/(from\s+['"])(.+?)\.ts(['"])/g, '$1$2$3');
}

/** Starting or stopping a dev server is slow when the machine is loaded — vitest's 10s default is too short. */
const HOOK_TIMEOUT = 30000;

/** Monorepo root — used to canonicalize absolute paths in generated code */
const MONOREPO_ROOT = path.resolve(__dirname, '../../../..');
const MONOREPO_ROOT_REGEX = new RegExp(MONOREPO_ROOT.replace(/[/\\]/g, '[/\\\\]'), 'g');

/** Replace monorepo-absolute paths with a canonical placeholder, and drop Vite's pre-bundle hash */
function canonicalizePaths(code: string): string {
    return code
        .replace(MONOREPO_ROOT_REGEX, '{{ROOT}}')
        .replace(/(\.vite\/deps\/[^'"?]+)\?v=[0-9a-f]+/g, '$1');
}

/** Read expected fixture file */
function readFixture(dirName: string, fileName: string): string {
    return canonicalizePaths(
        stripTsDirectives(fs.readFileSync(path.join(__dirname, dirName, fileName), 'utf-8')),
    );
}

// ============================================================================
// Test suite — one dev server per fixture directory
// ============================================================================

/**
 * Run tests for a single fixture page.
 * Starts its own dev server and Playwright browser.
 */
interface TestFixtureOpts {
    expectedViewState?: object;
    ssrChecks?: (targetHtml: string) => void;
    /** Check the full HTML response (including <head>) during SSR. */
    fullHtmlChecks?: (html: string) => void;
    hydrationChecks?: (page: Page) => Promise<void>;
    interactivityChecks?: (page: Page) => Promise<void>;
    /** Disable SSR — serves client-only pages (element target, no hydration).
     *  When true, only the SSR-disabled mode is tested. */
    disableSSR?: boolean;
    /** Subdirectory within the fixture that contains the pages (sets pagesRootFolder). */
    pagesSubdir?: string;
    /** URL route path to test (default: '/'). */
    routePath?: string;
}

/**
 * Run tests for a fixture in all 3 modes:
 *   1. SSR disabled (client-only, element target)
 *   2. SSR enabled, first request (slow render runs fresh)
 *   3. SSR enabled, cached request (slow render served from cache)
 *
 * When disableSSR is explicitly true, only mode 1 runs.
 */
export function testFixture(dirName: string, opts: TestFixtureOpts = {}) {
    if (opts.disableSSR) {
        testFixtureMode(dirName, { ...opts, disableSSR: true });
    } else {
        describe('SSR disabled', () => {
            testFixtureMode(dirName, { ...opts, disableSSR: true });
        });
        describe('SSR first request', () => {
            testFixtureMode(dirName, opts);
        });
        describe('SSR cached request', () => {
            testFixtureMode(dirName, { ...opts, warmCache: true });
        });
    }
}

/**
 * Internal: run tests for a single fixture page in a single mode.
 * Starts its own dev server and opens pages in the file's shared browser.
 */
function testFixtureMode(dirName: string, opts: TestFixtureOpts & { warmCache?: boolean } = {}) {
    let devServer: DevServer;
    let devServerUrl: string;
    let browser: Browser;
    const routePath = opts.routePath ?? '/';

    beforeAll(async () => {
        const dirPath = path.resolve(__dirname, dirName);
        const pagesRoot = opts.pagesSubdir ? path.join(dirPath, opts.pagesSubdir) : dirPath;

        // Create Express app and HTTP server first so Vite's HMR WebSocket
        // piggybacks on this server's port instead of the default 24678
        const express = await import('express');
        const app = express.default();
        const httpServer = http.createServer(app);

        devServer = await mkDevServer({
            pagesRootFolder: pagesRoot,
            projectRootFolder: dirPath,
            jayRollupConfig: {
                tsConfigFilePath: path.join(dirPath, 'tsconfig.json'),
            } as JayRollupConfig,
            disableSSR: opts.disableSSR,
            httpServer,
        });

        // Mount page routes first (SSR handlers)
        for (const route of devServer.routes) {
            app.get(route.path, route.handler);
        }

        // Then Vite middleware (serves client scripts, HMR, etc.)
        app.use(devServer.viteServer.middlewares);

        // Start HTTP server on random port
        httpServer.listen(0);
        await new Promise<void>((resolve) => httpServer.on('listening', resolve));
        const addr = httpServer.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3000;
        devServerUrl = `http://localhost:${port}`;

        // Store for cleanup
        (devServer as any)._httpServer = httpServer;

        browser = await sharedBrowser();

        // Prime the slow render cache so test requests hit the cached path
        if (opts.warmCache) {
            await fetch(`${devServerUrl}${routePath}`);
        }
    }, HOOK_TIMEOUT);

    afterAll(async () => {
        await new Promise<void>((resolve) => {
            (devServer as any)?._httpServer?.close(() => resolve());
        }).catch(() => {});
        await devServer?.viteServer?.close();

        // Clean up build directories and server element cache.
        // The cache is module-level — without clearing it, subsequent test modes
        // would reuse stale entries pointing to deleted CSS files.
        clearServerElementCache();
        const dirPath = path.resolve(__dirname, dirName);
        const pagesRoot = opts.pagesSubdir ? path.join(dirPath, opts.pagesSubdir) : dirPath;
        // Clean build dirs in both project root and page directory
        fs.rmSync(path.join(dirPath, 'build'), { recursive: true, force: true });
        if (opts.pagesSubdir) {
            // Also clean build dirs created under the pages tree
            const routeSubPath = routePath === '/' ? '' : routePath.replace(/^\//, '');
            const pageDir = routeSubPath ? path.join(pagesRoot, routeSubPath) : pagesRoot;
            fs.rmSync(path.join(pageDir, 'build'), { recursive: true, force: true });
        }
    }, HOOK_TIMEOUT);

    const ssrFixtureName = `expected-ssr.html`;
    const hydrateFixtureName = `expected-hydrate.ts`;

    const ssrFixturePath = path.join(__dirname, dirName, ssrFixtureName);
    if (
        !opts.disableSSR &&
        (fs.existsSync(ssrFixturePath) || process.env.UPDATE_FIXTURES === '1')
    ) {
        it('SSR output matches fixture', async () => {
            const response = await fetch(`${devServerUrl}${routePath}`);
            const html = await response.text();
            const ssrContent = normalizeHtml(extractTargetContent(html));
            if (process.env.UPDATE_FIXTURES === '1') {
                fs.writeFileSync(ssrFixturePath, ssrContent);
            }
            const expected = normalizeHtml(readFixture(dirName, ssrFixtureName));
            expect(ssrContent).toEqual(expected);
        });
    }

    if (!opts.disableSSR && opts.fullHtmlChecks) {
        it('full HTML checks pass', async () => {
            const response = await fetch(`${devServerUrl}${routePath}`);
            const html = await response.text();
            opts.fullHtmlChecks!(html);
        });
    }

    const hydrateFixturePath = path.join(__dirname, dirName, hydrateFixtureName);
    if (
        !opts.disableSSR &&
        (fs.existsSync(hydrateFixturePath) || process.env.UPDATE_FIXTURES === '1')
    ) {
        it('hydrate script matches fixture', async () => {
            const dirPath = path.resolve(__dirname, dirName);
            const pagesRoot = opts.pagesSubdir ? path.join(dirPath, opts.pagesSubdir) : dirPath;
            const routeSubPath = routePath === '/' ? '' : routePath.replace(/^\//, '');
            const routeDir = routeSubPath || 'index';
            const pageDir = routeSubPath ? path.join(pagesRoot, routeSubPath) : pagesRoot;
            // Use pre-rendered path if available (slow-rendered pages have
            // slow bindings resolved — hydrate script should not adopt them)
            const preRenderedPath = path.join(
                dirPath,
                'build/dev/pre-rendered',
                routeDir,
                'page.jay-html',
            );
            const hydrateSourcePath = fs.existsSync(preRenderedPath)
                ? preRenderedPath
                : path.join(pageDir, 'page.jay-html');

            let transformResult = await devServer.viteServer
                .transformRequest(hydrateSourcePath + '?jay-hydrate')
                .catch(() => null);
            if (!transformResult?.code) {
                transformResult = await devServer.viteServer.transformRequest(
                    hydrateSourcePath + '?import&jay-hydrate.ts',
                );
            }
            expect(transformResult?.code).toBeTruthy();

            let actual = canonicalizePaths(
                transformResult!.code
                    .replace(new RegExp(dirPath.replace(/[/\\]/g, '[/\\\\]'), 'g'), '.')
                    .replace(/\/\/# sourceMappingURL=.*/, ''),
            );
            actual = await prettify(actual);
            actual = stripTsExtensionsFromImports(actual);

            if (process.env.UPDATE_FIXTURES === '1') {
                const lines = actual.split('\n');
                const result: string[] = [];
                for (const line of lines) {
                    if (
                        line.startsWith("} from '") ||
                        (line.startsWith('import ') && line.includes(" from '"))
                    )
                        result.push('// @ts-ignore');
                    result.push(line);
                }
                fs.writeFileSync(hydrateFixturePath, result.join('\n'));
            }
            const expected = await prettify(readFixture(dirName, hydrateFixtureName));
            expect(actual).toEqual(expected);
        });
    }

    it('page loads without errors', async () => {
        const page = await browser.newPage();
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(err.message));
        try {
            await page.goto(`${devServerUrl}${routePath}`, { waitUntil: 'load' });
            expect(errors).toEqual([]);
        } finally {
            await page.close();
        }
    });

    it('no hydration warnings', async () => {
        const page = await browser.newPage();
        const warnings: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'warning' && msg.text().includes('[jay hydration]')) {
                warnings.push(msg.text());
            }
        });
        try {
            await page.goto(`${devServerUrl}${routePath}`, { waitUntil: 'load' });
            await waitForHydration(page);
            expect(warnings).toEqual([]);
        } finally {
            await page.close();
        }
    }, 15000);

    if (opts.ssrChecks && !opts.disableSSR) {
        it('SSR content has expected structure', async () => {
            const response = await fetch(`${devServerUrl}${routePath}`);
            const html = await response.text();
            const targetHtml = extractTargetContent(html);
            opts.ssrChecks!(targetHtml);
        });
    }

    if (opts.expectedViewState) {
        it('automation API returns expected viewState', async () => {
            const page = await browser.newPage();
            try {
                await page.goto(`${devServerUrl}${routePath}`, { waitUntil: 'load' });
                const pageState = await page.evaluate(() => {
                    return (window as any).__jay?.automation?.getPageState();
                });
                expect(pageState).toBeDefined();
                expect(pageState.viewState).toEqual(opts.expectedViewState);
            } finally {
                await page.close();
            }
        });
    }

    if (opts.hydrationChecks) {
        it('DOM is correct after hydration', async () => {
            const page = await browser.newPage();
            try {
                await page.goto(`${devServerUrl}${routePath}`, { waitUntil: 'load' });
                await waitForHydration(page);
                page.setDefaultTimeout(2000);
                await opts.hydrationChecks!(page);
            } catch (e) {
                await dumpTargetContent(page, e);
            } finally {
                await page.close();
            }
        }, 15000);
    }

    if (opts.interactivityChecks) {
        it('interactivity works after hydration', async () => {
            const page = await browser.newPage();
            try {
                await page.goto(`${devServerUrl}${routePath}`, { waitUntil: 'load' });
                await waitForHydration(page);
                page.setDefaultTimeout(2000);
                await opts.interactivityChecks!(page);
            } catch (e) {
                await dumpTargetContent(page, e);
            } finally {
                await page.close();
            }
        }, 15000);
    }
}

// ============================================================================
// Tests
// ============================================================================

// ============================================================================
// Suite — one browser per test file
// ============================================================================

let browserPromise: Promise<Browser> | undefined;

/** The test file's browser, launched on first use. Each fixture mode opens its own pages in it. */
function sharedBrowser(): Promise<Browser> {
    browserPromise ??= chromium.launch();
    return browserPromise;
}

/** Wraps a hydration test file's fixtures under `hydration`, and closes the shared browser after them. */
export function hydrationSuite(defineFixtures: () => void) {
    describe('hydration', () => {
        afterAll(async () => {
            await (await browserPromise)?.close();
            browserPromise = undefined;
        }, HOOK_TIMEOUT);
        defineFixtures();
    });
}
