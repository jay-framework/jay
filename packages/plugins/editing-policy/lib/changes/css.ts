import postcss, { AtRule, ChildNode, Container } from 'postcss';
import { HTMLElement, NodeType } from 'node-html-parser';
import { align } from './align.js';
import { chainKey, POLICY_ATTR } from './parts.js';

// Changed CSS in the `<style>` blocks of a `.jay-html` file, and the parts each rule can style
// (DL#289 §3). A rule in `@scope (.x)` reaches only the elements with that class; any other rule
// reaches the whole file.

/** Classes of a `@scope (.a, .b) to (.c)`, without the dot. */
interface Scope {
    roots: string[];
    limits: string[];
}

/** One rule, or another statement, of a `<style>` block. */
interface CssUnit {
    /** The rule with everything around it that gives it its meaning, modulo formatting. */
    key: string;
    /** Absent: it reaches the whole file. */
    scope?: Scope;
    /** The marked parts around the `<style>`. */
    chain: string[];
}

/**
 * The full chains of the parts that a changed rule reaches, in either version. `shared` are the marker
 * names that both have: a marker added around a `<style>` doesn't change its rules.
 */
export function changedCssChains(
    base: HTMLElement,
    cand: HTMLElement,
    shared: Set<string>,
): string[][] {
    const [b, c] = [cssUnits(base, shared), cssUnits(cand, shared)];
    const alignment = align(
        b.map((u) => u.key),
        c.map((u) => u.key),
    );
    const changed = alignment
        ? alignment.hunks.flatMap(({ removed, added }) => [
              ...removed.map((i) => b[i]),
              ...added.map((i) => c[i]),
          ])
        : [...b, ...c];

    const chains = new Map<string, string[]>();
    const add = (chain: string[]) => chains.set(chainKey(chain), chain);
    for (const { scope, chain } of changed) {
        if (chain.length > 0) add(chain);
        for (const root of [base, cand]) {
            const reached = scope ? reachedChains(root, scope) : [];
            (reached.length > 0 ? reached : [[]]).forEach(add);
        }
    }
    return [...chains.values()];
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
            if (el.rawTagName?.toLowerCase() !== 'style') {
                walk(el, elChain);
                continue;
            }
            const attributes = Object.entries(el.attributes)
                .filter(([attr]) => attr.toLowerCase() !== POLICY_ATTR)
                .map(([attr, value]) => `${attr.toLowerCase()}=${value}`)
                .sort();
            const place = JSON.stringify([elChain.filter((n) => shared.has(n)), attributes]);
            for (const { key, scope } of splitCss(el.rawText)) {
                units.push({ key: `${place} ${key}`, scope, chain: elChain });
            }
        }
    };
    walk(root, []);
    return units;
}

/** Groups whose rules are judged one by one. The names in any other at-rule are global. */
const TRANSPARENT = new Set(['media', 'supports', 'container', 'starting-style']);

function splitCss(css: string): Array<Pick<CssUnit, 'key' | 'scope'>> {
    let root;
    try {
        root = postcss.parse(css);
    } catch {
        return [{ key: collapse(css) }];
    }
    const units: Array<Pick<CssUnit, 'key' | 'scope'>> = [];
    const walk = (nodes: ChildNode[], context: string, scope: Scope | undefined) => {
        for (const node of nodes) {
            if (node.type !== 'atrule') {
                units.push({ key: `${context} ${serialize(node)}`, scope });
                continue;
            }
            const name = node.name.toLowerCase();
            const inner = `${context} @${name} ${collapse(node.params)} {`;
            const ownScope = name === 'scope' && !scope ? parseScope(node.params) : undefined;
            if (node.nodes?.length && (ownScope || TRANSPARENT.has(name))) {
                walk(node.nodes, inner, ownScope ?? scope);
            } else {
                units.push({ key: `${context} ${serialize(node)}` });
            }
        }
    };
    walk(root.nodes, '', undefined);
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

function serializeAll(container: Container | AtRule): string {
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
