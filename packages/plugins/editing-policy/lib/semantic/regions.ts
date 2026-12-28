import path from 'path';
import { parseJayFile, JAY_IMPORT_RESOLVER } from '@jay-framework/compiler-jay-html';
import { isRegionTag } from '@jay-framework/compiler-inline-composition';
import type { HTMLElement } from 'node-html-parser';
import { isContentAttribute } from '../changes/attributes.js';
import { PartInstance, POLICY_ATTR, tagSignature } from '../changes/parts.js';

// DL#233: region `template=` provenance and template bodies come from the COMPILER parser
// (parseJayFile), which resolves headless imports. The elements of a change come from the classifier
// (`partEvidence`, DL#285 §5), parsed with the same options (`parseJayHtml`), so both see one tree.

export interface ParsedPage {
    body: HTMLElement;
    /** Region tag name → source-template path (`template=` provenance, DL#196). */
    provenance: Map<string, string>;
}

/**
 * Parse one jay-html file with the compiler. `root` is the on-disk project root the file lives under
 * (needed for the compiler's import resolution). Returns null if parsing yields no usable tree.
 */
export async function parsePage(
    content: string,
    relPath: string,
    root: string,
): Promise<ParsedPage | null> {
    const filename = path.basename(relPath);
    const dirname = path.dirname(path.resolve(root, relPath));
    let result;
    try {
        result = await parseJayFile(content, filename, dirname, {}, JAY_IMPORT_RESOLVER, root);
    } catch {
        return null;
    }
    const val = result.val;
    if (!val || !val.body) return null;

    // `template=` is written relative to the page's directory; resolve to a root-relative POSIX path
    // so it can be matched against the policy's project-root `templates` globs.
    const pageDirAbs = path.dirname(path.resolve(root, relPath));
    const provenance = new Map<string, string>();
    for (const imp of val.headlessImports ?? []) {
        if (imp.template) {
            const abs = path.resolve(pageDirAbs, imp.template);
            provenance.set(imp.contractName, path.relative(root, abs).split(path.sep).join('/'));
        }
    }
    return { body: val.body as HTMLElement, provenance };
}

export interface ElementSig {
    isRegion: boolean;
    /** Part of an exact copy of a design-system template (DL#291 Q16). */
    isCopy: boolean;
    /** `<script type="application/jay-headless">` with a `template`, or copied from one by `sync`. */
    isRegionImport: boolean;
    tag: string;
    classes: string[];
    styles: Array<[string, string]>;
    /**
     * Signature key for multiset matching: the tag and every attribute, with classes and inline styles
     * normalized (text, content attributes and jay-policy excluded). Any other changed attribute of an
     * existing element makes it a removed + added element (DL#233: additions only).
     */
    key: string;
}

function elementSig(el: HTMLElement, isCopy: boolean, isCarried: boolean): ElementSig {
    const tag = el.rawTagName?.toLowerCase() ?? '';
    const region = isRegionTag(el);
    const classAttr = el.getAttribute('class') ?? '';
    const classes = classAttr.split(/\s+/).filter(Boolean).sort();
    const styleAttr = el.getAttribute('style') ?? '';
    const styles: Array<[string, string]> = styleAttr
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => {
            const i = d.indexOf(':');
            return [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()] as [string, string];
        })
        .sort((a, b) => a[0].localeCompare(b[0]));
    const others = Object.entries(el.attributes)
        .map(([k, v]) => [k.toLowerCase(), v])
        .filter(
            ([k]) =>
                k !== 'class' && k !== 'style' && k !== POLICY_ATTR && !isContentAttribute(tag, k),
        )
        .map(([k, v]) => `${k}=${v}`)
        .sort();
    const key = JSON.stringify([
        region ? 'region' : 'element',
        isCopy,
        tag,
        classes,
        styles.map(([p, v]) => `${p}:${v}`),
        others,
    ]);
    const isRegionImport =
        isCarried ||
        (tag === 'script' &&
            el.getAttribute('type') === 'application/jay-headless' &&
            !!el.getAttribute('template'));
    return { isRegion: region, isCopy, isRegionImport, tag, classes, styles, key };
}

/**
 * Signatures of a part's elements, its own tag included. A nested part counts as one element at its
 * place: what is inside it is that part's own change.
 */
function partSignatures(
    instances: PartInstance[],
    copied: Set<HTMLElement>,
    skip: Set<HTMLElement>,
    carried: Set<HTMLElement>,
): ElementSig[] {
    return instances.flatMap(({ elements }) =>
        elements.flatMap(({ element, nestedPart }) => {
            if (skip.has(element)) return [];
            if (nestedPart === undefined) {
                return [elementSig(element, copied.has(element), carried.has(element))];
            }
            return {
                isRegion: isRegionTag(element),
                isCopy: true, // judged in its own part
                isRegionImport: false,
                tag: element.rawTagName?.toLowerCase() ?? '',
                classes: [],
                styles: [],
                key: `part:${nestedPart}`,
            };
        }),
    );
}

/** Do two elements have the same tag and attributes? */
export function sameTag(a: HTMLElement, b: HTMLElement): boolean {
    return tagSignature(a) === tagSignature(b);
}

export interface DesignDiff {
    /** Added elements (present in candidate, no matching baseline element by signature). */
    added: ElementSig[];
    /** Count of baseline elements with no matching candidate signature — a changed/removed existing element. */
    removedOrChanged: number;
}

/**
 * Multiset design diff over the elements of one part (DL#233, scope per DL#285). Position-independent: an element is "added"
 * when the candidate has more of its signature than the baseline, "removed/changed" when fewer. A
 * re-theme (class edited) shows as one removed (old sig) + one added (new sig). Avoids NodePath
 * alignment (DL#231 noted that as fragile). An element in `copied` is a different signature from the same
 * element outside a copy, so adding a region can't hide another element. `skip` are elements whose change
 * is `content`, and `carried` are imports that came with a region.
 */
export function designDiff(
    base: PartInstance[],
    cand: PartInstance[],
    copied: Set<HTMLElement> = new Set(),
    skip: Set<HTMLElement> = new Set(),
    carried: Set<HTMLElement> = new Set(),
): DesignDiff {
    const baseCounts = new Map<string, number>();
    for (const { key: k } of partSignatures(base, copied, skip, carried)) {
        baseCounts.set(k, (baseCounts.get(k) ?? 0) + 1);
    }

    const added: ElementSig[] = [];
    for (const sig of partSignatures(cand, copied, skip, carried)) {
        const n = baseCounts.get(sig.key) ?? 0;
        if (n > 0) baseCounts.set(sig.key, n - 1);
        else added.push(sig);
    }

    let removedOrChanged = 0;
    for (const n of baseCounts.values()) removedOrChanged += n;

    return { added, removedOrChanged };
}
