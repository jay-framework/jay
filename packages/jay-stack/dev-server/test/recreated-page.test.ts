/**
 * Bug: the dev server keeps serving a deleted-then-recreated page's old content (DL#251).
 * Found in: `setupSlowRenderCacheInvalidation` (dev-server.ts) listened only to watcher `change`;
 *   a delete + recreate is reported as `unlink` + `add` (always on macOS fsevents, and on other
 *   platforms when the gap exceeds chokidar's ~100 ms atomic window), so nothing was invalidated.
 * Expected: after a page source file is deleted and recreated with new content, the next request
 *   renders the new content.
 * Actual: the old pre-rendered page was served until the dev server restarted.
 */

import { mkDevServer, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'path';
import fs from 'fs';
import http from 'node:http';
import { describe, it, expect, afterEach, vi } from 'vitest';

// @vitest-environment node

// Gap between delete and recreate: longer than chokidar's atomic window, so the replace arrives
// as unlink + add on every platform.
const DELETE_TO_RECREATE_GAP_MS = 1000;
// Upper bound for the watcher + async cache invalidation to land; assertions poll until then.
const SETTLE_TIMEOUT_MS = 10000;
const TEST_TIMEOUT_MS = 40000;

interface FixtureLayout {
    fixtureName: string;
    pagesSubfolder?: string;
}

interface RunningServer {
    devServer: DevServer;
    httpServer: http.Server;
    url: string;
    projectDir: string;
    pagesDir: string;
}

describe('dev server: deleted and recreated source file (DL#251)', () => {
    let server: RunningServer | undefined;

    afterEach(async () => {
        if (!server) return;
        await stopServer(server);
        server = undefined;
    });

    it(
        'should serve the new content after page.jay-html is deleted and recreated',
        async () => {
            server = await startServer({ fixtureName: '1-page-static-only' });
            expect(await fetchHeading(server.url)).toBe('Static Page');

            const pagePath = path.join(server.pagesDir, 'page.jay-html');
            const original = fs.readFileSync(pagePath, 'utf-8');
            fs.unlinkSync(pagePath);
            await waitForGap();
            const whileDeleted = await fetch(`${server.url}/`);
            expect(whileDeleted.status).not.toBe(200);
            expect(headingOf(await whileDeleted.text())).not.toBe('Static Page');

            fs.writeFileSync(pagePath, original.replace('Static Page', 'Recreated Page'));
            await eventually(async () =>
                expect(await fetchHeading(server!.url)).toBe('Recreated Page'),
            );
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should serve the new slow output after page.ts is deleted and recreated',
        async () => {
            server = await startServer({ fixtureName: '2a-page-dynamic-text' });
            expect(await fetchHeading(server.url)).toBe('Hello Dynamic');

            await replaceFile(path.join(server.pagesDir, 'page.ts'), (source) =>
                source.replace('Hello Dynamic', 'Hello Recreated'),
            );

            await eventually(async () =>
                expect(await fetchHeading(server!.url)).toBe('Hello Recreated'),
            );
        },
        TEST_TIMEOUT_MS,
    );

    // Not a red-before-fix test on macOS: there the watch on the removed CSS survives and Vite's own
    // `add` handling refreshes the CSS. It guards the re-watch after `unlink` (keepLinkedFileWatched)
    // on the node-fs watcher (Linux CI), where the watch is dropped on removal (DL#251).
    it(
        'should serve the new CSS after a linked CSS file outside the pages root is deleted and recreated',
        async () => {
            server = await startServer({
                fixtureName: 'recreated-linked-css',
                pagesSubfolder: 'pages',
            });
            const originalCssHref = await fetchStylesheetHref(server.url);
            expect(await fetchText(server.url + originalCssHref)).toMatch(/color:\s*red/);

            await replaceFile(path.join(server.projectDir, 'styles', 'page.css'), (css) =>
                css.replace('color: red', 'color: blue'),
            );

            // One poll covers link + CSS body: a request that renders while an invalidation is still
            // deleting pre-rendered files can briefly get the error page (pre-existing, DL#251).
            await eventually(async () => {
                const recreatedCssHref = await fetchStylesheetHref(server!.url);
                expect(recreatedCssHref).not.toBe(originalCssHref);
                const recreatedCss = await fetchText(server!.url + recreatedCssHref);
                expect(recreatedCss).toMatch(/color:\s*blue/);
                expect(recreatedCss).not.toMatch(/color:\s*red/);
            });
        },
        TEST_TIMEOUT_MS,
    );
});

async function startServer(layout: FixtureLayout): Promise<RunningServer> {
    const projectDir = copyFixtureToTempDir(layout.fixtureName);
    const pagesDir = path.join(projectDir, layout.pagesSubfolder ?? '');
    const express = await import('express');
    const app = express.default();
    const httpServer = http.createServer(app);
    const devServer = await mkDevServer({
        pagesRootFolder: pagesDir,
        projectRootFolder: projectDir,
        jayRollupConfig: {
            tsConfigFilePath: path.join(projectDir, 'tsconfig.json'),
        } as JayRollupConfig,
        httpServer,
    });
    for (const route of devServer.routes) app.get(route.path, route.handler);
    app.use(devServer.viteServer.middlewares);
    httpServer.listen(0);
    await new Promise<void>((resolve) => httpServer.on('listening', resolve));
    const address = httpServer.address();
    const port = typeof address === 'object' && address ? address.port : 3000;
    return { devServer, httpServer, url: `http://localhost:${port}`, projectDir, pagesDir };
}

async function stopServer(server: RunningServer): Promise<void> {
    // Vite first: it ends the HMR sockets, which `httpServer.close` would wait for.
    await server.devServer.viteServer.close();
    server.httpServer.closeAllConnections();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    clearServerElementCache();
    fs.rmSync(server.projectDir, { recursive: true, force: true });
}

/** The copy sits next to the fixtures so their `extends: ../../tsconfig.json` still resolves. */
function copyFixtureToTempDir(fixtureName: string): string {
    const projectDir = fs.mkdtempSync(path.join(__dirname, 'tmp-recreated-'));
    fs.cpSync(path.resolve(__dirname, fixtureName), projectDir, { recursive: true });
    return projectDir;
}

async function replaceFile(filePath: string, edit: (content: string) => string): Promise<void> {
    const original = fs.readFileSync(filePath, 'utf-8');
    fs.unlinkSync(filePath);
    await waitForGap();
    fs.writeFileSync(filePath, edit(original));
}

function waitForGap(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, DELETE_TO_RECREATE_GAP_MS));
}

function eventually(assertion: () => Promise<void>): Promise<void> {
    return vi.waitFor(assertion, { timeout: SETTLE_TIMEOUT_MS, interval: 200 });
}

async function fetchText(url: string): Promise<string> {
    return (await fetch(url)).text();
}

async function fetchHeading(url: string): Promise<string | undefined> {
    return headingOf(await fetchText(`${url}/`));
}

function headingOf(html: string): string | undefined {
    return html.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];
}

async function fetchStylesheetHref(url: string): Promise<string> {
    const html = await fetchText(`${url}/`);
    const href = html.match(/<link rel="stylesheet" href="([^"]+)"/)?.[1];
    if (!href) throw new Error(`No stylesheet link in the SSR response of ${url}/`);
    return href.replace(/&amp;/g, '&');
}
