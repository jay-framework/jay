/**
 * Dev-mode source-editing markers (Design Log #219).
 *
 * A pure `string -> string` transform over the ORIGINAL on-disk jay-html, run in the
 * dev-server pre-render pipeline BEFORE slow-render. It injects dev-only attributes that
 * let the source-editing inspector map a rendered pixel back to its jay-html source:
 *
 * - `jay-dev-src="from:to"` — 1-based line range into the original file, on every element
 *   under `<body>`. A plain static attribute; the compilers pass it through verbatim.
 * - `jay-dev-item="{<trackBy>}"` — a BOUND attribute on every `forEach` item root, so the
 *   compiler emits the live record id per item and keeps it current on list updates.
 *
 * - `jay-dev-policy="outer inner"` — the `jay-policy` parts around the element, outermost first, on
 *   every element inside a part (DL#285).
 * - `jay-dev-bound="#text src"` — what comes from a binding on this element: `#text` for its own text, and
 *   the names of its bound attributes (DL#292). Absent when nothing is bound.
 *
 * Line offsets are taken against the original source here (not the slow-render re-serialized
 * markup), so the line values stay faithful to the author's file.
 *
 * Note: a region-prop marker (`jay-dev-prop-*`) was planned but dropped — a region's prop
 * bindings are parent-scoped while its only rendered elements are child-scoped, so there is no
 * DOM element on which such a bound attribute could resolve. The inspector instead reads the
 * region's source fragment (contract + binding expressions) via `jay-dev-src`. See DL#219
 * Implementation Results.
 */

import { HTMLElement, NodeType, parse } from 'node-html-parser';
import { Import, JayUnknown, RenderFragment } from '@jay-framework/compiler-shared';
import { parseStyleDeclarations, Variables } from '../expressions/expression-compiler';
import {
    isBooleanMapping,
    isDirectiveAttribute,
    parseAttributeBinding,
    parseTextBinding,
} from './jay-html-compiler-shared';

export const DEV_SRC_ATTR = 'jay-dev-src';
export const DEV_ITEM_ATTR = 'jay-dev-item';
/** Contract name of a headless region (`<jay:NAME …>`), stamped on the region tag. */
export const DEV_REGION_ATTR = 'jay-dev-region';
/** JSON of a region's STATIC (non-bound, non-directive) props — the live identity values the
 *  inspector can surface without reading source. Bound props stay source-only (parent-scoped). */
export const DEV_REGION_PROPS_ATTR = 'jay-dev-region-props';
/** The region's own `<jay:…>` line range, attached to the region's rendered root alongside
 *  `jay-dev-region`. Distinct from that element's own `jay-dev-src` (which is the element's lines):
 *  the region root is a shared element (the scope-anchor wrapper, or a ref-less region's single
 *  child), so the region's source lives in its own attribute to avoid a dedicated DOM level. */
export const DEV_REGION_SRC_ATTR = 'jay-dev-region-src';
/** Names of the `jay-policy` parts around an element and its own, outermost first (DL#285). Each name
 *  is URL-encoded (a raw `{` would be parsed as a binding) and they are joined with spaces. */
export const DEV_POLICY_ATTR = 'jay-dev-policy';
/** Names of the bound attributes of an element, and `#text` for its own text (DL#292). */
export const DEV_BOUND_ATTR = 'jay-dev-bound';

/** Region-tag attributes that are directives, not data props — excluded from the props snapshot. */
const REGION_NON_PROP_ATTRS = new Set([
    'ref',
    'if',
    'foreach',
    'trackby',
    'key',
    'jay-policy', // an editing-policy marker (DL#231), not a prop
    DEV_SRC_ATTR,
    DEV_ITEM_ATTR,
    DEV_REGION_ATTR,
    DEV_REGION_PROPS_ATTR,
]);

/**
 * Inject dev-mode source markers into a jay-html string and return the serialized result.
 * Elements outside `<body>` (e.g. `<head>`, the jay-data script) are left untouched.
 * Idempotent: elements that already carry a marker are not re-stamped.
 */
export function injectDevMarkers(jayHtml: string): string {
    const root = parse(jayHtml, {
        comment: true,
        blockTextElements: { script: true, style: true },
    });
    const body = root.querySelector('body');
    if (!body) return jayHtml;

    const lineStarts = computeLineStarts(jayHtml);
    const bodyParts = withOwnPart(body, []);
    for (const child of body.childNodes) {
        if (child.nodeType === NodeType.ELEMENT_NODE) {
            markElement(child as HTMLElement, lineStarts, bodyParts);
        }
    }
    return root.toString();
}

/** The part chain of an element: the parts around it plus its own `jay-policy` name, if any. */
function withOwnPart(element: HTMLElement, around: string[]): string[] {
    const name = element.getAttribute('jay-policy');
    return name ? [...around, encodeURIComponent(name)] : around;
}

/** What comes from a binding on this element itself; what is in a child element is that child's own. */
function boundParts(element: HTMLElement): string[] {
    const hasBoundText = textRuns(element).some(isBoundText);
    const names = [...boundAttributes(element), ...boundSources(element)];
    return [...(hasBoundText ? ['#text'] : []), ...new Set(names)];
}

/** The texts between the child elements. Comments don't split a text: the compiler drops them first. */
function textRuns(element: HTMLElement): string[] {
    const runs = [''];
    for (const child of element.childNodes) {
        if (child.nodeType === NodeType.ELEMENT_NODE) runs.push('');
        else if (child.nodeType === NodeType.TEXT_NODE) runs[runs.length - 1] += child.rawText;
    }
    return runs;
}

