import type { HeadTag } from '@jay-framework/fullstack-component';
import { resolveSiteUrl } from '@jay-framework/stack-server-runtime';

/** A schema.org `ContactPoint` (DL#260), e.g. `{ contactType: support, url: https://… }`. */
export interface SiteContactPoint {
    contactType: string;
    url?: string;
    email?: string;
    telephone?: string;
}

/** A schema.org `Offer` on the site's product (DL#260). */
export interface SiteProductOffer {
    price: string;
    priceCurrency: string;
}

/** The site's product, emitted as a `SoftwareApplication` JSON-LD node (DL#260). */
export interface SiteProduct {
    /** Defaults to `site.name`. */
    name?: string;
    applicationCategory?: string;
    operatingSystem?: string;
    offers?: SiteProductOffer | SiteProductOffer[];
}

/**
 * Site-level identity config that drives Organization + WebSite JSON-LD (DL#213) and the
 * render-time head defaults (DL#260). Mirrors the `site` block of `.jay` config.
 */
export interface SiteJsonLdConfig {
    name?: string;
    baseUrl?: string;
    logo?: string;
    description?: string;
    sameAs?: string[];
    /** Site-wide social image for the default `og:image` (DL#260). */
    ogImage?: string;
    contactPoint?: SiteContactPoint | SiteContactPoint[];
    product?: SiteProduct;
    /** Serve markdown twins of pages (DL#257). Default `true`; `false` opts out. */
    markdown?: boolean;
}

function jsonLdTag(node: Record<string, unknown>): HeadTag {
    return {
        tag: 'script',
        attrs: { type: 'application/ld+json' },
        children: JSON.stringify(node),
    };
}

function toArray<T>(value: T | T[]): T[] {
    return Array.isArray(value) ? value : [value];
}

/**
 * Build the site-level `Organization` + `WebSite` (+ `SoftwareApplication` when `site.product` is
 * set) JSON-LD head tags from `.jay` `site` config.
 *
 * Returns `[]` when `site.name` is absent — there is no identity to describe, and a validation
 * warning (DL#213 Part 5) nudges the author. Emitted once at build (next to the sitemap) and
 * carried on the RouteManifest so every served page gets identical site identity.
 */
export function generateSiteJsonLd(site: SiteJsonLdConfig | undefined): HeadTag[] {
    if (!site?.name) return [];

    const base = site.baseUrl?.replace(/\/$/, '');

    const organization: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        name: site.name,
    };
    if (base) organization.url = base;
    if (site.logo) organization.logo = resolveSiteUrl(site.baseUrl, site.logo);
    if (site.description) organization.description = site.description;
    if (site.sameAs && site.sameAs.length > 0) organization.sameAs = site.sameAs;
    if (site.contactPoint) {
        const points = toArray(site.contactPoint).map((p) => ({ '@type': 'ContactPoint', ...p }));
        organization.contactPoint = points.length === 1 ? points[0] : points;
    }

    const website: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: site.name,
    };
    if (base) website.url = base;

    const tags = [jsonLdTag(organization), jsonLdTag(website)];

    if (site.product) {
        const { offers, ...rest } = site.product;
        const application: Record<string, unknown> = {
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            name: site.name,
            ...rest,
        };
        if (base) application.url = base;
        if (offers) {
            const list = toArray(offers).map((o) => ({ '@type': 'Offer', ...o }));
            application.offers = list.length === 1 ? list[0] : list;
        }
        tags.push(jsonLdTag(application));
    }

    return tags;
}
