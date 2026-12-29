import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { spawn, type ChildProcess } from 'child_process';
import path from 'path';
import * as fs from 'fs';
import { permissionMap } from '@jay-framework/editing-policy/api';
import { describeRole, permissionsAt } from '@jay-framework/editing-policy/permissions';

const PROJECT_ROOT = path.resolve(__dirname, '..');
const SERVER_STARTUP_TIMEOUT = 60000;
const BUILD_TIMEOUT = 120000;
const REQUEST_TIMEOUT = 10000;
const HEALTH_POLL_INTERVAL = 500;

interface SmokeTestServer {
    url: string;
    process: ChildProcess;
    stop(): Promise<void>;
}

async function startDevServer(): Promise<SmokeTestServer> {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            reject(new Error(`Dev server did not start within ${SERVER_STARTUP_TIMEOUT}ms`));
        }, SERVER_STARTUP_TIMEOUT);

        let output = '';
        let detectedUrl = '';
        let pollingStarted = false;

        const proc = spawn('yarn', ['dev', '--test-mode'], {
            cwd: PROJECT_ROOT,
            shell: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: { ...process.env, FORCE_COLOR: '0' },
        });

        const stop = async () => {
            if (detectedUrl) {
                try {
                    await fetch(`${detectedUrl}/_jay/shutdown`, { method: 'POST' });
                    await new Promise((r) => setTimeout(r, 500));
                } catch {}
            }
            proc.kill('SIGTERM');
            await new Promise((r) => setTimeout(r, 500));
        };

        proc.stdout?.on('data', (data) => {
            const text = data.toString();
            output += text;

            const urlMatch = output.match(/Dev Server: (http:\/\/localhost:\d+)/);
            if (urlMatch) detectedUrl = urlMatch[1];

            if (
                !pollingStarted &&
                output.includes('Jay Stack dev server started successfully') &&
                detectedUrl
            ) {
                pollingStarted = true;
                pollHealth(
                    detectedUrl,
                    timeout,
                    (url) => resolve({ url, process: proc, stop }),
                    reject,
                );
            }
        });

        proc.stderr?.on('data', (data) => {
            output += data.toString();
        });

        proc.on('error', (err) => {
            clearTimeout(timeout);
            reject(new Error(`Failed to start dev server: ${err.message}`));
        });

        proc.on('exit', (code) => {
            if (!detectedUrl && code !== 0) {
                clearTimeout(timeout);
                reject(new Error(`Dev server exited with code ${code}\n${output}`));
            }
        });
    });
}

async function runBuild(): Promise<void> {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            reject(new Error(`Build did not complete within ${BUILD_TIMEOUT}ms`));
        }, BUILD_TIMEOUT);

        let output = '';

        const proc = spawn('yarn', ['build'], {
            cwd: PROJECT_ROOT,
            shell: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: { ...process.env, FORCE_COLOR: '0' },
        });

        proc.stdout?.on('data', (data) => {
            output += data.toString();
        });

        proc.stderr?.on('data', (data) => {
            output += data.toString();
        });

        proc.on('exit', (code) => {
            clearTimeout(timeout);
            if (code === 0) {
                resolve();
            } else {
                reject(new Error(`Build failed with code ${code}\n${output}`));
            }
        });

        proc.on('error', (err) => {
            clearTimeout(timeout);
            reject(new Error(`Build process error: ${err.message}`));
        });
    });
}

async function startStaticFileServer(dir: string, port: number): Promise<SmokeTestServer> {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            reject(new Error(`Static server did not start within 10000ms`));
        }, 10000);

        const url = `http://localhost:${port}`;
        const { createServer } = require('http') as typeof import('http');
        const fsSync = require('fs') as typeof import('fs');
        const pathMod = require('path') as typeof import('path');

        const MIME: Record<string, string> = {
            '.js': 'application/javascript',
            '.css': 'text/css',
            '.json': 'application/json',
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.svg': 'image/svg+xml',
            '.woff2': 'font/woff2',
        };

        const srv = createServer((req, res) => {
            const reqUrl = new URL(req.url || '/', `http://localhost:${port}`);
            const filePath = pathMod.join(dir, reqUrl.pathname);
            const normalized = pathMod.resolve(filePath);
            if (!normalized.startsWith(pathMod.resolve(dir))) {
                res.writeHead(403);
                res.end();
                return;
            }
            try {
                const content = fsSync.readFileSync(normalized);
                const ext = pathMod.extname(normalized);
                res.writeHead(200, {
                    'Content-Type': MIME[ext] || 'application/octet-stream',
                    'Access-Control-Allow-Origin': '*',
                });
                res.end(content);
            } catch {
                res.writeHead(404);
                res.end('Not Found');
            }
        });

        srv.listen(port, () => {
            clearTimeout(timeout);
            resolve({
                url,
                process: null as any,
                stop: async () => {
                    srv.close();
                    await new Promise((r) => setTimeout(r, 200));
                },
            });
        });

        srv.on('error', (err) => {
            clearTimeout(timeout);
            reject(err);
        });
    });
}

async function startProductionServer(
    port: number,
    extraArgs: string[] = [],
): Promise<SmokeTestServer> {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            reject(new Error(`Production server did not start within ${SERVER_STARTUP_TIMEOUT}ms`));
        }, SERVER_STARTUP_TIMEOUT);

        let output = '';
        const url = `http://localhost:${port}`;
        let pollingStarted = false;

        const proc = spawn('yarn', ['serve', '--port', String(port), '--test-mode', ...extraArgs], {
            cwd: PROJECT_ROOT,
            shell: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: { ...process.env, FORCE_COLOR: '0' },
        });

        const stop = async () => {
            try {
                await fetch(`${url}/_jay/shutdown`, { method: 'POST' });
                await new Promise((r) => setTimeout(r, 500));
            } catch {}
            proc.kill('SIGTERM');
            await new Promise((r) => setTimeout(r, 500));
        };

        proc.stdout?.on('data', (data) => {
            const text = data.toString();
            output += text;

            if (!pollingStarted && output.includes('Production server listening on')) {
                pollingStarted = true;
                pollHealth(url, timeout, (u) => resolve({ url: u, process: proc, stop }), reject);
            }
        });

        proc.stderr?.on('data', (data) => {
            output += data.toString();
        });

        proc.on('error', (err) => {
            clearTimeout(timeout);
            reject(new Error(`Failed to start production server: ${err.message}`));
        });

        proc.on('exit', (code) => {
            if (!output.includes('Production server listening on') && code !== 0) {
                clearTimeout(timeout);
                reject(new Error(`Production server exited with code ${code}\n${output}`));
            }
        });
    });
}

async function pollHealth(
    url: string,
    timeout: NodeJS.Timeout,
    resolve: (url: string) => void,
    reject: (err: Error) => void,
): Promise<void> {
    const startTime = Date.now();

    const poll = async () => {
        try {
            const response = await fetch(`${url}/_jay/health`);
            if (response.ok) {
                const data = await response.json();
                if (data.status === 'ready') {
                    clearTimeout(timeout);
                    resolve(url);
                    return;
                }
            }
        } catch {}

        if (Date.now() - startTime > SERVER_STARTUP_TIMEOUT - 1000) {
            clearTimeout(timeout);
            reject(new Error('Health endpoint never became ready'));
            return;
        }

        setTimeout(poll, HEALTH_POLL_INTERVAL);
    };

    poll();
}

async function fetchPage(
    baseUrl: string,
    pagePath: string,
): Promise<{ status: number; body: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

    try {
        const response = await fetch(`${baseUrl}${pagePath}`, {
            signal: controller.signal,
        });
        const body = await response.text();
        return { status: response.status, body };
    } finally {
        clearTimeout(timeout);
    }
}

// DL#243: SSR writes `<!--jc:COORD-->` comments for hydration; text-level assertions ignore them.
function withoutCoordinateComments(body: string): string {
    return body.replace(/<!--jc:[^>]*-->/g, '');
}

function expectPage(body: string) {
    expect(body).toMatch(/<!doctype html>/i);
    expect(body).not.toMatch(/client error/i);
    expect(body).not.toMatch(/server error/i);
}

// =========================================================================
// DL#242 / DL#243 — text adoption, client side (Playwright)
// SSR is correct for every /text-adoption/ case; the bugs are in hydration, which only a browser sees.
// The page is stepped through its four ViewStates (Step button) and every case is compared with the
// text it must show. These tests are the DL#243 success criteria: they fail until it is implemented.
// =========================================================================

interface TextAdoptionState {
    L: string; // label
    E: string; // empty: '' at SSR
    A: boolean; // flagA: true at SSR
    B: boolean; // flagB: false at SSR
    items: { label: string; hot?: boolean }[];
    noItems: string[];
}

const TEXT_ADOPTION_STEPS: TextAdoptionState[] = [
    {
        L: 'L0',
        E: '',
        A: true,
        B: false,
        items: [{ label: 'a', hot: true }, { label: 'b' }],
        noItems: [],
    },
    {
        L: 'L1',
        E: 'E1',
        A: false,
        B: true,
        items: [{ label: 'b', hot: true }, { label: 'c' }],
        noItems: ['x'],
    },
    { L: 'L2', E: '', A: true, B: true, items: [{ label: 'a' }], noItems: [] },
    { L: 'L3', E: 'E3', A: false, B: false, items: [], noItems: [] },
];

// Expected text of every `.c-*` case (whitespace collapsed), mirroring page.jay-html.
function expectedTextAdoption(
    { L, E, A, B, items, noItems }: TextAdoptionState,
    count: number,
): Record<string, string> {
    const cases: Record<string, string> = {
        'c-element': L,
        'c-element-ref': L,
        'c-element-empty': E,
        'c-before-true': `${L}${A ? ' A' : ''}`,
        'c-before-false': `${L}${B ? ' B' : ''} tail`,
        'c-static-false': `head${B ? ' B' : ''} tail`,
        'c-between-static': A ? '1mid2' : 'mid',
        'c-between-dynamic': `${A ? '1' : ''}mid ${L}${B ? '2' : ''}`,
        'c-empty-between': A ? `1${E}2` : E,
        'c-empty-whitespace': `${E}${A ? ' A' : ''}`,
        'c-slow-and-fast': `Slow title${A ? ' A' : ''} ${L}`,
        'c-bang': `${!A}${B ? ' B' : ''}`,
        'c-spaced-dot': `${L.replace('L', 'N')}${B ? ' B' : ''}`,
        'c-absent-start': `${B ? 'B ' : ''}tail`,
        'c-absent-end': `head${B ? ' B' : ''}`,
        'c-absent-two': `a ${B ? '12' : ''} z`,
        'c-fast-if-static': `head ${L}${B ? ' B' : ''}`,
        'c-fast-if-shift': `${L}${B ? 'B' : ''}`,
        'c-fast-if-guarded': `head tail${B ? ' B' : ''}`,
        'c-slow-if': `head ${L}${B ? ' B' : ''}`,
        'c-slow-if-true': `head S ${L}${B ? ' B' : ''}`,
        'c-formatted': `${L}${B ? ' B' : ''} tail`,
        'c-component': `${L}${B ? ' Button: Go' : ''} tail`,
        'c-comment-dynamic': `head ${L}${B ? ' B' : ''}`,
        'c-comment-static': `a b${B ? ' B' : ''} z`,
        'c-comment-text-only': `${L}${E}`,
        'c-foreach': `${L}: ${items.map((i) => i.label).join('')} (${count})`,
        'c-foreach-empty': `${L}: ${noItems.join('')} end`,
        'c-item-root': items.map((i) => i.label).join(' '),
        'c-item-mixed': items.map((i) => `${i.label} of ${L}${i.hot ? ' hot' : ''}`).join(' '),
        'c-mixed': `Count ${count} +1 clicks`,
        'c-dynamic-attr': `${L} on=${A}`,
    };
    return Object.fromEntries(
        Object.entries(cases).map(([k, v]) => [k, v.replace(/\s+/g, ' ').trim()]),
    );
}

