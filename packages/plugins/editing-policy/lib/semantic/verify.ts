import fs from 'fs';
import path from 'path';
import { HTMLElement, NodeType } from 'node-html-parser';
import { matchGlob } from '../glob.js';
import {
    CONTENT_MARKER,
    isRegionTag,
    LoadedTemplate,
    materialise,
    normalizeExpr,
    parseInlineStyle,
} from '@jay-framework/compiler-inline-composition';
import {
    type DesignTokens,
    isColorProperty,
    isSpacingProperty,
    isRadiusProperty,
    isTypographyProperty,
    matchColor,
    matchSpacing,
    matchRounded,
    matchTypographyProperty,
} from '@jay-framework/design-system-validator/design-tokens';
import { isContentAttribute } from '../changes/attributes.js';
import { parseJayHtml, PartInstance, POLICY_ATTR } from '../changes/parts.js';
import { DesignDiff, parsePage, ParsedPage, sameTag } from './regions.js';

export type Verdict = 'pass' | 'fail' | 'unknown';

function styleValueIsToken(prop: string, value: string, tokens: DesignTokens): boolean {
    if (isColorProperty(prop)) return matchColor(value, tokens.colors).matches;
    if (isSpacingProperty(prop)) return matchSpacing(value, tokens.spacing).matches;
    if (isRadiusProperty(prop)) return matchRounded(value, tokens.rounded).matches;
    if (isTypographyProperty(prop))
        return matchTypographyProperty(prop, value, tokens.typography).matches;
    return false; // an unrecognised property is not a design-system token
}

/**
 * `designSystemOnly` (DL#233 §6.3, Q1 = additive + token-only): pass iff the change only ADDS
 * design-system regions/elements (token-valued styles), and does not restructure/re-theme a
 * pre-existing element. Added regions pass without `DESIGN.md`; token-valued styles need it (Q4).
 * v1: an added plain element that carries `class` names is `unknown` (class→token membership is a v2
 * refinement) — safe, since unknown keeps the conservative review.
 */
export function verifyDesignSystemOnly(
    diff: DesignDiff,
    tokens: DesignTokens | undefined,
): Verdict {
    if (diff.removedOrChanged > 0) return 'fail'; // a pre-existing element was changed or removed

    for (const el of diff.added) {
        if (el.isRegion) continue; // added design-system region — allowed, no tokens needed
        if (el.classes.length > 0) return 'unknown'; // class membership not verifiable in v1
        if (el.styles.length > 0) {
            if (!tokens) return 'unknown'; // token-valued facet but no DESIGN.md (Q4)
            for (const [prop, value] of el.styles) {
                if (!styleValueIsToken(prop, value, tokens)) return 'fail';
            }
        }
        // a bare added element (no class/style) is structurally additive — allowed
    }
    return 'pass';
}

/**
 * `create: from-template` (DL#233 §6.4): pass iff the new page has ≥1 region whose `template=`
 * resolves to a component matching the policy's `templates` globs. (v1: a template-based page passes;
 * token-checking the non-region markup is a v2 refinement, Q7.)
 */
export function verifyFromTemplate(page: ParsedPage, templatesGlobs: string[]): Verdict {
    const hasTemplateRegion = [...page.provenance.values()].some((tpl) =>
        templatesGlobs.some((g) => matchGlob(tpl, g)),
    );
    return hasTemplateRegion ? 'pass' : 'fail';
}

/**
 * `sync` (DL#233 §6.5, DL#231 Q10): true iff every changed element of the part is a region, its tag kept
 * its attributes, and its markup is what `jay-stack sync` writes when it re-flattens the baseline region.
 * So only the overrides and slot content the baseline already had may differ from the template: marking
 * a new restyle with `override` proves nothing. Reads the templates from the candidate on disk. Text and
 * content attributes are not compared, because they are a `content` change of their own.
 */
export function verifySync(
    candPage: ParsedPage,
    base: PartInstance[],
    cand: PartInstance[],
    candidateRoot: string,
): boolean {
    if (base.length !== cand.length) return false;
    const changed = cand
        .map((after, i) => ({ before: base[i], after }))
        .filter(({ before, after }) => before.structure !== after.structure)
        .map(({ before, after }) => ({ before: before.element, after: after.element }));
    if (changed.length === 0) return false;

    return changed.every(
        ({ before, after }) =>
            isRegionTag(after) &&
            sameTag(before, after) &&
            isReflatten(before, after, candPage, candidateRoot),
    );
}

function isReflatten(
    before: HTMLElement,
    after: HTMLElement,
    candPage: ParsedPage,
    candidateRoot: string,
): boolean {
    // Without a template the region is left as it is, so it could only match itself.
    if (!candPage.provenance.has(contractName(after))) return false;

    const { html, errors } = materialise(before.outerHTML, {
        preserveOverrides: true,
        resolveTemplate: (name) => candPage.provenance.get(name) ?? null,
        loadTemplate: (templatePath) => loadTemplate(path.join(candidateRoot, templatePath)),
    });
    if (errors.length > 0) return false;
    const expected = parseJayHtml(html).childNodes[0] as HTMLElement;
    return JSON.stringify(markup(expected)) === JSON.stringify(markup(after));
}

/** Provenance is keyed by the contract name; the region's tag is `jay:<name>`. */
function contractName(region: HTMLElement): string {
    return (region.rawTagName ?? '').toLowerCase().replace(/^jay:/, '');
}

function loadTemplate(file: string): LoadedTemplate | null {
    let content: string;
    try {
        content = fs.readFileSync(file, 'utf-8');
    } catch {
        return null;
    }
    const body = parseJayHtml(content).querySelector('body');
    return body && { body: body.innerHTML };
}

/** Never written by `sync`, or judged by `policy`. `override` and `page-scope` do count. */
const NOT_COMPARED = new Set(['jc', CONTENT_MARKER, POLICY_ATTR]);

/** The elements below `parent` with their attributes, modulo formatting. CSS is a change of its own. */
function markup(parent: HTMLElement): unknown[] {
    return parent.childNodes
        .filter((n): n is HTMLElement => n.nodeType === NodeType.ELEMENT_NODE)
        .filter((el) => el.rawTagName?.toLowerCase() !== 'style')
        .map((el) => {
            const tag = el.rawTagName.toLowerCase();
            const attributes = Object.entries(el.attributes)
                .map(([name, value]) => [name.toLowerCase(), value])
                .filter(([name]) => name !== 'style' && !NOT_COMPARED.has(name))
                .filter(([name]) => !isContentAttribute(tag, name))
                .map(([name, value]) => [name, normalizeExpr(value)])
                .sort(([a], [b]) => a.localeCompare(b));
            const style = [...parseInlineStyle(el.getAttribute('style'))].map(([prop, value]) => [
                prop,
                normalizeExpr(value),
            ]);
            return [tag, attributes, style, markup(el)];
        });
}

export { parsePage };
