import postcss, { ChildNode, Container } from 'postcss';
import { HTMLElement, NodeType } from 'node-html-parser';
import { align } from './align.js';
import { chainKey, POLICY_ATTR, tagSignature } from './parts.js';

// Changed CSS in the `<style>` blocks of a `.jay-html` file, and the parts each rule can style
// (DL#289 §3). A rule in `@scope (.x)` reaches only the elements with that class; any other rule
// reaches the whole file.

/** Classes of a `@scope (.a, .b) to (.c)`, without the dot. */
interface Scope {
    roots: string[];
    limits: string[];
}

/** A `@scope` block whose limits and roots are lists of classes. */
export interface CssBlock extends Scope {
    /** {@link normalizeCss} of what is inside. */
    body: string;
    /** Not inside another at-rule, and in a `<style>` without attributes. */
    topLevel: boolean;
}

/** One rule, or another statement, of a `<style>` block. */
export interface CssUnit {
    /** The rule with everything around it that gives it its meaning, modulo formatting. */
    key: string;
    /** Absent: it reaches the whole file. */
    scope?: Scope;
    /** The `@scope` block it is in, also when its own reach is wider. */
    block?: CssBlock;
    /** The marked parts around the `<style>`. */
    chain: string[];
}

/** The changed rules that reach one part, for the verifiers. */
export interface CssEvidence {
    removed: CssUnit[];
    added: CssUnit[];
    cand: HTMLElement;
    /** Every `@scope` block of the candidate. */
    candBlocks: CssBlock[];
}

export interface CssChange {
    /** The full chain of the part. */
    chain: string[];
    evidence: CssEvidence;
}

/**
 * The changed rules by the part they reach, in either version. `shared` are the marker names that both
 * have: a marker added around a `<style>` doesn't change its rules. `known` maps a chain to the one to
 * judge it with.
 */
export function changedCss(
    base: HTMLElement,
    cand: HTMLElement,
    shared: Set<string>,
    known: (chain: string[]) => string[],
): Map<string, CssChange> {
    const [b, c] = [cssUnits(base, shared), cssUnits(cand, shared)];
    const alignment = align(
        b.map((u) => u.key),
        c.map((u) => u.key),
    );
    const removed = alignment ? alignment.hunks.flatMap((h) => h.removed.map((i) => b[i])) : b;
    const added = alignment ? alignment.hunks.flatMap((h) => h.added.map((i) => c[i])) : c;
    const candBlocks = c.flatMap((u) => u.block ?? []);

    const changes = new Map<string, CssChange>();
    const add = (unit: CssUnit, side: 'removed' | 'added') => {
        const reached = unitChains(unit, base, cand).map(known);
        for (const chain of new Map(reached.map((r) => [chainKey(r), r])).values()) {
            const key = chainKey(chain);
            if (!changes.has(key)) {
                changes.set(key, { chain, evidence: { removed: [], added: [], cand, candBlocks } });
            }
            changes.get(key)!.evidence[side].push(unit);
        }
    };
    removed.forEach((unit) => add(unit, 'removed'));
    added.forEach((unit) => add(unit, 'added'));
    return changes;
}

function unitChains({ scope, chain }: CssUnit, base: HTMLElement, cand: HTMLElement): string[][] {
    const own = chain.length > 0 ? [chain] : [];
    if (!scope) return [...own, []];
    return [
        ...own,
        ...[base, cand].flatMap((root) => {
            const reached = reachedChains(root, scope);
            return reached.length > 0 ? reached : [[]];
        }),
    ];
}

function elementChildren(el: HTMLElement): HTMLElement[] {
    return el.childNodes.filter((n): n is HTMLElement => n.nodeType === NodeType.ELEMENT_NODE);
}

function cssUnits(root: HTMLElement, shared: Set<string>): CssUnit[] {
    const units: CssUnit[] = [];
    const walk = (parent: HTMLElement, chain: string[]) => {
        for (const el of elementChildren(parent)) {
            const name = el.getAttribute(POLICY_ATTR);
            const elChain = name ? [...chain, name] : chain;
            if (elChain.length > 0 && isStylesheetLink(el)) {
                // It styles the whole page, which the `design` change of its own part doesn't say.
                units.push({ key: tagSignature(el), chain: [] });
            }
            if (el.rawTagName?.toLowerCase() !== 'style') {
                walk(el, elChain);
                continue;
            }
            const attributes = Object.entries(el.attributes)
                .filter(([attr]) => attr.toLowerCase() !== POLICY_ATTR)
                .map(([attr, value]) => `${attr.toLowerCase()}=${value}`)
                .sort();
            const place = JSON.stringify([elChain.filter((n) => shared.has(n)), attributes]);
            for (const { key, scope, block } of splitCss(el.rawText)) {
                const topLevel = attributes.length === 0;
                const inBlock = block && { ...block, topLevel: block.topLevel && topLevel };
                units.push({ key: `${place} ${key}`, scope, block: inBlock, chain: elChain });
            }
        }
    };
    walk(root, []);
    return units;
}

