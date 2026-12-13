import { parse } from 'node-html-parser';
import { describe, it, expect } from 'vitest';
import { validateContrast } from '../../lib/tools';
import type {
    JayHtmlValidationContext,
    JayHtmlValidationFinding,
} from '@jay-framework/compiler-shared';
import path from 'node:path';

const fixturesDir = path.join(__dirname, '..', 'fixtures', 'basic');

function extractCss(root: ReturnType<typeof parse>): string | undefined {
    const parts: string[] = [];
    for (const style of root.querySelectorAll('style')) {
        const text = style.textContent;
        if (text) parts.push(text);
    }
    return parts.length > 0 ? parts.join('\n') : undefined;
}

function makeContext(html: string): JayHtmlValidationContext {
    const root = parse(html);
    const body = root.querySelector('body') || root;
    return {
        body,
        css: extractCss(root),
        filePath: path.join(fixturesDir, 'page.jay-html'),
        projectRoot: fixturesDir,
        headlessImports: [],
    };
}

describe('design-contrast validator', () => {
    it('flags low contrast text', async () => {
        const ctx = makeContext(`<html><body>
            <style>.low { color: #94a3b8; background-color: #f8fafc; }</style>
            <p class="low">Hard to read</p>
        </body></html>`);
        const findings = await validateContrast(ctx);
        expect(findings).toEqual([
            {
                severity: 'warning',
                message: expect.stringMatching(
                    /^Contrast ratio \d+\.\d+:1 below WCAG AA \(4\.5:1\) for color "#94a3b8" on background "#f8fafc"$/,
                ),
                suggestion: 'Darken text color or lighten background to meet minimum contrast',
                element: '<p>',
            },
        ]);
    });

    it('passes high contrast text', async () => {
        const ctx = makeContext(`<html><body>
            <style>.high { color: #0f172a; background-color: #ffffff; }</style>
            <p class="high">Easy to read</p>
        </body></html>`);
        const findings = await validateContrast(ctx);
        expect(findings).toEqual([]);
    });

    it('skips elements without both color and background', async () => {
        const ctx = makeContext(`<html><body>
            <style>.partial { color: #94a3b8; }</style>
            <p class="partial">No bg</p>
        </body></html>`);
        const findings = await validateContrast(ctx);
        expect(findings).toEqual([]);
    });

    it('uses lower threshold for large text', async () => {
        const ctx = makeContext(`<html><body>
            <style>.large { color: #64748b; background-color: #ffffff; font-size: 24px; }</style>
            <h1 class="large">Big heading</h1>
        </body></html>`);
        const findings = await validateContrast(ctx);
        expect(findings).toEqual([]);
    });
});