function readTextAdoption(page: Page): Promise<Record<string, string>> {
    return page.evaluate(() => {
        const t = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
        const out: Record<string, string> = {};
        for (const el of Array.from(document.querySelectorAll('[class^="c-"]'))) {
            const key = el.className.split(' ')[0];
            out[key] =
                el.tagName === 'UL'
                    ? t(
                          Array.from(el.children)
                              .map((li) => t(li.textContent))
                              .join(' '),
                      )
                    : t(el.textContent);
            if (key === 'c-dynamic-attr') out[key] += ` on=${el.classList.contains('on')}`;
        }
        return out;
    });
}

function registerTextAdoptionHydrationTests(getServer: () => SmokeTestServer) {
    describe('/text-adoption — hydration (DL#242 / DL#243)', () => {
        let browser: Browser;
        let page: Page;
        const warnings: string[] = [];
        const errors: string[] = [];
        let count = 0;

        const step = async () => {
            await page.click('button:has-text("Step")');
            await page.waitForTimeout(50);
        };

        beforeAll(async () => {
            browser = await chromium.launch();
            page = await browser.newPage();
            page.on('console', (msg) => {
                if (msg.text().includes('[jay hydration]')) warnings.push(msg.text());
                else if (msg.type() === 'error') errors.push(msg.text());
            });
            page.on('pageerror', (err) => errors.push(err.message));
            // Network-idle, not `__jay.automation`: production builds do not install the automation API.
            await page.goto(`${getServer().url}/text-adoption/`, { waitUntil: 'networkidle' });
        }, 30000);

        afterAll(async () => {
            await browser?.close();
        });

        // Sequential: each test advances the page one Step from where the previous one left it.
        it('step 0 (as hydrated) — every case shows its SSR text', async () => {
            expect(await readTextAdoption(page)).toEqual(
                expectedTextAdoption(TEXT_ADOPTION_STEPS[0], count),
            );
        });

        for (const [i, label] of [
            [1, 'step 1 — flags flip, empty fills, lists change'],
            [2, 'step 2 — both flags on, one item'],
            [3, 'step 3 — lists emptied on the client'],
            [0, 'step 0 again — back to the SSR state'],
            [1, 'step 1 again — re-show after hide'],
        ] as const) {
            it(label, async () => {
                await step();
                expect(await readTextAdoption(page)).toEqual(
                    expectedTextAdoption(TEXT_ADOPTION_STEPS[i], count),
                );
            });
        }

        it('mixed-content button still works after stepping', async () => {
            await page.click('button:has-text("+1")');
            await page.waitForTimeout(50);
            count++;
            expect(await readTextAdoption(page)).toEqual(
                expectedTextAdoption(TEXT_ADOPTION_STEPS[1], count),
            );
        });

        it('no [jay hydration] warnings', () => {
            expect(warnings).toEqual([]);
        });

        it('no console errors or page errors', () => {
            expect(errors).toEqual([]);
        });
    });
}

// =========================================================================
// DL#262 — preformatted text and literal braces (Playwright)
// Whitespace is the point, so every case compares the exact textContent: as the server rendered it
// (JavaScript off), as hydrated, and after each Step (text written on the client, a conditional
// <pre> and forEach items created on the client).
// =========================================================================

interface PreformattedState {
    label: string;
    count: number;
    shown: boolean;
    items: string[];
}

const PREFORMATTED_STEPS: PreformattedState[] = [
    { label: 'L0', count: 0, shown: false, items: ['A'] },
    { label: 'L1', count: 1, shown: true, items: ['B', 'A'] },
    { label: 'L2', count: 22, shown: false, items: [] },
];

function expectedPreformatted({
    label,
    count,
    shown,
    items,
}: PreformattedState): Record<string, string | null> {
    return {
        'p-static': 'export interface Item {\n    name: string;\n\n    count: number;\n}',
        'p-leading-newline': 'first line\n    indented',
        'p-slow': 'function f(x) {\n    return { x };\n}',
        'p-fast': 'tags:\n  - tag: text\n    type: data',
        'p-mixed': `label: ${label}\n    count:  ${count}`,
        'p-elements': `a b\n${label}`,
        'p-conditional': shown ? `shown {\n    ${label}\n}` : null,
        'p-items': items.map((name) => `item { ${name} }\n  of ${label}`).join('|'),
        'p-braces': 'a { b } c, use {title} to bind',
        'p-braces-dynamic': `{x} & ${label}`,
    };
}

function readPreformatted(page: Page): Promise<Record<string, string | null>> {
    return page.evaluate(() => {
        const text = (selector: string) => document.querySelector(selector)?.textContent ?? null;
        const items = Array.from(document.querySelectorAll('.p-items > pre'));
        return {
            'p-static': text('.p-static'),
            'p-leading-newline': text('.p-leading-newline'),
            'p-slow': text('.p-slow'),
            'p-fast': text('.p-fast'),
            'p-mixed': text('.p-mixed'),
            'p-elements': text('.p-elements'),
            'p-conditional': text('.p-conditional'),
            'p-items': items.map((pre) => pre.textContent).join('|'),
            'p-braces': text('.p-braces'),
            'p-braces-dynamic': text('.p-braces-dynamic'),
        };
    });
}

const PREFORMATTED_MD = `# Preformatted

## Static code

\`\`\`ts
export interface Item {
    name: string;

    count: number;
}
\`\`\`

## Leading newline (dropped, as by the browser)

\`\`\`
first line
    indented
\`\`\`

## Bound code samples

\`\`\`ts
function f(x) {
    return { x };
}
\`\`\`

\`\`\`yaml
tags:
  - tag: text
    type: data
\`\`\`

## Static text and interactive bindings

\`\`\`
label: L0
    count:  0
\`\`\`

\`\`\`
a b
L0
\`\`\`

## Created on the client

\`\`\`
item { A }
  of L0
\`\`\`

## Literal braces outside pre

a { b } c, use \`{title}\` to bind

{x} & L0
`;

function registerPreformattedTests(getServer: () => SmokeTestServer) {
    describe('/preformatted — whitespace and literal braces (DL#262)', () => {
        let browser: Browser;
        let page: Page;
        const warnings: string[] = [];
        const errors: string[] = [];

        beforeAll(async () => {
            browser = await chromium.launch();
            page = await browser.newPage();
            page.on('console', (msg) => {
                if (msg.text().includes('[jay hydration]')) warnings.push(msg.text());
                else if (msg.type() === 'error') errors.push(msg.text());
            });
            page.on('pageerror', (err) => errors.push(err.message));
            await page.goto(`${getServer().url}/preformatted/`, { waitUntil: 'networkidle' });
        }, 30000);

        afterAll(async () => {
            await browser?.close();
        });

        it('the server-rendered DOM (JavaScript off) shows every case exactly', async () => {
            const context = await browser.newContext({ javaScriptEnabled: false });
            const ssrPage = await context.newPage();
            await ssrPage.goto(`${getServer().url}/preformatted/`);
            expect(await readPreformatted(ssrPage)).toEqual(
                expectedPreformatted(PREFORMATTED_STEPS[0]),
            );
            await context.close();
        });

        it('step 0 (as hydrated) — every case shows its SSR text', async () => {
            expect(await readPreformatted(page)).toEqual(
                expectedPreformatted(PREFORMATTED_STEPS[0]),
            );
        });

        // Sequential: each test advances the page one Step from where the previous one left it.
        for (const [i, label] of [
            [1, 'step 1 — client-written text, conditional shown, an item created'],
            [2, 'step 2 — conditional removed, list emptied'],
            [0, 'step 0 again — back to the SSR state'],
        ] as const) {
            it(label, async () => {
                await page.click('button:has-text("Step")');
                await page.waitForTimeout(50);
                expect(await readPreformatted(page)).toEqual(
                    expectedPreformatted(PREFORMATTED_STEPS[i]),
                );
            });
        }

        it('no [jay hydration] warnings', () => {
            expect(warnings).toEqual([]);
        });

        it('no console errors or page errors', () => {
            expect(errors).toEqual([]);
        });

        it('the markdown twin has fenced code blocks with whitespace and braces', async () => {
            const response = await fetch(`${getServer().url}/preformatted.md`);
            expect(response.status).toBe(200);
            const body = await response.text();
            expect(body.replace(/^---\n[\s\S]*?\n---\n\n/, '')).toEqual(PREFORMATTED_MD);
        });
    });
}

// DL#244 P2 — an async group among adoptDynamicElement children takes one position (the pending
// placeholder, swapped 1:1 for the resolved content), so the `if`, the text and the button beside it
// keep hydrating in place.
function registerAsyncDataHydrationTests(getServer: () => SmokeTestServer) {
    describe('/async-data — hydration (DL#244)', () => {
        let browser: Browser;
        let page: Page;
        const warnings: string[] = [];
        const errors: string[] = [];

        const mixedText = () =>
            page.evaluate(() =>
                (document.querySelector('.async-mixed')?.textContent ?? '')
                    .replace(/\s+/g, ' ')
                    .trim(),
            );
        const bump = async () => {
            await page.click('.async-mixed button');
            await page.waitForTimeout(50);
        };

        beforeAll(async () => {
            browser = await chromium.launch();
            page = await browser.newPage();
            page.on('console', (msg) => {
                if (msg.text().includes('[jay hydration]')) warnings.push(msg.text());
                else if (msg.type() === 'error') errors.push(msg.text());
            });
            page.on('pageerror', (err) => errors.push(err.message));
            await page.goto(`${getServer().url}/async-data/`, { waitUntil: 'networkidle' });
        }, 30000);

        afterAll(async () => {
            await browser?.close();
        });

        it('as hydrated — the resolved note sits between the absent if and the text', async () => {
            expect(await mixedText()).toEqual('note count 0 +1');
        });

        it('bump — the if appears before the note and the count updates', async () => {
            await bump();
            expect(await mixedText()).toEqual('Bnote count 1 +1');
        });

        it('bump again — the if is removed, the note stays', async () => {
            await bump();
            expect(await mixedText()).toEqual('note count 2 +1');
        });

        it('no [jay hydration] warnings', () => {
            expect(warnings).toEqual([]);
        });

        it('no console errors or page errors', () => {
            expect(errors).toEqual([]);
        });
    });
}

