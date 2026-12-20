import { describe, it, expect, vi, afterEach } from 'vitest';
import type { CacheEntry, MatchResult } from '../lib';
import type { ArtifactStore } from '../lib';
import type { InstanceRenderer, RefreshStart } from '../lib';
import type { RouteEntry, RouteManifest } from '../lib';

vi.mock('../lib/serve/page-parts', () => ({
    getPageParts: async () => ({
        parts: [],
        forEachInstances: [],
        headlessInstanceComponents: [],
    }),
}));

const fast = vi.hoisted(() => ({ outcome: undefined as object | undefined }));

vi.mock('@jay-framework/stack-server-runtime', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@jay-framework/stack-server-runtime')>()),
    renderFastChangingData: async () =>
        fast.outcome ?? {
            kind: 'PhaseOutput',
            rendered: {},
            carryForward: {},
            responseHeaders: { 'Cache-Control': 'public, max-age=3600', ETag: '"abc"' },
        },
    getClientInitData: () => ({}),
}));

import { fetchPageRequest } from '../lib';
import { getLogger, setLogger, resetLogger } from '@jay-framework/logger';

// DL#226 — fetchPageRequest serves fresh / stale / expired data and refreshes through the renderer.

const route: RouteEntry = {
    pattern: '/products/[slug]',
    segments: [
        { type: 'static', value: 'products' },
        { type: 'param', value: 'slug' },
    ],
    serverModule: 'm',
};
const manifest: RouteManifest = {
    version: '1',
    projectRoot: '/x',
    sharedManifest: {},
    routes: [route],
    actions: [],
    plugins: [],
};
const match: MatchResult = {
    route,
    params: { slug: 'a' },
    pathname: '/products/a',
    instance: {
        params: { slug: 'a' },
        cachePath: 'pre-rendered/products/[slug]/page_x.cache.json',
        serverElementPath: 'server-element.js',
        clientBundlePath: 'client.js',
    },
};

function entry(name: string, ageSeconds: number, ttl?: number, grace?: number): CacheEntry {
    return {
        slowViewState: { name },
        carryForward: {},
        renderedAt: Date.now() - ageSeconds * 1000,
        ...(ttl !== undefined && { ttl }),
        ...(grace !== undefined && { grace }),
    };
}

function storeWith(stored: CacheEntry): ArtifactStore {
    return {
        readCacheData: async () => stored,
        loadServerElement: async () => ({
            renderToStream: (viewState: any, ctx: { write: (s: string) => void }) =>
                ctx.write(`<p>${viewState.name}</p>`),
        }),
    } as unknown as ArtifactStore;
}

function rendererReturning(start: RefreshStart) {
    const calls: Array<Record<string, string>> = [];
    const renderer = {
        refresh: (_route: RouteEntry, params: Record<string, string>) => {
            calls.push(params);
            return start;
        },
    } as unknown as InstanceRenderer;
    return { renderer, calls };
}

async function serve(stored: CacheEntry, renderer?: InstanceRenderer) {
    const response = await fetchPageRequest(
        match,
        manifest,
        new URL('http://localhost/products/a'),
        storeWith(stored),
        '/',
        {},
        renderer,
    );
    const body = await response.text();
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => (headers[key] = value));
    return { status: response.status, body, headers };
}

function renderedName(body: string): string | undefined {
    return /<p>(.*?)<\/p>/.exec(body)?.[1];
}

