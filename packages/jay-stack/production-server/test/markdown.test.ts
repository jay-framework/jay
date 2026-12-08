import { describe, it, expect } from 'vitest';
import { resolvePageRequest } from '../lib/serve/resolve-request';
import { renderErrorPage } from '../lib/serve/render-error-page';
import type { ArtifactStore } from '../lib/serve/artifact-store';
import { synthesizeInstance } from '../lib/shared/instance-key';
import type { RouteEntry, RouteManifest } from '../lib/types';

// DL#257 — `.md` URLs, negotiation against the manifest, markdown 404.

const aboutRoute: RouteEntry = {
    pattern: '/about',
    segments: [{ type: 'static', value: 'about' }],
    serverModule: 'm',
    markdownElementPath: 'about.markdown-element.js',
};
const notesRoute: RouteEntry = {
    pattern: '/notes.md',
    segments: [{ type: 'static', value: 'notes.md' }],
    serverModule: 'm',
    markdownElementPath: 'notes.markdown-element.js',
};
const rootRoute: RouteEntry = {
    pattern: '/',
    segments: [],
    serverModule: 'm',
    markdownElementPath: 'root.markdown-element.js',
};

function manifestOf(routes: RouteEntry[]): RouteManifest {
    return {
        version: '1',
        projectRoot: '/x',
        sharedManifest: {},
        routes,
        actions: [],
        plugins: [],
    };
}

const allInstances = {
    getInstance: async (route: RouteEntry, params: Record<string, string>) =>
        synthesizeInstance(route, params),
} as unknown as ArtifactStore;

async function resolve(manifest: RouteManifest, pathname: string, accept?: string) {
    const {
        resolved,
        pathname: page,
        format,
    } = await resolvePageRequest(manifest, pathname, accept, allInstances);
    return {
        kind: resolved.kind,
        route: resolved.kind === 'matched' ? resolved.match.route.pattern : undefined,
        pathname: page,
        format,
    };
}

describe('resolvePageRequest', () => {
    const manifest = manifestOf([aboutRoute, notesRoute, rootRoute]);

    it('negotiates markdown from Accept', async () => {
        expect(await resolve(manifest, '/about', 'text/markdown')).toEqual({
            kind: 'matched',
            route: '/about',
            pathname: '/about',
            format: 'markdown',
        });
        expect(await resolve(manifest, '/about', 'text/html,*/*')).toEqual({
            kind: 'matched',
            route: '/about',
            pathname: '/about',
            format: 'html',
        });
    });

    it('serves /x.md and /index.md as the markdown of /x and /', async () => {
        expect(await resolve(manifest, '/about.md', 'text/html')).toEqual({
            kind: 'matched',
            route: '/about',
            pathname: '/about',
            format: 'markdown',
        });
        expect(await resolve(manifest, '/index.md')).toEqual({
            kind: 'matched',
            route: '/',
            pathname: '/',
            format: 'markdown',
        });
    });

    it('lets a real route matching the .md path win', async () => {
        expect(await resolve(manifest, '/notes.md')).toEqual({
            kind: 'matched',
            route: '/notes.md',
            pathname: '/notes.md',
            format: 'html',
        });
    });

    it('answers an unknown .md path with a markdown 404', async () => {
        expect(await resolve(manifest, '/missing.md')).toEqual({
            kind: 'notFound',
            route: undefined,
            pathname: '/missing',
            format: 'markdown',
        });
    });

    it('does not negotiate when the build has no markdown elements (site.markdown: false)', async () => {
        const off = manifestOf([{ ...aboutRoute, markdownElementPath: undefined }]);
        expect(await resolve(off, '/about', 'text/markdown')).toEqual({
            kind: 'matched',
            route: '/about',
            pathname: '/about',
            format: 'html',
        });
        expect(await resolve(off, '/about.md')).toEqual({
            kind: 'notFound',
            route: undefined,
            pathname: '/about.md',
            format: 'html',
        });
    });
});

describe('renderErrorPage markdown', () => {
    const noLoads = {} as ArtifactStore;

    it('falls back to a markdown 404 when the site has no 404 page', async () => {
        const res = await renderErrorPage(
            manifestOf([aboutRoute]),
            noLoads,
            '/',
            { status: 404, url: '/missing' },
            { format: 'markdown', discovery: { llms: true, sitemap: false } },
        );
        expect(res.status).toEqual(404);
        expect(res.headers.get('content-type')).toEqual('text/markdown; charset=utf-8');
        expect(await res.text()).toEqual('# Not found\n\n- [Site index](/llms.txt)\n');
    });

    it('renders the 404 page markdown element with the error ViewState', async () => {
        const manifest: RouteManifest = {
            ...manifestOf([aboutRoute]),
            siteHeadTags: [{ tag: 'title', children: 'Lost' }],
            errorPages: {
                '404': {
                    token: '404',
                    serverElementPath: '404.server-element.js',
                    markdownElementPath: '404.markdown-element.js',
                },
            },
        };
        const store = {
            loadModule: async (p: string) => {
                expect(p).toEqual('404.markdown-element.js');
                return {
                    renderMarkdown: async (vs: any, md: any) => {
                        md.open('h1');
                        md.text(`Error ${vs.error.status}`);
                        md.close();
                    },
                };
            },
        } as unknown as ArtifactStore;
        const res = await renderErrorPage(
            manifest,
            store,
            '/',
            { status: 404, url: '/missing' },
            { format: 'markdown' },
        );
        expect(res.status).toEqual(404);
        expect(res.headers.get('vary')).toEqual('Accept');
        expect(await res.text()).toEqual('---\ntitle: "Lost"\n---\n\n# Error 404\n');
    });
});