// DL#299 — each when-* block renders without its siblings, and an outcome with no block leaves nothing.
function registerAsyncOptionalBlocksTests(getServer: () => SmokeTestServer) {
    describe('/async-optional-blocks — optional when-* blocks (DL#299)', () => {
        let browser: Browser;
        let page: Page;
        const warnings: string[] = [];
        const errors: string[] = [];

        const text = (selector: string) =>
            page.evaluate(
                (s) => document.querySelector(s)?.textContent?.replace(/[ ]+/g, ' ').trim(),
                selector,
            );

        beforeAll(async () => {
            browser = await chromium.launch();
            page = await browser.newPage();
            page.on('console', (msg) => {
                if (msg.text().includes('[jay hydration]')) warnings.push(msg.text());
                else if (msg.type() === 'error') errors.push(msg.text());
            });
            page.on('pageerror', (err) => errors.push(err.message));
            await page.goto(`${getServer().url}/async-optional-blocks/`, {
                waitUntil: 'networkidle',
            });
        }, 30000);

        afterAll(async () => {
            await browser?.close();
        });

        it('the response is a complete document', async () => {
            const response = await fetch(`${getServer().url}/async-optional-blocks/`);
            expect(response.status).toEqual(200);
            expect((await response.text()).trimEnd()).toMatch(/<\/html>$/);
        });

        it('a when-loading alone disappears once the promise settles', async () => {
            expect(await text('.loading-only')).toEqual('');
        });

        it('a when-resolved alone shows the value', async () => {
            expect(await text('.mixed')).toEqual('note count 0 +1');
        });

        it('a value with quotes, a newline and a backslash is shown unchanged', async () => {
            expect(await text('.lines')).toEqual(`it's "one"\ntwo \\ three`);
        });

        it('a rejection without when-rejected leaves nothing', async () => {
            expect(await text('.broken')).toEqual('');
        });

        it('a when-rejected alone shows the error', async () => {
            expect(await text('.broken-error')).toEqual('Error: down');
        });

        it('the page is interactive and the if appears before the note', async () => {
            await page.click('.mixed button');
            await page.waitForTimeout(50);
            expect(await text('.mixed')).toEqual('Bnote count 1 +1');
        });

        it('no [jay hydration] warnings', () => {
            expect(warnings).toEqual([]);
        });

        it('no console errors or page errors', () => {
            expect(errors).toEqual([]);
        });
    });
}

// DL#301 — async blocks where the HTML parser rearranges the server's markup: table parts, <p>,
// <select> and <svg>. The <ul> list is the control that works.
function registerAsyncInContextTests(getServer: () => SmokeTestServer) {
    describe('/async-in-context — async blocks in tables, paragraphs, select and svg (DL#301)', () => {
        let browser: Browser;
        let page: Page;
        const warnings: string[] = [];
        const errors: string[] = [];

        const texts = (selector: string) =>
            page.evaluate(
                (s) => [...document.querySelectorAll(s)].map((el) => el.textContent?.trim()),
                selector,
            );
        const text = (selector: string) =>
            page.evaluate(
                (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim(),
                selector,
            );

        beforeAll(async () => {
            browser = await chromium.launch();
            page = await browser.newPage();
            page.on('console', (msg) => {
                if (msg.text().includes('[jay hydration]')) warnings.push(msg.text());
                else if (msg.type() === 'error') errors.push(msg.text());
            });
            page.on('pageerror', (err) => errors.push(err.message));
            await page.goto(`${getServer().url}/async-in-context/`, { waitUntil: 'networkidle' });
            // The promises resolve after 500ms; wait until every placeholder is swapped.
            await page.waitForFunction(() => document.querySelector('[jay-async]') === null, null, {
                timeout: 5000,
            });
        }, 30000);

        afterAll(async () => {
            await browser?.close();
        });

        it('the response is a complete document', async () => {
            const response = await fetch(`${getServer().url}/async-in-context/`);
            expect(response.status).toEqual(200);
            expect((await response.text()).trimEnd()).toMatch(/<\/html>$/);
        });

        it('no content lands between the blocks', async () => {
            const stray = await page.evaluate(() =>
                [...document.querySelector('#target > div')!.childNodes]
                    .filter((node) => node.nodeType === Node.TEXT_NODE)
                    .map((node) => node.textContent!.trim())
                    .filter(Boolean),
            );
            expect(stray).toEqual([]);
        });

        it('a resolved row replaces the loading row in its table', async () => {
            expect(await texts('.table-rows td')).toEqual(['row']);
        });

        it('a resolved row without when-loading is a row of its table', async () => {
            expect(await texts('.table-resolved-only td')).toEqual(['cells']);
        });

        it('a resolved cell replaces the loading cell in its row', async () => {
            expect(await texts('.table-cell td')).toEqual(['first', 'cell']);
        });

        it('the paragraph keeps its async block, text and button', async () => {
            expect(await text('.paragraph')).toEqual('note count 0 +1');
        });

        it('the paragraph is interactive after hydration', async () => {
            await page.click('.paragraph button');
            await page.waitForTimeout(50);
            expect(await text('.paragraph')).toEqual('Bnote count 1 +1');
        });

        it('a resolved option replaces the loading option', async () => {
            expect(await texts('.select option')).toEqual(['choice']);
        });

        it('a resolved svg text is an svg element inside the svg', async () => {
            const labels = await page.evaluate(() =>
                [...document.querySelectorAll('.svg text')].map(
                    (el) => `${el.textContent} ${el instanceof SVGElement}`,
                ),
            );
            expect(labels).toEqual(['label true']);
        });

        it('a resolved list item replaces the loading item (control)', async () => {
            expect(await texts('.list li')).toEqual(['item']);
        });

        it('no [jay hydration] warnings', () => {
            expect(warnings).toEqual([]);
        });

        it('no console errors or page errors', () => {
            expect(errors).toEqual([]);
        });
    });
}

// =========================================================================
// DL#278 — page variants: /phases has page.b.jay-html beside page.jay-html, sharing page.ts and the
// contract. Dev mode serves it for ?_jay_page_variant=b through slow, fast and interactive phases.
// =========================================================================

function registerPageVariantTests(getServer: () => SmokeTestServer) {
    describe('/phases?_jay_page_variant=b — page variant (DL#278)', () => {
        let browser: Browser;
        let page: Page;
        const warnings: string[] = [];
        const errors: string[] = [];

        beforeAll(async () => {
            browser = await chromium.launch();
            page = await browser.newPage();
            page.on('console', (msg) => {
                if (msg.text().includes('[jay hydration]')) warnings.push(msg.text());
                else if (msg.type() === 'error') errors.push(msg.text());
            });
            page.on('pageerror', (err) => errors.push(err.message));
            await page.goto(`${getServer().url}/phases/?_jay_page_variant=b`, {
                waitUntil: 'networkidle',
            });
        }, 30000);

        afterAll(async () => {
            await browser?.close();
        });

        it('serves the variant design with slow and fast data', async () => {
            const { status, body } = await fetchPage(
                getServer().url,
                '/phases/?_jay_page_variant=b',
            );
            expect(status).toBe(200);
            expect(body).toMatch(/<section class="phases-variant-b"/);
            expect(body).toMatch(/<h2[^>]*>Phases Test<\/h2>/);
            expect(withoutCoordinateComments(body)).toMatch(/rendered at request time/);
        });

        it('still serves the default design without the param', async () => {
            const { body } = await fetchPage(getServer().url, '/phases/');
            expect(body).toMatch(/<h1[^>]*>Phases Test<\/h1>/);
            expect(body).not.toMatch(/phases-variant-b/);
        });

        it('an unknown variant returns 404', async () => {
            const { status } = await fetchPage(getServer().url, '/phases/?_jay_page_variant=zzz');
            expect(status).toBe(404);
        });

        it('hydrates — a click updates the variant counter', async () => {
            expect(await page.textContent('.phases-variant-b .click-count')).toEqual('0');
            await page.click('.phases-variant-b button');
            await page.waitForTimeout(50);
            expect(await page.textContent('.phases-variant-b .click-count')).toEqual('1');
        });

        it('no [jay hydration] warnings', () => {
            expect(warnings).toEqual([]);
        });

        it('no console errors or page errors', () => {
            expect(errors).toEqual([]);
        });
    });
}

// =========================================================================
// DL#127 / DL#281 — page freezes
// Dev mode only. Saves a freeze over HTTP, checks it is written to the committed
// .jay-workbench/freezes/ folder, and serves it back with ?_jay_freeze=<id>.
// =========================================================================

function registerFreezeTests(getServer: () => SmokeTestServer) {
    describe('/phases?_jay_freeze=<id> — page freeze (DL#281)', () => {
        const workbenchDir = path.join(PROJECT_ROOT, '.jay-workbench');
        const workbenchExisted = fs.existsSync(workbenchDir);
        const viewState = {
            slowTitle: 'Phases Test',
            fastMessage: 'frozen fast message',
            clickCount: 7,
        };
        const savedIds: string[] = [];
        let entry: { id: string; route: string; viewState: object; createdAt: string };

        afterAll(() => {
            if (!workbenchExisted) fs.rmSync(workbenchDir, { recursive: true, force: true });
            else
                for (const id of savedIds)
                    fs.rmSync(path.join(workbenchDir, 'freezes', `${id}.json`), { force: true });
        });

        it('saves a freeze into .jay-workbench/freezes', async () => {
            const res = await fetch(`${getServer().url}/_jay/freeze`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ route: '/phases', viewState }),
            });
            expect(res.status).toBe(200);
            entry = await res.json();
            savedIds.push(entry.id);
            expect(entry.route).toEqual('/phases');
            expect(entry.viewState).toEqual(viewState);

            const saved = fs.readFileSync(
                path.join(workbenchDir, 'freezes', `${entry.id}.json`),
                'utf-8',
            );
            expect(JSON.parse(saved)).toEqual(entry);
        });

        it('serves the frozen ViewState instead of running the component', async () => {
            const { status, body } = await fetchPage(
                getServer().url,
                `/phases/?_jay_freeze=${entry.id}`,
            );
            const text = withoutCoordinateComments(body);
            expect(status).toBe(200);
            expect(text).toMatch(/<p class="fast-message"[^>]*>frozen fast message<\/p>/);
            expect(text).toMatch(/<p class="click-count"[^>]*>Clicks: 7<\/p>/);
            expect(text).not.toMatch(/rendered at request time/);
        });

        it('an unknown freeze returns 404', async () => {
            const { status } = await fetchPage(getServer().url, '/phases/?_jay_freeze=zzz');
            expect(status).toBe(404);
        });

        describe('/freeze-me and /freezes pages', () => {
            let browser: Browser;
            let page: Page;
            let pageFreezeId: string;
            const errors: string[] = [];

            beforeAll(async () => {
                browser = await chromium.launch();
                page = await browser.newPage();
                page.on('console', (msg) => {
                    if (msg.type() === 'error') errors.push(msg.text());
                });
                page.on('pageerror', (err) => errors.push(err.message));
            }, 30000);

            afterAll(async () => {
                await browser?.close();
            });

            it('/freeze-me — changes state, then freezes itself', async () => {
                await page.goto(`${getServer().url}/freeze-me/`, { waitUntil: 'networkidle' });
                await page.click('button:has-text("+1")');
                await page.click('button:has-text("+1")');
                await page.click('button:has-text("Toggle highlight")');
                await page.click('button:has-text("Freeze this page")');
                await page.waitForSelector('.frozen-link');

                const status = await page.textContent('.freeze-status');
                pageFreezeId = status!.replace('Saved freeze ', '');
                savedIds.push(pageFreezeId);
                expect(status).toEqual(`Saved freeze ${pageFreezeId}`);
                expect(await page.getAttribute('.frozen-link', 'href')).toEqual(
                    `/freeze-me/?_jay_freeze=${pageFreezeId}`,
                );
                expect(
                    fs.existsSync(path.join(workbenchDir, 'freezes', `${pageFreezeId}.json`)),
                ).toBe(true);
            });

            it('the frozen copy shows the state at freeze time', async () => {
                await page.click('.frozen-link');
                await page.waitForURL(/_jay_freeze=/);
                expect(await page.textContent('.count')).toEqual('Count: 2');
                expect(await page.textContent('.highlight')).toEqual('Highlighted');
                expect(await page.textContent('.freeze-status')).toEqual('');
                expect(await page.$('.frozen-link')).toBeNull();
            });

            it('/freezes — lists the freeze and links to its frozen page', async () => {
                await page.goto(`${getServer().url}/freezes/`, { waitUntil: 'networkidle' });
                const links = await page.$$eval('.freeze-link', (as) =>
                    as.map((a) => ({ text: a.textContent, href: a.getAttribute('href') })),
                );
                expect(links).toEqual(
                    expect.arrayContaining([
                        { text: pageFreezeId, href: `/freeze-me/?_jay_freeze=${pageFreezeId}` },
                        { text: entry.id, href: `/phases?_jay_freeze=${entry.id}` },
                    ]),
                );

                await page.click(`.freeze-link[href$="=${pageFreezeId}"]`);
                await page.waitForURL(/_jay_freeze=/);
                expect(await page.textContent('.count')).toEqual('Count: 2');
            });

            it('no console errors or page errors', () => {
                expect(errors).toEqual([]);
            });
        });
    });
}

