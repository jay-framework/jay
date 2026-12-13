import { describe, it, expect } from 'vitest';

import {
    fetchDesignMdLibraryStyle,
    searchDesignMdLibrary,
    type FetchLike,
} from '../lib/design-md-library.js';

function stubFetch(status: number, body: unknown, calls: string[] = []): FetchLike {
    return async (url) => {
        calls.push(url);
        return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    };
}

const SUMMARY = {
    id: 1,
    slug: 'glassmorphism',
    title: 'Glassmorphism',
    description: 'Frosted glass panels',
    type: 'glassmorphism',
    cover: null,
    keywords: ['glass', 'blur'],
    synced_at: '2026-11-01T00:00:00Z',
};

describe('searchDesignMdLibrary', () => {
    it('searches with q (≥ 2 chars) and maps StyleSummary', async () => {
        const calls: string[] = [];
        const result = await searchDesignMdLibrary(
            ' glass ',
            2,
            stubFetch(
                200,
                {
                    data: [SUMMARY, { id: 2 }],
                    pagination: { page: 2, limit: 20, total: 21, totalPages: 2 },
                },
                calls,
            ),
        );
        expect(calls).toEqual(['https://designmd.app/api/search?page=2&limit=20&q=glass']);
        expect(result).toEqual({
            styles: [
                {
                    slug: 'glassmorphism',
                    title: 'Glassmorphism',
                    description: 'Frosted glass panels',
                    type: 'glassmorphism',
                    keywords: ['glass', 'blur'],
                },
            ],
            page: 2,
            totalPages: 2,
            total: 21,
        });
    });

    it('browses /api/styles for an empty or 1-char query', async () => {
        const calls: string[] = [];
        await searchDesignMdLibrary('g', 1, stubFetch(200, { data: [], pagination: {} }, calls));
        expect(calls).toEqual(['https://designmd.app/api/styles?page=1&limit=20']);
    });

    it('reports rate limits, API errors and network failures', async () => {
        const failing: FetchLike = async () => {
            throw new Error('ECONNRESET');
        };
        const errors = await Promise.all([
            searchDesignMdLibrary('glass', 1, stubFetch(429, { error: 'Too many requests' })).catch(
                (e) => e.message,
            ),
            searchDesignMdLibrary('glass', 1, stubFetch(400, { error: 'Query too short' })).catch(
                (e) => e.message,
            ),
            searchDesignMdLibrary('glass', 1, stubFetch(502, '<html>bad gateway</html>')).catch(
                (e) => e.message,
            ),
            searchDesignMdLibrary('glass', 1, failing).catch((e) => e.message),
        ]);
        expect(errors).toEqual([
            'designmd.app rate limit reached — try again in a minute.',
            'designmd.app: Query too short',
            'designmd.app returned an invalid response (HTTP 502).',
            'designmd.app is unavailable (ECONNRESET).',
        ]);
    });
});

describe('fetchDesignMdLibraryStyle', () => {
    it('returns the designmd content of a style', async () => {
        const calls: string[] = [];
        const result = await fetchDesignMdLibraryStyle(
            'glassmorphism',
            stubFetch(
                200,
                { ...SUMMARY, designmd: '---\ncolors:\n  glass: "#fff8"\n---\n# Glass\n' },
                calls,
            ),
        );
        expect(calls).toEqual(['https://designmd.app/api/styles/glassmorphism']);
        expect(result).toEqual({
            slug: 'glassmorphism',
            title: 'Glassmorphism',
            content: '---\ncolors:\n  glass: "#fff8"\n---\n# Glass\n',
            sourceUrl: 'https://designmd.app/api/styles/glassmorphism',
        });
    });

    it('rejects path-like slugs without calling the API', async () => {
        const calls: string[] = [];
        await expect(
            fetchDesignMdLibraryStyle('../admin', stubFetch(200, {}, calls)),
        ).rejects.toThrow('Invalid style slug: ../admin');
        expect(calls).toEqual([]);
    });
});
