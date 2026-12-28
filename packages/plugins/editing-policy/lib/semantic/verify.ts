import { HTMLElement } from 'node-html-parser';
import { matchGlob } from '../glob.js';
import { isRegionTag } from '@jay-framework/compiler-inline-composition';
import { PartInstance } from '../changes/parts.js';
import { PageTokens } from '../changes/page-tokens.js';
import { RegionCopies } from './region-copies.js';
import { DesignDiff, parsePage, ParsedPage, sameTag } from './regions.js';

export type Verdict = 'pass' | 'fail' | 'unknown';

/** Elements that load something from elsewhere. Only a region's template may bring one in. */
const LOADING_TAGS = new Set(['iframe', 'object', 'embed', 'script', 'link', 'base']);

/**
 * `designSystemOnly` (DL#233 §6.3, DL#291 Q16): pass iff the change only ADDS exact copies of
 * design-system regions, or plain elements with token-valued styles, and does not restructure/re-theme a
 * pre-existing element. Copies pass without `DESIGN.md`; token-valued styles need it (Q4).
 * An added plain element that carries `class` names is `unknown` (class→token membership is not
 * checked) — safe, since unknown keeps the conservative review.
 */
export function verifyDesignSystemOnly(diff: DesignDiff, tokens: PageTokens): Verdict {
    if (diff.removedOrChanged > 0) return 'fail'; // a pre-existing element was changed or removed

    let verdict: Verdict = 'pass';
    for (const el of diff.added) {
        if (el.isCopy || el.isRegionImport) continue;
        if (el.isRegion || LOADING_TAGS.has(el.tag)) return 'fail';
        if (el.classes.length > 0) verdict = 'unknown'; // class membership not verifiable
        for (const [prop, value] of el.styles) {
            const found = tokens.check(prop, value);
            if (found === 'other') return 'fail';
            if (found === 'unknown') verdict = 'unknown'; // no DESIGN.md (Q4)
        }
        // a bare added element (no class/style) is structurally additive — allowed
    }
    return verdict;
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
    copies: RegionCopies,
    base: PartInstance[],
    cand: PartInstance[],
): boolean {
    if (base.length !== cand.length) return false;
    const changed = cand
        .map((after, i) => ({ before: base[i], after }))
        .filter(({ before, after }) => before.structure !== after.structure)
        .map(({ before, after }): [HTMLElement, HTMLElement] => [before.element, after.element]);
    return (
        changed.length > 0 &&
        changed.every(
            ([before, after]) =>
                isRegionTag(after) && sameTag(before, after) && copies.isReflatten(before, after),
        )
    );
}

export { parsePage };
