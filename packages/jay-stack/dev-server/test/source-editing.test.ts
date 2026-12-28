/**
 * Source-editing inspector tests (DL#219).
 *
 * Spins the dev server with `sourceEditing: true` for a fixture that has text, a `forEach`, and a
 * headless region, then drives the client-side inspector (`jay:inspectPoint` / `jay:inspectRect`) over
 * a real browser and asserts the `jay:inspectResult` shape.
 */

import { mkDevServer, type DevServer } from '../lib';
import { clearServerElementCache } from '@jay-framework/stack-server-build';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'path';
import fs from 'fs';
import http from 'node:http';
import { chromium, type Browser, type Page } from 'playwright';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';

// @vitest-environment node

const DIR = '5c-page-headless-foreach';
const POLICY_DIR = '15a-source-editing-policy';
const BOUND_DIR = '15b-source-editing-bound';

interface InspectResult {
    file?: string;
    route?: string;
    node: {
        lines: { from: number; to: number };
        tag: string;
        policy: string[];
        bound: { text: boolean; attributes: string[] };
        html?: string;
        rect: { x: number; y: number; width: number; height: number };
        contentFromBinding?: boolean;
    } | null;
    stack: Array<{ kind: 'forEach' | 'region'; lines: any; itemId?: string; name?: string }>;
}

interface PartsResult {
    file?: string;
    parts: Array<{
        policy: string[];
        rect: { x: number; y: number; width: number; height: number };
    }>;
}

interface Fixture {
    url: string;
    close(): Promise<void>;
}

async function serveFixture(dir: string, sourceEditing: boolean): Promise<Fixture> {
    const dirPath = path.resolve(__dirname, dir);
    const express = await import('express');
    const app = express.default();
    const httpServer = http.createServer(app);
    const devServer: DevServer = await mkDevServer({
        pagesRootFolder: dirPath,
        projectRootFolder: dirPath,
        jayRollupConfig: {
            tsConfigFilePath: path.join(dirPath, 'tsconfig.json'),
        } as JayRollupConfig,
        httpServer,
        sourceEditing,
    });
    for (const route of devServer.routes) app.get(route.path, route.handler);
    app.use(devServer.viteServer.middlewares);
    httpServer.listen(0);
    await new Promise<void>((resolve) => httpServer.on('listening', resolve));
    const addr = httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 3000;
    return {
        url: `http://localhost:${port}`,
        close: async () => {
            await new Promise<void>((resolve) => httpServer.close(() => resolve()));
            await devServer.viteServer?.close();
            clearServerElementCache();
            fs.rmSync(path.join(dirPath, 'build'), { recursive: true, force: true });
        },
    };
}

