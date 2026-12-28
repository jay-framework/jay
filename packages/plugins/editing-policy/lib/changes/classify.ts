import { Change, ChangeKind, Tree } from './types.js';
import { RuleName } from '../policy/schema.js';
import { classifyJayHtmlFile } from './classify-jay-html.js';
import { TokenCheck } from './content-edits.js';
import { pageTokens } from './page-tokens.js';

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
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

const POLICY_FILE = 'jay-policy.md';

function basename(p: string): string {
    return p.split('/').pop() ?? p;
}
function ext(p: string): string {
    const b = basename(p);
    const i = b.lastIndexOf('.');
    return i >= 0 ? b.slice(i + 1).toLowerCase() : '';
}
function isAsset(p: string): boolean {
    return ASSET_EXT.has(ext(p));
}

/** A page is a route: `page.jay-html` in `src/pages` or a folder below it (DL#289 §1). */
export function isPage(path: string): boolean {
    return path.startsWith('src/pages/') && basename(path) === 'page.jay-html';
}

/**
 * The kind of change that adding, deleting or moving a whole file is. Only pages have `create` and
 * `delete`; every other file follows its type. `undefined`: images and media are not governed.
 */
export function fileKind(path: string, action: 'create' | 'delete'): ChangeKind | undefined {
    if (isPage(path)) return action;
    return path.endsWith('.jay-html') ? 'design' : typeKind(path);
}

/** The kind of an edit to a file that is not `.jay-html`. */
function typeKind(path: string): ChangeKind | undefined {
    if (path === POLICY_FILE) return 'policy';
    if (ext(path) === 'css') return 'css';
    return isAsset(path) ? undefined : 'code';
}

/** Classify a modified file into one or more changes by file type (DL#289 §5). */
export function classifyModifiedFile(
    path: string,
    base: string,
    cand: string,
    isToken?: TokenCheck,
): Change[] {
    if (path.endsWith('.jay-html')) return classifyJayHtmlFile(path, base, cand, isToken);
    if (path === 'package.json') return classifyManifest(path, base, cand);
    const kind = typeKind(path);
    if (!kind) return [];
    if (kind === 'policy') return [{ kind, path, summary: `edited ${POLICY_FILE}` }];
    return [{ kind, path, summary: `${kind === 'css' ? 'CSS' : kind} changed in ${path}` }];
}

/** The rules that decide an edit to a file of this type (DL#289 §5). Assets are not governed. */
export function editRulesFor(path: string): RuleName[] {
    if (path === POLICY_FILE) return ['policy'];
    // Adding or removing a `jay-policy` marker is a `policy` change (classify-jay-html.ts).
    if (path.endsWith('.jay-html')) return ['content', 'design', 'policy'];
    if (ext(path) === 'css') return ['design'];
    return isAsset(path) ? [] : ['code'];
}

function classifyManifest(path: string, base: string, cand: string): Change[] {
    let b: Record<string, unknown>;
    let c: Record<string, unknown>;
    try {
        b = JSON.parse(base);
        c = JSON.parse(cand);
    } catch {
        return [{ kind: 'code', path, summary: `manifest ${path} changed` }];
    }
    const depChanged = DEP_FIELDS.some((f) => JSON.stringify(b[f]) !== JSON.stringify(c[f]));
    const keys = new Set([...Object.keys(b), ...Object.keys(c)]);
    const restChanged = [...keys].some(
        (k) => !DEP_FIELDS.includes(k) && JSON.stringify(b[k]) !== JSON.stringify(c[k]),
    );
    const what = [
        ...(depChanged ? ['dependencies'] : []),
        ...(restChanged ? ['other fields'] : []),
    ];
    if (what.length === 0) return []; // only formatting
    return [{ kind: 'code', path, summary: `${what.join(' and ')} changed in ${path}` }];
}