// =========================================================================
// DL#239 — long-running actions (poll + resumable stream segments)
// Registered in both dev and production-self-hosted modes (both read .jay
// server.actionPollAfterMs). Exercises the full HTTP path a browser client drives:
// the SSR-injected seed, the 202 + ticket poll for value/query, and NDJSON stream segments.
// =========================================================================

/** DL#285 — the editing-policy demo: queries as dev-only actions, and the panel in what-is-this.html. */
function registerPolicyTests(getServer: () => SmokeTestServer) {
    const FILE = 'src/pages/policy/page.jay-html';

    async function callAction(name: string, input: object) {
        const response = await fetch(`${getServer().url}/_jay/actions/${name}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
        });
        return response.json();
    }

    describe('/policy — editing policy (DL#285)', () => {
        it('renders without policy attributes of the author', async () => {
            const { status, body } = await fetchPage(getServer().url, '/policy/');
            expect(status).toBe(200);
            expect(body).toMatch(/Card: Starter/);
            expect(body).toMatch(/Second item/);
            expect(body.match(/ jay-policy=/g)).toBeNull();
        });

        const policy = async () => {
            const { data } = await callAction('policy.file', {});
            return data.policy;
        };

        it('policy.file has the roles, and the library describes them', async () => {
            const parsed = await policy();
            expect(parsed.defaultRole).toBe('client');
            expect(Object.keys(parsed.roles)).toEqual([
                'client',
                'copywriter',
                'stylist',
                'developer',
            ]);
            expect(describeRole(parsed, 'stylist')).toBe(
                'content and design: yes; create, code, delete, policy: no; publish: direct',
            );
        });

        it('content/design/publish per part, for one role and for a union', async () => {
            const parsed = await policy();
            const source = fs.readFileSync(path.join(PROJECT_ROOT, FILE), 'utf-8');
            const summary = (...roles: string[]) =>
                Object.fromEntries(
                    permissionMap(parsed, roles, FILE, source).map(
                        ({ parts, rules, onViolation }) => [
                            parts.join('>') || 'file',
                            [rules.content, rules.design, rules.publish, onViolation].join(' '),
                        ],
                    ),
                );
            const everywhere = (value: string) => ({
                file: value,
                price: value,
                'pricing-card': value,
                legal: value,
                'legal>legal-contact': value,
                'legal>legal-date': value,
                note: value,
                item: value,
            });
            expect(summary('client')).toEqual({
                file: 'yes designSystemOnly review review',
                price: 'no designSystemOnly review review',
                'pricing-card': 'yes no review review',
                legal: 'no no review block',
                'legal>legal-contact': 'yes no review block',
                'legal>legal-date': 'no no review block',
                note: 'yes designSystemOnly review review',
                item: 'yes designSystemOnly review review',
            });
            expect(summary('copywriter')).toEqual(everywhere('yes no review review'));
            expect(summary('stylist')).toEqual(everywhere('yes yes direct review'));
            expect(summary('copywriter', 'stylist')).toEqual(everywhere('yes yes direct review'));
        });

        it('names the role and selector behind a rule', async () => {
            const { decidedBy } = permissionsAt(await policy(), ['client', 'copywriter'], FILE, [
                'legal',
                'legal-contact',
            ]);
            expect([decidedBy.content, decidedBy.design]).toEqual([
                { role: 'client', selector: `${FILE}#legal-contact` },
                { role: 'client', selector: `${FILE}#legal` },
            ]);
        });

        it('what-is-this.html shows the parts, the rules and one box per part', async () => {
            const browser = await chromium.launch();
            try {
                const page = await browser.newPage({ viewport: { width: 1400, height: 1100 } });
                const problems: string[] = [];
                page.on('pageerror', (e) => problems.push(e.message));
                const actions: string[] = [];
                page.on('request', (r) => {
                    const name = r.url().split('/_jay/actions/')[1];
                    if (name) actions.push(name);
                });
                await page.goto(`${getServer().url}/what-is-this.html`);
                await page.waitForSelector('#roles input');
                await page.selectOption('#preset', '/policy');
                const frame = page.frameLocator('#frame');
                await frame.locator('.item').first().waitFor();
                await page.waitForLoadState('networkidle');

                const partsAt = async (selector: string, position?: { x: number; y: number }) => {
                    const box = (await frame.locator(selector).first().boundingBox())!;
                    const { x, y } = position ?? { x: box.width / 2, y: box.height / 2 };
                    await page.mouse.move(box.x + x, box.y + y);
                    await page.waitForTimeout(400);
                    return page
                        .locator('#permissions .row')
                        .evaluateAll((rows) =>
                            rows.slice(0, 2).map((r) => r.querySelector('.v')!.textContent),
                        );
                };
                expect(await partsAt('.price')).toEqual(['price', `no — client, ${FILE}#price`]);
                expect(await partsAt('.price-line', { x: 5, y: 8 })).toEqual([
                    'none — the rules of the file',
                    'yes — client, **',
                ]);
                expect(await partsAt('.legal-date')).toEqual([
                    'legal › legal-date',
                    `no — client, ${FILE}#legal`,
                ]);
                expect(await page.locator('#permissions .row .k').allTextContents()).toEqual([
                    'parts',
                    'content',
                    'design',
                    'code',
                    'create',
                    'delete',
                    'policy',
                    'publish',
                    'onViolation',
                ]);

                await page.check('#tintOn');
                await page.waitForSelector('#tints .tint');
                const tints = () =>
                    page
                        .locator('#tints .tint')
                        .evaluateAll((els) =>
                            els.map((el) => [
                                (el as HTMLElement).dataset.part,
                                el.className.replace('tint ', ''),
                            ]),
                        );
                expect(await tints()).toEqual([
                    ['', 'conditional'],
                    ['price', 'conditional'],
                    ['pricing-card', 'conditional'],
                    ['legal', 'locked'],
                    ['legal legal-contact', 'conditional'],
                    ['legal legal-date', 'locked'],
                    ['note', 'conditional'],
                    ['note', 'conditional'],
                    ['item', 'conditional'],
                    ['item', 'conditional'],
                ]);

                await page.check('#roles input[value=copywriter]');
                await page.check('#roles input[value=stylist]');
                await page.waitForTimeout(400);
                expect((await tints()).map(([, color]) => color)).toEqual(
                    Array(10).fill('editable'),
                );
                if (process.env.POLICY_SCREENSHOT) {
                    await page.uncheck('#roles input[value=copywriter]');
                    await page.uncheck('#roles input[value=stylist]');
                    await partsAt('.legal-contact');
                    await page.screenshot({ path: process.env.POLICY_SCREENSHOT });
                }
                expect(problems).toEqual([]);
                // The page computes the permissions itself, without a request per element.
                expect(actions).toEqual(['policy.file']);
            } finally {
                await browser.close();
            }
        }, 60000);
    });
}

function registerDeferredPollingTests(getServer: () => SmokeTestServer) {
    describe('DL#239 — long-running actions', () => {
        const base = () => getServer().url;

        // The client derives tickets from the seed the server injects into the page.
        async function readSeed(): Promise<string> {
            const { body } = await fetchPage(base(), '/long-actions/');
            const m = body.match(/window\.__jay\.actionSeed=("(?:[^"\\]|\\.)*")/);
            if (!m) throw new Error('no window.__jay.actionSeed injected into the page');
            return JSON.parse(m[1]) as string;
        }

        it('/long-actions — page renders', async () => {
            const { status, body } = await fetchPage(base(), '/long-actions/');
            expect(status).toBe(200);
            expect(body).toMatch(/Long Actions Test/);
        });
        const ticketFor = (seed: string, n = 0) => `${seed}.${n}`;

        async function pollValue(ticket: string): Promise<Response> {
            for (let i = 0; i < 50; i++) {
                const res = await fetch(`${base()}/_jay/action-results/${ticket}`);
                if (res.status !== 202) return res;
            }
            throw new Error('poll never completed');
        }

        async function parseNdjson(res: Response): Promise<any[]> {
            return (await res.text())
                .split('\n')
                .filter((l) => l.trim())
                .map((l) => JSON.parse(l));
        }

        it('injects window.__jay.actionSeed into the page', async () => {
            const seed = await readSeed();
            expect(seed).toMatch(/^[^.]+\.[^.]+$/); // nonce.mac
        });

        it('defers a long POST action and delivers the result via poll', async () => {
            const ticket = ticketFor(await readSeed());
            const first = await fetch(`${base()}/_jay/actions/long.slowAction`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Jay-Action-Ticket': ticket },
                body: JSON.stringify({ label: 'hi' }),
            });
            expect(first.status).toBe(202);
            expect(first.headers.get('cache-control')).toBe('private, no-store');
            expect((await first.json()).pending.ticket).toBe(ticket);

            const done = await pollValue(ticket);
            expect(done.status).toBe(200);
            const json = await done.json();
            expect(json.success).toBe(true);
            expect(json.data).toMatchObject({ label: 'hi', at: 'slowAction' });
        });

        it('defers a long GET query', async () => {
            const ticket = ticketFor(await readSeed());
            const first = await fetch(`${base()}/_jay/actions/long.slowQuery`, {
                headers: { 'Jay-Action-Ticket': ticket },
            });
            expect(first.status).toBe(202);
            const done = await pollValue(ticket);
            expect(done.status).toBe(200);
            expect((await done.json()).data).toMatchObject({ value: 'slow-query-result' });
        });

        it('404s a bad-MAC ticket on the result route', async () => {
            const res = await fetch(`${base()}/_jay/action-results/nonce.badmac.0`);
            expect(res.status).toBe(404);
            expect((await res.json()).error.code).toBe('RESULT_NOT_FOUND');
        });

        // ~5s: the ticker's gaps grow (95·n), so later chunks are seconds apart.
        it('streams a long action in resumable segments', async () => {
            const ticket = ticketFor(await readSeed());
            const chunks: number[] = [];
            let done = false;

            let events = await parseNdjson(
                await fetch(`${base()}/_jay/actions/long.ticker`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Jay-Action-Ticket': ticket },
                    body: JSON.stringify({ n: 10 }),
                }),
            );
            for (let guard = 0; guard < 50 && !done; guard++) {
                for (const e of events) {
                    if ('chunk' in e) chunks.push(e.chunk);
                    else if (e.done) done = true;
                    else if (e.error) throw new Error('stream error: ' + e.error);
                }
                if (done) break;
                events = await parseNdjson(
                    await fetch(`${base()}/_jay/action-results/${ticket}?from=${chunks.length}`),
                );
            }
            expect(done).toBe(true);
            expect(chunks).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        }, 20000);

        it('a fast action with a ticket returns 200 directly (within budget)', async () => {
            const ticket = ticketFor(await readSeed());
            const res = await fetch(`${base()}/_jay/actions/counter.getCount`, {
                headers: { 'Jay-Action-Ticket': ticket },
            });
            expect(res.status).toBe(200);
            expect((await res.json()).success).toBe(true);
        });
    });
}

