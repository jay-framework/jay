import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parse } from 'node-html-parser';
import { describe, it, expect } from 'vitest';
import { validateReducedMotion } from '../../lib/tools';
import type {
    JayHtmlValidationContext,
    JayHtmlValidationFinding,
} from '@jay-framework/compiler-shared';

const FIXTURES = resolve(__dirname, '../fixtures/reduced-motion');
const GUIDE = 'See design-system-validator agent-kit/designer/reduced-motion.md.';

function fixtureCss(name: string): string {
    return readFileSync(resolve(FIXTURES, `${name}.css`), 'utf-8');
}

function makeContext(
    fixture: string,
    overrides: Partial<JayHtmlValidationContext> = {},
): JayHtmlValidationContext {
    return {
        body: parse('<body><div></div></body>').querySelector('body'),
        css: fixtureCss(fixture),
        filePath: 'src/pages/x/page.jay-html',
        projectRoot: '/tmp/no-design-md-project',
        headlessImports: [],
        ...overrides,
    };
}

function suppress(key: string): string {
    return `If intentional, suppress with design-system: { ${key}: true } in <script type="application/jay-validations">.`;
}

const missing: JayHtmlValidationFinding = {
    severity: 'warning',
    message:
        '[reduced-motion/missing] Page moves elements (transform/animation) but has no @media (prefers-reduced-motion) rules',
    suggestion:
        'Put movement inside @media (prefers-reduced-motion: no-preference) { ... }, or override each moving selector inside @media (prefers-reduced-motion: reduce). Keep opacity/color fades. Do not use a "*" reset. ' +
        `${GUIDE} ${suppress('allow-no-reduced-motion')}`,
};

const blanketReset: JayHtmlValidationFinding = {
    severity: 'warning',
    message:
        '[reduced-motion/blanket-reset] "*" reset inside @media (prefers-reduced-motion: reduce) removes all transitions, including fades that show state changes',
    suggestion:
        'Reduce motion per element instead: keep opacity/color transitions, remove or replace only movement (transform, scroll, parallax). ' +
        `${GUIDE} ${suppress('allow-blanket-motion-reset')}`,
};

function smoothScroll(selector: string): JayHtmlValidationFinding {
    return {
        severity: 'warning',
        message: `[reduced-motion/smooth-scroll] "${selector}" sets scroll-behavior: smooth for every user`,
        suggestion:
            `Wrap it: @media (prefers-reduced-motion: no-preference) { ${selector} { scroll-behavior: smooth; } }. ` +
            `${GUIDE} ${suppress('allow-smooth-scroll')}`,
    };
}

function scrollTimeline(selector: string, value: string): JayHtmlValidationFinding {
    return {
        severity: 'warning',
        message: `[reduced-motion/scroll-timeline] "${selector}" runs a scroll-driven animation (animation-timeline: ${value}) for every user`,
        suggestion:
            `Move the animation-timeline rule inside @media (prefers-reduced-motion: no-preference), or set animation: none for "${selector}" inside @media (prefers-reduced-motion: reduce). ` +
            `${GUIDE} ${suppress('allow-scroll-animation')}`,
    };
}

const viewTransition: JayHtmlValidationFinding = {
    severity: 'warning',
    message:
        '[reduced-motion/view-transition] @view-transition { navigation: auto } is enabled for every user',
    suggestion:
        'Wrap it: @media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }. ' +
        `${GUIDE} ${suppress('allow-view-transition')}`,
};

function transformKept(transformSelector: string, resetSelector: string): JayHtmlValidationFinding {
    return {
        severity: 'warning',
        message: `[reduced-motion/transform-kept] "${transformSelector}" still changes transform under reduce after "${resetSelector}" turned off its transition, so it jumps instead of moving`,
        suggestion:
            `Set transform: none for "${transformSelector}" (the selector that sets the transform) inside @media (prefers-reduced-motion: reduce), or move "${transformSelector}" inside @media (prefers-reduced-motion: no-preference). ` +
            `${GUIDE} ${suppress('allow-transform-under-reduce')}`,
    };
}

