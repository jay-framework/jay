import { parse } from 'node-html-parser';
import { describe, it, expect } from 'vitest';
import { validate } from '../../lib/validators/a11y-validator.js';
import type {
    JayHtmlValidationContext,
    JayHtmlValidationFinding,
    JayHtmlHeadMeta,
} from '@jay-framework/compiler-shared';

/** DL#244 — keyboard focus, inert and dialogs. Test numbers follow the design log's table. */

const FOCUS_GUIDE = 'agent-kit/designer/focus-and-dialogs.md';

function makeContext(html: string, head?: JayHtmlHeadMeta, css?: string): JayHtmlValidationContext {
    return {
        body: parse(html),
        filePath: 'test/page.jay-html',
        projectRoot: '/test',
        headlessImports: [],
        head,
        css,
    };
}

function cssContext(css: string): JayHtmlValidationContext {
    return makeContext('<div></div>', undefined, css);
}

const RULE_MESSAGES: Record<string, RegExp> = {
    'custom-modal': /is a hand-rolled (modal|dialog)\./,
    'dialog-name': /^<dialog> has no accessible name\./,
    'outline-without-focus-visible':
        /removes the focus outline (with no :focus-visible replacement|and its :focus-visible rule does not restore a visible indicator)/,
    'outline-none-unconditional':
        /removes (focus outlines everywhere|the focus outline\. Move the style)/,
    'autofocus-outside-dialog': /^autofocus outside a dialog moves focus/,
    'caret-hidden': / hides the text caret\.$/,
};

async function findingsFor(
    ctx: JayHtmlValidationContext,
    rule: keyof typeof RULE_MESSAGES,
): Promise<JayHtmlValidationFinding[]> {
    const findings = await validate(ctx);
    return findings.filter((f) => RULE_MESSAGES[rule].test(f.message));
}

async function focusFindings(ctx: JayHtmlValidationContext): Promise<JayHtmlValidationFinding[]> {
    const findings = await validate(ctx);
    return findings.filter((f) => Object.values(RULE_MESSAGES).some((re) => re.test(f.message)));
}

describe('DL#244 custom-modal', () => {
    it('1: flags role="dialog" aria-modal="true" on a div once, with the modal message and guide', async () => {
        const found = await findingsFor(
            makeContext('<div role="dialog" aria-modal="true"><h2>x</h2></div>'),
            'custom-modal',
        );
        expect(found).toHaveLength(1);
        expect(found[0].severity).toBe('warning');
        expect(found[0].message).toMatch(/^<div aria-modal="true"> is a hand-rolled modal\./);
        expect(found[0].suggestion).toMatch(/allow-custom-modal/);
        expect(found[0].suggestion?.endsWith(FOCUS_GUIDE)).toBe(true);
    });

    it('2: flags aria-modal on a section', async () => {
        const found = await findingsFor(
            makeContext('<section aria-modal="true"><p>x</p></section>'),
            'custom-modal',
        );
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch(/^<section aria-modal="true"> is a hand-rolled modal/);
    });

    it('3: flags a non-modal role="dialog" with the non-modal message', async () => {
        const found = await findingsFor(
            makeContext('<div role="dialog"><p>x</p></div>'),
            'custom-modal',
        );
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch(/^<div role="dialog"> is a hand-rolled dialog/);
    });

    it('4: does not flag aria-modal on a <dialog>', async () => {
        const found = await findingsFor(
            makeContext('<dialog aria-modal="true" aria-label="x"><p>x</p></dialog>'),
            'custom-modal',
        );
        expect(found).toEqual([]);
    });

    it('5: is suppressed by a11y: { allow-custom-modal: true }', async () => {
        const ctx = {
            ...makeContext('<div role="dialog" aria-modal="true"><h2>x</h2></div>'),
            validationOverrides: { a11y: { 'allow-custom-modal': true } },
        };
        expect(await findingsFor(ctx, 'custom-modal')).toEqual([]);
    });

    it('26a: treats role="alertdialog" without aria-modal as modal', async () => {
        const found = await findingsFor(
            makeContext('<div role="alertdialog"><p>x</p></div>'),
            'custom-modal',
        );
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch(/^<div role="alertdialog"> is a hand-rolled modal/);
    });

    it('26k: skips dynamic role and aria-modal values', async () => {
        const found = await findingsFor(
            makeContext('<div role="{kind}" aria-modal="{isModal}"><p>x</p></div>'),
            'custom-modal',
        );
        expect(found).toEqual([]);
    });
});