/** DL#272 — caret-contrast: a text field's own caret colour below 3:1 against its background. */
describe('DL#272 caret-contrast', () => {
    const SUGGESTION =
        'Use a caret colour with at least 3:1 against the field background, or leave caret-color as auto.';

    function caretFinding(
        ratio: string,
        caret: string,
        background: string,
        tag = 'input',
    ): JayHtmlValidationFinding {
        return {
            severity: 'warning',
            message: `Caret contrast ${ratio}:1 below 3:1 (WCAG 1.4.11) for caret-color "${caret}" on background "${background}"`,
            suggestion: SUGGESTION,
            element: `<${tag}>`,
        };
    }

    async function caretFindings(
        html: string,
        ctxOverrides: Partial<JayHtmlValidationContext> = {},
    ) {
        const findings = await validateContrast({ ...makeContext(html), ...ctxOverrides });
        return findings.filter((f) => f.message.startsWith('Caret contrast'));
    }

    function page(css: string, body: string): string {
        return `<html><body><style>${css}</style>${body}</body></html>`;
    }

    it('fires on a light caret on a white field', async () => {
        expect(
            await caretFindings(
                page('input{caret-color:#d0d0d0;background-color:#ffffff}', '<input>'),
            ),
        ).toEqual([caretFinding('1.5', '#d0d0d0', '#ffffff')]);
    });

    it.each([
        ['#ddd', '1.4'],
        ['rgb(208, 208, 208)', '1.5'],
        ['hsl(0 0% 80%)', '1.6'],
        ['rgba(0, 0, 0, 0.1)', '1.3'],
    ])('parses caret-color %s', async (caret, ratio) => {
        expect(
            await caretFindings(page(`input{caret-color:${caret};background:#fff}`, '<input>')),
        ).toEqual([caretFinding(ratio, caret, '#fff')]);
    });

    it('passes a caret with enough contrast', async () => {
        expect(
            await caretFindings(
                page('input{caret-color:#1a56db;background-color:#fff}', '<input>'),
            ),
        ).toEqual([]);
    });

    it.each([
        ['auto', 'input{caret-color:auto;background:#fff}'],
        ['currentColor', 'input{caret-color:currentColor;background:#fff}'],
        ['the text colour', 'input{color:#d0d0d0;caret-color:#d0d0d0;background:#fff}'],
        [
            'a transparent caret (DL#271 caret-hidden)',
            'input{caret-color:transparent;background:#fff}',
        ],
        ['an unparsed colour', 'input{caret-color:oklch(0.9 0 0);background:#fff}'],
        ['no background', 'input{caret-color:#d0d0d0}'],
        [
            'a semi-transparent background',
            'input{caret-color:#d0d0d0;background-color:rgba(255,255,255,0.5)}',
        ],
        ['a background image', 'input{caret-color:#d0d0d0;background:url(x.png) #fff}'],
        [
            'an allow comment',
            'input{caret-color:#d0d0d0 /* design-system: allow */;background:#fff}',
        ],
    ])('skips %s', async (_label, css) => {
        expect(await caretFindings(page(css, '<input>'))).toEqual([]);
    });

    it.each([['<input type="checkbox">'], ['<button>Go</button>'], ['<div>Not editable</div>']])(
        'skips %s (no text caret)',
        async (body) => {
            expect(
                await caretFindings(
                    page('input,button,div{caret-color:#d0d0d0;background:#fff}', body),
                ),
            ).toEqual([]);
        },
    );

    it.each([
        ['<textarea></textarea>', 'textarea'],
        ['<div contenteditable>x</div>', 'div'],
        ['<input type="search">', 'input'],
    ])('checks %s', async (body, tag) => {
        expect(
            await caretFindings(
                page('textarea,div,input{caret-color:#d0d0d0;background:#fff}', body),
            ),
        ).toEqual([caretFinding('1.5', '#d0d0d0', '#fff', tag)]);
    });

    it('inherits the caret colour from an ancestor', async () => {
        expect(
            await caretFindings(
                page(
                    '.form{caret-color:#d0d0d0} input{background-color:#ffffff}',
                    '<div class="form"><input></div>',
                ),
            ),
        ).toEqual([caretFinding('1.5', '#d0d0d0', '#ffffff')]);
    });

    it('takes the background from an ancestor', async () => {
        expect(
            await caretFindings(
                page(
                    'input{caret-color:#d0d0d0} .card{background-color:#ffffff}',
                    '<div class="card"><input></div>',
                ),
            ),
        ).toEqual([caretFinding('1.5', '#d0d0d0', '#ffffff')]);
    });

    it('resolves var() through the cascade', async () => {
        expect(
            await caretFindings(
                page(
                    ':root{--caret:#d0d0d0} input{caret-color:var(--caret);background:#fff}',
                    '<input>',
                ),
            ),
        ).toEqual([caretFinding('1.5', '#d0d0d0', '#fff')]);
    });

    it('does not run without require-contrast-aa (no DESIGN.md)', async () => {
        expect(
            await caretFindings(page('input{caret-color:#d0d0d0;background:#fff}', '<input>'), {
                filePath: '/tmp/no-design-md-project/page.jay-html',
                projectRoot: '/tmp/no-design-md-project',
            }),
        ).toEqual([]);
    });
});
