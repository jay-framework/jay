import { HTMLElement } from 'node-html-parser';
import { Change } from './types.js';
import {
    chainKey,
    collectMarkers,
    collectPartGroups,
    parseJayHtml,
    PartGroup,
    PartInstance,
    PartToken,
    sharedMarkerNames,
} from './parts.js';

// Baseline-vs-candidate `.jay-html` classification. We do NOT use compiler-inline-composition's
// `diffBodies` here: that applies template-vs-region suppression (`override`/`jay-content`), which
// would hide exactly the content edits we must detect. Instead we compare three independent
// signatures per part — text (content), structure+attrs (design), and <style> blocks
// (css) — per the DL#231 §6.1 file-type rules (inline styles/classes = design; <style> = css).

interface JayHtmlKinds {
    content: boolean;
    design: boolean;
    css: boolean;
}

const KIND_TOKENS = { content: 'text', design: 'structure', css: 'css' } as const;

/** The elements of a `.jay-html` change on both sides: all instances of its part group. */
export interface PartEvidence {
    base: PartInstance[];
    cand: PartInstance[];
}

// Kept beside the change rather than on it, so a change stays plain data for `--json` (DL#285 §5).
const evidence = new WeakMap<Change, PartEvidence>();

/**
 * The part instances a `.jay-html` change was found in, for the DL#233 verifiers. `undefined` for a
 * change that did not come from {@link classifyJayHtmlFile}, or for a `policy` change.
 */
export function partEvidence(change: Change): PartEvidence | undefined {
    return evidence.get(change);
}

/** Compare one signature across the instances of a group. Empty instances do not count as a change. */
function differs(
    base: PartInstance[],
    cand: PartInstance[],
    pick: (i: PartInstance) => string,
): boolean {
    const [b, c] = [base.map(pick), cand.map(pick)];
    if (b.length === c.length) return b.some((v, i) => v !== c[i]);
    return b.filter(Boolean).join('\u0002') !== c.filter(Boolean).join('\u0002');
}

function classifyGroup(base: PartInstance[], cand: PartInstance[]): JayHtmlKinds {
    return {
        content: differs(base, cand, (i) => i.text),
        design: differs(base, cand, (i) => i.structure),
        css: differs(base, cand, (i) => i.css),
    };
}

/** 1-based [start, end] line range of a parsed element in its source, from node-html-parser `.range`. */
function lineRange(content: string, el: HTMLElement): [number, number] | undefined {
    const range = (el as unknown as { range?: [number, number] }).range;
    if (!range) return undefined;
    const lineAt = (off: number) => content.slice(0, off).split('\n').length;
    return [lineAt(range[0]), lineAt(range[1])];
}

function location(chain: string[]): Pick<Change, 'section' | 'within'> {
    if (chain.length === 0) return { section: undefined };
    const section = chain[chain.length - 1];
    return chain.length === 1 ? { section } : { section, within: chain.slice(0, -1) };
}

function emitKind(
    changes: Change[],
    path: string,
    chain: string[],
    kind: keyof JayHtmlKinds,
    parts: PartEvidence,
    lines?: [number, number],
) {
    const at = location(chain);
    const where = at.section ? `${path}#${at.section}` : path;
    const what = kind === 'css' ? 'CSS' : kind;
    const change: Change = { kind, path, ...at, lines, summary: `${what} changed in ${where}` };
    evidence.set(change, parts);
    changes.push(change);
}

const MAX_ALIGN_CELLS = 4_000_000;

/**
 * The full chains whose entries changed, when a group holds several (a marker removed inside it).
 * Entries are aligned by longest common subsequence; a removed or replaced entry counts for its own
 * chain, and a pure insertion for the chains on both sides of it. Too large to align → all chains.
 */
function changedOwners(base: PartToken[], cand: PartToken[], all: string[]): Set<string> {
    let start = 0;
    while (start < base.length && start < cand.length && base[start].value === cand[start].value)
        start++;
    let [bEnd, cEnd] = [base.length, cand.length];
    while (bEnd > start && cEnd > start && base[bEnd - 1].value === cand[cEnd - 1].value) {
        bEnd--;
        cEnd--;
    }
    const [n, m] = [bEnd - start, cEnd - start];
    if (n * m > MAX_ALIGN_CELLS) return new Set(all);

    // lcs[i * (m + 1) + j] = LCS length of base[start + i..bEnd) and cand[start + j..cEnd)
    const lcs = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            lcs[i * (m + 1) + j] =
                base[start + i].value === cand[start + j].value
                    ? lcs[(i + 1) * (m + 1) + j + 1] + 1
                    : Math.max(lcs[(i + 1) * (m + 1) + j], lcs[i * (m + 1) + j + 1]);
        }
    }

    const owners = new Set<string>();
    let prev: PartToken | undefined = base[start - 1];
    let removed: PartToken[] = [];
    let inserted = false;
    const closeHunk = (next: PartToken | undefined) => {
        if (removed.length > 0) removed.forEach((t) => owners.add(t.owner));
        else if (inserted) {
            if (!prev && !next) all.forEach((o) => owners.add(o));
            if (prev) owners.add(prev.owner);
            if (next) owners.add(next.owner);
        }
        removed = [];
        inserted = false;
    };
    let [i, j] = [0, 0];
    while (i < n || j < m) {
        if (i < n && j < m && base[start + i].value === cand[start + j].value) {
            closeHunk(base[start + i]);
            prev = base[start + i];
            i++;
            j++;
        } else if (j >= m || (i < n && lcs[(i + 1) * (m + 1) + j] >= lcs[i * (m + 1) + j + 1])) {
            removed.push(base[start + i++]);
        } else {
            inserted = true;
            j++;
        }
    }
    closeHunk(base[bEnd]);
    return owners;
}

