/**
 * DL#270: designmd.app client (OpenAPI 3.1 "designmd.app API" 1.0.0). No API key.
 *
 * Runs server-side in devOnly actions: no CORS, only the query text leaves the machine.
 * ⚠️ The live response was not verified (network blocked where this was written) — the
 * mappers below follow the spec, ignore unknown fields and drop items without slug/title.
 */

import { MAX_DESIGN_MD_BYTES } from './design-md-sources.js';

export const DESIGN_MD_LIBRARY_ORIGIN = 'https://designmd.app';
const TIMEOUT_MS = 8000;
const PAGE_SIZE = 20;

export interface LibraryStyle {
    slug: string;
    title: string;
    description: string;
    type: string;
    keywords: string[];
}

export interface LibraryPage {
    styles: LibraryStyle[];
    page: number;
    totalPages: number;
    total: number;
}

export interface LibraryStyleContent {
    slug: string;
    title: string;
    content: string;
    sourceUrl: string;
}

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

function text(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function toStyle(raw: unknown): LibraryStyle | null {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    const slug = text(item.slug);
    const title = text(item.title);
    if (!slug || !title) return null;
    return {
        slug,
        title,
        description: text(item.description),
        type: text(item.type) || text(item.style_type),
        keywords: Array.isArray(item.keywords)
            ? item.keywords.filter((k) => typeof k === 'string')
            : [],
    };
}

async function getJson(url: string, fetchImpl: FetchLike): Promise<unknown> {
    let response: Response;
    try {
        response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`designmd.app is unavailable (${reason}).`);
    }
    if (response.status === 429) {
        throw new Error('designmd.app rate limit reached — try again in a minute.');
    }
    const body = await response.text();
    if (body.length > MAX_DESIGN_MD_BYTES * 4) {
        throw new Error('designmd.app response is too large.');
    }
    let json: unknown;
    try {
        json = JSON.parse(body);
    } catch {
        throw new Error(`designmd.app returned an invalid response (HTTP ${response.status}).`);
    }
    if (!response.ok) {
        const message = text((json as Record<string, unknown> | null)?.error);
        throw new Error(`designmd.app: ${message || `HTTP ${response.status}`}`);
    }
    return json;
}

/** Search (`/api/search`, query ≥ 2 chars) or browse (`/api/styles`, empty query). */
export async function searchDesignMdLibrary(
    query: string,
    page = 1,
    fetchImpl: FetchLike = fetch,
): Promise<LibraryPage> {
    const q = query.trim();
    const params = new URLSearchParams({
        page: String(Math.max(1, page)),
        limit: String(PAGE_SIZE),
    });
    let endpoint = '/api/styles';
    if (q.length >= 2) {
        endpoint = '/api/search';
        params.set('q', q);
    }
    const json = (await getJson(`${DESIGN_MD_LIBRARY_ORIGIN}${endpoint}?${params}`, fetchImpl)) as {
        data?: unknown;
        pagination?: Record<string, unknown>;
    };
    const styles = (Array.isArray(json?.data) ? json.data : [])
        .map(toStyle)
        .filter((style): style is LibraryStyle => style !== null);
    const pagination = json?.pagination ?? {};
    const num = (value: unknown, fallback: number) =>
        typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return {
        styles,
        page: num(pagination.page, page),
        totalPages: num(pagination.totalPages, 1),
        total: num(pagination.total, styles.length),
    };
}

/** Full DESIGN.md of one style (`/api/styles/{slug}` → `designmd`). */
export async function fetchDesignMdLibraryStyle(
    slug: string,
    fetchImpl: FetchLike = fetch,
): Promise<LibraryStyleContent> {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(slug)) throw new Error(`Invalid style slug: ${slug}`);
    const url = `${DESIGN_MD_LIBRARY_ORIGIN}/api/styles/${encodeURIComponent(slug)}`;
    const json = (await getJson(url, fetchImpl)) as Record<string, unknown>;
    const content = text(json?.designmd);
    if (!content) throw new Error(`designmd.app style "${slug}" has no DESIGN.md content.`);
    return { slug, title: text(json.title) || slug, content, sourceUrl: url };
}
