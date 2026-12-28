import { HTMLElement, NodeType, parse as parseHtml } from 'node-html-parser';
import { isContentAttribute } from './attributes.js';

// The `jay-policy` parts of a `.jay-html` file (DL#285 Design §4–§5). A part is a marked element: its
// own tag and its subtree, minus the parts nested in it. Its chain is the names of the parts around it
// plus its own, outermost first; the file outside any part has the empty chain. Elements with the same
// chain form one group.

export const POLICY_ATTR = 'jay-policy';

/**
 * Parse a `.jay-html` source the way the compiler does (`parseJayFile`), so the classifier and the
 * DL#233 verifiers see the same elements.
 */
export function parseJayHtml(source: string): HTMLElement {
    return parseHtml(source, { blockTextElements: { script: true, noscript: true, style: true } });
}

/** One entry of a part's text or structure, with the full chain of the part it belongs to. */
export interface PartToken {
    value: string;
    /** {@link chainKey} of the full chain, which includes the names not used for grouping. */
    owner: string;
}

/** One marked element (or the file root) of a group. */
export interface PartInstance {
    /** The marked element; the document root for the file part. */
    element: HTMLElement;
    /**
     * Every element of this part in document order: its own tag first (not for the file part), and the
     * root of each nested part, which belongs to that part and only takes up a position here. The
     * entries of `tokens.structure` are in the same order.
     */
    elements: Array<{ element: HTMLElement; nestedPart?: string }>;
    text: string;
    structure: string;
    /** The entries behind `text` and `structure`, to tell which full chain changed. */
    tokens: { text: PartToken[]; structure: PartToken[] };
}

export interface PartGroup {
    /** Names of the parts around the elements and their own, outermost first. */
    chain: string[];
    instances: PartInstance[];
    /** The same with the names that were not used for grouping. Usually just `chain`. */
    fullChains: string[][];
}

export function chainKey(chain: string[]): string {
    return JSON.stringify(chain);
}

function markerName(el: HTMLElement): string | undefined {
    return el.getAttribute(POLICY_ATTR) || undefined;
}

/**
 * A `<script>` that runs is `code`, wherever it is: it is not confined to its part, and its text is not
 * `content` (DL#291). Jay's own scripts and JSON are data.
 */
export function isExecutableScript(el: HTMLElement): boolean {
    if (el.rawTagName?.toLowerCase() !== 'script') return false;
    const type = el.getAttribute('type')?.trim() ?? '';
    return !/^application\/(jay-|(ld\+)?json$)/.test(type);
}

export interface Marker {
    name: string;
    /** The names of the parts around it, outermost first. */
    within: string[];
    /** The marked element directly around it. */
    parent?: Marker;
    element: HTMLElement;
}

/** Every marker in document order. */
export function collectMarkers(root: HTMLElement): Marker[] {
    const markers: Marker[] = [];
    const walk = (node: HTMLElement, within: string[], parent?: Marker) => {
        for (const child of node.childNodes) {
            if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
            const el = child as HTMLElement;
            const name = markerName(el);
            if (!name) {
                walk(el, within, parent);
                continue;
            }
            const marker: Marker = { name, within, parent, element: el };
            markers.push(marker);
            walk(el, [...within, name], marker);
        }
    };
    walk(root, []);
    return markers;
}

/** The distinct chains in a `.jay-html` source, in document order, starting with the file (`[]`). */
export function partChains(source: string): string[][] {
    const chains = new Map<string, string[]>([[chainKey([]), []]]);
    for (const { name, within } of collectMarkers(parseJayHtml(source))) {
        const chain = [...within, name];
        if (!chains.has(chainKey(chain))) chains.set(chainKey(chain), chain);
    }
    return [...chains.values()];
}

/** A tag with its attributes, except `jay-policy` and those that are `content`, as a sortable string. */
export function tagSignature(el: HTMLElement): string {
    const tag = el.rawTagName?.toLowerCase() ?? '';
    const attrs = Object.entries(el.attributes)
        .map(([k, v]) => [k.toLowerCase(), v])
        .filter(([k]) => k !== POLICY_ATTR && !isContentAttribute(tag, k))
        .map(([k, v]) => `${k}=${v}`)
        .sort();
    return `${tag}[${attrs.join(',')}]`;
}

