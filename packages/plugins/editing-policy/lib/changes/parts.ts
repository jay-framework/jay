import { HTMLElement, NodeType, parse as parseHtml } from 'node-html-parser';

// The `jay-policy` parts of a `.jay-html` file (DL#285 Design §4–§5). A part is a marked element: its
// own tag and its subtree, minus the parts nested in it. Its chain is the names of the parts around it
// plus its own, outermost first; the file outside any part has the empty chain. Elements with the same
// chain form one group.

export const POLICY_ATTR = 'jay-policy';

/** One marked element (or the file root) of a group. */
export interface PartInstance {
    /** The marked element; the document root for the file part. */
    element: HTMLElement;
    /**
     * Every element of this part in document order: its own tag first (not for the file part), and the
     * root of each nested part, which belongs to that part and only takes up a position here.
     */
    elements: Array<{ element: HTMLElement; nestedPart?: string }>;
    text: string;
    structure: string;
    css: string;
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

/** Every marker in document order, with the names of the parts around it (outermost first). */
export function collectMarkers(
    root: HTMLElement,
): Array<{ name: string; within: string[]; element: HTMLElement }> {
    const markers: Array<{ name: string; within: string[]; element: HTMLElement }> = [];
    const walk = (node: HTMLElement, within: string[]) => {
        for (const child of node.childNodes) {
            if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
            const el = child as HTMLElement;
            const name = markerName(el);
            if (name) markers.push({ name, within, element: el });
            walk(el, name ? [...within, name] : within);
        }
    };
    walk(root, []);
    return markers;
}

/** The distinct chains in a `.jay-html` source, in document order, starting with the file (`[]`). */
export function partChains(source: string): string[][] {
    const chains = new Map<string, string[]>([[chainKey([]), []]]);
    for (const { name, within } of collectMarkers(parseHtml(source))) {
        const chain = [...within, name];
        if (!chains.has(chainKey(chain))) chains.set(chainKey(chain), chain);
    }
    return [...chains.values()];
}

class InstanceBuilder {
    private text: string[] = [];
    private structure: string[] = [];
    private css: string[] = [];
    readonly elements: PartInstance['elements'] = [];
    constructor(private readonly root: HTMLElement) {}

    addText(raw: string) {
        const t = raw.replace(/\s+/g, ' ').trim();
        if (t) this.text.push(t);
    }
    addStyleBlock(el: HTMLElement) {
        this.css.push(el.rawText.replace(/\s+/g, ' ').trim());
    }
    addElement(el: HTMLElement, depth: number) {
        this.elements.push({ element: el });
        const attrs = Object.entries(el.attributes)
            .map(([k, v]) => [k.toLowerCase(), v])
            .filter(([k]) => k !== POLICY_ATTR)
            .map(([k, v]) => `${k}=${v}`)
            .sort();
        this.structure.push(`${depth}:${el.rawTagName?.toLowerCase() ?? ''}[${attrs.join(',')}]`);
    }
    addNestedPart(el: HTMLElement, name: string, depth: number) {
        this.elements.push({ element: el, nestedPart: name });
        this.structure.push(`${depth}:#${name}`);
    }
    build(): PartInstance {
        return {
            element: this.root,
            elements: this.elements,
            text: this.text.join('\u0001'),
            structure: this.structure.join('\u0001'),
            css: this.css.join('\u0001'),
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
                out.addText(child.rawText);
                continue;
            }
            if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
            const el = child as HTMLElement;
            const name = markerName(el);
            let [elDepth, elChain, elFull, elOut] = [depth, chain, full, out];
            if (name) {
                elFull = [...full, name];
                if (names.has(name)) {
                    out.addNestedPart(el, name, depth);
                    elDepth = 0;
                    elChain = [...chain, name];
                    elOut = startInstance(elChain, elFull, el);
                } else {
                    noteFullChain(chain, elFull);
                }
            }
            if (el.rawTagName?.toLowerCase() === 'style') {
                elOut.addStyleBlock(el);
                continue;
            }
            elOut.addElement(el, elDepth);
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
export function sharedMarkerNames(a: HTMLElement, b: HTMLElement): Set<string> {
    const inB = new Set(collectMarkers(b).map((m) => m.name));
    return new Set(
        collectMarkers(a)
            .map((m) => m.name)
            .filter((n) => inB.has(n)),
    );
}
