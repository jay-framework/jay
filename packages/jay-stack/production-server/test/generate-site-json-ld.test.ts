import { describe, it, expect } from 'vitest';
import { generateSiteJsonLd } from '../lib/builder/generate-site-json-ld';

/** Parse the JSON body of a generated JSON-LD HeadTag. */
function parse(tag: { children?: string }): any {
    return JSON.parse(tag.children ?? '');
}

describe('generateSiteJsonLd (DL#213)', () => {
    it('returns [] when site.name is absent', () => {
        expect(generateSiteJsonLd(undefined)).toEqual([]);
        expect(generateSiteJsonLd({})).toEqual([]);
        expect(generateSiteJsonLd({ baseUrl: 'https://x.com' })).toEqual([]);
    });

    it('emits Organization + WebSite when name is present', () => {
        const tags = generateSiteJsonLd({ name: 'Acme', baseUrl: 'https://acme.com/' });
        expect(tags.length).toBe(2);
        expect(
            tags.every((t) => t.tag === 'script' && t.attrs?.type === 'application/ld+json'),
        ).toBe(true);
        expect(parse(tags[0])).toEqual({
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: 'Acme',
            url: 'https://acme.com',
        });
        expect(parse(tags[1])).toEqual({
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: 'Acme',
            url: 'https://acme.com',
        });
    });

    it('includes logo, description, sameAs on Organization when provided', () => {
        const tags = generateSiteJsonLd({
            name: 'Acme',
            baseUrl: 'https://acme.com',
            logo: '/logo.png',
            description: 'We make things',
            sameAs: ['https://twitter.com/acme'],
        });
        expect(parse(tags[0])).toEqual({
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: 'Acme',
            url: 'https://acme.com',
            logo: 'https://acme.com/logo.png',
            description: 'We make things',
            sameAs: ['https://twitter.com/acme'],
        });
    });

    it('keeps an absolute logo URL as-is', () => {
        const tags = generateSiteJsonLd({
            name: 'Acme',
            baseUrl: 'https://acme.com',
            logo: 'https://cdn.acme.com/logo.png',
        });
        expect(parse(tags[0]).logo).toBe('https://cdn.acme.com/logo.png');
    });

    it('omits url when no baseUrl is set', () => {
        const tags = generateSiteJsonLd({ name: 'Acme' });
        expect(parse(tags[0])).toEqual({
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: 'Acme',
        });
    });

    it('adds contactPoint to Organization (DL#260)', () => {
        const tags = generateSiteJsonLd({
            name: 'Acme',
            contactPoint: { contactType: 'support', url: 'https://acme.com/help' },
        });
        expect(parse(tags[0])).toEqual({
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: 'Acme',
            contactPoint: {
                '@type': 'ContactPoint',
                contactType: 'support',
                url: 'https://acme.com/help',
            },
        });
    });

    it('keeps a list of contact points as a list', () => {
        const tags = generateSiteJsonLd({
            name: 'Acme',
            contactPoint: [
                { contactType: 'support', email: 'help@acme.com' },
                { contactType: 'sales', telephone: '+1-555-0100' },
            ],
        });
        expect(parse(tags[0]).contactPoint).toEqual([
            { '@type': 'ContactPoint', contactType: 'support', email: 'help@acme.com' },
            { '@type': 'ContactPoint', contactType: 'sales', telephone: '+1-555-0100' },
        ]);
    });

    it('emits a SoftwareApplication node for site.product (DL#260)', () => {
        const tags = generateSiteJsonLd({
            name: 'Acme',
            baseUrl: 'https://acme.com',
            product: {
                applicationCategory: 'DeveloperApplication',
                offers: { price: '0', priceCurrency: 'USD' },
            },
        });
        expect(tags.length).toBe(3);
        expect(parse(tags[2])).toEqual({
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            name: 'Acme',
            applicationCategory: 'DeveloperApplication',
            url: 'https://acme.com',
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        });
    });

    it('lets site.product override the application name', () => {
        const tags = generateSiteJsonLd({ name: 'Acme', product: { name: 'Acme CLI' } });
        expect(parse(tags[2])).toEqual({
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            name: 'Acme CLI',
        });
    });
});
