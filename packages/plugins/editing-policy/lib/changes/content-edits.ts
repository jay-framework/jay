import { HTMLElement, NodeType } from 'node-html-parser';
import { CONTENT_TAGS, parseInlineDeclarations } from '@jay-framework/compiler-inline-composition';
import { align } from './align.js';
import { isContentAttribute } from './attributes.js';
import { PartInstance, PartToken, POLICY_ATTR } from './parts.js';

// Which structure changes are `content` (DL#291 Q17, Q18): content tags such as `<strong>` and `<li>`,
// and text styles set to a design token. Everything else in the structure of a part is `design`.

/** Is this value of a CSS property a design token of the page? */
export type TokenCheck = (property: string, value: string) => boolean;

const TEXT_STYLES = new Set([
    'color',
    'font-family',
    'font-size',
    'font-weight',
    'line-height',
    'letter-spacing',
]);

/** What an added content tag may have, besides content attributes and token styles. */
const PLAIN_ATTRIBUTES = new Set([
    'title',
    'lang',
    'colspan',
    'rowspan',
    'scope',
    'headers',
    'span',
]);

/** An element with one of these is known to code, or to the policy. */
function isBoundToCode(name: string): boolean {
    return (
        ['ref', 'if', 'foreach', 'trackby', 'key', POLICY_ATTR].includes(name) || /^on/.test(name)
    );
}

function tagOf(el: HTMLElement): string {
    return el.rawTagName?.toLowerCase() ?? '';
}

function attributes(el: HTMLElement): Array<[string, string]> {
    return Object.entries(el.attributes).map(([name, value]) => [name.toLowerCase(), value]);
}

function hasOwnText(el: HTMLElement): boolean {
    return el.childNodes.some((n) => n.nodeType === NodeType.TEXT_NODE && n.rawText.trim() !== '');
}

/** May `content` add this element as it is? */
function isPlainContentTag(el: HTMLElement, isToken: TokenCheck): boolean {
    const tag = tagOf(el);
    if (!CONTENT_TAGS.has(tag)) return false;
    return attributes(el).every(([name, value]) => {
        if (name !== 'style') return PLAIN_ATTRIBUTES.has(name) || isContentAttribute(tag, name);
        return parseInlineDeclarations(value).every(
            ([property, v]) => TEXT_STYLES.has(property) && isToken(property, v),
        );
    });
}

/** May `content` remove or move this element? */
function isLooseContentTag(el: HTMLElement): boolean {
    return CONTENT_TAGS.has(tagOf(el)) && !attributes(el).some(([name]) => isBoundToCode(name));
}

/** The tag and its `design` attributes, without the style. */
function signature(el: HTMLElement): string {
    const tag = tagOf(el);
    const others = attributes(el)
        .filter(
            ([name]) => name !== 'style' && name !== POLICY_ATTR && !isContentAttribute(tag, name),
        )
        .map(([name, value]) => `${name}=${value}`)
        .sort();
    return JSON.stringify([tag, others]);
}

/** Do the elements differ only in text styles that were removed or set to a token? */
function isTokenRestyle(before: HTMLElement, after: HTMLElement, isToken: TokenCheck): boolean {
    if (signature(before) !== signature(after) || !hasOwnText(after)) return false;
    const declarations = [before, after].map((el) =>
        parseInlineDeclarations(el.getAttribute('style')),
    );
    const [b, c] = declarations.map((d) => new Map(d));
    // Which of two declarations of one property wins isn't worth working out.
    if (declarations.some((d) => d.length !== new Map(d).size)) return false;
    return [...new Set([...b.keys(), ...c.keys()])]
        .filter((property) => b.get(property) !== c.get(property))
        .every((property) => {
            const value = c.get(property);
            return TEXT_STYLES.has(property) && (value === undefined || isToken(property, value));
        });
}

interface Entry extends PartToken {
    element: HTMLElement;
    nested: boolean;
}

/**
 * Elements that are in both versions with another tag signature, such as a new class. They were not
 * added or removed, so the change is `design` unless it is only a token style.
 */
function modifiedElements(base: PartInstance[], cand: PartInstance[]): Set<HTMLElement> {
    const flat = (side: PartInstance[]) =>
        side.flatMap(({ elements, tokens }) =>
            elements.map(({ element }, i) => {
                const { value } = tokens.structure[i];
                return { element, value, signature: value.slice(value.indexOf(':')) };
            }),
        );
    const [b, c] = [flat(base), flat(cand)];
    const modified = new Set<HTMLElement>();
    const hunks =
        align(
            b.map((e) => e.value),
            c.map((e) => e.value),
        )?.hunks ?? [];
    for (const hunk of hunks) {
        const removed = hunk.removed.map((i) => b[i]);
        const added = hunk.added.map((i) => c[i]);
        // An element that only got another depth was moved or wrapped.
        for (const e of [...removed]) {
            const at = added.findIndex((o) => o.signature === e.signature);
            if (at < 0) continue;
            added.splice(at, 1);
            removed.splice(removed.indexOf(e), 1);
        }
        for (const e of removed) {
            const at = added.findIndex((o) => tagOf(o.element) === tagOf(e.element));
            if (at < 0) continue;
            modified.add(e.element).add(added.splice(at, 1)[0].element);
        }
    }
    return modified;
}