function smoothScrollUnderReduce(selector: string): JayHtmlValidationFinding {
    return {
        severity: 'warning',
        message: `[reduced-motion/smooth-scroll] "${selector}" sets scroll-behavior: smooth inside @media (prefers-reduced-motion: reduce)`,
        suggestion:
            `Use scroll-behavior: auto for "${selector}" inside @media (prefers-reduced-motion: reduce). ` +
            `${GUIDE} ${suppress('allow-smooth-scroll')}`,
    };
}

function scrollTimelineUnderReduce(selector: string, value: string): JayHtmlValidationFinding {
    return {
        severity: 'warning',
        message: `[reduced-motion/scroll-timeline] "${selector}" runs a scroll-driven animation (animation-timeline: ${value}) inside @media (prefers-reduced-motion: reduce)`,
        suggestion:
            `Remove animation-timeline for "${selector}" from @media (prefers-reduced-motion: reduce) and set animation: none there instead. ` +
            `${GUIDE} ${suppress('allow-scroll-animation')}`,
    };
}

function transitionUnderReduce(selector: string): JayHtmlValidationFinding {
    return {
        severity: 'warning',
        message: `[reduced-motion/transform-kept] "${selector}" adds a moving transition inside @media (prefers-reduced-motion: reduce)`,
        suggestion:
            `Inside @media (prefers-reduced-motion: reduce), use transition: none for "${selector}" or transition only opacity/color. ` +
            `${GUIDE} ${suppress('allow-transform-under-reduce')}`,
    };
}

