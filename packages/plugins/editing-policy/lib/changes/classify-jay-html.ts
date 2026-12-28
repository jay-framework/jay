import { HTMLElement } from 'node-html-parser';
import { align } from './align.js';
import { contentAttributes } from './attributes.js';
import { splitStructureChange, StructureChange, TokenCheck } from './content-edits.js';
import { changedCss, CssEvidence } from './css.js';
import { changedMarkers } from './markers.js';
import { changedScriptChains } from './scripts.js';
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
// would hide exactly the content edits we must detect. Instead we compare per part: text and content
// attributes (content), and structure with all other attributes (design). Changed CSS is judged at the
// parts it reaches (css.ts).

const KINDS = ['content', 'design', 'css', 'code'] as const;
type JayHtmlKind = (typeof KINDS)[number];

/** The elements of a `.jay-html` change on both sides: all instances of its part group. */
export interface PartEvidence {
    base: PartInstance[];
    cand: PartInstance[];
    /** Elements whose change is `content`, so a `design` change is not about them. */
    contentElements: Set<HTMLElement>;
    /** Text or content attributes changed here, next to any content tags. */
    text: boolean;
}

// Kept beside the change rather than on it, so a change stays plain data for `--json` (DL#285 §5).
const evidence = new WeakMap<Change, PartEvidence>();
const cssEvidence = new WeakMap<Change, CssEvidence>();

/**
 * The part instances a `.jay-html` change was found in, for the DL#233 verifiers. `undefined` for a
 * change that did not come from {@link classifyJayHtmlFile}, or for a `policy` change.
 */
export function partEvidence(change: Change): PartEvidence | undefined {
    return evidence.get(change);
}