describe('fetchPageRequest freshness (DL#226)', () => {
    it('serves fresh data without refreshing, clamping cache headers to the remaining ttl', async () => {
        const { renderer, calls } = rendererReturning({ kind: 'busy' });
        const res = await serve(entry('fresh-data', 20, 60, 600), renderer);

        expect(renderedName(res.body)).toEqual('fresh-data');
        expect(calls).toEqual([]);
        expect(res.headers['cache-control']).toMatch(/^public, max-age=(39|40)$/);
        expect(res.headers['jay-freshness']).toMatch(/^fresh, 2\d{4}ms$/);
    });

    it('serves stale data immediately as no-store and starts a background refresh', async () => {
        const { renderer, calls } = rendererReturning({
            kind: 'started',
            done: new Promise(() => undefined), // never finishes: stale must not wait for it
        });
        const res = await serve(entry('old-data', 120, 60, 600), renderer);

        expect(renderedName(res.body)).toEqual('old-data');
        expect(calls).toEqual([{ slug: 'a' }]);
        expect(res.headers['cache-control']).toEqual('no-store');
        expect(res.headers['jay-freshness']).toMatch(/^stale, 12\d{4}ms$/);
    });

    it('keeps validators on old data, folding renderedAt into the ETag', async () => {
        const { renderer } = rendererReturning({ kind: 'busy' });
        const stored = entry('old-data', 120, 60, 600);
        const res = await serve(stored, renderer);

        expect(res.headers['etag']).toEqual(`"abc-${stored.renderedAt}"`);
    });

    it('awaits the refresh of an expired instance and renders the new data as fresh', async () => {
        const renewed = entry('new-data', 0, 60, 600);
        const { renderer, calls } = rendererReturning({
            kind: 'started',
            done: Promise.resolve(renewed),
        });
        const res = await serve(entry('old-data', 900, 60, 600), renderer);

        expect(renderedName(res.body)).toEqual('new-data');
        expect(calls).toEqual([{ slug: 'a' }]);
        expect(res.headers['jay-freshness']).toMatch(/^fresh, \d+ms$/);
        expect(res.headers['cache-control']).toMatch(/^public, max-age=(59|60)$/);
    });

    it('serves old data as expired when the renderer is busy', async () => {
        const { renderer } = rendererReturning({ kind: 'busy' });
        const res = await serve(entry('old-data', 900, 60, 600), renderer);

        expect(renderedName(res.body)).toEqual('old-data');
        expect(res.headers['cache-control']).toEqual('no-store');
        expect(res.headers['jay-freshness']).toMatch(/^expired, 9\d{5}ms$/);
    });

    it('serves old data as expired when the awaited refresh fails', async () => {
        const { renderer } = rendererReturning({
            kind: 'started',
            done: Promise.resolve(undefined),
        });
        const res = await serve(entry('old-data', 900, 60, 600), renderer);

        expect(renderedName(res.body)).toEqual('old-data');
        expect(res.headers['jay-freshness']).toMatch(/^expired, /);
    });

    it('serves old data without a refresh attempt when there is no renderer', async () => {
        const res = await serve(entry('old-data', 900, 60, 600));

        expect(renderedName(res.body)).toEqual('old-data');
        expect(res.headers['cache-control']).toEqual('no-store');
    });

    it('leaves headers untouched for an instance without a ttl', async () => {
        const { renderer, calls } = rendererReturning({ kind: 'busy' });
        const res = await serve(entry('forever', 100000), renderer);

        expect(renderedName(res.body)).toEqual('forever');
        expect(calls).toEqual([]);
        expect(res.headers['cache-control']).toEqual('public, max-age=3600');
        expect(res.headers['etag']).toEqual('"abc"');
        expect(res.headers['jay-freshness']).toBeUndefined();
    });
});

// DL#260 — canonical / og:* defaults are filled after the head-tag merge, from the request path.
describe('fetchPageRequest head defaults (DL#260)', () => {
    async function headTagLines(routeOverride: Partial<RouteEntry>, url: string) {
        const r: RouteEntry = { ...route, ...routeOverride };
        const response = await fetchPageRequest(
            { ...match, route: r },
            {
                ...manifest,
                routes: [r],
                siteDefaults: { baseUrl: 'https://example.com', name: 'Example' },
            },
            new URL(url),
            storeWith(entry('a', 0)),
            '/',
            {},
        );
        const head = /<head>([\s\S]*?)<\/head>/.exec(await response.text())![1];
        return head
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => /^<(title|meta property|link rel="canonical")/.test(l));
    }

    it('fills canonical and og:* from the request path and the merged title', async () => {
        expect(
            await headTagLines(
                { headMeta: { title: [{ kind: 'static', value: 'A' }], meta: [], links: [] } },
                'http://localhost/products/a?ref=x',
            ),
        ).toEqual([
            '<title>A</title>',
            '<link rel="canonical" href="https://example.com/products/a" />',
            '<meta property="og:url" content="https://example.com/products/a" />',
            '<meta property="og:type" content="website" />',
            '<meta property="og:title" content="A" />',
            '<meta property="og:site_name" content="Example" />',
        ]);
    });

    it('keeps a template canonical and derives og:url from it', async () => {
        expect(
            await headTagLines(
                {
                    headMeta: {
                        meta: [],
                        links: [
                            {
                                rel: 'canonical',
                                href: [{ kind: 'static', value: 'https://example.com/own' }],
                            },
                        ],
                    },
                },
                'http://localhost/products/a',
            ),
        ).toEqual([
            '<title>Vite + TS</title>', // the page set no title: no og:title
            '<link rel="canonical" href="https://example.com/own" />',
            '<meta property="og:url" content="https://example.com/own" />',
            '<meta property="og:type" content="website" />',
            '<meta property="og:site_name" content="Example" />',
        ]);
    });
});