describe('DL#244 dialog-name', () => {
    it('6: flags a <dialog> with no accessible name', async () => {
        const found = await findingsFor(makeContext('<dialog><p>x</p></dialog>'), 'dialog-name');
        expect(found).toHaveLength(1);
        expect(found[0].severity).toBe('warning');
        expect(found[0].suggestion?.endsWith(FOCUS_GUIDE)).toBe(true);
    });

    it('7: a heading inside does not name the dialog', async () => {
        const found = await findingsFor(
            makeContext('<dialog><h2>Cart</h2></dialog>'),
            'dialog-name',
        );
        expect(found).toHaveLength(1);
    });

    it('8: aria-labelledby, aria-label or a dynamic label name the dialog', async () => {
        for (const html of [
            '<dialog aria-labelledby="t"><h2 id="t">T</h2></dialog>',
            '<dialog aria-label="x"><p>x</p></dialog>',
            '<dialog aria-label="{title}"><p>x</p></dialog>',
        ]) {
            expect(await findingsFor(makeContext(html), 'dialog-name')).toEqual([]);
        }
    });

    it('is suppressed by a11y: { allow-dialog-name: true }', async () => {
        const ctx = {
            ...makeContext('<dialog><p>x</p></dialog>'),
            validationOverrides: { a11y: { 'allow-dialog-name': true } },
        };
        expect(await findingsFor(ctx, 'dialog-name')).toEqual([]);
    });
});