/** The structure of a part without the plain content tags, which take no level of their own. */
function coreEntries(
    instances: PartInstance[],
    isToken: TokenCheck,
    plain: Set<HTMLElement>,
    modified: Set<HTMLElement>,
): Entry[] {
    return instances.flatMap(({ elements, tokens }) => {
        elements.forEach(({ element, nestedPart }) => {
            if (nestedPart !== undefined || modified.has(element)) return;
            if (isPlainContentTag(element, isToken)) plain.add(element);
        });
        return elements.flatMap(({ element, nestedPart }, i) => {
            if (plain.has(element)) return [];
            const { value, owner } = tokens.structure[i];
            const at = value.indexOf(':');
            let depth = Number(value.slice(0, at));
            for (let p = element.parentNode; p && plain.has(p); p = p.parentNode) depth--;
            const nested = nestedPart !== undefined;
            return [{ element, nested, owner, value: `${depth}${value.slice(at)}` }];
        });
    });
}

export interface StructureChange {
    /** Content tags were added, removed or moved, or text styles were set to a token. */
    content: boolean;
    /** The structure left when those are taken out, per version. Absent: it did not change. */
    design?: { base: PartToken[]; cand: PartToken[] };
    /** The elements whose change is `content`, in both versions. */
    contentElements: Set<HTMLElement>;
}

/** Split a structure change of a part into its `content` and its `design`. */
export function splitStructureChange(
    base: PartInstance[],
    cand: PartInstance[],
    isToken: TokenCheck,
): StructureChange {
    const contentElements = new Set<HTMLElement>();
    const modified = modifiedElements(base, cand);
    const [b, c] = [base, cand].map((side) =>
        coreEntries(side, isToken, contentElements, modified),
    );
    const everything: StructureChange = {
        content: false,
        design: {
            base: base.flatMap((i) => i.tokens.structure),
            cand: cand.flatMap((i) => i.tokens.structure),
        },
        contentElements: new Set(),
    };
    const alignment = align(
        b.map((e) => e.value),
        c.map((e) => e.value),
    );
    if (!alignment) return everything;

    const isLoose = (e: Entry) =>
        !e.nested && !modified.has(e.element) && isLooseContentTag(e.element);
    const taken = new Set<Entry>();
    const explain = (...entries: Entry[]) =>
        entries.forEach((e) => {
            taken.add(e);
            contentElements.add(e.element);
        });
    const removed = alignment.hunks.flatMap((h) => h.removed.map((i) => b[i]));
    const entryOf = new Map([...b, ...c].map((e) => [e.element, e]));
    const tagWithStyle = (e: PartToken) => e.value.slice(e.value.indexOf(':'));

    for (const hunk of alignment.hunks) {
        for (const after of hunk.added.map((i) => c[i])) {
            const restyled = hunk.removed
                .map((i) => b[i])
                .find(
                    (e) =>
                        !taken.has(e) &&
                        !e.nested &&
                        !after.nested &&
                        isTokenRestyle(e.element, after.element, isToken),
                );
            const moved = removed.find(
                (e) =>
                    !taken.has(e) &&
                    isLoose(e) &&
                    isLoose(after) &&
                    tagWithStyle(e) === tagWithStyle(after),
            );
            const before = restyled ?? moved;
            if (before) explain(before, after);
        }
    }
    removed.filter((e) => !taken.has(e) && isLoose(e)).forEach((e) => explain(e));

    const left = (side: Entry[]) => side.filter((e) => !taken.has(e));
    const design = alignment.hunks.some(
        (h) => h.removed.some((i) => !taken.has(b[i])) || h.added.some((i) => !taken.has(c[i])),
    );
    const plainTags = (side: PartInstance[]) =>
        side
            .flatMap(({ elements, tokens }) =>
                elements.flatMap(({ element }, i) => {
                    if (!contentElements.has(element) || taken.has(entryOf.get(element)!))
                        return [];
                    let depth = 0;
                    for (let p = element.parentNode; p; p = p.parentNode) {
                        if (contentElements.has(p)) depth++;
                    }
                    return [`${depth}${tagWithStyle(tokens.structure[i])}`];
                }),
            )
            .join('\u0001');
    const changed = taken.size > 0 || plainTags(base) !== plainTags(cand);
    // No other element changed, so a content tag moved between them.
    const content = changed || (!design && contentElements.size > 0);
    if (!design && !content) return everything; // e.g. an element moved between two parts of one name
    return {
        content,
        ...(design && { design: { base: left(b), cand: left(c) } }),
        contentElements,
    };
}
