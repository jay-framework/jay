/**
 * DL#276 B1 — under `devServer.base`, the dev client posts actions to `<base>_jay/actions/…`.
 * Runs a real dev server and a real browser on both page paths (SSR + hydrate, and client-only),
 * with actions called from project `_clientInit` and from a page part's interactive phase. This
 * also pins that the page module and those callers share one `stack-client-runtime` instance.
 */

import { mkDevServer, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import express from 'express';
import { chromium, type Browser } from 'playwright';
import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';

// @vitest-environment node

const PROJECT_DIR = path.resolve(__dirname, 'fixtures/dev-server-hooks/base-actions');
const PLUGIN_PACKAGE_DIR = path.resolve(__dirname, 'fixtures/dev-server-hooks/base-actions-plugin');
const TEST_TIMEOUT_MS = 40000;

interface RunningServer {
    devServer: DevServer;
    httpServer: http.Server;
    origin: string;
}

describe('client action URLs under a dev server base (DL#276 B1)', () => {
    let browser: Browser;
    let server: RunningServer | undefined;

    beforeAll(async () => {
        browser = await chromium.launch();
    });

    afterAll(async () => {
        await browser.close();
    });

    afterEach(async () => {
        if (!server) return;
        await stopServer(server);
        server = undefined;
    });

    it.each([
        ['SSR', '/_target/', false],
        ['client-only', '/_target/', true],
        ['SSR', '/', false],
        ['client-only', '/', true],
    ])(
        'should post actions under the base on the %s path (base %s)',
        async (_path, base, disableSSR) => {
            server = await startServer({ base, disableSSR });
            const actionUrls = await actionRequestsOfPage(browser, server.origin + base);
            const prefix = base === '/' ? '' : '/_target';
            expect(actionUrls).toEqual([
                `${prefix}/_jay/actions/fixture.fromInit`,
                `${prefix}/_jay/actions/fixture.fromPage`,
            ]);
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should post prebuilt plugin package actions, from module load and _clientInit, under the base',
        async () => {
            const projectDir = copyProjectWithPluginPackage();
            try {
                server = await startServer({ base: '/_target/', disableSSR: false, projectDir });
                const actionUrls = await actionRequestsOfPage(
                    browser,
                    server.origin + '/_target/',
                    4,
                );
                expect(actionUrls).toEqual([
                    '/_target/_jay/actions/fixture.fromInit',
                    '/_target/_jay/actions/fixture.fromPage',
                    '/_target/_jay/actions/fixture.fromPlugin',
                    '/_target/_jay/actions/fixture.fromPluginModule',
                ]);
            } finally {
                if (server) await stopServer(server);
                server = undefined;
                fs.rmSync(projectDir, { recursive: true, force: true });
            }
        },
        TEST_TIMEOUT_MS,
    );
});

/**
 * Copies the project next to the fixtures (so `extends` and workspace packages still resolve) and
 * installs the plugin package into its `node_modules` — a committed `node_modules` would be ignored.
 */
function copyProjectWithPluginPackage(): string {
    const projectDir = fs.mkdtempSync(path.join(path.dirname(PROJECT_DIR), 'tmp-plugin-'));
    fs.cpSync(PROJECT_DIR, projectDir, { recursive: true });
    fs.cpSync(PLUGIN_PACKAGE_DIR, path.join(projectDir, 'node_modules', 'base-actions-plugin'), {
        recursive: true,
    });
    fs.writeFileSync(
        path.join(projectDir, 'package.json'),
        JSON.stringify({
            name: 'base-actions-project',
            private: true,
            type: 'module',
            dependencies: { 'base-actions-plugin': '0.0.0' },
        }),
    );
    return projectDir;
}

async function actionRequestsOfPage(
    browser: Browser,
    pageUrl: string,
    expectedCount = 2,
): Promise<string[]> {
    const page = await browser.newPage();
    const actionUrls = new Set<string>();
    page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (pathname.includes('/_jay/actions/')) actionUrls.add(pathname);
    });
    try {
        await page.goto(pageUrl);
        await vi.waitFor(() => expect(actionUrls.size).toBe(expectedCount), {
            timeout: 15000,
            interval: 100,
        });
        return [...actionUrls].sort();
    } finally {
        await page.close();
    }
}

/**
 * Mounts like stack-cli: Vite's Connect app first, then the page routes at the root — Vite's base
 * middleware strips the base from `req.url` before express reaches the page router.
 */
async function startServer(options: {
    base: string;
    disableSSR: boolean;
    projectDir?: string;
}): Promise<RunningServer> {
    const projectDir = options.projectDir ?? PROJECT_DIR;
    const app = express();
    const httpServer = http.createServer(app);
    const devServer = await mkDevServer({
        publicBaseUrlPath: options.base,
        disableSSR: options.disableSSR,
        projectRootFolder: projectDir,
        pagesRootFolder: path.join(projectDir, 'src/pages'),
        jayRollupConfig: {
            tsConfigFilePath: path.join(projectDir, 'tsconfig.json'),
        } as JayRollupConfig,
        httpServer,
    });
    app.use(devServer.server);
    const pageRouter = express.Router();
    for (const route of devServer.routes) pageRouter.get(route.path, route.handler);
    app.use(pageRouter);
    httpServer.listen(0);
    await new Promise<void>((resolve) => httpServer.on('listening', resolve));
    const port = (httpServer.address() as net.AddressInfo).port;
    return { devServer, httpServer, origin: `http://localhost:${port}` };
}

async function stopServer(server: RunningServer): Promise<void> {
    await server.devServer.viteServer.close();
    server.httpServer.closeAllConnections();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    clearServerElementCache();
}
