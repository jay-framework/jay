import { describe, it, expect } from 'vitest';
import {
    prefersMarkdown,
    prefersJson,
    stripMarkdownSuffix,
    markdownUrlFor,
    pageLinkHeader,
    varyOnAccept,
    frontmatterFromHeadTags,
    fallbackNotFoundMarkdown,
    markdownFrontmatter,
} from '../lib/markdown-negotiation';

// DL#257 — markdown twins: negotiation, `.md` URLs, discovery headers, markdown 404.

describe('prefersMarkdown', () => {
    it.each([
        ['text/markdown', true],
        ['text/markdown, text/html;q=0.9', true],
        ['text/html, text/markdown;q=0.5', false],
        ['text/html;q=0.5, text/markdown;q=0.8', true],
        ['text/markdown, text/html', true],
        ['text/markdown;q=0', false],
        ['text/html', false],
        ['*/*', false],
        ['text/*', false],
        ['TEXT/Markdown', true],
        ['', false],
        [undefined, false],
    ])('%s → %s', (accept, expected) => {
        expect(prefersMarkdown(accept)).toEqual(expected);
    });
});

// DL#265 — JSON error responses use the same negotiation rule.
describe('prefersJson', () => {
    it.each([
        ['application/json', true],
        ['application/json, text/html;q=0.9', true],
        ['text/html, application/json;q=0.5', false],
        ['text/html;q=0.5, application/json;q=0.8', true],
        ['application/json, text/html', true],
        ['application/json;q=0', false],
        ['text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', false],
        ['*/*', false],
        ['application/*', false],
        ['text/markdown', false],
        ['Application/JSON', true],
        ['', false],
        [undefined, false],
    ])('%s → %s', (accept, expected) => {
        expect(prefersJson(accept)).toEqual(expected);
    });
});

describe('markdown URLs', () => {
    it.each([
        ['/about.md', '/about'],
        ['/index.md', '/'],
        ['/docs/index.md', '/docs'],
        ['/docs/a.b.md', '/docs/a.b'],
        ['/about', undefined],
    ])('strips %s → %s', (input, expected) => {
        expect(stripMarkdownSuffix(input)).toEqual(expected);
    });

    it.each([
        ['/', '/index.md'],
        ['/about', '/about.md'],
        ['/docs/x/', '/docs/x.md'],
    ])('twin of %s is %s', (input, expected) => {
        expect(markdownUrlFor(input)).toEqual(expected);
    });
});

describe('response headers', () => {
    it('links the markdown twin and the discovery files that exist', () => {
        expect(pageLinkHeader('/about.md', { sitemap: true, llms: true })).toEqual(
            '</about.md>; rel="alternate"; type="text/markdown", </sitemap.xml>; rel="sitemap", </llms.txt>; rel="describedby"; type="text/markdown"',
        );
        expect(pageLinkHeader('/about.md', { sitemap: false })).toEqual(
            '</about.md>; rel="alternate"; type="text/markdown"',
        );
        expect(pageLinkHeader(undefined)).toBeUndefined();
    });

    it('adds Accept to Vary once', () => {
        expect(varyOnAccept({ 'Cache-Control': 'x' })).toEqual({
            'Cache-Control': 'x',
            Vary: 'Accept',
        });
        expect(varyOnAccept({ vary: 'Accept-Encoding' })).toEqual({
            vary: 'Accept-Encoding, Accept',
        });
        expect(varyOnAccept({ Vary: 'accept' })).toEqual({ Vary: 'accept' });
    });
});

describe('frontmatterFromHeadTags', () => {
    it('reads title, description and canonical', () => {
        expect(
            frontmatterFromHeadTags([
                { tag: 'title', children: 'About "Jay"' },
                { tag: 'meta', attrs: { name: 'description', content: 'What Jay is' } },
                { tag: 'link', attrs: { rel: 'canonical', href: 'https://x.dev/about' } },
                { tag: 'meta', attrs: { property: 'og:title', content: 'ignored' } },
            ]),
        ).toEqual(
            '---\ntitle: "About \\"Jay\\""\ndescription: "What Jay is"\ncanonical: "https://x.dev/about"\n---\n\n',
        );
    });

    it('is empty without those tags', () => {
        expect(frontmatterFromHeadTags([])).toEqual('');
    });
});

describe('fallbackNotFoundMarkdown', () => {
    it('links the discovery files', () => {
        expect(fallbackNotFoundMarkdown(404, undefined)).toEqual(
            '# Not found\n\n- [Site index](/llms.txt)\n- [Sitemap](/sitemap.xml)\n',
        );
    });

    it('omits discovery files that are known to be absent', () => {
        expect(fallbackNotFoundMarkdown(404, undefined, { llms: false, sitemap: false })).toEqual(
            '# Not found\n',
        );
    });
});

describe('markdownFrontmatter', () => {
    it('quotes values and omits empty ones', () => {
        expect(
            markdownFrontmatter({
                title: 'About: "Jay"',
                description: '',
                canonical: 'https://x/a',
            }),
        ).toEqual('---\ntitle: "About: \\"Jay\\""\ncanonical: "https://x/a"\n---\n\n');
    });

    it('writes nothing without fields', () => {
        expect(markdownFrontmatter({ title: undefined })).toEqual('');
    });
});
