import { parse as parseHtml, HTMLElement } from 'node-html-parser';
import { Change } from './types.js';
import {
    chainKey,
    collectMarkers,
    collectPartGroups,
    PartGroup,
    PartInstance,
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

function emitKinds(
    changes: Change[],
    path: string,
    chain: string[],
    kinds: JayHtmlKinds,
    lines?: [number, number],
) {
    const at = location(chain);
    const where = at.section ? `${path}#${at.section}` : path;
    if (kinds.content)
        changes.push({
            kind: 'content',
            path,
            ...at,
            lines,
            summary: `content changed in ${where}`,
        });
    if (kinds.design)
        changes.push({
            kind: 'design',
            path,
            ...at,
            lines,
            summary: `design changed in ${where}`,
        });
    if (kinds.css)
        changes.push({ kind: 'css', path, ...at, lines, summary: `CSS changed in ${where}` });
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

/** Order chain keys by name, an outer part before the parts in it. */
function compareChains(a: string, b: string): number {
    const [x, y]: string[][] = [JSON.parse(a), JSON.parse(b)];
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
    const base = parseHtml(baseContent);
    const cand = parseHtml(candContent);
    const baseMarkers = collectMarkers(base);
    const candMarkers = collectMarkers(cand);
    const shared = sharedMarkerNames(base, cand);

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
    // (DL#285 §5), which still has the names the candidate dropped.
    const baseGroups = collectPartGroups(base, shared);
    const candGroups = collectPartGroups(cand, shared);
    const fileKey = chainKey([]);
    const keys = [...new Set([...baseGroups.keys(), ...candGroups.keys()])]
        .filter((k) => k !== fileKey)
        .sort(compareChains);
    for (const key of [...keys, fileKey]) {
        const b: PartGroup | undefined = baseGroups.get(key);
        const c: PartGroup | undefined = candGroups.get(key);
        const [bi, ci] = [b?.instances ?? [], c?.instances ?? []];
        const kinds = classifyGroup(bi, ci);
        const changed = key === fileKey ? undefined : changedInstance(bi, ci);
        const lines = changed && lineRange(candContent, changed.element);
        for (const chain of b?.fullChains ?? [c!.chain]) {
            emitKinds(changes, path, chain, kinds, lines);
        }
    }

    return changes;
}
