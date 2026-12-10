import fs from 'node:fs/promises';
import path from 'node:path';

const MIME_TYPES: Record<string, string> = {
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.html': 'text/html',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
    '.webp': 'image/webp',
    '.xml': 'application/xml',
    '.txt': 'text/plain',
    // Agent-readiness resources (DL#217): SKILL.md + packaged skill archives.
    '.md': 'text/markdown',
    '.gz': 'application/gzip', // `.tar.gz` resolves via its last extension `.gz`
    '.tar': 'application/x-tar',
};

/**
 * RFC 9727 media type for `/.well-known/api-catalog` (DL#256). The file has no extension, so the
 * extension lookup would fall back to `application/octet-stream`.
 */
export const API_CATALOG_CONTENT_TYPE =
    'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"';

/**
 * Content-Type for a static file served at `pathname`. Single source of truth for the
 * production static MIME table, exported via `@jay-framework/production-server/serve` so
 * deployment adapters (e.g. wix-deploy) serve the same types without copying the table.
 */
export function staticContentType(pathname: string): string {
    if (pathname === '/.well-known/api-catalog') return API_CATALOG_CONTENT_TYPE;
    return MIME_TYPES[path.extname(pathname)] || 'application/octet-stream';
}

export async function fetchStaticFile(
    pathname: string,
    frontendDir: string,
): Promise<Response | null> {
    const normalizedBase = path.resolve(frontendDir);

    for (const candidate of [path.join(frontendDir, pathname)]) {
        const normalizedFile = path.resolve(candidate);
        if (!normalizedFile.startsWith(normalizedBase)) continue;

        try {
            const content = await fs.readFile(candidate);
            const contentType = staticContentType(pathname);

            const isHashed = /[-][a-zA-Z0-9_-]{6,}\./.test(path.basename(candidate));
            const cacheControl = isHashed
                ? 'public, max-age=31536000, immutable'
                : 'public, max-age=3600';

            const headers: Record<string, string> = {
                'Content-Type': contentType,
                'Content-Length': String(content.length),
                'Cache-Control': cacheControl,
            };
            // Agent-readiness resources under /.well-known/ are read cross-origin by agents
            // (agent-skills-discovery, api-catalog). Serve them CORS-open (DL#217).
            if (pathname.startsWith('/.well-known/')) {
                headers['Access-Control-Allow-Origin'] = '*';
            }

            return new Response(new Uint8Array(content), { headers });
        } catch {
            // Not found at this path, try next
        }
    }

    return null;
}
