/**
 * Markdown representations of pages (Design Log #257): content negotiation, `.md` URLs, discovery
 * headers and the markdown response frontmatter. Shared by the production server, the fetch handler
 * and the dev server, so they negotiate identically.
 */
import type { HeadTag } from '@jay-framework/fullstack-component';

export const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';

/** Which discovery files the site serves, for the `Link` header (DL#257 Responses). */
export interface DiscoveryLinks {
    sitemap?: boolean;
    llms?: boolean;
}

function qualityOf(accept: string, matches: (type: string) => boolean): number {
    let best = -1;
    for (const part of accept.split(',')) {
        const [type, ...params] = part.trim().toLowerCase().split(';');
        if (!matches(type.trim())) continue;
        let q = 1;
        for (const p of params) {
            const [k, v] = p.trim().split('=');
            if (k === 'q') q = Number.parseFloat(v) || 0;
        }
        best = Math.max(best, q);
    }
    return best;
}

/**
 * Does the `Accept` header prefer markdown over HTML? Only an explicit `text/markdown` counts
 * (`*\/*` and `text/*` do not); q-values are honored, and a tie goes to markdown — a client that
 * names `text/markdown` asked for it.
 */
export function prefersMarkdown(accept: string | null | undefined): boolean {
    if (!accept) return false;
    const md = qualityOf(accept, (t) => t === 'text/markdown');
    if (md <= 0) return false;
    const html = Math.max(
        qualityOf(accept, (t) => t === 'text/html'),
        qualityOf(accept, (t) => t === 'application/xhtml+xml'),
    );
    return md >= html;
}

/**
 * Does the `Accept` header prefer JSON over HTML (DL#265)? Same rule as {@link prefersMarkdown}:
 * only an explicit `application/json` counts (`*\/*` and `application/*` do not), and a tie goes
 * to JSON. Used for error responses only — pages themselves have no JSON representation.
 */
export function prefersJson(accept: string | null | undefined): boolean {
    if (!accept) return false;
    const json = qualityOf(accept, (t) => t === 'application/json');
    if (json <= 0) return false;
    const html = Math.max(
        qualityOf(accept, (t) => t === 'text/html'),
        qualityOf(accept, (t) => t === 'application/xhtml+xml'),
    );
    return json >= html;
}

/**
 * `/x.md` → `/x`, `/index.md` → `/`, `/a/index.md` → `/a`; `undefined` when the path is no `.md`
 * twin URL.
 */
export function stripMarkdownSuffix(pathname: string): string | undefined {
    if (!pathname.endsWith('.md')) return undefined;
    const base = pathname.slice(0, -'.md'.length);
    if (base === '/index' || base === '') return '/';
    if (base.endsWith('/index')) return base.slice(0, -'/index'.length) || '/';
    return base;
}

/** The `.md` twin URL of a page path: `/` → `/index.md`, `/x` and `/x/` → `/x.md`. */
export function markdownUrlFor(pathname: string, basePath: string = '/'): string {
    const trimmed = pathname.replace(/\/+$/, '');
    const twin = trimmed === '' ? '/index.md' : `${trimmed}.md`;
    const prefix = basePath.replace(/\/+$/, '');
    return `${prefix}${twin}`;
}

/** RFC 8288 `Link` header value for a page response. */
export function pageLinkHeader(
    markdownUrl: string | undefined,
    discovery: DiscoveryLinks = {},
    basePath: string = '/',
): string | undefined {
    const prefix = basePath.replace(/\/+$/, '');
    const links: string[] = [];
    if (markdownUrl) links.push(`<${markdownUrl}>; rel="alternate"; type="text/markdown"`);
    if (discovery.sitemap) links.push(`<${prefix}/sitemap.xml>; rel="sitemap"`);
    if (discovery.llms) links.push(`<${prefix}/llms.txt>; rel="describedby"; type="text/markdown"`);
    return links.length > 0 ? links.join(', ') : undefined;
}

/** Add `Accept` to a response's `Vary` (keeping what is there). */
export function varyOnAccept(headers: Record<string, string>): Record<string, string> {
    const key = Object.keys(headers).find((k) => k.toLowerCase() === 'vary');
    if (!key) return { ...headers, Vary: 'Accept' };
    const values = headers[key].split(',').map((v) => v.trim());
    if (values.some((v) => v.toLowerCase() === 'accept' || v === '*')) return headers;
    return { ...headers, [key]: [...values, 'Accept'].join(', ') };
}

/** The head `<link rel="alternate" type="text/markdown">` tag for a page with a markdown twin. */
export function markdownAlternateTag(markdownUrl: string): HeadTag {
    return { tag: 'link', attrs: { rel: 'alternate', type: 'text/markdown', href: markdownUrl } };
}

/** Frontmatter fields from the page's merged head tags: title, description, canonical. */
export function frontmatterFromHeadTags(headTags: HeadTag[]): string {
    const title = headTags.find((t) => t.tag?.toLowerCase() === 'title');
    const description = headTags.find(
        (t) => t.tag === 'meta' && t.attrs?.name?.toLowerCase() === 'description',
    );
    const canonical = headTags.find(
        (t) => t.tag === 'link' && t.attrs?.rel?.toLowerCase() === 'canonical',
    );
    return markdownFrontmatter({
        title: typeof title?.children === 'string' ? title.children : undefined,
        description: description?.attrs?.content,
        canonical: canonical?.attrs?.href,
    });
}

/**
 * Markdown body for a missing page when the site has no designed 404 page (DL#257 TL;DR 5): a
 * heading and links to the site's discovery files.
 */
export function fallbackNotFoundMarkdown(
    status: number,
    title: string | undefined,
    discovery: DiscoveryLinks = {},
    basePath: string = '/',
): string {
    const prefix = basePath.replace(/\/+$/, '');
    const heading = status === 404 ? 'Not found' : title || `${status} Error`;
    const links: string[] = [];
    if (discovery.llms !== false) links.push(`- [Site index](${prefix}/llms.txt)`);
    if (discovery.sitemap !== false) links.push(`- [Sitemap](${prefix}/sitemap.xml)`);
    return [`# ${heading}`, ...(links.length ? [links.join('\n')] : [])].join('\n\n') + '\n';
}

/**
 * YAML frontmatter for a markdown response. Values are JSON-quoted (JSON strings are valid YAML).
 * Empty values are omitted; no fields → no frontmatter.
 */
export function markdownFrontmatter(fields: Record<string, string | undefined>): string {
    const lines = Object.entries(fields)
        .filter(([, v]) => v != null && v !== '')
        .map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
    return lines.length > 0 ? `---\n${lines.join('\n')}\n---\n\n` : '';
}