describe('DL#244 outline-without-focus-visible', () => {
    it('9: flags .btn:focus { outline: none } with a location prefix', async () => {
        const found = await findingsFor(
            cssContext('.btn:focus{outline:none}'),
            'outline-without-focus-visible',
        );
        expect(found).toHaveLength(1);
        expect(found[0].severity).toBe('warning');
        expect(found[0].message).toMatch(/^\[css line 1\] \.btn:focus removes the focus outline/);
        expect(found[0].suggestion?.endsWith(FOCUS_GUIDE)).toBe(true);
    });

    it('10: a matching :focus-visible outline is a replacement', async () => {
        const ctx = cssContext('.btn:focus{outline:0} .btn:focus-visible{outline:2px solid}');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    it('11: :focus:not(:focus-visible) is the correct pattern', async () => {
        const ctx = cssContext('.btn:focus:not(:focus-visible){outline:none}');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    it('12: reads body <style> elements', async () => {
        const ctx = makeContext(
            '<div><style>.btn:focus{outline:none}</style></div>',
            undefined,
            '',
        );
        const found = await findingsFor(ctx, 'outline-without-focus-visible');
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch(/^\[style#1 line 1\] \.btn:focus/);
    });

    it('13: flags *:focus { outline: none }', async () => {
        const found = await findingsFor(
            cssContext('*:focus{outline:none}'),
            'outline-without-focus-visible',
        );
        expect(found).toHaveLength(1);
    });

    it('14: a bare :focus-visible outline covers *:focus', async () => {
        const ctx = cssContext('*:focus{outline:none} :focus-visible{outline:2px solid}');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    it('15: a :focus-visible rule on a different key is not a replacement', async () => {
        const ctx = cssContext('.btn:focus{outline:none} .card:focus-visible{outline:2px solid}');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toHaveLength(1);
    });

    it('16: a same-rule box-shadow is a visible replacement', async () => {
        const ctx = cssContext('.btn:focus{outline:none;box-shadow:0 0 0 2px blue}');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    it('17: a replacement inside @media counts', async () => {
        const ctx = cssContext(
            '.btn:focus{outline:none} @media (min-width:1px){.btn:focus-visible{outline:2px solid}}',
        );
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    it('18: flattens nested &:focus', async () => {
        const found = await findingsFor(
            cssContext('.btn{&:focus{outline:none}}'),
            'outline-without-focus-visible',
        );
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch('.btn:focus removes');
    });

    it('19: a nested &:focus-visible replacement counts', async () => {
        const ctx = cssContext('.btn{&:focus{outline:none} &:focus-visible{outline:2px solid}}');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    it('26b: flattens through a nested @media', async () => {
        const found = await findingsFor(
            cssContext('.btn{@media (min-width:1px){&:focus{outline:none}}}'),
            'outline-without-focus-visible',
        );
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch('.btn:focus removes');
    });

    it('26c: border none / border 0 is not a visible replacement', async () => {
        for (const css of [
            '.btn:focus{outline:none;border:none}',
            '.btn:focus{outline:none;border:0}',
        ]) {
            expect(
                await findingsFor(cssContext(css), 'outline-without-focus-visible'),
            ).toHaveLength(1);
        }
    });

    it('26d: a visible same-rule border is a replacement', async () => {
        const ctx = cssContext('.btn:focus{outline:none;border:2px solid blue}');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    it('26f: reports the external file and the line after the marker', async () => {
        const ctx = cssContext('/* External CSS: ./a.css */\n.x{}\n.btn:focus{outline:none}');
        const found = await findingsFor(ctx, 'outline-without-focus-visible');
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch(/^\[\.\/a\.css line 2\] \.btn:focus/);
    });

    it('26h: mixed linked + head CSS names both sources and drops the line', async () => {
        const head: JayHtmlHeadMeta = { meta: [], links: [], styles: ['.y{}'] };
        const ctx = makeContext(
            '<div></div>',
            head,
            '/* External CSS: ./a.css */\n.x{}\n.btn:focus{outline:none}\n\n.y{}',
        );
        const found = await findingsFor(ctx, 'outline-without-focus-visible');
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch(/^\[\.\/a\.css \+ head style\] \.btn:focus/);
    });

    it('26l: cross-multiplies parent and nested selector lists', async () => {
        const found = await findingsFor(
            cssContext('.a,.b{&:focus{outline:none}}'),
            'outline-without-focus-visible',
        );
        expect(found.map((f) => f.message.replace(/^\[[^\]]*\] /, '').split(' ')[0])).toEqual([
            '.a:focus',
            '.b:focus',
        ]);
    });

    it('26m: a nested selector without & is a descendant (implicit "& ")', async () => {
        const found = await findingsFor(
            cssContext('.card{:focus{outline:none}}'),
            'outline-without-focus-visible',
        );
        expect(found).toHaveLength(1);
        expect(found[0].message).toMatch('.card :focus removes');
    });

    it('does not fire on unparseable CSS', async () => {
        const ctx = cssContext('.btn:focus{outline:none');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });
});

describe('DL#244 outline-none-unconditional', () => {
    it('20: flags button { outline: none }', async () => {
        const found = await findingsFor(
            cssContext('button{outline:none}'),
            'outline-none-unconditional',
        );
        expect(found).toHaveLength(1);
        expect(found[0].message).toBe(
            '[css line 1] button { outline: none } removes focus outlines everywhere.',
        );
    });

    it('21: dialog and [popover] do not fire', async () => {
        const ctx = cssContext('dialog{outline:none} [popover]{outline:none}');
        expect(await findingsFor(ctx, 'outline-none-unconditional')).toEqual([]);
    });

    it('22: overflow hidden on .card or html is not a finding (no scroll-lock rule)', async () => {
        const ctx = cssContext('.card{overflow:hidden} html{overflow-y:hidden}');
        expect(await focusFindings(ctx)).toEqual([]);
    });

    it('26e: inline outline:none on a button fires, on a div does not', async () => {
        const onButton = await findingsFor(
            makeContext('<button style="outline: none">Go</button>'),
            'outline-none-unconditional',
        );
        expect(onButton).toHaveLength(1);
        expect(onButton[0].message).toMatch(
            /^<button style="outline: none"> removes the focus outline\. Move the style to CSS/,
        );
        const onDiv = await findingsFor(
            makeContext('<div style="outline:none">x</div>'),
            'outline-none-unconditional',
        );
        expect(onDiv).toEqual([]);
    });

    it('26n: anchored compounds fire', async () => {
        for (const css of [
            'button.primary{outline:none}',
            '[tabindex="0"]{outline:none}',
            'input[type=text]{outline:0}',
        ]) {
            expect(await findingsFor(cssContext(css), 'outline-none-unconditional')).toHaveLength(
                1,
            );
        }
    });

    it('26o: unanchored or pseudo-class compounds do not fire', async () => {
        for (const css of ['.btn{outline:none}', 'button:hover{outline:none}']) {
            expect(await findingsFor(cssContext(css), 'outline-none-unconditional')).toEqual([]);
        }
    });

    it('reports one finding per anchored selector in a list', async () => {
        const found = await findingsFor(
            cssContext('button, a, .x { outline: none }'),
            'outline-none-unconditional',
        );
        expect(found.map((f) => f.message)).toEqual([
            '[css line 1] button { outline: none } removes focus outlines everywhere.',
            '[css line 1] a { outline: none } removes focus outlines everywhere.',
        ]);
    });

    it('a matching :focus-visible replacement escapes (a)', async () => {
        const ctx = cssContext('button{outline:none} button:focus-visible{outline:2px solid}');
        expect(await findingsFor(ctx, 'outline-none-unconditional')).toEqual([]);
    });
});

describe('DL#244 autofocus-outside-dialog', () => {
    it('23: two autofocus inputs fire', async () => {
        const found = await findingsFor(
            makeContext('<input autofocus aria-label="a"><input autofocus aria-label="b">'),
            'autofocus-outside-dialog',
        );
        expect(found.length).toBeGreaterThanOrEqual(1);
        expect(found[0].suggestion?.endsWith(FOCUS_GUIDE)).toBe(true);
    });

    it('24: a single autofocus on a form element does not fire', async () => {
        const ctx = makeContext('<input autofocus aria-label="a">');
        expect(await findingsFor(ctx, 'autofocus-outside-dialog')).toEqual([]);
    });

    it('25: autofocus on a contenteditable div fires', async () => {
        const found = await findingsFor(
            makeContext('<div contenteditable autofocus>x</div>'),
            'autofocus-outside-dialog',
        );
        expect(found).toHaveLength(1);
    });

    it('26: autofocus inside a dialog does not fire', async () => {
        const ctx = makeContext('<dialog aria-label="x"><input autofocus aria-label="a"></dialog>');
        expect(await findingsFor(ctx, 'autofocus-outside-dialog')).toEqual([]);
    });

    it('26g: role=button div with tabindex and autofocus gives only autofocus-outside-dialog', async () => {
        const all = await validate(
            makeContext('<div role="button" tabindex="0" autofocus>Menu</div>'),
        );
        expect(all.map((f) => f.message)).toEqual([
            expect.stringMatching(RULE_MESSAGES['autofocus-outside-dialog']),
        ]);
    });

    it('26i: autofocus inside a dialog is not counted', async () => {
        const ctx = makeContext(
            '<input autofocus aria-label="a"><dialog aria-label="x"><input autofocus aria-label="b"></dialog>',
        );
        expect(await findingsFor(ctx, 'autofocus-outside-dialog')).toEqual([]);
    });

    it('26j: dynamic autofocus is skipped and not counted', async () => {
        const ctx = makeContext(
            '<input autofocus="{focusSearch}" aria-label="a"><input autofocus aria-label="b">',
        );
        expect(await findingsFor(ctx, 'autofocus-outside-dialog')).toEqual([]);
    });
});

describe('DL#244 pre-merge review follow-ups', () => {
    /**
     * Bug: a [popover] element with role="dialog" is reported by custom-modal.
     * Expected: no finding — the popover attribute is exactly what the message recommends.
     * Actual: "is a hand-rolled dialog. Use <dialog> + show(), or the popover attribute."
     */
    it('custom-modal does not flag a [popover] with role="dialog"', async () => {
        const ctx = makeContext(
            '<div popover id="filters" role="dialog" aria-label="Filters"><p>x</p></div>',
        );
        expect(await findingsFor(ctx, 'custom-modal')).toEqual([]);
    });

    /**
     * Bug: a :focus-visible selector elsewhere in the list hides an unconditional `button` removal.
     * Expected: one finding for `button`.
     * Actual: no finding (the whole rule was skipped because one selector mentions :focus).
     */
    it('outline-none-unconditional checks each selector of a list separately', async () => {
        const found = await findingsFor(
            cssContext('button, .x:focus-visible { outline: none }'),
            'outline-none-unconditional',
        );
        expect(found.map((f) => f.message)).toEqual([
            '[css line 1] button { outline: none } removes focus outlines everywhere.',
        ]);
    });

    /**
     * Bug: :focus-within in an ancestor compound is treated as a focus style.
     * Expected: `form:focus-within button { outline: none }` fires — it removes the ring exactly when the button is focused.
     * Actual: no finding (the /:focus/ test matched :focus-within).
     */
    it('outline-none-unconditional does not treat :focus-within as a focus style', async () => {
        const found = await findingsFor(
            cssContext('form:focus-within button { outline: none }'),
            'outline-none-unconditional',
        );
        expect(found.map((f) => f.message)).toEqual([
            '[css line 1] form:focus-within button { outline: none } removes focus outlines everywhere.',
        ]);
    });

    /**
     * Bug: zero lengths other than a bare `0`, and outline-width: 0, are not seen as removing the outline.
     * Expected: each of these fires outline-none-unconditional once.
     * Actual: no finding.
     */
    it('outline-none-unconditional treats any zero length and outline-width: 0 as removal', async () => {
        for (const css of [
            'button{outline:0px}',
            'button{outline:0em solid}',
            'button{outline:0.0rem}',
            'button{outline-width:0}',
        ]) {
            const found = await findingsFor(cssContext(css), 'outline-none-unconditional');
            expect({ css, count: found.length }).toEqual({ css, count: 1 });
        }
    });

    /**
     * Bug: hasNegatedPseudo used a substring test, so `:focus-visible` inside an attribute value counted.
     * Expected: `a:focus:not([data-x=":focus-visible"])` is an offending :focus rule.
     * Actual: no finding (treated as `:focus:not(:focus-visible)`).
     */
    it('outline-without-focus-visible compares parsed :not() arguments', async () => {
        const found = await findingsFor(
            cssContext('a:focus:not([data-x=":focus-visible"]) { outline: none }'),
            'outline-without-focus-visible',
        );
        expect(found).toHaveLength(1);
    });

    /**
     * Bug: an empty or whitespace-only aria-label counts as an accessible name.
     * Expected: dialog-name fires for aria-label="" and aria-label="   ".
     * Actual: no finding.
     */
    it('dialog-name does not accept an empty or whitespace aria-label', async () => {
        for (const html of [
            '<dialog aria-label=""></dialog>',
            '<dialog aria-label="   "></dialog>',
        ]) {
            const found = await findingsFor(makeContext(html), 'dialog-name');
            expect({ html, count: found.length }).toEqual({ html, count: 1 });
        }
    });
});

describe('DL#244 review round 2 follow-ups', () => {
    /**
     * Bug: a transparent :focus-visible outline counts as a visible indicator.
     * Expected: `.btn:focus` is reported — `outline: 2px solid transparent` draws nothing visible.
     * Actual: no finding.
     */
    it('outline-without-focus-visible does not accept a transparent outline as a replacement', async () => {
        const found = await findingsFor(
            cssContext(
                '.btn:focus{outline:none} .btn:focus-visible{outline:2px solid transparent}',
            ),
            'outline-without-focus-visible',
        );
        expect(found).toHaveLength(1);
    });

    /**
     * Bug: when a :focus-visible rule exists but draws no ring, the message says there is no replacement.
     * Expected: the message says the :focus-visible rule does not restore a visible indicator.
     * Actual: "... with no :focus-visible replacement ...".
     */
    it('outline-without-focus-visible says the :focus-visible rule does not restore an indicator', async () => {
        const found = await findingsFor(
            cssContext('.btn:focus { outline: none }\n.btn:focus-visible { outline-color: blue }'),
            'outline-without-focus-visible',
        );
        expect(found.map((f) => f.message)).toEqual([
            '[css line 1] .btn:focus removes the focus outline and its :focus-visible rule does not restore a visible indicator. Keyboard users lose track of focus.',
        ]);
    });

    /**
     * Bug: a multi-token or padded role is not recognised as a dialog role.
     * Expected: custom-modal fires for role="dialog alertdialog" and role=" dialog" (ARIA uses the first token).
     * Actual: no finding.
     */
    it('custom-modal uses the first trimmed token of role', async () => {
        for (const html of [
            '<div role="dialog alertdialog"><p>x</p></div>',
            '<div role=" dialog"><p>x</p></div>',
        ]) {
            const found = await findingsFor(makeContext(html), 'custom-modal');
            expect({ html, count: found.length }).toEqual({ html, count: 1 });
        }
    });

    it('custom-modal gives the non-modal message for role="dialog" aria-modal="false"', async () => {
        const found = await findingsFor(
            makeContext('<div role="dialog" aria-modal="false"><p>x</p></div>'),
            'custom-modal',
        );
        expect(found.map((f) => f.message)).toEqual([
            '<div role="dialog"> is a hand-rolled dialog. Use <dialog> + show(), or the popover attribute.',
        ]);
    });

    /**
     * Bug: a hidden input is treated as a focusable anchor.
     * Expected: `input[type=hidden] { outline: none }` gives no finding — hidden inputs never take focus.
     * Actual: "removes focus outlines everywhere".
     */
    it('outline-none-unconditional ignores input[type=hidden]', async () => {
        const found = await findingsFor(
            cssContext('input[type=hidden] { outline: none }'),
            'outline-none-unconditional',
        );
        expect(found).toEqual([]);
    });
});

describe('DL#244 review round 3 follow-ups (R4.1)', () => {
    const COLOUR_FUNCTION_OUTLINES = [
        '2px solid rgb(0 0 0)',
        '2px solid hsl(0 0% 50%)',
        '2px solid oklch(0.6 0 0)',
    ];

    /**
     * Bug: the outline shorthand is split on whitespace and any zero token counts as a zero width,
     * so the lone zeros inside a space-separated colour function read as "outline removed".
     * Expected: a :focus-visible outline coloured with rgb()/hsl()/oklch() is a replacement — no finding.
     * Actual: "removes the focus outline and its :focus-visible rule does not restore a visible indicator".
     */
    it('a :focus-visible outline with a colour function is a replacement', async () => {
        for (const outline of COLOUR_FUNCTION_OUTLINES) {
            const ctx = cssContext(
                `button:focus{outline:none} button:focus-visible{outline:${outline}}`,
            );
            expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
        }
    });

    /**
     * Bug: same zero-token split, on the `focusVisibleKeys` set used by outline-none-unconditional.
     * Expected: `button{outline:none}` with a colour-function :focus-visible outline gives no finding.
     * Actual: "removes focus outlines everywhere".
     */
    it('outline-none-unconditional accepts a colour-function :focus-visible outline', async () => {
        for (const outline of COLOUR_FUNCTION_OUTLINES) {
            const ctx = cssContext(`button{outline:none} button:focus-visible{outline:${outline}}`);
            expect(await findingsFor(ctx, 'outline-none-unconditional')).toEqual([]);
        }
    });

    /**
     * Bug: the colour-function zero split would equally make `outline: 2px solid rgb(0 0 0)` on
     * :focus read as a removal.
     * Expected: an outline coloured with a colour function on :focus removes nothing — no finding.
     * Actual: "removes the focus outline with no :focus-visible replacement".
     */
    it('a :focus outline with a colour function is not a removal', async () => {
        const ctx = cssContext('button:focus{outline:2px solid rgb(0 0 0)}');
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    /** Guard: only a top-level `transparent` colour hides the outline, not one inside color-mix(). */
    it('transparent inside a colour function does not make the outline transparent', async () => {
        const ctx = cssContext(
            'button:focus{outline:none} button:focus-visible{outline:2px solid color-mix(in srgb, red 50%, transparent)}',
        );
        expect(await findingsFor(ctx, 'outline-without-focus-visible')).toEqual([]);
    });

    /**
     * Bug: `border: 0px` / `border-width: 0px` on :focus are not recognised as zero widths
     * (only a bare `0` is), so they count as a replacement indicator.
     * Expected: no visible indicator — one finding.
     * Actual: no finding.
     */
    it('a zero-width border is not a replacement indicator', async () => {
        for (const border of ['border:0px', 'border-width:0px']) {
            const ctx = cssContext(`button:focus{outline:none;${border}}`);
            expect(await findingsFor(ctx, 'outline-without-focus-visible')).toHaveLength(1);
        }
    });

    it('outline: 0 and outline: 0px solid red still remove the outline', async () => {
        for (const outline of ['0', '0px solid red']) {
            const ctx = cssContext(`button:focus{outline:${outline}}`);
            expect(await findingsFor(ctx, 'outline-without-focus-visible')).toHaveLength(1);
        }
    });
});

/** DL#271 — caret-hidden: a fully transparent caret colour (Revision 2 rules R1–R4). */
describe('DL#271 caret-hidden', () => {
    const SUGGESTION =
        'The caret shows where typing goes and is often the only focus indicator in a text field. ' +
        'Remove it, or keep a visible :focus-visible ring if the widget draws its own caret. ' +
        'Suppress with a11y: { allow-caret-hidden: true }.\nSee: agent-kit/designer/focus-and-dialogs.md';

    function cssFinding(declaration: string, line = 1): JayHtmlValidationFinding {
        return {
            severity: 'warning',
            message: `[css line ${line}] ${declaration} hides the text caret.`,
            suggestion: SUGGESTION,
        };
    }

    function inlineFinding(tag: string, style: string): JayHtmlValidationFinding {
        return {
            severity: 'warning',
            message: `<${tag} style="${style}"> hides the text caret.`,
            suggestion: SUGGESTION,
            element: `<${tag}>`,
            attribute: 'style',
        };
    }

    async function caretFindings(ctx: JayHtmlValidationContext) {
        return findingsFor(ctx, 'caret-hidden');
    }

    describe('R1: fully transparent in every colour form', () => {
        it.each([
            'transparent',
            'TRANSPARENT',
            '#0000',
            '#ffffff00',
            'rgba(0, 0, 0, 0)',
            'rgba(0,0,0,0.0)',
            'rgb(0 0 0 / 0)',
            'rgb(0 0 0 / 0%)',
            'hsla(0, 0%, 0%, 0)',
            'hsl(0 0% 0% / 0)',
            'hwb(0 0% 0% / 0)',
            'lab(0 0 0 / 0)',
            'lch(0 0 0 / 0)',
            'oklab(0 0 0 / 0)',
            'oklch(0 0 0 / 0%)',
            'color(srgb 0 0 0 / 0)',
            'color(display-p3 1 1 1 / 0%)',
            'color-mix(in srgb, red, transparent 100%)',
            'color-mix(in srgb, red 0%, transparent)',
            'color-mix(in oklch, transparent, transparent)',
        ])('fires on caret-color: %s', async (value) => {
            const found = await caretFindings(cssContext(`input{caret-color:${value}}`));
            expect(found).toEqual([cssFinding(`input { caret-color: ${value} }`)]);
        });

        it.each([
            'red',
            'auto',
            'currentColor',
            'inherit',
            '#000',
            '#0001',
            '#00000001',
            'rgba(0, 0, 0, 1)',
            'rgb(0 0 0 / 0.5)',
            'hsl(0 0% 0% / 10%)',
            'oklch(0 0 0 / 0.1)',
            'color(srgb 0 0 0 / 1)',
            'color-mix(in srgb, red 50%, transparent)',
            'color-mix(in srgb, red, transparent)',
            'var(--never-defined)',
            'not-a-colour(0 / 0)',
        ])('does not fire on caret-color: %s', async (value) => {
            expect(await caretFindings(cssContext(`input{caret-color:${value}}`))).toEqual([]);
        });

        it.each(['transparent manual', 'manual transparent', 'rgb(0 0 0 / 0) block manual'])(
            'fires on the caret shorthand: caret: %s',
            async (value) => {
                const found = await caretFindings(cssContext(`input{caret:${value}}`));
                expect(found).toEqual([cssFinding(`input { caret: ${value} }`)]);
            },
        );

        it.each(['manual', 'auto block', 'red manual'])(
            'does not fire on caret: %s',
            async (value) => {
                expect(await caretFindings(cssContext(`input{caret:${value}}`))).toEqual([]);
            },
        );

        it('fires on transparent !important (postcss keeps !important out of the value)', async () => {
            const found = await caretFindings(
                cssContext('input{caret-color:transparent !important}'),
            );
            expect(found).toEqual([cssFinding('input { caret-color: transparent }')]);
        });

        it('the last caret colour in a rule wins', async () => {
            expect(
                await caretFindings(cssContext('input{caret-color:transparent;caret-color:red}')),
            ).toEqual([]);
            expect(
                await caretFindings(cssContext('input{caret-color:red;caret-color:transparent}')),
            ).toEqual([cssFinding('input { caret-color: transparent }')]);
        });

        it('a later caret shorthand without a colour resets the colour to auto', async () => {
            expect(
                await caretFindings(cssContext('input{caret-color:transparent;caret:manual}')),
            ).toEqual([]);
        });

        it('reports the source line', async () => {
            const found = await caretFindings(
                cssContext('.a{color:red}\ninput{caret-color:transparent}'),
            );
            expect(found).toEqual([cssFinding('input { caret-color: transparent }', 2)]);
        });

        it('sees nested rules and rules inside @media', async () => {
            const found = await caretFindings(
                cssContext(
                    '.form{ & input{caret-color:transparent} } @media (min-width: 1px){textarea{caret-color:transparent}}',
                ),
            );
            expect(found).toEqual([
                cssFinding('.form input { caret-color: transparent }'),
                cssFinding('textarea { caret-color: transparent }'),
            ]);
        });
    });

    describe('R2: var() resolved from the page CSS', () => {
        it('fires when the variable is transparent', async () => {
            const found = await caretFindings(
                cssContext(':root{--caret:transparent} input{caret-color:var(--caret)}'),
            );
            expect(found).toEqual([
                cssFinding('input { caret-color: var(--caret) (= transparent) }'),
            ]);
        });

        it('fires when one theme makes the variable transparent', async () => {
            const found = await caretFindings(
                cssContext(
                    ':root{--caret:#111} .dark{--caret:rgb(0 0 0 / 0)} input{caret-color:var(--caret)}',
                ),
            );
            expect(found).toEqual([
                cssFinding('input { caret-color: var(--caret) (= rgb(0 0 0 / 0)) }'),
            ]);
        });

        it('uses the fallback only when the variable is never defined', async () => {
            expect(
                await caretFindings(cssContext('input{caret-color:var(--missing, transparent)}')),
            ).toEqual([
                cssFinding('input { caret-color: var(--missing, transparent) (= transparent) }'),
            ]);
            expect(
                await caretFindings(
                    cssContext(':root{--c:red} input{caret-color:var(--c, transparent)}'),
                ),
            ).toEqual([]);
        });

        it('follows a variable that points to another variable', async () => {
            const found = await caretFindings(
                cssContext(':root{--a:var(--b);--b:transparent} input{caret-color:var(--a)}'),
            );
            expect(found).toEqual([cssFinding('input { caret-color: var(--a) (= transparent) }')]);
        });

        it('stops on a variable cycle without a finding', async () => {
            expect(
                await caretFindings(
                    cssContext(':root{--a:var(--b);--b:var(--a)} input{caret-color:var(--a)}'),
                ),
            ).toEqual([]);
        });

        it('resolves a variable inside the caret shorthand', async () => {
            const found = await caretFindings(
                cssContext(':root{--c:transparent} input{caret:var(--c) manual}'),
            );
            expect(found).toEqual([cssFinding('input { caret: var(--c) manual (= transparent) }')]);
        });
    });

    describe('R3: only selectors that can reach a caret', () => {
        it.each([
            'body',
            '*',
            'input',
            'textarea',
            '[contenteditable]',
            'input[type=text]',
            '.otp input',
            '.field',
        ])('fires on %s', async (selector) => {
            const found = await caretFindings(cssContext(`${selector}{caret-color:transparent}`));
            expect(found).toEqual([cssFinding(`${selector} { caret-color: transparent }`)]);
        });

        it.each([
            'button',
            'button.primary',
            '.toolbar button',
            'select',
            'img',
            'a',
            'option',
            'input[type=checkbox]',
            'input[type="radio"]',
            'input[type=range]',
            'input[type=submit]',
            'input[type=hidden]',
        ])('does not fire on %s', async (selector) => {
            expect(await caretFindings(cssContext(`${selector}{caret-color:transparent}`))).toEqual(
                [],
            );
        });

        it('reports each caret-capable selector of a list', async () => {
            const found = await caretFindings(
                cssContext('button, input, .x { caret-color: transparent }'),
            );
            expect(found).toEqual([
                cssFinding('input { caret-color: transparent }'),
                cssFinding('.x { caret-color: transparent }'),
            ]);
        });
    });

    describe('R4: inline style only where a caret can show', () => {
        it.each([
            ['<input style="caret-color: transparent">', 'input'],
            ['<input type="email" style="caret-color: transparent">', 'input'],
            ['<input type="{kind}" style="caret-color: transparent">', 'input'],
            ['<textarea style="caret-color: transparent"></textarea>', 'textarea'],
            ['<div contenteditable style="caret-color: transparent">x</div>', 'div'],
            ['<div style="caret-color: transparent"><label>A <input></label></div>', 'div'],
        ])('fires on %s', async (html, tag) => {
            const found = await caretFindings(makeContext(html));
            expect(found).toEqual([inlineFinding(tag, 'caret-color: transparent')]);
        });

        it.each([
            '<div style="caret-color: transparent">x</div>',
            '<button style="caret-color: transparent">Go</button>',
            '<input type="checkbox" style="caret-color: transparent">',
            '<div contenteditable="false" style="caret-color: transparent">x</div>',
            '<input style="{inputStyle}">',
            '<input style="caret-color: red">',
        ])('does not fire on %s', async (html) => {
            expect(await caretFindings(makeContext(html))).toEqual([]);
        });
    });

    it('is suppressed with a11y: { allow-caret-hidden: true }', async () => {
        const ctx: JayHtmlValidationContext = {
            ...cssContext('input{caret-color:transparent}'),
            validationOverrides: { a11y: { 'allow-caret-hidden': true } },
        };
        expect(await caretFindings(ctx)).toEqual([]);
    });
});

describe('DL#279 inline outline uses the shared canTakeFocus', () => {
    it('fires on elements that can take focus and were missed before', async () => {
        const cases: Array<[string, string]> = [
            ['<details><summary style="outline: none">More</summary>x</details>', '<summary>'],
            ['<div contenteditable style="outline: none">x</div>', '<div>'],
            ['<iframe src="/f" title="f" style="outline: none"></iframe>', '<iframe>'],
            ['<video controls style="outline: none"></video>', '<video>'],
        ];
        for (const [html, element] of cases) {
            const found = await findingsFor(makeContext(html), 'outline-none-unconditional');
            expect(found.map((f) => f.element)).toEqual([element]);
        }
    });

    it('does not fire on a disabled control or an invalid tabindex', async () => {
        for (const html of [
            '<button disabled style="outline: none">Go</button>',
            '<div tabindex="abc" style="outline: none">x</div>',
        ]) {
            expect(await findingsFor(makeContext(html), 'outline-none-unconditional')).toEqual([]);
        }
    });
});
