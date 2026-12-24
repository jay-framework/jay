/** A real dev server on a copy of `fixtures/page-reload`, with browser tabs open on it (DL#280, DL#283). */

import { livePageRouter, mkDevServer, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import express from 'express';
import { type Browser, type Page } from 'playwright';
import { expect, vi } from 'vitest';

const FIXTURE_DIR = path.resolve(__dirname, 'fixtures/page-reload');
const SETTLE_TIMEOUT_MS = 10000;
export const TEST_TIMEOUT_MS = 30000;
export const SETUP_TIMEOUT_MS = 60000;
/** Time for an unexpected reload to show up once the expected ones have landed. */
const QUIET_MS = 500;

export interface RunningServer {
    devServer: DevServer;
    httpServer: http.Server;
    baseUrl: string;
    projectDir: string;
    sentReloads: SentReload[];
}

/** A `jay:page-reload` the server sent: the files or steps that caused it, and the routes it reloads. */
export interface SentReload {
    triggers: string[];
    routePatterns: string[];
}

/** The trigger of a reload sent after a route rescan (DL#283). */
export const ROUTE_RESCAN = 'route rescan';

/** `loads` counts Vite client connections: one per page load, so a reload adds one. */
export interface Tab {
    page: Page;
    loads: number;
}

export async function headingsOf(
    tabs: Record<string, Tab>,
): Promise<Record<string, string | null>> {
    const entries = Object.entries(tabs).map(async ([name, tab]) => [
        name,
        await tab.page.textContent('h1'),
    ]);
    return Object.fromEntries(await Promise.all(entries));
}

export async function openTab(browser: Browser, url: string): Promise<Tab> {
    const page = await browser.newPage();
    const tab: Tab = { page, loads: 0 };
    page.on('console', (message) => {
        if (message.text() === '[vite] connected.') tab.loads++;
    });
    await page.goto(url);
    await eventually(() => expect(tab.loads).toBeGreaterThan(0));
    return tab;
}

export async function closeTabs(tabs: Record<string, Tab> | undefined): Promise<void> {
    await Promise.all(Object.values(tabs ?? {}).map((tab) => tab.page.close()));
}

export function loadsOf(tabs: Record<string, Tab>): Record<string, number> {
    return Object.fromEntries(Object.entries(tabs).map(([name, tab]) => [name, tab.loads]));
}

export function reloadedSince(before: Record<string, number>, tabs: Record<string, Tab>): string[] {
    return Object.keys(tabs)
        .filter((name) => tabs[name].loads > before[name])
        .sort();
}

export function edit(
    server: RunningServer,
    file: string,
    change: (source: string) => string,
): void {
    const filePath = path.join(server.projectDir, file);
    fs.writeFileSync(filePath, change(fs.readFileSync(filePath, 'utf-8')));
}

export function touch(server: RunningServer, file: string): void {
    edit(server, file, (source) => source + '\n');
}

/**
 * The route patterns, sorted, of each reload any of `triggers` caused. Leaves out reloads the test did
 * not cause: the watcher can report a fixture file copied at startup well after the server is up.
 */
export function reloadsTriggeredBy(server: RunningServer, ...triggers: string[]): string[][] {
    return server.sentReloads
        .filter((reload) => reload.triggers.some((trigger) => triggers.includes(trigger)))
        .map((reload) => [...reload.routePatterns].sort());
}

export function eventually(assertion: () => void | Promise<void>): Promise<void> {
    return vi.waitFor(assertion, { timeout: SETTLE_TIMEOUT_MS, interval: 50 });
}

export function quiet(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, QUIET_MS));
}

/** Mounts like stack-cli: Vite's Connect app, the page routes, then the 404 page. */
export async function startServer(base: string, disableSSR: boolean): Promise<RunningServer> {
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
    const sentReloads: SentReload[] = [];
    const { ws } = devServer.viteServer;
    const send = ws.send.bind(ws) as (...args: unknown[]) => void;
    ws.send = ((...args: any[]) => {
        if (args[0]?.event === 'jay:page-reload') {
            const { routePatterns, triggeredBy } = args[0].data;
            // Held reloads are sent as one, their triggers joined (DL#283).
            sentReloads.push({ triggers: triggeredBy.split(', '), routePatterns });
        }
        send(...args);
    }) as typeof ws.send;

    app.use(devServer.server);
    app.use(livePageRouter(() => express.Router(), devServer.routes, devServer.service));
    app.use(devServer.errorPageHandler(404));
    httpServer.listen(0);
    await new Promise<void>((resolve) => httpServer.on('listening', resolve));
    const { port } = httpServer.address() as net.AddressInfo;
    await quiet(); // the watcher's initial scan, so an edit is reported as `change`
    // Reloads the initial scan triggered (e.g. for the freshly copied error pages) are not the test's.
    sentReloads.length = 0;
    const baseUrl = `http://localhost:${port}${base}`;
    return { devServer, httpServer, baseUrl, projectDir, sentReloads };
}

export async function stopServer(server: RunningServer | undefined): Promise<void> {
    if (!server) return;
    await server.devServer.viteServer.close();
    server.httpServer.closeAllConnections();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    clearServerElementCache();
    fs.rmSync(server.projectDir, { recursive: true, force: true });
}