describe('validateReducedMotion (DL#252)', () => {
    describe('reduced-motion/missing', () => {
        /**
         * Bug: the reduced-motion check only ran when DESIGN.md had animation tokens.
         * Found in: DL#252 Problem 2 (design-tokens.ts validateTokens returns [] without DESIGN.md).
         * Expected: a transform transition on a page without DESIGN.md is reported.
         * Actual: nothing is checked.
         */
        it('should warn on a transform transition when the project has no DESIGN.md', async () => {
            expect(await validateReducedMotion(makeContext('missing-transform'))).toEqual([
                missing,
            ]);
        });

        it('should warn on an animation whose keyframes rotate (name not the first token)', async () => {
            expect(await validateReducedMotion(makeContext('missing-keyframes'))).toEqual([
                missing,
            ]);
        });

        /**
         * Bug: an opacity fade was reported as missing reduced motion.
         * Found in: DL#252 Problem 2 (old design-tokens.test.ts expected a warning for a fade).
         * Expected: fades are not movement, no warning.
         */
        it('should not warn on an opacity fade', async () => {
            expect(await validateReducedMotion(makeContext('missing-fade'))).toEqual([]);
        });

        it('should not warn on a zero transition-duration', async () => {
            expect(await validateReducedMotion(makeContext('missing-zero-duration'))).toEqual([]);
        });

        it('should not check component files (pages only)', async () => {
            const ctx = makeContext('missing-transform', {
                filePath: 'src/components/x.jay-html',
            });
            expect(await validateReducedMotion(ctx)).toEqual([]);
        });
    });

    describe('reduced-motion/blanket-reset', () => {
        it('should warn on a "*" reset inside reduce', async () => {
            expect(await validateReducedMotion(makeContext('blanket-reset-star'))).toEqual([
                blanketReset,
            ]);
        });

        it('should warn when "*" is mixed with named selectors', async () => {
            expect(await validateReducedMotion(makeContext('blanket-reset-mixed'))).toEqual([
                blanketReset,
            ]);
        });

        it('should not warn on a reset of named selectors', async () => {
            expect(await validateReducedMotion(makeContext('blanket-reset-named'))).toEqual([]);
        });
    });

    describe('reduced-motion/smooth-scroll', () => {
        it('should warn on ungated scroll-behavior: smooth', async () => {
            expect(await validateReducedMotion(makeContext('smooth-scroll-ungated'))).toEqual([
                smoothScroll('html'),
            ]);
        });

        it('should report missing before smooth-scroll', async () => {
            expect(await validateReducedMotion(makeContext('smooth-scroll-and-missing'))).toEqual([
                missing,
                smoothScroll('html'),
            ]);
        });

        it('should not warn inside no-preference', async () => {
            expect(await validateReducedMotion(makeContext('smooth-scroll-no-preference'))).toEqual(
                [],
            );
        });

        it('should not warn when reduce sets scroll-behavior: auto on the same selector', async () => {
            expect(
                await validateReducedMotion(makeContext('smooth-scroll-reduce-override')),
            ).toEqual([]);
        });
    });

    describe('reduced-motion/scroll-timeline', () => {
        it('should warn on an ungated scroll-driven animation', async () => {
            expect(await validateReducedMotion(makeContext('scroll-timeline-ungated'))).toEqual([
                scrollTimeline('.bar', 'scroll()'),
            ]);
        });

        it('should not warn when reduce sets animation: none', async () => {
            expect(
                await validateReducedMotion(makeContext('scroll-timeline-reduce-override')),
            ).toEqual([]);
        });

        it('should not warn on a @supports not fallback and a gated @supports rule', async () => {
            expect(
                await validateReducedMotion(makeContext('scroll-timeline-supports-fallback')),
            ).toEqual([]);
        });

        it('should not warn inside @media not (prefers-reduced-motion: reduce)', async () => {
            expect(await validateReducedMotion(makeContext('scroll-timeline-not-reduce'))).toEqual(
                [],
            );
        });
    });

    describe('reduced-motion/view-transition', () => {
        it('should warn on an ungated @view-transition', async () => {
            expect(await validateReducedMotion(makeContext('view-transition-ungated'))).toEqual([
                viewTransition,
            ]);
        });

        it('should not warn inside no-preference', async () => {
            expect(
                await validateReducedMotion(makeContext('view-transition-no-preference')),
            ).toEqual([]);
        });
    });

    describe('bare (prefers-reduced-motion) query is treated as reduce', () => {
        it('should not warn on a transition reset under the bare query', async () => {
            expect(await validateReducedMotion(makeContext('bare-query-transition'))).toEqual([]);
        });

        it('should not warn on smooth scroll overridden under the bare query', async () => {
            expect(await validateReducedMotion(makeContext('bare-query-smooth-scroll'))).toEqual(
                [],
            );
        });
    });

    describe('reduced-motion/transform-kept', () => {
        it('should warn when reduce turns off the transition but the hover transform stays', async () => {
            expect(
                await validateReducedMotion(makeContext('transform-kept-transition-only')),
            ).toEqual([transformKept('.slide:hover', '.slide')]);
        });

        it('should warn when transform: none is set on the less specific selector', async () => {
            expect(
                await validateReducedMotion(makeContext('transform-kept-wrong-selector')),
            ).toEqual([transformKept('.slide:hover', '.slide')]);
        });

        it('should warn when the exact override comes before the transform in source order', async () => {
            expect(
                await validateReducedMotion(makeContext('transform-kept-override-before')),
            ).toEqual([transformKept('.slide:hover', '.slide')]);
        });

        it('should not warn when reduce resets the exact hover selector', async () => {
            expect(await validateReducedMotion(makeContext('transform-kept-fixed'))).toEqual([]);
        });

        it('should not warn when the hover transform is inside no-preference', async () => {
            expect(
                await validateReducedMotion(makeContext('transform-kept-no-preference')),
            ).toEqual([]);
        });

        it('should not warn when there is no transform anywhere', async () => {
            expect(await validateReducedMotion(makeContext('transform-kept-no-transform'))).toEqual(
                [],
            );
        });
    });

    describe('suppression', () => {
        const cases: Array<[string, string]> = [
            ['allow-no-reduced-motion', 'missing-transform'],
            ['allow-blanket-motion-reset', 'blanket-reset-star'],
            ['allow-smooth-scroll', 'smooth-scroll-ungated'],
            ['allow-scroll-animation', 'scroll-timeline-ungated'],
            ['allow-view-transition', 'view-transition-ungated'],
            ['allow-transform-under-reduce', 'transform-kept-transition-only'],
        ];

        it.each(cases)('%s silences its rule', async (key, fixture) => {
            const ctx = makeContext(fixture, {
                validationOverrides: { 'design-system': { [key]: true } },
            });
            expect(await validateReducedMotion(ctx)).toEqual([]);
        });
    });

    describe('body <style> blocks', () => {
        function bodyOf(fixture: string) {
            const html = readFileSync(resolve(FIXTURES, `${fixture}.jay-html`), 'utf-8');
            return parse(html).querySelector('body');
        }

        /**
         * Bug: body <style> blocks are not part of ctx.css, so the validator never saw them.
         * Found in: merge of main into 02 (a11y-validator fixed the same gap with collectCssSources).
         * Expected: an ungated smooth scroll in a body <style> warns like one in <head>.
         * Actual: no findings (and an empty ctx.css returned early).
         */
        it('should warn on ungated smooth scroll in a body <style>', async () => {
            const ctx = makeContext('smooth-scroll-no-preference', {
                css: '',
                body: bodyOf('body-style-smooth-scroll'),
            });
            expect(await validateReducedMotion(ctx)).toEqual([smoothScroll('.track')]);
        });

        /**
         * Bug: a reduced-motion block in a body <style> was ignored.
         * Expected: head movement gated by a body <style> reduce override gives no missing warning.
         * Actual: reduced-motion/missing.
         */
        it('should count a reduced-motion block in a body <style>', async () => {
            const ctx = makeContext('body-style-gate', { body: bodyOf('body-style-gate') });
            expect(await validateReducedMotion(ctx)).toEqual([]);
        });
    });

    describe('pre-merge review follow-ups', () => {
        const REDUCE = '@media (prefers-reduced-motion: reduce)';
        function inlineCss(css: string): JayHtmlValidationContext {
            return makeContext('missing-fade', { css });
        }

        /**
         * Bug: a reduce override counted even when an ungated rule later in the source re-enabled smooth scroll.
         * Found in: pre-merge review of DL#252 (overriddenInReduce ignored source order).
         * Expected: smooth-scroll warning, the later `smooth` wins. Actual: no finding.
         */
        it('should warn on smooth scroll when the reduce override comes before it', async () => {
            const css = `${REDUCE} { html { scroll-behavior: auto } } html { scroll-behavior: smooth }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([smoothScroll('html')]);
        });

        /**
         * Bug: same source-order gap for scroll-driven animations.
         * Expected: scroll-timeline warning. Actual: no finding.
         */
        it('should warn on a scroll timeline when the reduce override comes before it', async () => {
            const css = `${REDUCE} { .bar { animation: none } } .bar { animation: grow linear; animation-timeline: scroll() }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([
                scrollTimeline('.bar', 'scroll()'),
            ]);
        });

        /**
         * Bug: `not all and (prefers-reduced-motion: reduce)` was read as a reduce block.
         * Expected: a "*" reset there is not a blanket reduce reset. Actual: blanket-reset warning.
         */
        it('should not report blanket-reset inside @media not all and (prefers-reduced-motion: reduce)', async () => {
            const css = `@media not all and (prefers-reduced-motion: reduce) { * { transition: none } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([]);
        });

        /**
         * Bug: `html` and `:root` select the same element but were compared as different strings.
         * Expected: the reduce override on html covers :root. Actual: smooth-scroll warning.
         */
        it('should treat html and :root as the same selector', async () => {
            const css = `:root { scroll-behavior: smooth } ${REDUCE} { html { scroll-behavior: auto } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([]);
        });

        /**
         * Bug: a transition shorthand with a zero duration counted as movement.
         * Expected: no missing warning. Actual: reduced-motion/missing.
         */
        it('should not count transition: transform 0s as movement', async () => {
            expect(
                await validateReducedMotion(inlineCss('.a { transition: transform 0s }')),
            ).toEqual([]);
        });
    });

    describe('final review follow-ups', () => {
        const REDUCE = '@media (prefers-reduced-motion: reduce)';
        const NOT_NO_PREFERENCE = '@media not all and (prefers-reduced-motion: no-preference)';
        function inlineCss(css: string): JayHtmlValidationContext {
            return makeContext('missing-fade', { css });
        }

        /**
         * Bug: a negated no-preference query was read as no-preference, not as reduce.
         * Found in: final review of DL#252 (isNoPreferenceMedia / isReduceMedia).
         * Expected: smooth scroll in `not all and (…: no-preference)` is smooth under reduce → warning.
         * Actual: no finding (treated as gated).
         */
        it('should warn on smooth scroll inside not all and (prefers-reduced-motion: no-preference)', async () => {
            const css = `${NOT_NO_PREFERENCE} { html { scroll-behavior: smooth } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([
                smoothScrollUnderReduce('html'),
            ]);
        });

        /**
         * Bug: same negation bug — the override in a negated no-preference block did not count.
         * Expected: the override is a reduce override → no finding. Actual: smooth-scroll warning.
         */
        it('should accept a scroll-behavior: auto override inside not all and (prefers-reduced-motion: no-preference)', async () => {
            const css = `html { scroll-behavior: smooth } ${NOT_NO_PREFERENCE} { html { scroll-behavior: auto } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([]);
        });

        /**
         * Bug: motion added inside a reduce block was never flagged.
         * Found in: final review of DL#252 (ungatedRules skipped every reduce declaration).
         * Expected: smooth-scroll warning. Actual: no finding.
         */
        it('should warn on smooth scroll added inside a reduce block', async () => {
            const css = `${REDUCE} { html { scroll-behavior: smooth } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([
                smoothScrollUnderReduce('html'),
            ]);
        });

        /**
         * Bug: same gap for scroll-driven animation. Expected: scroll-timeline warning. Actual: none.
         */
        it('should warn on a scroll timeline added inside a reduce block', async () => {
            const css = `${REDUCE} { .bar { animation: grow linear; animation-timeline: scroll() } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([
                scrollTimelineUnderReduce('.bar', 'scroll()'),
            ]);
        });

        /**
         * Bug: a reduce rule that sets animation-timeline and then `animation: none` (the fix the
         * warning itself suggests) was still reported. Found in: PR #227 post-fix review.
         * Expected: no finding. Actual: scroll-timeline warning.
         */
        it('should not warn when the same reduce rule turns the animation off after the timeline', async () => {
            const css = `${REDUCE} { .a { animation-timeline: scroll(); animation: none } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([]);
        });

        /**
         * Bug: same gap for a transform transition with a real duration.
         * Expected: warning. Actual: none.
         */
        it('should warn on a transform transition with a real duration inside a reduce block', async () => {
            const css = `${REDUCE} { .card { transition: transform 300ms ease } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([
                transitionUnderReduce('.card'),
            ]);
        });

        it('should not warn on a 0.01ms reset or transition: none inside a reduce block', async () => {
            const css = `.card { transition: opacity 200ms } ${REDUCE} { .card { transition: transform 0.01ms } .menu { transition: none; animation: none } .tile { transition-duration: 0.01ms } }`;
            expect(await validateReducedMotion(inlineCss(css))).toEqual([]);
        });
    });

    describe('merge prep follow-ups', () => {
        /**
         * Bug: a scroll-driven fade (opacity keyframes) was reported as scroll-driven movement.
         * Found in: PR #227 merge-prep review (checkScrollTimeline ignored the keyframes).
         * Expected: no finding — fades never trigger a rule. Actual: scroll-timeline warning.
         */
        it('should not warn on a scroll-driven fade', async () => {
            expect(await validateReducedMotion(makeContext('scroll-timeline-fade'))).toEqual([]);
        });

        /**
         * Bug: a reduce override nested inside the rule (CSS nesting) was not seen.
         * Found in: PR #227 merge-prep review (ruleOf only accepted a Rule parent).
         * Expected: no finding. Actual: smooth-scroll warning.
         */
        it('should accept a reduce override nested inside the rule', async () => {
            expect(
                await validateReducedMotion(makeContext('nested-smooth-scroll-override')),
            ).toEqual([]);
        });

        /**
         * Bug: a nested `&` rule was reported with the literal selector "&.open".
         * Expected: the resolved selector ".list.open". Actual: "&.open".
         */
        it('should report a nested rule by its resolved selector', async () => {
            expect(
                await validateReducedMotion(makeContext('nested-smooth-scroll-ungated')),
            ).toEqual([smoothScroll('.list.open')]);
        });

        /**
         * Bug: a nested `&:hover` transform was not matched to the reset on its parent selector.
         * Expected: transform-kept warning. Actual: no finding.
         */
        it('should warn on a nested hover transform kept under reduce', async () => {
            expect(await validateReducedMotion(makeContext('nested-transform-kept'))).toEqual([
                transformKept('.card:hover', '.card'),
            ]);
        });
    });
});

describe('validateReducedMotion — unparseable CSS', () => {
    /**
     * Bug: when postcss-nested failed, the fallback re-parsed the same CSS and threw again.
     * Found in: PR #227 final review.
     * Expected: no findings (other validators report broken CSS). Actual: throws "Unclosed block".
     */
    it('should return no findings instead of throwing on CSS that does not parse', async () => {
        expect(
            await validateReducedMotion(makeContext('missing-fade', { css: '.a { transform: x' })),
        ).toEqual([]);
    });
});

/** DL#272 — caret-animation: @keyframes that change the caret colour, run for every user. */
describe('DL#272 caret-animation', () => {
    function caretAnimation(selector: string, name: string): JayHtmlValidationFinding {
        return {
            severity: 'warning',
            message: `[reduced-motion/caret-animation] "${selector}" animates the text caret (@keyframes ${name}) for every user`,
            suggestion:
                'Wrap it in @media (prefers-reduced-motion: no-preference), keep it at 3 flashes per second or fewer, or leave blinking to the browser (caret-animation: auto). CSS cannot read OS caret-blink settings. ' +
                `${GUIDE} ${suppress('allow-caret-animation')}`,
        };
    }

    function caretAnimationInReduce(selector: string, name: string): JayHtmlValidationFinding {
        return {
            severity: 'warning',
            message: `[reduced-motion/caret-animation] "${selector}" animates the text caret (@keyframes ${name}) inside @media (prefers-reduced-motion: reduce)`,
            suggestion:
                `Remove the caret animation for "${selector}" from @media (prefers-reduced-motion: reduce) and set animation: none there instead. ` +
                `${GUIDE} ${suppress('allow-caret-animation')}`,
        };
    }

    it('fires on an ungated caret blink', async () => {
        expect(await validateReducedMotion(makeContext('caret-animation-ungated'))).toEqual([
            caretAnimation('.terminal input', 'caret-blink'),
        ]);
    });

    it('fires on animation-name and on keyframes that use the caret shorthand', async () => {
        expect(await validateReducedMotion(makeContext('caret-animation-name'))).toEqual([
            caretAnimation('.terminal textarea', 'caret-blink'),
        ]);
    });

    it('fires on a caret blink written inside the reduce block', async () => {
        expect(await validateReducedMotion(makeContext('caret-animation-in-reduce'))).toEqual([
            caretAnimationInReduce('.terminal input', 'caret-blink'),
        ]);
    });

    it.each([
        'caret-animation-no-preference',
        'caret-animation-reduce-override',
        'caret-animation-manual-only',
        'caret-animation-not-caret',
    ])('does not fire on %s', async (fixture) => {
        expect(await validateReducedMotion(makeContext(fixture))).toEqual([]);
    });

    it('is suppressed with design-system: { allow-caret-animation: true }', async () => {
        const ctx = makeContext('caret-animation-ungated', {
            validationOverrides: { 'design-system': { 'allow-caret-animation': true } },
        });
        expect(await validateReducedMotion(ctx)).toEqual([]);
    });

    it('skips non-page files', async () => {
        const ctx = makeContext('caret-animation-ungated', {
            filePath: 'src/components/terminal/terminal.jay-html',
        });
        expect(await validateReducedMotion(ctx)).toEqual([]);
    });
});