describe('fetchPageRequest html lang (DL#277)', () => {
    async function htmlTag(lang?: NonNullable<RouteEntry['headMeta']>['lang']) {
        const r: RouteEntry = { ...route, headMeta: { lang, meta: [], links: [] } };
        const response = await fetchPageRequest(
            { ...match, route: r },
            { ...manifest, routes: [r] },
            new URL('http://localhost/products/a'),
            storeWith(entry('fr', 0)),
            '/',
            {},
        );
        return /<html[^>]*>/.exec(await response.text())?.[0];
    }

    it('serves the template lang', async () => {
        expect(await htmlTag([{ kind: 'static', value: 'he' }])).toEqual('<html lang="he">');
    });

    it('resolves a bound lang against the view state', async () => {
        expect(await htmlTag([{ kind: 'binding', value: 'name' }])).toEqual('<html lang="fr">');
    });

    it('serves en when the template sets no lang', async () => {
        expect(await htmlTag()).toEqual('<html lang="en">');
    });
});

// DL#257 — the markdown twin is rendered from the same merged ViewState, with the same headers.
describe('fetchPageRequest markdown (DL#257)', () => {
    const mdRoute: RouteEntry = { ...route, markdownElementPath: 'route.markdown-element.js' };
    const mdManifest: RouteManifest = {
        ...manifest,
        routes: [mdRoute],
        siteHeadTags: [{ tag: 'title', children: 'Product A' }],
    };
    const mdMatch: MatchResult = { ...match, route: mdRoute };
    const store = {
        ...storeWith(entry('slow-name', 0)),
        loadModule: async (p: string) => {
            expect(p).toEqual('route.markdown-element.js');
            return {
                renderMarkdown: async (vs: any, md: any) => {
                    md.open('h1');
                    md.text(vs.name);
                    md.close();
                },
            };
        },
    } as unknown as ArtifactStore;

    async function serveAs(format: 'html' | 'markdown', target: MatchResult = mdMatch) {
        const response = await fetchPageRequest(
            target,
            target === mdMatch ? mdManifest : manifest,
            new URL('http://localhost/products/a'),
            store,
            '/',
            {},
            undefined,
            { format, discovery: { sitemap: true, llms: false } },
        );
        const headers: Record<string, string> = {};
        response.headers.forEach((value, key) => (headers[key] = value));
        return { status: response.status, body: await response.text(), headers };
    }

    it('renders markdown with frontmatter, its own ETag, Vary and Link', async () => {
        const res = await serveAs('markdown');

        expect(res.status).toEqual(200);
        expect(res.body).toEqual('---\ntitle: "Product A"\n---\n\n# slow-name\n');
        expect(res.headers['content-type']).toEqual('text/markdown; charset=utf-8');
        expect(res.headers['etag']).toEqual('"abc-md"');
        expect(res.headers['cache-control']).toEqual('public, max-age=3600');
        expect(res.headers['vary']).toEqual('Accept');
        expect(res.headers['link']).toEqual(
            '</products/a.md>; rel="alternate"; type="text/markdown", </sitemap.xml>; rel="sitemap"',
        );
    });

    it('gives the HTML representation Vary, Link and the head alternate link', async () => {
        const res = await serveAs('html');

        expect(res.headers['content-type']).toEqual('text/html; charset=utf-8');
        expect(res.headers['vary']).toEqual('Accept');
        expect(res.headers['link']).toEqual(
            '</products/a.md>; rel="alternate"; type="text/markdown", </sitemap.xml>; rel="sitemap"',
        );
        expect(res.body).toMatch(
            /<link rel="alternate" type="text\/markdown" href="\/products\/a\.md"\s*\/?>/,
        );
    });

    it('streams the markdown and appends a render error as the last block', async () => {
        const failing = {
            ...store,
            loadModule: async () => ({
                renderMarkdown: async (vs: any, md: any) => {
                    md.open('h1');
                    md.text(vs.name);
                    md.close();
                    throw new Error('reviews unavailable');
                },
            }),
        } as unknown as ArtifactStore;
        const response = await fetchPageRequest(
            mdMatch,
            mdManifest,
            new URL('http://localhost/products/a'),
            failing,
            '/',
            {},
            undefined,
            { format: 'markdown' },
        );

        expect(response.status).toEqual(200);
        expect(response.body).toBeInstanceOf(ReadableStream);
        expect(await response.text()).toEqual(
            '---\ntitle: "Product A"\n---\n\n# slow-name\n\n> **Error:** reviews unavailable\n',
        );
    });

    it('serves HTML without Vary when the route has no markdown element', async () => {
        const res = await serveAs('markdown', match);

        expect(res.headers['content-type']).toEqual('text/html; charset=utf-8');
        expect(res.headers['vary']).toBeUndefined();
        expect(res.headers['link']).toEqual('</sitemap.xml>; rel="sitemap"');
        expect(renderedName(res.body)).toEqual('slow-name');
    });
});