type SplitUnit = Pick<CssUnit, 'key' | 'scope' | 'block'>;

function isStylesheetLink(el: HTMLElement): boolean {
    if (el.rawTagName?.toLowerCase() !== 'link') return false;
    const rel = el.getAttribute('rel') ?? '';
    return /\bstylesheet\b/i.test(rel) || rel.includes('{');
}

/** Groups whose rules are judged one by one. The names in any other at-rule are global. */
const TRANSPARENT = new Set(['media', 'supports', 'container', 'starting-style']);

function splitCss(css: string): Array<SplitUnit> {
    let root;
    try {
        root = postcss.parse(css);
    } catch {
        return [{ key: collapse(css) }];
    }
    const units: Array<SplitUnit> = [];
    const walk = (nodes: ChildNode[], context: string, scope?: Scope, block?: CssBlock) => {
        for (const node of nodes) {
            if (node.type !== 'atrule') {
                units.push({ key: `${context} ${serialize(node)}`, scope, block });
                continue;
            }
            const name = node.name.toLowerCase();
            const inner = `${context} @${name} ${collapse(node.params)} {`;
            const ownScope = name === 'scope' && !scope ? parseScope(node.params) : undefined;
            if (node.nodes?.length && (ownScope || TRANSPARENT.has(name))) {
                const ownBlock = ownScope && {
                    ...ownScope,
                    body: serializeAll(node),
                    topLevel: context === '',
                };
                walk(node.nodes, inner, ownScope ?? scope, ownBlock ?? block);
            } else {
                units.push({ key: `${context} ${serialize(node)}`, block });
            }
        }
    };
    walk(root.nodes, '');
    return units;
}

const CLASS_LIST = String.raw`\(\s*(\.[\w-]+(?:\s*,\s*\.[\w-]+)*)\s*\)`;
const SCOPE = new RegExp(`^\\s*${CLASS_LIST}(?:\\s*to\\s*${CLASS_LIST})?\\s*$`);

/** `undefined`: more than lists of classes, so it can't be told what it matches. */
function parseScope(params: string): Scope | undefined {
    const match = SCOPE.exec(params);
    if (!match) return undefined;
    const classes = (list: string | undefined) =>
        (list ?? '')
            .split(',')
            .map((c) => c.trim().slice(1))
            .filter(Boolean);
    return { roots: classes(match[1]), limits: classes(match[2]) };
}

/** CSS without its formatting, comparable with {@link CssBlock.body}. */
export function normalizeCss(css: string): string | undefined {
    try {
        return serializeAll(postcss.parse(css));
    } catch {
        return undefined;
    }
}

/** Does the CSS keep a page's own version of a region's rule? */
export function isCssOverride(body: string): boolean {
    return body.includes('/*jay:override');
}

function collapse(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

/** A node without its formatting. Spaces inside selectors stay: `.a :hover` is not `.a:hover`. */
function serialize(node: ChildNode): string {
    switch (node.type) {
        case 'comment':
            return `/*${collapse(node.text)}*/`;
        case 'decl':
            return `${node.prop}:${collapse(node.value)}${node.important ? '!important' : ''};`;
        case 'rule':
            return `${node.selectors.map(collapse).join(',')}{${serializeAll(node)}}`;
        case 'atrule':
            return `@${node.name.toLowerCase()} ${collapse(node.params)}${node.nodes ? `{${serializeAll(node)}}` : ';'}`;
    }
}

function serializeAll(container: Container): string {
    return (container.nodes ?? []).map(serialize).join('');
}

/** Does `.name` match the element? A bound class may turn into any name. */
function hasClass(el: HTMLElement, names: string[]): boolean {
    const classes = el.getAttribute('class') ?? '';
    if (classes.includes('{')) return true;
    const own = classes.split(/\s+/);
    // The compiler gives a region an anchor with its `ref` as the class (DL#206).
    if (el.rawTagName?.toLowerCase().startsWith('jay:')) own.push(el.getAttribute('ref') ?? '');
    return names.some((name) => own.includes(name));
}

/** A limit has to match for certain, because it takes elements out of the rule's reach. */
function isLimit(el: HTMLElement, names: string[]): boolean {
    return !(el.getAttribute('class') ?? '').includes('{') && hasClass(el, names);
}

function reachedChains(root: HTMLElement, scope: Scope): string[][] {
    const chains: string[][] = [];
    const walk = (parent: HTMLElement, chain: string[], inScope: boolean) => {
        for (const el of elementChildren(parent)) {
            const name = el.getAttribute(POLICY_ATTR);
            const elChain = name ? [...chain, name] : chain;
            const reached = hasClass(el, scope.roots) || (inScope && !isLimit(el, scope.limits));
            if (reached) chains.push(elChain);
            walk(el, elChain, reached);
        }
    };
    walk(root, [], false);
    return chains;
}
