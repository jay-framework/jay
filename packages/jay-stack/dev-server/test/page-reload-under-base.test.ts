/**
 * Bug: an edited page never reloads when the dev server runs under a base path (DL#276 B2).
 * Found in: `sendPageReload` / `getRoutePrefix` (dev-server.ts) compute the `jay:page-reload`
 *   routePrefix from the pages folder only; the client matches it against `location.pathname`,
 *   which under base `/_target/` is `/_target/…`.
 * Expected: under base `/_target/`, editing the root page sends routePrefix `/_target`.
 * Actual: routePrefix `/` is sent, so the open page at `/_target/` never reloads.
 */

import { mkDevServer, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { describe, it, expect, afterEach, vi } from 'vitest';

// @vitest-environment node

const FIXTURE_DIR = path.resolve(__dirname, 'fixtures/dev-server-hooks/hooks-page');
const SETTLE_TIMEOUT_MS = 10000;
const TEST_TIMEOUT_MS = 30000;
const WATCHER_SETTLE_MS = 500;

interface RunningServer {
    devServer: DevServer;
    httpServer: http.Server;
    projectDir: string;
    sentRoutePrefixes: string[];
}

describe('jay:page-reload under a base path (DL#276 B2)', () => {
    let server: RunningServer | undefined;

    afterEach(async () => {
        if (!server) return;
        await stopServer(server);
        server = undefined;
    });

    it(
        'should send the based route prefix when a page jay-html changes under a base',
        async () => {
            server = await startServer('/_target/');
            editPage(server.projectDir);
            await vi.waitFor(() => expect(server!.sentRoutePrefixes).toEqual(['/_target']), {
                timeout: SETTLE_TIMEOUT_MS,
                interval: 100,
            });
        },
        TEST_TIMEOUT_MS,
    );

    it(
        'should keep the root route prefix without a base',
        async () => {
            server = await startServer(undefined);
            editPage(server.projectDir);
            await vi.waitFor(() => expect(server!.sentRoutePrefixes).toEqual(['/']), {
                timeout: SETTLE_TIMEOUT_MS,
                interval: 100,
            });
        },
        TEST_TIMEOUT_MS,
    );
});

async function startServer(publicBaseUrlPath: string | undefined): Promise<RunningServer> {
    const projectDir = fs.mkdtempSync(path.join(path.dirname(FIXTURE_DIR), 'tmp-reload-'));
    fs.cpSync(FIXTURE_DIR, projectDir, { recursive: true });
    const httpServer = http.createServer();
    const devServer = await mkDevServer({
        publicBaseUrlPath,
        pagesRootFolder: projectDir,
        projectRootFolder: projectDir,
        jayRollupConfig: {
            tsConfigFilePath: path.resolve(__dirname, '../../../tsconfig.json'),
        } as JayRollupConfig,
        httpServer,
    });
    const sentRoutePrefixes: string[] = [];
    const originalSend = devServer.viteServer.ws.send.bind(devServer.viteServer.ws);
    devServer.viteServer.ws.send = ((payload: any, ...rest: any[]) => {
        if (payload?.event === 'jay:page-reload') sentRoutePrefixes.push(payload.data.routePrefix);
        return (originalSend as any)(payload, ...rest);
    }) as typeof devServer.viteServer.ws.send;
    // Let the file watcher finish its initial scan so the edit is reported as `change`.
    await new Promise((resolve) => setTimeout(resolve, WATCHER_SETTLE_MS));
    return { devServer, httpServer, projectDir, sentRoutePrefixes };
}

function editPage(projectDir: string): void {
    const pagePath = path.join(projectDir, 'page.jay-html');
    const source = fs.readFileSync(pagePath, 'utf-8');
    fs.writeFileSync(pagePath, source.replace('Hooks Page', 'Edited Page'));
}

async function stopServer(server: RunningServer): Promise<void> {
    await server.devServer.viteServer.close();
    clearServerElementCache();
    fs.rmSync(server.projectDir, { recursive: true, force: true });
}