describe('fetchPageRequest error outcome as JSON (DL#265)', () => {
    afterEach(() => {
        fast.outcome = undefined;
    });

    it('logs an unhandled exception and keeps it out of the HTML and JSON bodies', async () => {
        const logged: string[] = [];
        const logger = { ...getLogger(), error: (msg: string) => logged.push(msg) };
        setLogger(logger);
        try {
            fast.outcome = {
                kind: 'ServerError',
                status: 500,
                cause: new Error('db password=secret'),
            };
            const serveAs = (errorFormat: 'html' | 'json') =>
                fetchPageRequest(
                    match,
                    manifest,
                    new URL('http://localhost/products/a'),
                    storeWith(entry('slow-name', 0)),
                    '/',
                    {},
                    undefined,
                    { errorFormat },
                );

            const html = await serveAs('html');
            expect(html.status).toEqual(500);
            expect(await html.text()).toEqual('Error');

            const json = await serveAs('json');
            expect(json.status).toEqual(500);
            expect(await json.json()).toEqual({
                error: {
                    status: 500,
                    code: '',
                    title: 'Internal Server Error',
                    message: 'Something went wrong on our end.',
                    url: '/products/a',
                    details: {},
                },
            });

            expect(logged.length).toEqual(2);
            expect(logged[0]).toMatch(
                /^\[Server\] Unhandled error rendering \/products\/a: Error: db password=secret/,
            );
        } finally {
            resetLogger();
        }
    });

    it('answers a component ClientError with JSON when errorFormat is json', async () => {
        fast.outcome = {
            kind: 'ClientError',
            status: 403,
            message: 'Admins only',
            code: 'NOT_ADMIN',
            details: { role: 'guest' },
        };
        const response = await fetchPageRequest(
            match,
            manifest,
            new URL('http://localhost/products/a'),
            storeWith(entry('slow-name', 0)),
            '/',
            {},
            undefined,
            { format: 'html', errorFormat: 'json' },
        );

        expect(response.status).toEqual(403);
        expect(response.headers.get('content-type')).toEqual('application/json; charset=utf-8');
        expect(await response.json()).toEqual({
            error: {
                status: 403,
                code: 'NOT_ADMIN',
                title: 'Forbidden',
                message: 'Admins only',
                url: '/products/a',
                details: { role: 'guest' },
            },
        });
    });
});
