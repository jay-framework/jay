import { describe, it, expect } from 'vitest';
import { resolvePageRequest } from '../lib/serve/resolve-request';
import { renderErrorPage } from '../lib/serve/render-error-page';
import { serviceUnavailableResponse } from '../lib/serve/service-unavailable';
import type { ArtifactStore } from '../lib/serve/artifact-store';
import { synthesizeInstance } from '../lib/shared/instance-key';
import type { RouteEntry, RouteManifest } from '../lib/types';

// DL#265 — error responses get a JSON body when Accept prefers application/json.

const aboutRoute: RouteEntry = {
    pattern: '/about',
    segments: [{ type: 'static', value: 'about' }],
    serverModule: 'm',
    markdownElementPath: 'about.markdown-element.js',
};

function manifestOf(routes: RouteEntry[], extra: Partial<RouteManifest> = {}): RouteManifest {
    return {
        version: '1',
        projectRoot: '/x',
        sharedManifest: {},
        routes,
        actions: [],
        plugins: [],
        ...extra,
    };
}

const allInstances = {
    getInstance: async (route: RouteEntry, params: Record<string, string>) =>
        synthesizeInstance(route, params),
} as unknown as ArtifactStore;

async function formatsOf(manifest: RouteManifest, pathname: string, accept?: string) {
    const { format, errorFormat } = await resolvePageRequest(
        manifest,
        pathname,
        accept,
        allInstances,
    );
    return { format, errorFormat };
}

async function asObject(res: Response) {
    const headers: Record<string, string> = {};
    res.headers.forEach((value, key) => (headers[key] = value));
    return { status: res.status, headers, body: await res.text() };
}

const notFoundJson = JSON.stringify({
    error: {
        status: 404,
        code: '',
        title: 'Page Not Found',
        message: 'The page you are looking for could not be found.',
        url: '/missing',
        details: {},
    },
});

describe('resolvePageRequest errorFormat', () => {
    it('is json when Accept prefers JSON, whether or not the site serves markdown', async () => {
        const md = manifestOf([aboutRoute]);
        const noMd = manifestOf([{ ...aboutRoute, markdownElementPath: undefined }]);
        expect(await formatsOf(md, '/missing', 'application/json')).toEqual({
            format: 'html',
            errorFormat: 'json',
        });
        expect(await formatsOf(noMd, '/missing', 'application/json')).toEqual({
            format: 'html',
            errorFormat: 'json',
        });
    });

    it('takes JSON over markdown, even on a .md URL', async () => {
        const md = manifestOf([aboutRoute]);
        expect(await formatsOf(md, '/missing.md', 'application/json')).toEqual({
            format: 'markdown',
            errorFormat: 'json',
        });
    });

    it('follows the page format for browsers and markdown clients', async () => {
        const md = manifestOf([aboutRoute]);
        expect(
            await formatsOf(md, '/missing', 'text/html,application/xml;q=0.9,*/*;q=0.8'),
        ).toEqual({ format: 'html', errorFormat: 'html' });
        expect(await formatsOf(md, '/missing', 'text/markdown')).toEqual({
            format: 'markdown',
            errorFormat: 'markdown',
        });
    });
});

describe('renderErrorPage json', () => {
    const designed404 = manifestOf([aboutRoute], {
        errorPages: {
            '404': {
                token: '404',
                serverElementPath: '404.server-element.js',
                markdownElementPath: '404.markdown-element.js',
            },
        },
    });
    // Any load would mean the designed page was rendered instead of JSON.
    const noLoads = {} as ArtifactStore;

    it('returns the JSON body instead of the designed 404 page', async () => {
        const res = await renderErrorPage(
            designed404,
            noLoads,
            '/',
            { status: 404, url: '/missing' },
            { format: 'json' },
        );
        expect(await asObject(res)).toEqual({
            status: 404,
            headers: { 'content-type': 'application/json; charset=utf-8', vary: 'Accept' },
            body: notFoundJson,
        });
    });

    it('carries an outcome title, message, code and details', async () => {
        const res = await renderErrorPage(
            manifestOf([aboutRoute]),
            noLoads,
            '/',
            {
                status: 403,
                url: '/admin',
                title: 'No access',
                message: 'Admins only',
                code: 'NOT_ADMIN',
                details: { role: 'guest' },
            },
            { format: 'json' },
        );
        expect(res.status).toEqual(403);
        expect(await res.json()).toEqual({
            error: {
                status: 403,
                code: 'NOT_ADMIN',
                title: 'No access',
                message: 'Admins only',
                url: '/admin',
                details: { role: 'guest' },
            },
        });
    });

    it('adds Vary: Accept to the plain-text fallback', async () => {
        const res = await renderErrorPage(manifestOf([aboutRoute]), noLoads, '/', {
            status: 404,
            url: '/missing',
            message: 'gone',
        });
        expect(await asObject(res)).toEqual({
            status: 404,
            headers: { 'content-type': 'text/plain; charset=utf-8', vary: 'Accept' },
            body: 'gone',
        });
    });
});

describe('serviceUnavailableResponse (DL#265 Q3)', () => {
    it('keeps the plain-text body for non-JSON clients', async () => {
        expect(await asObject(serviceUnavailableResponse('/items/new', 5, 'html'))).toEqual({
            status: 503,
            headers: {
                'content-type': 'text/plain; charset=utf-8',
                'retry-after': '5',
                'cache-control': 'no-store',
                vary: 'Accept',
            },
            body: 'Service Unavailable',
        });
    });

    it('mirrors the body as JSON, keeping Retry-After and no-store', async () => {
        expect(await asObject(serviceUnavailableResponse('/items/new', 5, 'json'))).toEqual({
            status: 503,
            headers: {
                'content-type': 'application/json; charset=utf-8',
                'retry-after': '5',
                'cache-control': 'no-store',
                vary: 'Accept',
            },
            body: JSON.stringify({
                error: {
                    status: 503,
                    code: '',
                    title: 'Service Unavailable',
                    message: 'The service is temporarily unavailable. Please try again later.',
                    url: '/items/new',
                    details: {},
                },
            }),
        });
    });
});