// =========================================================================
// DL#257 — markdown twins of pages (negotiation, `.md` URLs, discovery headers, markdown 404).
// Registered in both dev and production-self-hosted modes: both serve the same markdown.
// =========================================================================

function registerMarkdownTwinTests(getServer: () => SmokeTestServer) {
    describe('DL#257 — markdown twins', () => {
        const base = () => getServer().url;
        const HTML_CONTENT_MD =
            '# \\<b>This should be escaped\\</b>\n\n**This should be bold** and *italic*\n';
        // The frontmatter carries the DL#260 default canonical, in dev and prod alike.
        const frontmatter = (pagePath: string) =>
            `---\ncanonical: "https://smoke-test.example.com${pagePath}"\n---\n\n`;

        async function get(pagePath: string, accept?: string) {
            const response = await fetch(`${base()}${pagePath}`, {
                headers: accept ? { Accept: accept } : {},
            });
            return { response, body: await response.text() };
        }

        it('Accept: text/markdown returns the markdown of the page', async () => {
            const { response, body } = await get('/html-content/', 'text/markdown');
            expect(response.status).toBe(200);
            expect(response.headers.get('content-type')).toEqual('text/markdown; charset=utf-8');
            expect(response.headers.get('vary')).toMatch(/(^|, )Accept$/);
            // html-content: the producer's markdown (DL#261); text is escaped.
            expect(body).toEqual(frontmatter('/html-content/') + HTML_CONTENT_MD);
        });

        it('/x.md serves the same markdown', async () => {
            const { response, body } = await get('/html-content.md');
            expect(response.status).toBe(200);
            expect(body).toEqual(frontmatter('/html-content') + HTML_CONTENT_MD);
        });

        it('the HTML page links its markdown twin (Link header + head tag) and varies on Accept', async () => {
            const { response, body } = await get('/html-content/', 'text/html,*/*');
            expect(response.headers.get('content-type')).toMatch(/^text\/html/);
            expect(response.headers.get('vary')).toMatch(/(^|, )Accept$/);
            expect(response.headers.get('link')).toEqual(
                '</html-content.md>; rel="alternate"; type="text/markdown", </sitemap.xml>; rel="sitemap"',
            );
            expect(body).toMatch(
                /<link rel="alternate" type="text\/markdown" href="\/html-content\.md" \/>/,
            );
        });

        it('/index.md is the home page, with frontmatter from the head tags', async () => {
            const { body } = await get('/index.md');
            expect(body).toMatch(
                /^---\ntitle: "Smoke Test Home"\ndescription: "Home page for the smoke test example"\ncanonical: "\/"\n---\n\n# Smoke Test Home\n/,
            );
        });

        it('a markdown-pages page returns its source markdown, not its HTML', async () => {
            const { response, body } = await get('/markdown/hello.md');
            expect(response.status).toBe(200);
            expect(body).toMatch(
                /# Hello from Markdown\n\nThis is a \*\*test post\*\* rendered from a markdown file\.\n\n```javascript\nconst greeting = 'hello';\n```\n$/,
            );
        });

        it('an unknown path with markdown accepted returns the markdown 404 page', async () => {
            const { response, body } = await get('/does-not-exist', 'text/markdown');
            expect(response.status).toBe(404);
            expect(response.headers.get('content-type')).toEqual('text/markdown; charset=utf-8');
            expect(body).toMatch(/\n# 404 — Page Not Found\n/);
        });
    });
}

// =========================================================================
// Tests
// =========================================================================

describe('Smoke Test', () => {
    describe('dev mode', () => {
        let server: SmokeTestServer;

        beforeAll(async () => {
            server = await startDevServer();
        }, SERVER_STARTUP_TIMEOUT + 5000);

        afterAll(async () => {
            await server?.stop();
        });

        registerDeferredPollingTests(() => server);
        registerTextAdoptionHydrationTests(() => server);
        registerAsyncDataHydrationTests(() => server);
        registerAsyncOptionalBlocksTests(() => server);
        registerAsyncInContextTests(() => server);
        registerMarkdownTwinTests(() => server);
        registerPreformattedTests(() => server);
        registerPageVariantTests(() => server);
        registerFreezeTests(() => server);
        registerPolicyTests(() => server);

        it('health check responds', async () => {
            const response = await fetch(`${server.url}/_jay/health`);
            expect(response.ok).toBe(true);
            const data = await response.json();
            expect(data.status).toBe('ready');
        });

        it('/ — static page', async () => {
            const { status, body } = await fetchPage(server.url, '/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Smoke Test Home/);
        });

        it('/ — head metadata from jay-html', async () => {
            const { body } = await fetchPage(server.url, '/');
            expect(body).toMatch(/<title>Smoke Test Home<\/title>/);
            expect(body).toMatch(
                /<meta name="description" content="Home page for the smoke test example"/,
            );
            expect(body).toMatch(/<link rel="canonical" href="\/"/);
        });

        it('/phases — three rendering phases', async () => {
            const { status, body } = await fetchPage(server.url, '/phases/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Phases Test/);
            expect(body).toMatch(/rendered at request time/);
        });

        it('/phases — template title with binding wins over component title', async () => {
            const { body } = await fetchPage(server.url, '/phases/');
            expect(body).toMatch(/<title>Phases Test \| Smoke Test<\/title>/);
            expect(body).not.toMatch(/Phases Dynamic Title/);
            expect(body).toMatch(
                /<meta name="description" content="Static description for phases page"/,
            );
        });

        it('/headless — headless component', async () => {
            const { status, body } = await fetchPage(server.url, '/headless/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Headless Test/);
            expect(body).toMatch(/Widget alpha/);
        });

        it('/headfull — headfull page composing a coded banner and a structural info-box', async () => {
            const { status, body } = await fetchPage(server.url, '/headfull/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Inline Composition/);
            expect(body).toMatch(/Hello from banner/);
            expect(body).toMatch(/Structural Component Works/);
        });

        it('/headfull — no-code structural passthrough region (Badge), ViewState = props (DL#196)', async () => {
            const { status, body } = await fetchPage(server.url, '/headfull/');
            expect(status).toBe(200);
            // Slow data tag baked at build; fast data/variant tags resolved at request time.
            expect(body).toMatch(/Live Status/); // label (string, slow)
            expect(body).toMatch(/Count: 42/); // count (number, fast) — static number coercion
            expect(body).toMatch(/badge--success/); // variant value flows into class binding
            expect(body).toMatch(/\[OK\]/); // status enum `if` icon — static enum coercion
            expect(body).not.toMatch(/\[X\]/); // the error enum branch never renders here
            expect(body).toMatch(/FEATURED/); // featured boolean `if` — static boolean coercion
        });

        it('/headfull — structural passthrough badge fed by a dynamic prop binding (vs -> prop -> vs, DL#196)', async () => {
            const { status, body } = await fetchPage(server.url, '/headfull/');
            expect(status).toBe(200);
            // Two page tags flow through dynamic prop bindings into the badge at SSR (DL#189):
            //   liveCount (fast) -> count="{liveCount}"           — a fast-phase prop binding
            //   currentStatus (fast+interactive) -> status="{currentStatus}" — an interactive one
            // Both resolve at the fast phase for SSR (not '' from slow), proving vs -> prop -> vs.
            expect(body).toMatch(/Dynamic Status/); // label (string) on the second badge
            expect(body).toMatch(/Count: 7/); // count (fast) resolved from the liveCount page tag
            expect(body).toMatch(/badge--warning/); // interactive enum value flows into class binding
            expect(body).toMatch(/\[!\]/); // warning icon — dynamic enum coercion (stringified number)
            expect(body).toMatch(/Cycle status/); // interactive button wired to cycle the tag
        });

        it('/actions — page with server actions', async () => {
            const { status, body } = await fetchPage(server.url, '/actions/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Actions Test/);
        });

        it('/actions — query endpoint responds', async () => {
            const response = await fetch(`${server.url}/_jay/actions/counter.getCount`);
            expect(response.ok).toBe(true);
            const json = await response.json();
            expect(json.success).toBe(true);
            expect(json.data).toHaveProperty('count');
        });

        it('/actions — mutation endpoint responds', async () => {
            const response = await fetch(`${server.url}/_jay/actions/counter.increment`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            expect(response.ok).toBe(true);
            const json = await response.json();
            expect(json.success).toBe(true);
            expect(typeof json.data.count).toBe('number');
        });

        it('/dynamic/item-a — dynamic route instance A', async () => {
            const { status, body } = await fetchPage(server.url, '/dynamic/item-a/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/First Item/);
            expect(body).toMatch(/item-a/);
        });

        it('/dynamic/item-b — dynamic route instance B', async () => {
            const { status, body } = await fetchPage(server.url, '/dynamic/item-b/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Second Item/);
            expect(body).toMatch(/item-b/);
        });

        it('/async-data — async data resolution', async () => {
            const { status, body } = await fetchPage(server.url, '/async-data/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Async Data Test/);
        });

        it('/public-assets — references public folder', async () => {
            const { status, body } = await fetchPage(server.url, '/public-assets/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/\/images\/test-image\.png/);
        });

        it('/public-assets — image file served', async () => {
            const response = await fetch(`${server.url}/images/test-image.png`);
            expect(response.ok).toBe(true);
        });

        it('/public-assets — json file served', async () => {
            const response = await fetch(`${server.url}/data/test.json`);
            expect(response.ok).toBe(true);
            const data = await response.json();
            expect(data.message).toBe('smoke test data');
        });

        it('/robots.txt — served from public folder', async () => {
            const response = await fetch(`${server.url}/robots.txt`);
            expect(response.ok).toBe(true);
            const text = await response.text();
            expect(text).toMatch(/User-agent/);
            expect(text).toMatch(/Sitemap/);
        });

        it('/sitemap.xml — dev placeholder', async () => {
            const response = await fetch(`${server.url}/sitemap.xml`);
            expect(response.ok).toBe(true);
            const text = await response.text();
            expect(text).toMatch(/<urlset/);
        });

        it('/foreach — forEach rendering', async () => {
            const { status, body } = await fetchPage(server.url, '/foreach/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Slow Item 1/);
            expect(body).toMatch(/Slow Item 2/);
            expect(body).toMatch(/Fast Item 1/);
            expect(body).toMatch(/Fast Item 2/);
            expect(body).toMatch(/Fast Item 3/);
        });

        it('/nested — nested headfull component', async () => {
            const { status, body } = await fetchPage(server.url, '/nested/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Nested Test/);
            expect(body).toMatch(/Block A/);
            expect(body).toMatch(/Block B/);
        });

        it('/nested-composition — coded > structural passthrough > coded nesting renders the outer levels (DL#196)', async () => {
            const { status, body } = await fetchPage(server.url, '/nested-composition/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Nested Composition/);
            // section (coded region) title threads down and renders, and the structural passthrough card
            // region resolves its heading from section's title binding:
            expect(body).toMatch(/Section: Featured/);
            expect(body).toMatch(/Card: Featured/);
            // the innermost button (coded region) is present as a real boundary:
            expect(body).toMatch(/class="btn"/);
        });

        // DL#196 enclosing-instance scope: a dynamic prop binding that threads through a structural
        // passthrough card region to a nested coded button region now resolves at SSR — each nested
        // instance resolves its bindings against its enclosing instance's ViewState.
        it('/nested-composition — SSR resolves the nested coded button label (DL#196)', async () => {
            const { body } = await fetchPage(server.url, '/nested-composition/');
            expect(body).toMatch(/Button: Featured/);
        });

        it('/html-content — string is escaped, html-content is not', async () => {
            const { status, body } = await fetchPage(server.url, '/html-content/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/&lt;b&gt;This should be escaped&lt;\/b&gt;/);
            expect(body).toMatch(/<b>This should be bold<\/b> and <em>italic<\/em>/);
            // DL#261: the client init payload carries only the HTML, never the markdown.
            expect(body).not.toMatch(/This should be bold\*\*/);
        });

        it('/headless-props — keyed headless component with YAML body props', async () => {
            const { status, body } = await fetchPage(server.url, '/headless-props/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Headless Props Test/);
            expect(body).toMatch(/Widget from-props/);
        });

        it('/markdown/hello — markdown-pages component renders .md file', async () => {
            const { status, body } = await fetchPage(server.url, '/markdown/hello/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Hello from Markdown/);
            expect(body).toMatch(/test post/);
            expect(body).toMatch(/md-code/);
        });

        it('/markdown-live — markdown-live component renders markdown at request time', async () => {
            const { status, body } = await fetchPage(server.url, '/markdown-live/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Markdown Live Test/);
            expect(body).toMatch(/dynamically rendered/);
        });

        // DL#198 D-1: a region-body ref (`dismiss`) NOT declared by the card contract is re-emitted
        // on the region boundary. The region renders at SSR with its contract data (heading) and both
        // the contract ref button (Action) and the free-ref button (Dismiss Free Ref).
        it('/free-ref — free ref on a single region renders at SSR (DL#198 D-1)', async () => {
            const { status, body } = await fetchPage(server.url, '/free-ref/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Free Ref/);
            expect(body).toMatch(/Action/); // contract ref button
            expect(body).toMatch(/Dismiss Free Ref/); // free ref button
        });

        // DL#198 Case 1: a collection of regions (page-level forEach), each carrying the same free ref.
        // Every card instance renders with its own heading (resolved from the `title` prop binding) and
        // its own free-ref button.
        it('/free-ref-collection — free ref on a collection of regions renders at SSR (DL#198 Case 1)', async () => {
            const { status, body } = await fetchPage(server.url, '/free-ref-collection/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Free Ref Collection/);
            expect(body).toMatch(/Card One/); // per-item heading (prop binding {title})
            expect(body).toMatch(/Card Two/);
            expect(body.match(/Dismiss Free Ref/g)?.length).toBe(2); // one free-ref button per card
        });

        // DL#198 Case 2: the free ref lives inside the region's OWN forEach (`tags`). A single region
        // instance renders every tag row, each with its own free-ref button.
        it('/free-ref-in-foreach — free ref inside a region-internal forEach renders at SSR (DL#198 Case 2)', async () => {
            const { status, body } = await fetchPage(server.url, '/free-ref-in-foreach/');
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Free Ref In Foreach/);
            expect(body).toMatch(/Card Heading/);
            expect(body).toMatch(/Tag One/);
            expect(body).toMatch(/Tag Two/);
            expect(body.match(/>x<\/button>/g)?.length).toBe(2); // one free-ref button per tag row
        });

        // DL#241: a headless region body binds the enclosing PAGE data via `$parent` — slow
        // (`$parent.productName`, `forEach="$parent.images"`) and fast (`$parent.stockLabel`).
        it('/parent-binding-region — region body binds page data via $parent at SSR (DL#241)', async () => {
            const { status, body: rawBody } = await fetchPage(
                server.url,
                '/parent-binding-region/',
            );
            const body = withoutCoordinateComments(rawBody);
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Gallery of Parent Binding Shoe/); // region tag + $parent slow tag
            expect(body).toMatch(/class="stock"[^>]*>In Stock 3</); // page's own fast tag
            expect(body).toMatch(/class="region-stock"[^>]*>In Stock 3</); // region $parent fast tag
            expect(body).toMatch(/alt="Shoe Front"/); // forEach over $parent.images
            expect(body).toMatch(/alt="Shoe Side"/);
            expect(body).toMatch(/Selected 0/); // region's own fast ViewState
            // DL#242: dynamic text beside an interactive conditional (page + region via $parent)
            expect(body).toMatch(/class="note"[^>]*>Stock: In Stock 3 <em[^>]*>low!<\/em> today</);
            expect(body).toMatch(/class="region-note"[^>]*>In Stock 3 <em[^>]*>low!<\/em></);
        });

        // DL#242: every hydration text-adoption case, SSR side (step 0). The client side is checked by
        // stepping the page in a browser (see the page's comment).
        it('/text-adoption — text cases render at SSR (DL#242)', async () => {
            const { status, body: rawBody } = await fetchPage(server.url, '/text-adoption/');
            const body = withoutCoordinateComments(rawBody);
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/class="c-element"[^>]*>L0</);
            expect(body).toMatch(/class="c-element-empty"[^>]*><\/span>/);
            expect(body).toMatch(/class="c-before-true"[^>]*>L0 <em[^>]*>A<\/em><\/p>/);
            expect(body).toMatch(/class="c-before-false"[^>]*>L0 {2}tail<\/p>/);
            // the coordinate comments themselves: the text's, then the absent conditional's
            expect(rawBody).toMatch(
                /class="c-before-false"[^>]*><!--jc:S0\/0\/8\/t0-->L0 <!--jc:S0\/0\/8\/0--> tail<\/p>/,
            );
            expect(body).toMatch(/class="c-between-dynamic"[^>]*><i[^>]*>1<\/i>mid L0<\/p>/);
            expect(body).toMatch(
                /class="c-slow-and-fast"[^>]*>Slow title <em[^>]*>A<\/em> L0<\/p>/,
            );
            expect(body).toMatch(
                /class="c-foreach"[^>]*>L0: <span[^>]*>a<\/span><span[^>]*>b<\/span> \(0\)<\/p>/,
            );
            expect(body).toMatch(/class="c-foreach-empty"[^>]*>L0: {2}end<\/p>/);
            expect(body).toMatch(
                /<li[^>]*>a of L0 <em[^>]*>hot<\/em><\/li><li[^>]*>b of L0 <\/li>/,
            );
            expect(body).toMatch(
                /class="c-mixed"[^>]*>Count 0 <button[^>]*>\+1<\/button> clicks<\/p>/,
            );
            expect(body).toMatch(/class="c-dynamic-attr on"[^>]*><input[^>]*\/> L0<\/label>/);
            // absent children at the edges / in a row, non-interactive and slow conditionals
            expect(body).toMatch(/class="c-absent-start"[^>]*> tail<\/p>/);
            expect(body).toMatch(/class="c-absent-two"[^>]*>a {2}z<\/p>/);
            expect(body).toMatch(/class="c-fast-if-static"[^>]*>head {2}L0 <\/p>/);
            expect(body).toMatch(/class="c-fast-if-shift"[^>]*><span[^>]*>L0<\/span><\/p>/);
            expect(body).toMatch(/class="c-slow-if"[^>]*>head {2}L0 <\/p>/);
            expect(body).toMatch(/class="c-slow-if-true"[^>]*>head <em[^>]*>S<\/em> L0 <\/p>/);
            expect(body).toMatch(/class="c-component"[^>]*>L0 {2}tail<\/p>/);
            // template comments are dropped: the texts around them render as one node
            // (merged into one template text, whose whitespace runs collapse like any other text)
            expect(body).toMatch(/class="c-comment-dynamic"[^>]*>head L0 <\/p>/);
            expect(body).toMatch(/class="c-comment-static"[^>]*>a b {2}z<\/p>/);
            expect(body).toMatch(/class="c-comment-text-only"[^>]*>L0<\/span>/);
        });

        // DL#218 — an unmatched URL renders the branded pages/404 with status 404 and the injected
        // `error` ViewState (default title/message for a 404).
        it('/does-not-exist — unmatched URL renders the branded 404 (DL#218)', async () => {
            const { status, body } = await fetchPage(server.url, '/does-not-exist/');
            expect(status).toBe(404);
            expectPage(body);
            expect(body).toMatch(/404 — Page Not Found/);
            expect(body).toMatch(/<title>Page Not Found<\/title>/);
            expect(body).toMatch(/Go home/);
        });

        // DL#218 — the reserved status folders are not navigable routes; visiting /404 directly is
        // itself a miss and resolves through the 404 error page (status 404), not a 200 page render.
        it('/404 — reserved status folder is not a navigable route (DL#218)', async () => {
            const { status } = await fetchPage(server.url, '/404/');
            expect(status).toBe(404);
        });

        // DL#218 — the throw-error page fails at request time with a caller-chosen status (?status=,
        // default 500). The default 500 and a 503 both resolve through the pages/5xx family page.
        it('/throw-error — default fast error resolves through the pages/5xx family page (DL#218)', async () => {
            const { status, body } = await fetchPage(server.url, '/throw-error/');
            expect(status).toBe(500);
            expectPage(body);
            expect(body).toMatch(/500 — Requested server failure/);
            expect(body).toMatch(/This page was asked to fail with status 500\./);
            expect(body).not.toMatch(/did not return an error/); // the page's own body must not render
        });

        it('/throw-error?status=503 — a 503 falls back to the pages/5xx family page (DL#218)', async () => {
            const { status, body } = await fetchPage(server.url, '/throw-error/?status=503');
            expect(status).toBe(503);
            expectPage(body);
            expect(body).toMatch(/503 — Requested server failure/);
            expect(body).not.toMatch(/dedicated 504 Gateway Timeout page/); // not the 504-exact page
        });

        // Exact status folder wins over the family page: ?status=504 renders the dedicated pages/504.
        it('/throw-error?status=504 — the exact pages/504 page wins over pages/5xx (DL#218)', async () => {
            const { status, body } = await fetchPage(server.url, '/throw-error/?status=504');
            expect(status).toBe(504);
            expectPage(body);
            expect(body).toMatch(/504 — Requested server failure/);
            expect(body).toMatch(/dedicated 504 Gateway Timeout page/); // only on the exact 504 page
            expect(body).toMatch(/requested: 504/); // forEach="error.details" projects the detail
        });
    });

    describe('production self-hosted', () => {
        let server: SmokeTestServer;

        beforeAll(
            async () => {
                await runBuild();
                server = await startProductionServer(4000);
            },
            BUILD_TIMEOUT + SERVER_STARTUP_TIMEOUT + 5000,
        );

        afterAll(async () => {
            await server?.stop();
        });

        registerDeferredPollingTests(() => server);
        registerTextAdoptionHydrationTests(() => server);
        registerAsyncDataHydrationTests(() => server);
        registerAsyncOptionalBlocksTests(() => server);
        registerAsyncInContextTests(() => server);
        registerMarkdownTwinTests(() => server);
        registerPreformattedTests(() => server);

        it('/ — static page', async () => {
            const { status, body } = await fetchPage(server.url, '/');
            expect(status).toBe(200);
            expect(body).toMatch(/Smoke Test Home/);
        });

        it('/ — head metadata from jay-html', async () => {
            const { body } = await fetchPage(server.url, '/');
            expect(body).toMatch(/<title>Smoke Test Home<\/title>/);
            expect(body).toMatch(
                /<meta name="description" content="Home page for the smoke test example"/,
            );
            expect(body).toMatch(/<link rel="canonical" href="\/"/);
        });

        it('/phases — three rendering phases', async () => {
            const { status, body } = await fetchPage(server.url, '/phases/');
            expect(status).toBe(200);
            expect(body).toMatch(/Phases Test/);
            expect(body).toMatch(/rendered at request time/);
        });

        it('/phases?_jay_page_variant=b — production ignores page variants (DL#278)', async () => {
            const { status, body } = await fetchPage(server.url, '/phases/?_jay_page_variant=b');
            expect(status).toBe(200);
            expect(body).toMatch(/<h1[^>]*>Phases Test<\/h1>/);
            expect(body).not.toMatch(/phases-variant-b/);
        });

        it('/phases — template title with binding wins over component title', async () => {
            const { body } = await fetchPage(server.url, '/phases/');
            expect(body).toMatch(/<title>Phases Test \| Smoke Test<\/title>/);
            expect(body).not.toMatch(/Phases Dynamic Title/);
            expect(body).toMatch(
                /<meta name="description" content="Static description for phases page"/,
            );
        });

        it('/headless — headless component', async () => {
            const { status, body } = await fetchPage(server.url, '/headless/');
            expect(status).toBe(200);
            expect(body).toMatch(/Widget alpha/);
        });

        it('/headfull — headfull page composing a coded banner and a structural info-box', async () => {
            const { status, body } = await fetchPage(server.url, '/headfull/');
            expect(status).toBe(200);
            expect(body).toMatch(/Inline Composition/);
            expect(body).toMatch(/Hello from banner/);
            expect(body).toMatch(/Structural Component Works/);
        });

        it('/headfull — no-code structural passthrough region (Badge), ViewState = props (DL#196)', async () => {
            const { status, body } = await fetchPage(server.url, '/headfull/');
            expect(status).toBe(200);
            expect(body).toMatch(/Live Status/); // label (string, slow)
            expect(body).toMatch(/Count: 42/); // count (number, fast) — static number coercion
            expect(body).toMatch(/badge--success/); // variant value flows into class binding
            expect(body).toMatch(/\[OK\]/); // status enum `if` icon — static enum coercion
            expect(body).not.toMatch(/\[X\]/); // the error enum branch never renders here
            expect(body).toMatch(/FEATURED/); // featured boolean `if` — static boolean coercion
        });

        it('/headfull — structural passthrough badge fed by a dynamic prop binding (vs -> prop -> vs, DL#196)', async () => {
            const { status, body } = await fetchPage(server.url, '/headfull/');
            expect(status).toBe(200);
            expect(body).toMatch(/Dynamic Status/);
            expect(body).toMatch(/Count: 7/);
            expect(body).toMatch(/badge--warning/);
            expect(body).toMatch(/\[!\]/);
            expect(body).toMatch(/Cycle status/);
        });

        it('/actions — page renders', async () => {
            const { status, body } = await fetchPage(server.url, '/actions/');
            expect(status).toBe(200);
            expect(body).toMatch(/Actions Test/);
        });

        it('/actions — query endpoint responds', async () => {
            const response = await fetch(`${server.url}/_jay/actions/counter.getCount`);
            expect(response.ok).toBe(true);
            const json = await response.json();
            expect(json.success).toBe(true);
            expect(json.data).toHaveProperty('count');
        });

        it('/actions — mutation endpoint responds', async () => {
            const response = await fetch(`${server.url}/_jay/actions/counter.increment`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            expect(response.ok).toBe(true);
            const json = await response.json();
            expect(typeof json.data.count).toBe('number');
        });

        it('/dynamic/item-a — dynamic route instance A', async () => {
            const { status, body } = await fetchPage(server.url, '/dynamic/item-a/');
            expect(status).toBe(200);
            expect(body).toMatch(/First Item/);
        });

        it('/dynamic/item-b — dynamic route instance B', async () => {
            const { status, body } = await fetchPage(server.url, '/dynamic/item-b/');
            expect(status).toBe(200);
            expect(body).toMatch(/Second Item/);
        });

        it('/async-data — async data', async () => {
            const { status, body } = await fetchPage(server.url, '/async-data/');
            expect(status).toBe(200);
            expect(body).toMatch(/Async Data Test/);
        });

        it('/policy — renders, without the dev-only policy actions and their module (DL#285)', async () => {
            const { status, body } = await fetchPage(server.url, '/policy/');
            expect(status).toBe(200);
            expect(body).toMatch(/Card: Starter/);
            expect(body.match(/jay-(dev-)?policy=/g)).toBeNull();
            for (const name of ['policy.file']) {
                const response = await fetch(`${server.url}/_jay/actions/${name}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: '{}',
                });
                expect([name, response.status]).toEqual([name, 404]);
            }
            const built = fs
                .readdirSync(path.join(PROJECT_ROOT, 'build'), { recursive: true })
                .map(String)
                .filter((f) => /\.(m?js|cjs)$/.test(f))
                .filter((f) =>
                    /policy\.file|permissionsAt/.test(
                        fs.readFileSync(path.join(PROJECT_ROOT, 'build', f), 'utf-8'),
                    ),
                );
            expect(built).toEqual([]);
        });

        it('/foreach — forEach rendering', async () => {
            const { status, body } = await fetchPage(server.url, '/foreach/');
            expect(status).toBe(200);
            expect(body).toMatch(/Slow Item 1/);
            expect(body).toMatch(/Slow Item 2/);
            expect(body).toMatch(/Fast Item 1/);
        });

        it('/nested — nested headfull component', async () => {
            const { status, body } = await fetchPage(server.url, '/nested/');
            expect(status).toBe(200);
            expect(body).toMatch(/Nested Test/);
            expect(body).toMatch(/Block A/);
            expect(body).toMatch(/Block B/);
        });

        it('/nested-composition — coded > structural passthrough > coded nesting renders the outer levels (DL#196)', async () => {
            const { status, body } = await fetchPage(server.url, '/nested-composition/');
            expect(status).toBe(200);
            expect(body).toMatch(/Nested Composition/);
            expect(body).toMatch(/Section: Featured/);
            expect(body).toMatch(/Card: Featured/);
            expect(body).toMatch(/class="btn"/);
        });

        // DL#196 enclosing-instance scope — see the dev-mode block for details. The structural
        // passthrough → nested coded region prop binding now resolves at SSR.
        it('/nested-composition — SSR resolves the nested coded button label (DL#196)', async () => {
            const { body } = await fetchPage(server.url, '/nested-composition/');
            expect(body).toMatch(/Button: Featured/);
        });

        it('/html-content — string is escaped, html-content is not', async () => {
            const { status, body } = await fetchPage(server.url, '/html-content/');
            expect(status).toBe(200);
            expect(body).toMatch(/&lt;b&gt;This should be escaped&lt;\/b&gt;/);
            expect(body).toMatch(/<b>This should be bold<\/b> and <em>italic<\/em>/);
            // DL#261: the client init payload carries only the HTML, never the markdown.
            expect(body).not.toMatch(/This should be bold\*\*/);
        });

        it('/headless-props — keyed headless component with YAML body props', async () => {
            const { status, body } = await fetchPage(server.url, '/headless-props/');
            expect(status).toBe(200);
            expect(body).toMatch(/Widget from-props/);
        });

        it('/markdown-live — markdown-live component', async () => {
            const { status, body } = await fetchPage(server.url, '/markdown-live/');
            expect(status).toBe(200);
            expect(body).toMatch(/Live Markdown/);
            expect(body).toMatch(/dynamically rendered/);
        });

        it('/markdown/hello — markdown-pages component in production', async () => {
            const { status, body } = await fetchPage(server.url, '/markdown/hello/');
            expect(status).toBe(200);
            expect(body).toMatch(/Hello from Markdown/);
        });

        // DL#198 D-1 — free ref on a single region (see dev block for rationale).
        it('/free-ref — free ref on a single region renders at SSR (DL#198 D-1)', async () => {
            const { status, body } = await fetchPage(server.url, '/free-ref/');
            expect(status).toBe(200);
            expect(body).toMatch(/Action/);
            expect(body).toMatch(/Dismiss Free Ref/);
        });

        // DL#198 Case 1 — free ref on a collection of regions.
        it('/free-ref-collection — free ref on a collection of regions renders at SSR (DL#198 Case 1)', async () => {
            const { status, body } = await fetchPage(server.url, '/free-ref-collection/');
            expect(status).toBe(200);
            expect(body).toMatch(/Card One/);
            expect(body).toMatch(/Card Two/);
            expect(body.match(/Dismiss Free Ref/g)?.length).toBe(2);
        });

        // DL#198 Case 2 — free ref inside a region-internal forEach.
        it('/free-ref-in-foreach — free ref inside a region-internal forEach renders at SSR (DL#198 Case 2)', async () => {
            const { status, body } = await fetchPage(server.url, '/free-ref-in-foreach/');
            expect(status).toBe(200);
            expect(body).toMatch(/Tag One/);
            expect(body).toMatch(/Tag Two/);
            expect(body.match(/>x<\/button>/g)?.length).toBe(2);
        });

        // DL#241: a headless region body binds the enclosing PAGE data via `$parent` — slow
        // (`$parent.productName`, `forEach="$parent.images"`) and fast (`$parent.stockLabel`).
        it('/parent-binding-region — region body binds page data via $parent at SSR (DL#241)', async () => {
            const { status, body: rawBody } = await fetchPage(
                server.url,
                '/parent-binding-region/',
            );
            const body = withoutCoordinateComments(rawBody);
            expect(status).toBe(200);
            expectPage(body);
            expect(body).toMatch(/Gallery of Parent Binding Shoe/); // region tag + $parent slow tag
            expect(body).toMatch(/class="stock"[^>]*>In Stock 3</); // page's own fast tag
            expect(body).toMatch(/class="region-stock"[^>]*>In Stock 3</); // region $parent fast tag
            expect(body).toMatch(/alt="Shoe Front"/); // forEach over $parent.images
            expect(body).toMatch(/alt="Shoe Side"/);
            expect(body).toMatch(/Selected 0/); // region's own fast ViewState
            // DL#242: dynamic text beside an interactive conditional (page + region via $parent)
            expect(body).toMatch(/class="note"[^>]*>Stock: In Stock 3 <em[^>]*>low!<\/em> today</);
            expect(body).toMatch(/class="region-note"[^>]*>In Stock 3 <em[^>]*>low!<\/em></);
        });

        it('/text-adoption — text cases render at SSR (DL#242)', async () => {
            const { status, body: rawBody } = await fetchPage(server.url, '/text-adoption/');
            const body = withoutCoordinateComments(rawBody);
            expect(status).toBe(200);
            expect(body).toMatch(/class="c-before-false"[^>]*>L0 {2}tail<\/p>/);
            expect(body).toMatch(
                /class="c-mixed"[^>]*>Count 0 <button[^>]*>\+1<\/button> clicks<\/p>/,
            );
        });

        it('/robots.txt — served in production', async () => {
            const response = await fetch(`${server.url}/robots.txt`);
            expect(response.ok).toBe(true);
            const text = await response.text();
            expect(text).toMatch(/User-agent/);
            expect(text).toMatch(/Sitemap/);
        });

        it('/sitemap.xml — generated from route manifest', async () => {
            const response = await fetch(`${server.url}/sitemap.xml`);
            expect(response.ok).toBe(true);
            const text = await response.text();
            expect(text).toMatch(/<urlset/);
            expect(text).toMatch(/https:\/\/smoke-test\.example\.com\//);
            expect(text).toMatch(/\/phases/);
            expect(text).toMatch(/\/dynamic\/item-a/);
            expect(text).toMatch(/\/dynamic\/item-b/);
        });

        // DL#218 — the production server renders the branded pages/404 (resolved by status, from the
        // manifest's errorPages) with status 404 for an unmatched URL.
        it('/does-not-exist — unmatched URL renders the branded 404 (DL#218)', async () => {
            const { status, body } = await fetchPage(server.url, '/does-not-exist/');
            expect(status).toBe(404);
            expect(body).toMatch(/404 — Page Not Found/);
            expect(body).toMatch(/<title>Page Not Found<\/title>/);
            expect(body).toMatch(/Go home/);
        });

        // DL#218 — reserved status folders never become navigable routes and stay out of the sitemap.
        it('/404 and /5xx — reserved folders are not navigable and absent from the sitemap (DL#218)', async () => {
            const notFound = await fetchPage(server.url, '/404/');
            expect(notFound.status).toBe(404);

            const sitemap = await (await fetch(`${server.url}/sitemap.xml`)).text();
            expect(sitemap).not.toMatch(/<loc>[^<]*\/404<\/loc>/);
            expect(sitemap).not.toMatch(/<loc>[^<]*\/5xx<\/loc>/);
        });

        // DL#218 — in production, the throw-error page's fast error resolves by status against the
        // manifest's errorPages: default 500 → pages/5xx (family), ?status=504 → pages/504 (exact).
        it('/throw-error — default fast error resolves through the pages/5xx family page (DL#218)', async () => {
            const { status, body } = await fetchPage(server.url, '/throw-error/');
            expect(status).toBe(500);
            expect(body).toMatch(/500 — Requested server failure/);
            expect(body).toMatch(/This page was asked to fail with status 500\./);
            expect(body).not.toMatch(/did not return an error/);
        });

        it('/throw-error?status=504 — the exact pages/504 page wins over pages/5xx (DL#218)', async () => {
            const { status, body } = await fetchPage(server.url, '/throw-error/?status=504');
            expect(status).toBe(504);
            expect(body).toMatch(/504 — Requested server failure/);
            expect(body).toMatch(/dedicated 504 Gateway Timeout page/);
            expect(body).toMatch(/requested: 504/);
        });
    });

    describe('production CDN mode', () => {
        let server: SmokeTestServer;
        let cdnServer: SmokeTestServer;
        const CDN_PORT = 4001;
        const CDN_BASE = `http://localhost:${CDN_PORT}/`;

        beforeAll(async () => {
            const pkg = JSON.parse(
                fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf-8'),
            );
            const buildDir = path.join(PROJECT_ROOT, `build/v${pkg.version}/frontend`);
            cdnServer = await startStaticFileServer(buildDir, CDN_PORT);
            server = await startProductionServer(4002, [
                '--static-base-url',
                CDN_BASE,
                '--no-serve-static',
            ]);
        }, SERVER_STARTUP_TIMEOUT + 5000);

        afterAll(async () => {
            await server?.stop();
            await cdnServer?.stop();
        });

        it('/ — static page renders', async () => {
            const { status, body } = await fetchPage(server.url, '/');
            expect(status).toBe(200);
            expect(body).toMatch(/Smoke Test Home/);
        });

        it('import map URLs point to CDN', async () => {
            const { body } = await fetchPage(server.url, '/');
            expect(body).toMatch(new RegExp(`${CDN_BASE}shared/`));
        });

        it('/phases — CSS link points to CDN', async () => {
            const { body } = await fetchPage(server.url, '/phases/');
            expect(body).toMatch(/Phases Test/);
            const cssMatch = body.match(/href="([^"]*\.css)"/);
            if (cssMatch) {
                expect(cssMatch[1]).toMatch(new RegExp(`^${CDN_BASE}`));
            }
        });

        it('/phases — client bundle points to CDN', async () => {
            const { body } = await fetchPage(server.url, '/phases/');
            const scriptMatch = body.match(/from '([^']*pages\/[^']*)'/);
            expect(scriptMatch).toBeTruthy();
            expect(scriptMatch![1]).toMatch(new RegExp(`^${CDN_BASE}`));
        });

        it('CDN serves shared chunks', async () => {
            const { body } = await fetchPage(server.url, '/');
            const importMapMatch = body.match(/"importmap">(.*?)<\/script>/s);
            expect(importMapMatch).toBeTruthy();
            const importMap = JSON.parse(importMapMatch![1]);
            const runtimeUrl = importMap.imports['@jay-framework/runtime'];
            expect(runtimeUrl).toMatch(new RegExp(`^${CDN_BASE}`));
            const cdnResponse = await fetch(runtimeUrl);
            expect(cdnResponse.ok).toBe(true);
        });

        it('CDN serves client bundles', async () => {
            const { body } = await fetchPage(server.url, '/phases/');
            const scriptMatch = body.match(/from '([^']*pages\/[^']*)'/);
            if (scriptMatch) {
                const cdnResponse = await fetch(scriptMatch[1]);
                expect(cdnResponse.ok).toBe(true);
            }
        });

        it('/headless — renders correctly', async () => {
            const { status, body } = await fetchPage(server.url, '/headless/');
            expect(status).toBe(200);
            expect(body).toMatch(/Widget alpha/);
        });

        it('/headfull — renders correctly', async () => {
            const { status, body } = await fetchPage(server.url, '/headfull/');
            expect(status).toBe(200);
            expect(body).toMatch(/Hello from banner/);
        });

        it('/actions — endpoints work', async () => {
            const response = await fetch(`${server.url}/_jay/actions/counter.getCount`);
            expect(response.ok).toBe(true);
        });

        it('/dynamic/item-a — renders correctly', async () => {
            const { status, body } = await fetchPage(server.url, '/dynamic/item-a/');
            expect(status).toBe(200);
            expect(body).toMatch(/First Item/);
        });

        it('server returns 404 for static files (not serving)', async () => {
            const response = await fetch(`${server.url}/shared/nonexistent.js`);
            expect(response.status).toBe(404);
        });
    });
});

// Run `jay-stack-cli validate --json` inside a fixture project (cwd = fixture) so its own
// src/pages + src/plugins are scanned, and return the parsed result plus exit code.
async function runValidateCli(fixtureDir: string): Promise<{ code: number | null; result: any }> {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            reject(new Error(`Validate did not complete within ${BUILD_TIMEOUT}ms`));
        }, BUILD_TIMEOUT);

        let stdout = '';
        const proc = spawn('yarn', ['jay-stack-cli', 'validate', '--json'], {
            cwd: fixtureDir,
            shell: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: { ...process.env, FORCE_COLOR: '0' },
        });
        proc.stdout?.on('data', (d) => (stdout += d.toString()));
        proc.stderr?.on('data', (d) => (stdout += d.toString()));
        proc.on('exit', (code) => {
            clearTimeout(timeout);
            // Extract the JSON object from surrounding tool chatter.
            // The object starts on its own line; the chatter itself may contain a `{`.
            const start = stdout.search(/^\{$/m);
            const end = stdout.lastIndexOf('}');
            let result: any = undefined;
            if (start >= 0 && end > start) {
                try {
                    result = JSON.parse(stdout.slice(start, end + 1));
                } catch {
                    /* leave result undefined; the test asserts on code + parsed result */
                }
            }
            resolve({ code, result });
        });
        proc.on('error', (err) => {
            clearTimeout(timeout);
            reject(err);
        });
    });
}

describe('DL#192 — enum value validation via the CLI', () => {
    const fixtureDir = path.resolve(__dirname, 'fixtures/invalid-enum');

    it(
        'reports a non-member enum instance value as an error and exits non-zero',
        async () => {
            const { code, result } = await runValidateCli(fixtureDir);
            expect(code).toBe(1);
            expect(result?.valid).toBe(false);
            const enumErrors = (result?.errors ?? []).filter((e: any) =>
                e.message.includes('is not a declared value of enum'),
            );
            expect(enumErrors).toHaveLength(1);
            expect(enumErrors[0].message).toEqual(
                '<jay:test-badge> prop "status" = "pending" is not a declared value of ' +
                    'enum(success | warning | error). Use one of: success, warning, error.',
            );
        },
        BUILD_TIMEOUT,
    );
});

// DL#196 §4 — the drift validator compensates for the retired /combined and /foreach-composite
// override-vocabulary smoke pages: it proves the differ+validate wiring both REPORTS unmarked drift
// and HONORS per-facet `override` suppression. The fixture flattens one <jay:card> source template
// into two regions — region A edits the <h3> class but marks it `override="class"` (page-owned, must
// be silent); region B rewrites the <h3> text with no marker (must be reported). One validate run
// therefore covers "with overrides" (suppressed) and "without" (reported).
describe('DL#196 — region drift validation via the CLI', () => {
    const fixtureDir = path.resolve(__dirname, 'fixtures/region-drift');

    it(
        'reports unmarked region drift as a warning and suppresses the override-marked facet',
        async () => {
            const { code, result } = await runValidateCli(fixtureDir);

            // Drift is a warning, not an error — the page still builds — so validation stays valid.
            expect(code).toBe(0);
            expect(result?.valid).toBe(true);

            const driftWarnings = (result?.warnings ?? []).filter((w: any) =>
                w.message.includes('differs from source template'),
            );

            // Exactly one: region B (unmarked text edit) is caught; region A (override="class") is not.
            expect(driftWarnings).toHaveLength(1);
            expect(driftWarnings[0].file).toEqual('src/pages/page.jay-html');
            expect(driftWarnings[0].message).toEqual(
                '<jay:card> region differs from source template "../components/card/card.jay-html": ' +
                    '<h3> children changed ("{heading}" → "On sale now").',
            );
            expect(driftWarnings[0].suggestion).toEqual(
                'To keep the page\'s version, mark the node override="children"; ' +
                    'to discard it and re-flatten from source, run `jay-stack sync`. ' +
                    'Or, if these children are a content slot, mark the node jay-content in ' +
                    'the template "../components/card/card.jay-html" so consumer edits are expected.',
            );
        },
        BUILD_TIMEOUT,
    );
});

describe('DL#285 — jay-policy.md via the CLI', () => {
    it(
        'validate reports nothing about the policy file',
        async () => {
            const { code, result } = await runValidateCli(PROJECT_ROOT);
            expect(code).toBe(0);
            const about = [...result.errors, ...result.warnings].filter(
                (f: any) => f.file === 'jay-policy.md',
            );
            expect(about).toEqual([]);
        },
        BUILD_TIMEOUT,
    );
});