function wholeFileChange(path: string, action: 'create' | 'delete'): Change[] {
    const kind = fileKind(path, action);
    // The content is not needed, so an added or deleted file is never read.
    return kind
        ? [{ kind, path, summary: `${action === 'create' ? 'added' : 'deleted'} ${path}` }]
        : [];
}

function tokensOf(candidate: Tree, page: string): TokenCheck {
    const tokens = pageTokens(candidate, page);
    return (property, value) => tokens.check(property, value) === 'token';
}

function lineSimilarity(a: string, b: string): number {
    const la = new Set(a.split('\n'));
    const lb = new Set(b.split('\n'));
    let inter = 0;
    for (const x of la) if (lb.has(x)) inter++;
    const union = new Set([...la, ...lb]).size;
    return union === 0 ? 1 : inter / union;
}

interface MoveResult {
    moves: Change[];
    consumedAdded: Set<string>;
    consumedRemoved: Set<string>;
}

function detectMoves(
    added: string[],
    removed: string[],
    baseline: Tree,
    candidate: Tree,
): MoveResult {
    const moves: Change[] = [];
    const consumedAdded = new Set<string>();
    const consumedRemoved = new Set<string>();

    // Added files are read at most once each (the churn set, not the whole tree) and dropped when
    // this function returns.
    const addedCache = new Map<string, string>();
    const readAdded = (a: string): string => {
        let v = addedCache.get(a);
        if (v === undefined) {
            v = candidate.read(a);
            addedCache.set(a, v);
        }
        return v;
    };

    for (const from of removed) {
        const fromContent = baseline.read(from);
        let to = added.find((a) => !consumedAdded.has(a) && readAdded(a) === fromContent);
        if (!to) {
            let best: { a: string; score: number } | undefined;
            for (const a of added) {
                if (consumedAdded.has(a) || ext(a) !== ext(from)) continue;
                const score = lineSimilarity(fromContent, readAdded(a));
                if (score >= 0.6 && (!best || score > best.score)) best = { a, score };
            }
            to = best?.a;
        }
        if (to) {
            consumedRemoved.add(from);
            consumedAdded.add(to);
            moves.push({
                kind: 'move',
                path: to,
                fromPath: from,
                summary: `moved ${from} → ${to}`,
            });
            const bc = fromContent;
            const cc = readAdded(to);
            // Any other file is already judged by the same rule at the new place.
            if (bc !== cc && to.endsWith('.jay-html'))
                moves.push(...classifyModifiedFile(to, bc, cc, tokensOf(candidate, to)));
        }
    }
    return { moves, consumedAdded, consumedRemoved };
}

/** Classify every change between two project trees (DL#231 §6.3 step 2). Pure. */
export function classifyChanges(baseline: Tree, candidate: Tree): Change[] {
    let added = candidate
        .paths()
        .filter((p) => !baseline.has(p) && !isAsset(p))
        .sort();
    let removed = baseline
        .paths()
        .filter((p) => !candidate.has(p) && !isAsset(p))
        .sort();
    const common = candidate
        .paths()
        .filter((p) => baseline.has(p))
        .sort();

    const changes: Change[] = [];

    const { moves, consumedAdded, consumedRemoved } = detectMoves(
        added,
        removed,
        baseline,
        candidate,
    );
    changes.push(...moves);
    added = added.filter((p) => !consumedAdded.has(p));
    removed = removed.filter((p) => !consumedRemoved.has(p));

    // Each common file is read once per side, compared, classified, and dropped — peak memory is a
    // single file pair, not the whole project.
    for (const p of common) {
        const b = baseline.read(p);
        const c = candidate.read(p);
        if (b !== c) changes.push(...classifyModifiedFile(p, b, c, tokensOf(candidate, p)));
    }
    for (const p of added) changes.push(...wholeFileChange(p, 'create'));
    for (const p of removed) changes.push(...wholeFileChange(p, 'delete'));

    return changes;
}
