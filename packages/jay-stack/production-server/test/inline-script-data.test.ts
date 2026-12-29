// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ArtifactStore, MatchResult, RouteEntry, RouteManifest } from '../lib';

const page = vi.hoisted(() => ({
    rendered: {} as object,
    carryForward: {} as object,
    clientInitData: {} as object,
}));

vi.mock('../lib/serve/page-parts', () => ({
    getPageParts: async () => ({
        parts: [],
        forEachInstances: [],
        headlessInstanceComponents: [],
    }),
}));

vi.mock('@jay-framework/stack-server-runtime', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@jay-framework/stack-server-runtime')>()),
    renderFastChangingData: async () => ({
        kind: 'PhaseOutput',
        rendered: page.rendered,
        carryForward: page.carryForward,
    }),
    getClientInitData: () => page.clientInitData,
}));

import { fetchPageRequest } from '../lib';
import { renderErrorPage } from '../lib/serve/render-error-page';

/**
 * Bug: page data was written into inline scripts with plain `JSON.stringify`, so `</script>` in a value
 *   ended the script early.
 * Found in: DL#300.
 * Expected: the page has only its own scripts, and they receive the values unchanged.
 * Actual: the page script was cut inside the value.
 */
describe('data in inline scripts (DL#300)', () => {
    afterEach(() => {
        page.rendered = page.carryForward = page.clientInitData = {};
    });

    const texts = [
        ['script tags', 'x</script><script>y</script>'],
        ['a comment', 'x<!--y'],
        ['a comment holding a script tag', 'x<!--<script>y'],
        ['a line separator', 'x\u2028y\u2029z'],
    ];
    const manifest: RouteManifest = {
        version: '1',
        projectRoot: '/x',
        sharedManifest: {},
        routes: [],
        actions: [],
        plugins: [],
    };
    const serverElement = {
        renderToStream: (_viewState: object, ctx: { write: (s: string) => void }) =>
            ctx.write('<p></p>'),
    };

    /** Parses a page the way a browser does. */
    async function parsePage(response: Response) {
        const { scripts } = new DOMParser().parseFromString(await response.text(), 'text/html');
        const texts = (type: string) =>
            [...scripts].filter((s) => s.type === type).map((s) => s.textContent!);
        return { count: scripts.length, modules: texts('module'), importMaps: texts('importmap') };
    }

    /** Runs a page script with a stub `init` and returns the arguments it is called with. */
    async function initArgs(script: string): Promise<unknown[]> {
        const calls: unknown[][] = [];
        const body = script.replace(/import \{ init \} from .*;/, '');
        const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
        await new AsyncFunction('init', 'console', body)((...args: unknown[]) => calls.push(args), {
            log: () => {},
        });
        expect(calls.length).toEqual(1);
        return calls[0];
    }

    async function servePage(slowViewState: object, routeOverride: Partial<RouteEntry> = {}) {
        const route: RouteEntry = {
            pattern: '/',
            segments: [],
            serverModule: 'm',
            ...routeOverride,
        };
        const match: MatchResult = {
            route,
            params: {},
            pathname: '/',
            instance: {
                params: {},
                cachePath: 'page.cache.json',
                serverElementPath: 'server-element.js',
                clientBundlePath: 'client.js',
            },
        };
        const store = {
            readCacheData: async () => ({
                slowViewState,
                carryForward: {},
                renderedAt: Date.now(),
            }),
            loadServerElement: async () => serverElement,
        } as unknown as ArtifactStore;
        return parsePage(
            await fetchPageRequest(match, manifest, new URL('http://localhost/'), store, '/'),
        );
    }

    it.each(texts)('gives a route bundle its values unchanged: %s', async (_name, text) => {
        page.rendered = { fast: text };
        page.carryForward = { carried: [text] };
        page.clientInitData = { plugin: { [text]: text } };
        const { count, modules } = await servePage(
            { slow: text },
            { routeClientBundlePath: 'r.js' },
        );

        expect(count).toEqual(3); // importmap, timing, page script
        expect(await initArgs(modules[0])).toEqual([
            { slow: text },
            { fast: text },
            { carried: [text] },
            { plugin: { [text]: text } },
        ]);
    });

    it.each(texts)('gives an instance bundle its values unchanged: %s', async (_name, text) => {
        page.rendered = { fast: text };
        page.carryForward = { carried: text };
        page.clientInitData = { project: { text } };
        const { count, modules } = await servePage({});

        expect(count).toEqual(3);
        expect(await initArgs(modules[0])).toEqual([
            { fast: text },
            { carried: text },
            { project: { text } },
        ]);
    });

    const errorManifest = (sharedManifest: Record<string, string> = {}): RouteManifest => ({
        ...manifest,
        sharedManifest,
        errorPages: { '4xx': { serverElementPath: 's.js', routeClientBundlePath: 'e.js' } as any },
    });
    const errorStore = { loadServerElement: async () => serverElement } as unknown as ArtifactStore;

    it.each(texts)('gives an error page its values unchanged: %s', async (_name, text) => {
        page.clientInitData = { plugin: { text } };
        const response = await renderErrorPage(errorManifest(), errorStore, '/', {
            status: 404,
            url: '/missing',
            message: text,
            details: { text },
        } as any);
        const { count, modules } = await parsePage(response);

        expect(count).toEqual(2); // importmap, page script
        const [slow, fast, carryForward, initData] = (await initArgs(modules[0])) as any[];
        expect(fast.error).toEqual({
            status: 404,
            title: 'Page Not Found',
            message: text,
            url: '/missing',
            code: '',
            details: [{ key: 'text', value: text }],
        });
        expect([slow, carryForward, initData]).toEqual([{}, {}, { plugin: { text } }]);
    });

    it('keeps the importmap valid JSON with the same entries', async () => {
        const name = 'pkg</script>';
        const route = await servePage({}, { routeHydratePath: 'h</script>.js' });
        const error = await parsePage(
            await renderErrorPage(errorManifest({ [name]: 'a.js' }), errorStore, '/', {
                status: 404,
                url: '/missing',
            } as any),
        );

        expect(route.importMaps.map((text) => JSON.parse(text))).toEqual([
            { imports: { 'jay-route-hydrate': '/h</script>.js' } },
        ]);
        expect(error.importMaps.map((text) => JSON.parse(text))).toEqual([
            { imports: { [name]: '/shared/a.js' } },
        ]);
    });
});
