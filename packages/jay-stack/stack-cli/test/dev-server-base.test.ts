/**
 * DL#263 V1 — `jay-stack dev` with `JAY_DEV_SERVER_BASE=/x/` serves every jay URL under the base,
 * rejects the rest, and points error pages' scripts at the base.
 */

// @vitest-environment node

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'node-html-parser';
import { startDevServer, type RunningDevServer } from '../lib/server';
import { copyFixtureProject } from './dev-server-fixture';

function scriptSources(html: string): string[] {
    return parse(html)
        .querySelectorAll('script[src]')
        .map((script) => script.getAttribute('src')!);
}

/** The value assigned to `window.__jay.base` by an inline script, or undefined when absent. */
function injectedPageBase(html: string): string | undefined {
    const match = html.match(/window\.__jay\.base=("[^"]*")/);
    return match ? JSON.parse(match[1]) : undefined;
}

function pageUrlText(html: string): string | undefined {
    return parse(html).querySelector('#page-url')?.text;
}

describe('dev server under JAY_DEV_SERVER_BASE=/x/ (DL#263)', () => {
    const originalCwd = process.cwd();
    let projectDir: string;
    let server: RunningDevServer;
    let origin: string;

    beforeAll(async () => {
        projectDir = copyFixtureProject('dev-server-base');
        process.env.JAY_DEV_SERVER_BASE = '/x/';
        server = await startDevServer({ projectPath: projectDir, logLevel: 'silent' });
        origin = `http://localhost:${server.port}`;
    }, 60_000);

    afterAll(async () => {
        delete process.env.JAY_DEV_SERVER_BASE;
        await server?.close();
        process.chdir(originalCwd);
        fs.rmSync(projectDir, { recursive: true, force: true });
    });

    const get = (urlPath: string) => fetch(origin + urlPath, { redirect: 'manual' });

    it('renders pages under the base with the same pageProps.url as at base /', async () => {
        const home = await get('/x/');
        const products = await get('/x/products');

        expect([home.status, products.status]).toEqual([200, 200]);
        expect(pageUrlText(await home.text())).toEqual('');
        expect(pageUrlText(await products.text())).toEqual('products');
    });

    it('answers 404 outside the base and redirects the slash-less base', async () => {
        const root = await get('/');
        const products = await get('/products');
        const slashless = await get('/x?a=1');

        expect([root.status, products.status]).toEqual([404, 404]);
        expect(slashless.status).toEqual(302);
        expect(slashless.headers.get('location')).toEqual('/x/?a=1');
    });

    it('serves the sitemap and public files under the base', async () => {
        const sitemap = await get('/x/sitemap.xml');
        const publicFile = await get('/x/hello.txt');

        expect(sitemap.status).toEqual(200);
        expect(publicFile.status).toEqual(200);
        expect(await publicFile.text()).toEqual('hello from public\n');
    });

    it.each([
        // Vite names the html-proxy module after the base-less URL: `\0`-wrapped when no file
        // exists at that path under the root, else the path itself (`/boom` is a pages folder).
        {
            name: '404 page',
            urlPath: '/x/missing',
            status: 404,
            proxyModule: '/x/@id/__x00__/missing?html-proxy&index=0.js',
        },
        {
            name: '500 page',
            urlPath: '/x/boom',
            status: 500,
            proxyModule: '/x/boom?html-proxy&index=0.js',
        },
    ])('the $name carries __jay.base and base-prefixed scripts that load', async (row) => {
        const response = await get(row.urlPath);
        const html = await response.text();
        const sources = scriptSources(html);
        const scriptStatuses = await Promise.all(
            sources.map(async (src) => (await get(src)).status),
        );

        expect(response.status).toEqual(row.status);
        expect(injectedPageBase(html)).toEqual('/x');
        expect(sources).toEqual(['/x/@vite/client', row.proxyModule]);
        expect(scriptStatuses).toEqual([200, 200]);
    });
});