/** The full chains of a group that get a change of this kind. */
function judgedChains(
    kind: keyof JayHtmlKinds,
    fullChains: string[][],
    parts: PartEvidence,
): Set<string> {
    const all = fullChains.map(chainKey);
    if (all.length === 1) return new Set(all);
    const pick = (side: PartInstance[]) => side.flatMap((i) => i.tokens[KIND_TOKENS[kind]]);
    const owners = changedOwners(pick(parts.base), pick(parts.cand), all);
    return owners.size > 0 ? owners : new Set(all);
}

/** The first candidate instance that differs from its baseline counterpart. */
function changedInstance(base: PartInstance[], cand: PartInstance[]): PartInstance | undefined {
    return (
        cand.find((c, i) => {
            const b = base[i];
            return !b || b.text !== c.text || b.structure !== c.structure || b.css !== c.css;
        }) ?? cand[cand.length - 1]
    );
}

/** Order chains by name, an outer part before the parts in it. */
function compareChains(x: string[], y: string[]): number {
    const i = x.findIndex((name, at) => name !== y[at]);
    if (i === -1) return x.length - y.length;
    if (i >= y.length) return 1;
    return x[i] < y[i] ? -1 : 1;
}

/** Classify the difference between two versions of one `.jay-html` file. */
export function classifyJayHtmlFile(
    path: string,
    baseContent: string,
    candContent: string,
): Change[] {
    const changes: Change[] = [];
    const base = parseJayHtml(baseContent);
    const cand = parseJayHtml(candContent);
    const baseMarkers = collectMarkers(base);
    const candMarkers = collectMarkers(cand);
    const shared = sharedMarkerNames(baseMarkers, candMarkers);

    // policy: a `jay-policy` marker added or removed (a changed value is a remove + add, since the
    // value is the name). The parts around it decide too, but only those the baseline knows.
    const baseNames = new Set(baseMarkers.map((m) => m.name));
    const markerChanges = new Map<string, Change>();
    for (const { name, within } of baseMarkers) {
        if (shared.has(name) || markerChanges.has(name)) continue;
        markerChanges.set(name, {
            kind: 'policy',
            path,
            ...location([...within, name]),
            summary: `jay-policy="${name}" marker removed in ${path}`,
        });
    }
    for (const { name, within, element } of candMarkers) {
        if (baseNames.has(name) || markerChanges.has(name)) continue;
        markerChanges.set(name, {
            kind: 'policy',
            path,
            ...location([...within.filter((n) => baseNames.has(n)), name]),
            lines: lineRange(candContent, element),
            summary: `jay-policy="${name}" marker added in ${path}`,
        });
    }
    for (const name of [...markerChanges.keys()].sort()) changes.push(markerChanges.get(name)!);

    // content/design/css per part. Both sides are split by the names they share, so an added or removed
    // marker alone does not look like an edit. A change is judged with the baseline's full chain
    // (DL#285 §5), which still has the names the candidate dropped; when a group has several, only the
    // chains whose entries changed get the change.
    const baseGroups = collectPartGroups(base, shared);
    const candGroups = collectPartGroups(cand, shared);
    const fileKey = chainKey([]);
    const groups = new Map<string, string[]>();
    for (const g of [...baseGroups.values(), ...candGroups.values()]) {
        groups.set(chainKey(g.chain), g.chain);
    }
    const parts = [...groups.values()].filter((c) => c.length > 0).sort(compareChains);
    for (const chain of [...parts, []]) {
        const key = chainKey(chain);
        const b: PartGroup | undefined = baseGroups.get(key);
        const c: PartGroup | undefined = candGroups.get(key);
        const found: PartEvidence = { base: b?.instances ?? [], cand: c?.instances ?? [] };
        const kinds = classifyGroup(found.base, found.cand);
        const changed = key === fileKey ? undefined : changedInstance(found.base, found.cand);
        const lines = changed && lineRange(candContent, changed.element);
        const fullChains = b?.fullChains ?? [c!.chain];
        const judged = {
            content: kinds.content && judgedChains('content', fullChains, found),
            design: kinds.design && judgedChains('design', fullChains, found),
            css: kinds.css && judgedChains('css', fullChains, found),
        };
        for (const full of fullChains) {
            for (const kind of ['content', 'design', 'css'] as const) {
                if (judged[kind] && judged[kind].has(chainKey(full)))
                    emitKind(changes, path, full, kind, found, lines);
            }
        }
    }

    return changes;
}
