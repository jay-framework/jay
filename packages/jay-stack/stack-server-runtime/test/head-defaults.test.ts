import { describe, it, expect } from 'vitest';
import { fillDefaultHeadTags, resolveSiteUrl } from '../lib/head-defaults';
import type { HeadTag } from '@jay-framework/fullstack-component';

const title: HeadTag = { tag: 'title', children: 'Intro' };
const description: HeadTag = { tag: 'meta', attrs: { name: 'description', content: 'About' } };
const site = { baseUrl: 'https://example.com/', name: 'Example', ogImage: '/social.png' };

function og(property: string, content: string): HeadTag {
    return { tag: 'meta', attrs: { property, content } };
}
function canonical(href: string): HeadTag {
    return { tag: 'link', attrs: { rel: 'canonical', href } };
}

describe('fillDefaultHeadTags (DL#260)', () => {
    it('fills every default when the page set only title and description', () => {
        expect(fillDefaultHeadTags([title, description], { path: '/docs/intro', site })).toEqual([
            title,
            description,
            canonical('https://example.com/docs/intro'),
            og('og:url', 'https://example.com/docs/intro'),
            og('og:type', 'website'),
            og('og:title', 'Intro'),
            og('og:description', 'About'),
            og('og:site_name', 'Example'),
            og('og:image', 'https://example.com/social.png'),
        ]);
    });

    it('drops the query string from the derived canonical', () => {
        expect(
            fillDefaultHeadTags([], { path: '/a?page=2', site: { baseUrl: 'https://x.dev' } }),
        ).toEqual([
            canonical('https://x.dev/a'),
            og('og:url', 'https://x.dev/a'),
            og('og:type', 'website'),
        ]);
    });

    it('adds no canonical or og:url without baseUrl', () => {
        expect(fillDefaultHeadTags([title], { path: '/a' })).toEqual([
            title,
            og('og:type', 'website'),
            og('og:title', 'Intro'),
        ]);
    });

    it('keeps an author canonical and uses it for og:url', () => {
        const own = canonical('https://other.dev/page');
        expect(
            fillDefaultHeadTags([own], { path: '/a', site: { baseUrl: 'https://x.dev' } }),
        ).toEqual([own, og('og:url', 'https://other.dev/page'), og('og:type', 'website')]);
    });

    it('leaves every tag the page already set untouched', () => {
        const tags: HeadTag[] = [
            title,
            description,
            canonical('https://example.com/own'),
            og('og:url', 'https://example.com/own-og'),
            og('og:type', 'article'),
            og('og:title', 'Own title'),
            og('og:description', 'Own description'),
            og('og:site_name', 'Own site'),
            og('og:image', 'https://cdn.example.com/own.png'),
        ];
        expect(fillDefaultHeadTags(tags, { path: '/docs/intro', site })).toBe(tags);
    });

    it('falls back to site.logo for og:image', () => {
        expect(
            fillDefaultHeadTags([og('og:type', 'website')], {
                path: '/',
                site: { logo: 'https://cdn.example.com/logo.png' },
            }),
        ).toEqual([og('og:type', 'website'), og('og:image', 'https://cdn.example.com/logo.png')]);
    });

    it('prefers site.ogImage over site.logo', () => {
        expect(
            fillDefaultHeadTags([og('og:type', 'website')], {
                path: '/',
                site: { baseUrl: 'https://x.dev', ogImage: 'social.png', logo: '/logo.png' },
            }),
        ).toEqual([
            og('og:type', 'website'),
            canonical('https://x.dev/'),
            og('og:url', 'https://x.dev/'),
            og('og:image', 'https://x.dev/social.png'),
        ]);
    });
});

describe('resolveSiteUrl', () => {
    it('passes absolute URLs through', () => {
        expect(resolveSiteUrl('https://x.dev', 'http://cdn.dev/a.png')).toBe(
            'http://cdn.dev/a.png',
        );
    });
    it('joins relative values to the base', () => {
        expect(resolveSiteUrl('https://x.dev/', 'a.png')).toBe('https://x.dev/a.png');
    });
    it('returns the value as-is without a base', () => {
        expect(resolveSiteUrl(undefined, '/a.png')).toBe('/a.png');
    });
});
