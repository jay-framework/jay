/**
 * Render-time head defaults (Design Log #260).
 *
 * Fills canonical + Open Graph tags a page did not set, from values the request already has:
 * the request path, the merged head tags (title, description) and site config. Runs on the
 * output of `mergeHeadTags`, so any tag the template, a component or a plugin set wins.
 */

import type { HeadTag } from '@jay-framework/fullstack-component';
import { tagIdentityKey } from './head-tags';

/**
 * The slice of `.jay` `site` config the head defaults need. Carried to the production server on
 * `RouteManifest.siteDefaults`; the dev server reads it from `.jay` directly.
 */
export interface SiteHeadDefaults {
    baseUrl?: string;
    name?: string;
    /** Site-wide social image (absolute, or baseUrl-relative). */
    ogImage?: string;
    /** Fallback for `og:image` when `ogImage` is unset. */
    logo?: string;
}

export interface HeadDefaultsContext {
    /** Request path, without query string (e.g. `/docs/intro`). */
    path: string;
    site?: SiteHeadDefaults;
}

/** Join a baseUrl with a possibly-relative path; absolute values pass through. */
export function resolveSiteUrl(baseUrl: string | undefined, value: string): string {
    if (/^https?:\/\//i.test(value)) return value;
    if (!baseUrl) return value;
    const base = baseUrl.replace(/\/$/, '');
    const rel = value.startsWith('/') ? value : `/${value}`;
    return `${base}${rel}`;
}

function ogMeta(property: string, content: string): HeadTag {
    return { tag: 'meta', attrs: { property, content } };
}

/**
 * Return `tags` plus the default canonical / `og:*` tags that are absent. Never overrides or
 * reorders an existing tag; defaults are appended.
 */
export function fillDefaultHeadTags(tags: HeadTag[], ctx: HeadDefaultsContext): HeadTag[] {
    const byKey = new Map<string, HeadTag>();
    for (const tag of tags) {
        const key = tagIdentityKey(tag);
        if (key) byKey.set(key, tag);
    }
    const has = (key: string) => byKey.has(key);
    const site = ctx.site ?? {};
    const added: HeadTag[] = [];

    let canonicalHref = byKey.get('link:canonical')?.attrs?.href;
    if (!canonicalHref && site.baseUrl) {
        canonicalHref = resolveSiteUrl(site.baseUrl, ctx.path.split('?')[0] || '/');
        added.push({ tag: 'link', attrs: { rel: 'canonical', href: canonicalHref } });
    }
    if (canonicalHref && !has('meta:property:og:url')) added.push(ogMeta('og:url', canonicalHref));

    if (!has('meta:property:og:type')) added.push(ogMeta('og:type', 'website'));

    const title = byKey.get('title')?.children;
    if (title && !has('meta:property:og:title')) added.push(ogMeta('og:title', title));

    const description = byKey.get('meta:name:description')?.attrs?.content;
    if (description && !has('meta:property:og:description'))
        added.push(ogMeta('og:description', description));

    if (site.name && !has('meta:property:og:site_name'))
        added.push(ogMeta('og:site_name', site.name));

    const imageSource = site.ogImage ?? site.logo;
    if (imageSource && !has('meta:property:og:image'))
        added.push(ogMeta('og:image', resolveSiteUrl(site.baseUrl, imageSource)));

    return added.length > 0 ? [...tags, ...added] : tags;
}
