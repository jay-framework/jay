import { RuleName } from './schema.js';

// What a file is, by its path. No imports beyond the schema: the browser library uses it (DL#291 §10).

/** The policy file, which only `policy` may change. */
export const POLICY_FILE = 'jay-policy.md';

export function basename(p: string): string {
    return p.split('/').pop() ?? p;
}
export function ext(p: string): string {
    const b = basename(p);
    const i = b.lastIndexOf('.');
    return i >= 0 ? b.slice(i + 1).toLowerCase() : '';
}
export function isAsset(p: string): boolean {
    return ASSET_EXT.has(ext(p));
}

const ASSET_EXT = new Set([
    'png',
    'jpg',
    'jpeg',
    'gif',
    'svg',
    'webp',
    'ico',
    'avif',
    'bmp',
    'woff',
    'woff2',
    'ttf',
    'otf',
    'eot',
    'mp4',
    'webm',
    'mov',
    'mp3',
    'wav',
    'pdf',
]);
/** The rules that decide an edit to a file of this type (DL#291 §5). Assets are not governed. */
export function editRulesFor(path: string): RuleName[] {
    if (path === POLICY_FILE) return ['policy'];
    // A `jay-policy` marker is a `policy` change (markers.ts), and a `<script>` is `code` (scripts.ts).
    if (path.endsWith('.jay-html')) return ['content', 'design', 'code', 'policy'];
    if (ext(path) === 'css') return ['design'];
    return isAsset(path) ? [] : ['code'];
}