/** The rules a `css` change in a `.jay-html` file is about. */
export function changedRules(change: Change): CssEvidence | undefined {
    return cssEvidence.get(change);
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

/** Aligned elements of a group: `[baseline, candidate]`, and the chain the element belongs to. */
interface ElementPair {
    before: HTMLElement;
    after: HTMLElement;
    owner: string;
}

/**
 * The elements that both versions have. An element whose own tag changed is paired with the element of
 * the same tag that took its place. `undefined`: too many to align.
 */
function elementPairs(base: PartInstance[], cand: PartInstance[]): ElementPair[] | undefined {
    const flat = (side: PartInstance[]) =>
        side.flatMap(({ elements, tokens }) =>
            elements.map((e, i) => ({ ...e, ...tokens.structure[i] })),
        );
    const [b, c] = [flat(base), flat(cand)];
    const alignment = align(
        b.map((e) => e.value),
        c.map((e) => e.value),
    );
    if (!alignment) return undefined;
    const pairs = [...alignment.same];
    for (const { removed, added } of alignment.hunks) {
        const left = [...added];
        for (const i of removed) {
            const at = left.findIndex((j) => c[j].element.rawTagName === b[i].element.rawTagName);
            if (at >= 0) pairs.push([i, left.splice(0, at + 1)[at]]);
        }
    }
    return pairs
        .filter(([i, j]) => b[i].nestedPart === undefined && c[j].nestedPart === undefined)
        .map(([i, j]) => ({ before: b[i].element, after: c[j].element, owner: b[i].owner }));
}

/** The chains with an element whose content attributes changed (DL#291 Q14). */
function changedAttributeOwners(base: PartInstance[], cand: PartInstance[]): Set<string> {
    const pairs = elementPairs(base, cand);
    if (pairs) {
        return new Set(
            pairs
                .filter((p) => contentAttributes(p.before) !== contentAttributes(p.after))
                .map((p) => p.owner),
        );
    }
    const all = (side: PartInstance[]) =>
        side.flatMap((i) => i.elements.map((e) => contentAttributes(e.element))).join('\u0002');
    if (all(base) === all(cand)) return new Set();
    return new Set(base.flatMap((i) => i.tokens.structure.map((t) => t.owner)));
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
    kind: JayHtmlKind,
    lines?: [number, number],
): Change {
    const at = location(chain);
    const where = at.section ? `${path}#${at.section}` : path;
    const what = { css: 'CSS', code: 'script' }[kind as string] ?? kind;
    const change: Change = { kind, path, ...at, lines, summary: `${what} changed in ${where}` };
    changes.push(change);
    return change;
}

/**
 * The full chains whose entries changed, when a group holds several (a marker removed inside it). A
 * removed or replaced entry counts for its own chain, and a pure insertion for the chains on both sides
 * of it. Too large to align → all chains.
 */
function changedOwners(base: PartToken[], cand: PartToken[], all: string[]): Set<string> {
    const alignment = align(
        base.map((t) => t.value),
        cand.map((t) => t.value),
    );
    if (!alignment) return new Set(all);
    const owners = new Set<string>();
    for (const { removed, prev, next } of alignment.hunks) {
        if (removed.length > 0) removed.forEach((i) => owners.add(base[i].owner));
        else if (prev === undefined && next === undefined) all.forEach((o) => owners.add(o));
        else {
            if (prev !== undefined) owners.add(base[prev].owner);
            if (next !== undefined) owners.add(base[next].owner);
        }
    }
    return owners;
}

/** The full chains of a group that changed entries belong to. */
function chainsOf(fullChains: string[][], base: PartToken[], cand: PartToken[]): Set<string> {
    const all = fullChains.map(chainKey);
    if (all.length === 1) return new Set(all);
    const owners = changedOwners(base, cand, all);
    return owners.size > 0 ? owners : new Set(all);
}

/** The first candidate instance that differs from its baseline counterpart. */
function changedInstance(base: PartInstance[], cand: PartInstance[]): PartInstance | undefined {
    return (
        cand.find((c, i) => {
            const b = base[i];
            return !b || b.text !== c.text || b.structure !== c.structure;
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
    isToken: TokenCheck = () => false,
): Change[] {
    const changes: Change[] = [];
    const base = parseJayHtml(baseContent);
    const cand = parseJayHtml(candContent);
    const baseMarkers = collectMarkers(base);
    const candMarkers = collectMarkers(cand);
    const shared = sharedMarkerNames(baseMarkers, candMarkers);

    // policy: a `jay-policy` marker added, removed or moved (a changed value is a remove + add, since the
    // value is the name). The parts around it decide too, but only those the baseline knows.
    const baseNames = new Set(baseMarkers.map((m) => m.name));
    const markerChanges = changedMarkers(baseMarkers, candMarkers, shared).sort((x, y) =>
        compareChains(x.chain, y.chain),
    );
    for (const { chain, action, moved, part, marker } of markerChanges) {
        const name = chain[chain.length - 1];
        const did = { added: 'moved here', removed: 'moved away', reordered: 'reordered' };
        const lines = action === 'removed' ? undefined : lineRange(candContent, marker.element);
        changes.push({
            kind: 'policy',
            path,
            ...location(chain),
            ...(lines && { lines }),
            marker: { action, part },
            summary: `jay-policy="${name}" marker ${moved ? did[action] : action} in ${path}`,
        });
    }

    // content/design per part. Both sides are split by the names they share, so an added or removed
    // marker alone does not look like an edit. A change is judged with the baseline's full chain
    // (DL#285 §5), which still has the names the candidate dropped; when a group has several, only the
    // chains whose entries changed get the change. CSS is judged at every part it reaches, also with the
    // names the baseline knows.
    const baseGroups = collectPartGroups(base, shared);
    const candGroups = collectPartGroups(cand, shared);
    const fileKey = chainKey([]);
    const groups = new Map<string, string[]>();
    for (const g of [...baseGroups.values(), ...candGroups.values()]) {
        groups.set(chainKey(g.chain), g.chain);
    }
    const known = (chain: string[]) => chain.filter((n) => baseNames.has(n));
    const css = changedCss(base, cand, shared, known);
    const scripts = changedScriptChains(base, cand, known);
    const parts = [...groups.values()].filter((c) => c.length > 0).sort(compareChains);
    for (const chain of [...parts, []]) {
        const key = chainKey(chain);
        const b: PartGroup | undefined = baseGroups.get(key);
        const c: PartGroup | undefined = candGroups.get(key);
        const found = { base: b?.instances ?? [], cand: c?.instances ?? [] };
        const tokens = (kind: 'text' | 'structure') =>
            [found.base, found.cand].map((side) => side.flatMap((i) => i.tokens[kind]));
        const structure: StructureChange = differs(found.base, found.cand, (i) => i.structure)
            ? splitStructureChange(found.base, found.cand, isToken)
            : { content: false, contentElements: new Set() };
        const changed = key === fileKey ? undefined : changedInstance(found.base, found.cand);
        const lines = changed && lineRange(candContent, changed.element);
        const fullChains = b?.fullChains ?? [c!.chain];
        const chains = ([before, after]: PartToken[][]) => chainsOf(fullChains, before, after);
        const tagged = structure.content ? chains(tokens('structure')) : new Set<string>();
        const text = new Set([
            ...(differs(found.base, found.cand, (i) => i.text) ? chains(tokens('text')) : []),
            ...changedAttributeOwners(found.base, found.cand),
        ]);
        const judged = {
            content: new Set([...text, ...tagged]),
            design: structure.design
                ? chains([structure.design.base, structure.design.cand])
                : new Set<string>(),
            css: new Set(css.keys()),
            code: new Set(scripts.keys()),
        };
        for (const full of fullChains) {
            for (const kind of KINDS) {
                const at = chainKey(full);
                if (!judged[kind].has(at)) continue;
                const change = emitKind(changes, path, full, kind, lines);
                if (kind === 'content' && tagged.has(at)) change.formatting = true;
                if (kind === 'css') cssEvidence.set(change, css.get(at)!.evidence);
                else if (kind !== 'code') {
                    const { contentElements } = structure;
                    evidence.set(change, { ...found, contentElements, text: text.has(at) });
                }
            }
            css.delete(chainKey(full));
            scripts.delete(chainKey(full));
        }
    }
    // A part that only the candidate has at this place.
    for (const left of [...css.values()].sort((x, y) => compareChains(x.chain, y.chain))) {
        cssEvidence.set(emitKind(changes, path, left.chain, 'css'), left.evidence);
    }
    for (const chain of [...scripts.values()].sort(compareChains)) {
        emitKind(changes, path, chain, 'code');
    }

    return changes;
}