function boundAttributes(element: HTMLElement): string[] {
    return Object.entries(element.attributes)
        .map(([name, value]) => [name.toLowerCase(), value])
        .filter(([name]) => !name.startsWith('jay-') && !isDirectiveAttribute(name))
        .filter(([name, value]) => isBoundAttribute(name, value))
        .map(([name]) => name);
}

/** The pointer hits the `<img>` or `<video>`, so it also reports the address its `<source>` elements bind. */
function boundSources(element: HTMLElement): string[] {
    const tag = element.rawTagName?.toLowerCase();
    const parent = element.parentNode as HTMLElement | null;
    const inPicture = tag === 'img' && parent?.rawTagName?.toLowerCase() === 'picture';
    const holder = inPicture ? parent : tag === 'video' || tag === 'audio' ? element : undefined;
    return (holder?.childNodes ?? [])
        .filter((n): n is HTMLElement => n.nodeType === NodeType.ELEMENT_NODE)
        .filter((el) => el.rawTagName.toLowerCase() === 'source')
        .flatMap(boundAttributes)
        .filter((name) => name === 'src' || name === 'srcset');
}

/**
 * Bound or static is the compiler's own answer (DL#292): its parsers tell without the types of the page.
 * A value that does not parse gets no meaningful answer; compiling the page reports it.
 */
const UNTYPED = new Variables(JayUnknown);
const DYNAMIC = [Import.dynamicText, Import.dynamicAttribute, Import.dynamicProperty];

function isDynamic(fragment: RenderFragment): boolean {
    return DYNAMIC.some((dynamic) => fragment.imports.has(dynamic));
}

function isBoundText(text: string): boolean {
    return isDynamic(parseTextBinding(text, UNTYPED));
}

function isBoundAttribute(name: string, value: string): boolean {
    if (isBooleanMapping(name)) return value !== '';
    if (name === 'style') return parseStyleDeclarations(value, UNTYPED).hasDynamic === true;
    return isDynamic(parseAttributeBinding(name, value, UNTYPED));
}

function markElement(element: HTMLElement, lineStarts: number[], partsAround: string[]): void {
    // `range` is [startOffset, endOffset) in the source string; endOffset is one past the
    // element's last character, so use endOffset - 1 for the closing line.
    const [start, end] = element.range;
    if (!element.getAttribute(DEV_SRC_ATTR)) {
        const fromLine = offsetToLine(start, lineStarts);
        const toLine = offsetToLine(Math.max(start, end - 1), lineStarts);
        element.setAttribute(DEV_SRC_ATTR, `${fromLine}:${toLine}`);
    }

    // Not on a `<jay:NAME>` tag, where it would become a component prop.
    const isRegion = (element.rawTagName || '').toLowerCase().startsWith('jay:');
    const bound = isRegion ? [] : boundParts(element);
    if (bound.length > 0 && !element.getAttribute(DEV_BOUND_ATTR)) {
        element.setAttribute(DEV_BOUND_ATTR, bound.join(' '));
    }

    // A `forEach` element is itself the item root (see assign-coordinates). Bind the marker to
    // the trackBy property so each rendered item carries its own live id.
    const forEach = element.getAttribute('forEach');
    const trackBy = element.getAttribute('trackBy');
    if (forEach && trackBy && !element.getAttribute(DEV_ITEM_ATTR)) {
        element.setAttribute(DEV_ITEM_ATTR, `{${trackBy}}`);
    }

    // A headless region `<jay:NAME …>`: stamp its contract name and a snapshot of its static props.
    // assign-coordinates later moves these onto the region's rendered root (the display:contents
    // wrapper it synthesizes) so the inspector can report `{ kind:'region', name, props }`.
    const tagName = (element.rawTagName || '').toLowerCase();
    if (tagName.startsWith('jay:') && !element.getAttribute(DEV_REGION_ATTR)) {
        element.setAttribute(DEV_REGION_ATTR, tagName.slice(4));
        const props: Record<string, string> = {};
        for (const [key, value] of Object.entries(element.attributes)) {
            if (REGION_NON_PROP_ATTRS.has(key.toLowerCase())) continue;
            // Static props only — a bound value (`{expr}`) is parent-scoped and can't be resolved
            // on the child-scoped wrapper (see DL#219 Phase A2); the agent reads it from source.
            if (typeof value === 'string' && !value.includes('{')) props[key] = value;
        }
        if (Object.keys(props).length > 0) {
            // URL-encode: a raw `{` in the value would make the compiler treat the attribute as a
            // binding expression and try to parse the JSON as Jay syntax (`doParse` failure). The
            // client `decodeURIComponent`s then `JSON.parse`s.
            element.setAttribute(DEV_REGION_PROPS_ATTR, encodeURIComponent(JSON.stringify(props)));
        }
    }

    // Not on a `<jay:NAME>` tag, where it would become a component prop: its children carry the name.
    const parts = withOwnPart(element, partsAround);
    if (parts.length > 0 && !tagName.startsWith('jay:') && !element.getAttribute(DEV_POLICY_ATTR)) {
        element.setAttribute(DEV_POLICY_ATTR, parts.join(' '));
    }

    for (const child of element.childNodes) {
        if (child.nodeType === NodeType.ELEMENT_NODE) {
            markElement(child as HTMLElement, lineStarts, parts);
        }
    }
}

/** Offsets (inclusive) at which each line begins. `starts[0]` is always 0. */
function computeLineStarts(src: string): number[] {
    const starts = [0];
    for (let i = 0; i < src.length; i++) {
        if (src.charCodeAt(i) === 10 /* \n */) starts.push(i + 1);
    }
    return starts;
}

/** Convert a 0-based character offset to a 1-based line number. */
function offsetToLine(offset: number, lineStarts: number[]): number {
    let lo = 0;
    let hi = lineStarts.length - 1;
    let line = 0;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lineStarts[mid] <= offset) {
            line = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return line + 1;
}