async function openEmbedded(browser: Browser, url: string): Promise<Page> {
    const page = await browser.newPage();
    await page.goto(`${url}/?_jay_embed`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[jay-dev-src]', { timeout: 10000 });
    await page.waitForTimeout(300); // let hydration settle
    return page;
}

/** Post a message to the page and wait for the reply (standalone: window.parent === window). */
function ask<T>(page: Page, message: object, replyType: string): Promise<T> {
    return page.evaluate(
        ({ message, replyType }) =>
            new Promise((resolve, reject) => {
                const on = (e: MessageEvent) => {
                    if (e.data && e.data.type === replyType) {
                        window.removeEventListener('message', on);
                        resolve(e.data);
                    }
                };
                window.addEventListener('message', on);
                window.postMessage(message, '*');
                setTimeout(() => reject(new Error(`no ${replyType}`)), 3000);
            }),
        { message, replyType },
    ) as Promise<T>;
}

async function inspectElement(
    page: Page,
    selector: string,
    kind: 'point' | 'rect' = 'point',
): Promise<InspectResult> {
    const r = await page.evaluate((s) => {
        const { left, top, width, height } = document.querySelector(s)!.getBoundingClientRect();
        return { left, top, width, height };
    }, selector);
    const message =
        kind === 'rect'
            ? { type: 'jay:inspectRect', x: r.left, y: r.top, width: r.width, height: r.height }
            : { type: 'jay:inspectPoint', x: r.left + r.width / 2, y: r.top + r.height / 2 };
    return ask(page, { ...message, requestId: 1 }, 'jay:inspectResult');
}

describe('source-editing inspector (DL#219)', () => {
    let fixture: Fixture;
    let browser: Browser;

    beforeAll(async () => {
        fixture = await serveFixture(DIR, true);
        browser = await chromium.launch();
    }, 40000);

    afterAll(async () => {
        await browser?.close();
        await fixture?.close();
    });

    async function inspect(
        selector: string,
        kind: 'point' | 'rect' = 'point',
    ): Promise<InspectResult> {
        const page = await openEmbedded(browser, fixture.url);
        try {
            return await inspectElement(page, selector, kind);
        } finally {
            await page.close();
        }
    }

    it('resolves authored text to its source line, no binding flag, no enclosing scopes', async () => {
        const r = await inspect('h1');
        expect(r.node?.tag).toBe('h1');
        expect(typeof r.node?.lines?.from).toBe('number');
        expect(r.node?.lines?.from).toBeGreaterThan(0);
        expect(r.node?.contentFromBinding).toBeUndefined();
        expect(r.stack).toHaveLength(0);
    }, 30000);

    it('reports the enclosing forEach frame with a record id', async () => {
        const r = await inspect('.card strong');
        expect(r.node?.tag).toBe('strong');
        const forEachFrame = r.stack.find((f) => f.kind === 'forEach');
        expect(forEachFrame).toBeDefined();
        expect(typeof forEachFrame?.itemId).toBe('string');
        expect(forEachFrame?.itemId?.length).toBeGreaterThan(0);
    }, 30000);

    it('reports the enclosing region frame with its contract name', async () => {
        const r = await inspect('.widget .label');
        const regionFrame = r.stack.find((f) => f.kind === 'region');
        expect(regionFrame).toBeDefined();
        expect(regionFrame?.name).toBe('widget');
        // nested inside the forEach too
        expect(r.stack.some((f) => f.kind === 'forEach')).toBe(true);
    }, 30000);

    it('inspectRect selects the enclosing element the box is drawn around', async () => {
        const r = await inspect('.card', 'rect');
        expect(r.node).not.toBeNull();
        expect(r.node?.rect).toBeDefined();
        expect(typeof r.node?.html).toBe('string');
    }, 30000);

    it('inspectParts is empty for a page without markers', async () => {
        const page = await openEmbedded(browser, fixture.url);
        try {
            const r = await ask<PartsResult>(
                page,
                { type: 'jay:inspectParts', requestId: 2 },
                'jay:inspectPartsResult',
            );
            expect(r.parts).toEqual([]);
        } finally {
            await page.close();
        }
    }, 30000);
});

describe('source-editing inspector — policy parts (DL#285)', () => {
    let browser: Browser;

    beforeAll(async () => {
        browser = await chromium.launch();
    }, 40000);

    afterAll(async () => {
        await browser?.close();
    });

    it('names the parts of an element and lists the boxes of all parts', async () => {
        const fixture = await serveFixture(POLICY_DIR, true);
        const page = await browser.newPage();
        try {
            const problems: string[] = [];
            page.on('console', (m) => {
                if (['error', 'warning'].includes(m.type())) problems.push(m.text());
            });
            page.on('pageerror', (e) => problems.push(e.message));
            await page.goto(`${fixture.url}/?_jay_embed`, { waitUntil: 'networkidle' });
            await page.waitForSelector('[jay-dev-src]', { timeout: 10000 });
            await page.waitForTimeout(300); // let hydration settle

            const policies: Record<string, string[] | undefined> = {};
            const selectors = [
                'h1',
                '.price',
                'h2',
                '.contact',
                '.contact b',
                '.inner-widget',
                '.card-widget .label',
                'li',
            ];
            for (const selector of selectors) {
                policies[selector] = (await inspectElement(page, selector)).node?.policy;
            }
            // The whole line: the box is drawn around the <p>, which is not in the part.
            policies['.price-line'] = (await inspectElement(page, '.price-line', 'rect')).node
                ?.policy;
            expect(policies).toEqual({
                h1: [],
                '.price-line': [],
                '.price': ['price'],
                h2: ['legal'],
                '.contact': ['legal', 'legal-contact'],
                '.contact b': ['legal', 'legal-contact'],
                '.inner-widget': ['legal'],
                '.card-widget .label': ['card'],
                li: ['item'],
            });

            const r = await ask<PartsResult>(
                page,
                { type: 'jay:inspectParts', requestId: 3 },
                'jay:inspectPartsResult',
            );
            expect(r.parts.map((p) => p.policy)).toEqual([
                ['price'],
                ['legal'],
                ['legal', 'legal-contact'],
                ['note'],
                ['note'],
                ['card'],
                ['item'],
                ['item'],
                ['contents'],
            ]);
            expect(r.parts.filter((p) => p.rect.width <= 0 || p.rect.height <= 0)).toEqual([]);
            expect(r.file).toBe((await inspectElement(page, 'h1')).file);
            expect(problems).toEqual([]);
        } finally {
            await page.close(); // an open page would keep the server from closing
            await fixture.close();
        }
    }, 60000);

    it('adds no policy marker without sourceEditing', async () => {
        const fixture = await serveFixture(POLICY_DIR, false);
        const page = await browser.newPage();
        try {
            await page.goto(`${fixture.url}/`, { waitUntil: 'networkidle' });
            await page.waitForSelector('h1');
            expect(await page.locator('[jay-dev-policy], [jay-policy]').count()).toBe(0);
        } finally {
            await page.close(); // an open page would keep the server from closing
            await fixture.close();
        }
    }, 60000);
});

describe('source-editing inspector — bound content (DL#292)', () => {
    let browser: Browser;

    beforeAll(async () => {
        browser = await chromium.launch();
    }, 40000);

    afterAll(async () => {
        await browser?.close();
    });

    it('says what is bound on an element, in every phase', async () => {
        const fixture = await serveFixture(BOUND_DIR, true);
        const page = await browser.newPage();
        try {
            const problems: string[] = [];
            page.on('console', (m) => {
                if (['error', 'warning'].includes(m.type())) problems.push(m.text());
            });
            page.on('pageerror', (e) => problems.push(e.message));
            await page.goto(`${fixture.url}/?_jay_embed`, { waitUntil: 'networkidle' });
            await page.waitForSelector('[jay-dev-src]', { timeout: 10000 });
            await page.waitForTimeout(300); // let hydration settle

            const expected = {
                h1: { text: false, attributes: [] },
                '.slow': { text: true, attributes: [] },
                '.fast': { text: true, attributes: [] },
                '.interactive': { text: true, attributes: [] },
                li: { text: true, attributes: [] },
                '.photo': { text: false, attributes: ['src', 'alt'] },
                '.in-picture': { text: false, attributes: ['srcset'] },
                button: { text: false, attributes: ['disabled', 'title'] },
                '.article h2': { text: true, attributes: ['id', 'class'] },
            };
            const answers = async (kind: 'point' | 'rect', selectors: string[]) => {
                const found: Record<string, unknown> = {};
                for (const selector of selectors) {
                    found[selector] = (await inspectElement(page, selector, kind)).node?.bound;
                }
                return found;
            };
            const authored = Object.fromEntries(
                Object.entries(expected).filter(([selector]) => selector !== '.article h2'),
            );
            expect(await answers('point', Object.keys(expected))).toEqual(expected);
            // A rect only chooses authored elements, so the generated heading gives its container.
            expect(await answers('rect', Object.keys(authored))).toEqual(authored);
            const fromBinding = async (selector: string) =>
                (await inspectElement(page, selector)).node?.contentFromBinding;
            expect(await fromBinding('.article h2')).toBe(true);
            expect(await fromBinding('.slow')).toBeUndefined();
            expect(problems).toEqual([]);
        } finally {
            await page.close(); // an open page would keep the server from closing
            await fixture.close();
        }
    }, 60000);

    it('adds no marker without sourceEditing', async () => {
        const fixture = await serveFixture(BOUND_DIR, false);
        const page = await browser.newPage();
        try {
            await page.goto(`${fixture.url}/`, { waitUntil: 'networkidle' });
            await page.waitForSelector('h1');
            expect(await page.locator('[jay-dev-bound]').count()).toBe(0);
        } finally {
            await page.close(); // an open page would keep the server from closing
            await fixture.close();
        }
    }, 60000);
});