class InstanceBuilder {
    private text: PartToken[] = [];
    private structure: PartToken[] = [];
    readonly elements: PartInstance['elements'] = [];
    constructor(private readonly root: HTMLElement) {}

    addText(raw: string, owner: string) {
        const t = raw.replace(/\s+/g, ' ').trim();
        if (t) this.text.push({ value: t, owner });
    }
    addElement(el: HTMLElement, depth: number, owner: string) {
        this.elements.push({ element: el });
        this.structure.push({ value: `${depth}:${tagSignature(el)}`, owner });
    }
    addNestedPart(el: HTMLElement, name: string, depth: number, owner: string) {
        this.elements.push({ element: el, nestedPart: name });
        this.structure.push({ value: `${depth}:#${name}`, owner });
    }
    build(): PartInstance {
        const join = (tokens: PartToken[]) => tokens.map((t) => t.value).join('\u0001');
        return {
            element: this.root,
            elements: this.elements,
            text: join(this.text),
            structure: join(this.structure),
            tokens: { text: this.text, structure: this.structure },
        };
    }
}

/**
 * Split a parsed document into part groups. Only markers in `names` start a part; other marked elements
 * stay in the part around them, but their names are kept in `fullChains`.
 */
export function collectPartGroups(root: HTMLElement, names: Set<string>): Map<string, PartGroup> {
    const groups = new Map<string, PartGroup & { builders: InstanceBuilder[] }>();

    const groupOf = (chain: string[]) => {
        const key = chainKey(chain);
        let group = groups.get(key);
        if (!group) {
            group = { chain, instances: [], fullChains: [], builders: [] };
            groups.set(key, group);
        }
        return group;
    };
    const noteFullChain = (chain: string[], full: string[]) => {
        const group = groupOf(chain);
        if (!group.fullChains.some((c) => chainKey(c) === chainKey(full)))
            group.fullChains.push(full);
    };
    const startInstance = (chain: string[], full: string[], el: HTMLElement) => {
        const builder = new InstanceBuilder(el);
        groupOf(chain).builders.push(builder);
        noteFullChain(chain, full);
        return builder;
    };

    const walk = (
        node: HTMLElement,
        depth: number,
        chain: string[],
        full: string[],
        out: InstanceBuilder,
    ) => {
        for (const child of node.childNodes) {
            if (child.nodeType === NodeType.TEXT_NODE) {
                out.addText(child.rawText, chainKey(full));
                continue;
            }
            if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
            const el = child as HTMLElement;
            const name = markerName(el);
            let [elDepth, elChain, elFull, elOut] = [depth, chain, full, out];
            if (name) {
                elFull = [...full, name];
                if (names.has(name)) {
                    out.addNestedPart(el, name, depth, chainKey(full));
                    elDepth = 0;
                    elChain = [...chain, name];
                    elOut = startInstance(elChain, elFull, el);
                } else {
                    noteFullChain(chain, elFull);
                }
            }
            if (el.rawTagName?.toLowerCase() === 'style') continue; // css.ts
            if (isExecutableScript(el)) continue; // scripts.ts
            elOut.addElement(el, elDepth, chainKey(elFull));
            walk(el, elDepth + 1, elChain, elFull, elOut);
        }
    };
    walk(root, 0, [], [], startInstance([], [], root));

    const result = new Map<string, PartGroup>();
    for (const [key, { chain, fullChains, builders }] of groups) {
        result.set(key, { chain, fullChains, instances: builders.map((b) => b.build()) });
    }
    return result;
}

/** The marker names present in both documents. Only these can be compared part by part. */
export function sharedMarkerNames(a: Marker[], b: Marker[]): Set<string> {
    const inB = new Set(b.map((m) => m.name));
    return new Set(a.map((m) => m.name).filter((n) => inB.has(n)));
}
