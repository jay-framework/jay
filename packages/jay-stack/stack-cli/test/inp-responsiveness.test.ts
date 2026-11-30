import { describe, it, expect } from 'vitest';
import path from 'path';
import { existsSync, readFileSync } from 'fs';
import { findInpWarnings, maskSource } from '../lib/inp-responsiveness';
import { validateJayFiles } from '../lib/validate';

/** Design Log #249 — INP responsiveness validations (TS rules). */

const GUIDE = 'See agent-kit/developer/responsiveness-guide.md';
const SUPPRESS = 'Suppress with // jay-inp: allow on the same line.';

function dialogWarning(line: number, callee: string): string {
    return (
        `page.ts:${line} — inp/blocking-dialog: "${callee}(" blocks the main thread and hurts INP; ` +
        `use an in-app dialog driven by ViewState. ${SUPPRESS} ${GUIDE}`
    );
}

function timeoutWarning(line: number): string {
    return (
        `page.ts:${line} — inp/settimeout-zero-yield: setTimeout(…, 0) queues behind all other tasks; ` +
        `yield with scheduler.yield() (with fallback). ${SUPPRESS} ${GUIDE}`
    );
}

/** Wraps handler body lines in a named constructor passed by name, the usual page layout. */
function namedPage(handlerBody: string[]): string {
    return [
        'function Page(props, refs) {', // 1
        '    refs.save.onclick(async () => {', // 2
        ...handlerBody.map((l) => '        ' + l), // 3..
        '    });',
        '    return { render: () => ({}) };',
        '}',
        'export const page = makeJayStackComponent()',
        '    .withInteractive(Page);',
    ].join('\n');
}

describe('inp/blocking-dialog', () => {
    it('flags confirm( in an inline interactive constructor', () => {
        const src = [
            'export const page = makeJayStackComponent()',
            '    .withInteractive(function (props, refs) {',
            "        refs.a.onclick(() => confirm('x'));",
            '        return { render: () => ({}) };',
            '    });',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(3, 'confirm')]);
    });

    it('flags confirm( in a named constructor defined above withInteractive(Page)', () => {
        expect(findInpWarnings(namedPage(["confirm('x');"]), 'page.ts')).toEqual([
            dialogWarning(3, 'confirm'),
        ]);
    });

    it('flags alert( in a named arrow constructor', () => {
        const src = [
            'const Page = (props, refs) => {',
            "    refs.a.onclick(() => alert('hi'));",
            '    return { render: () => ({}) };',
            '};',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'alert')]);
    });

    it('flags a typed const function-expression constructor', () => {
        const src = [
            'const Page: Ctor<P> = function (props, refs) {',
            "    refs.a.onclick(() => confirm('x'));",
            '    return { render: () => ({}) };',
            '};',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'confirm')]);
    });

    it('flags an exported async function constructor', () => {
        const src = [
            'export async function Page(props, refs) {',
            "    refs.a.onclick(() => confirm('x'));",
            '    return { render: () => ({}) };',
            '}',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'confirm')]);
    });

    it('does not scan withFastRender functions', () => {
        const src = [
            "function renderFast() { confirm('x'); }",
            'function Page(props, refs) { return { render: () => ({}) }; }',
            'export const page = makeJayStackComponent()',
            '    .withFastRender(renderFast)',
            '    .withInteractive(Page);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([]);
    });

    it('ignores foo.confirm(', () => {
        expect(findInpWarnings(namedPage(["foo.confirm('x');"]), 'page.ts')).toEqual([]);
    });

    it('flags window.confirm(', () => {
        expect(findInpWarnings(namedPage(["window.confirm('x');"]), 'page.ts')).toEqual([
            dialogWarning(3, 'window.confirm'),
        ]);
    });

    it('honours // jay-inp: allow on the same line', () => {
        expect(
            findInpWarnings(namedPage(["window.confirm('x'); // jay-inp: allow"]), 'page.ts'),
        ).toEqual([]);
    });

    it('ignores strings, comments and declarations named confirm', () => {
        const body = [
            "const msg = 'Please confirm (y/n)';",
            '// confirm( later',
            '/* alert(1) */',
            'const api = { confirm() { return 1; } };',
            'class X { confirm(): void { } }',
            'function confirm() { return 1; }',
        ];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([]);
    });

    it('flags confirm( used as a condition', () => {
        const body = ["if (confirm('x')) {", '}', "if (!confirm('y')) return;"];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([
            dialogWarning(3, 'confirm'),
            dialogWarning(5, 'confirm'),
        ]);
    });

    it('ignores confirm( inside a regex literal and a nested template', () => {
        const body = ['const ok = /confirm\\(/.test(s);', 'const t = `${ `confirm(` }`;'];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([]);
    });

    /**
     * Bug: a division after a postfix ++/-- was read as the start of a regex literal, so the masker
     * blanked the rest of the line and hid a real dialog call.
     * Found in: independent review of the INP branch (masker regex-preceder set).
     * Expected: one blocking-dialog warning. Actual: no warning.
     */
    it('flags confirm( after a division that follows a postfix ++', () => {
        const body = ['let a = 1;', "a++ / 2; confirm('x'); const y = 3 / 4;"];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([dialogWarning(4, 'confirm')]);
    });

    it('flags confirm( after a division that follows a postfix --', () => {
        const body = ['let a = 1;', "a-- / 2; confirm('x');"];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([dialogWarning(4, 'confirm')]);
    });

    /**
     * Bug: a constructor name containing `$` was put into a RegExp unescaped, so it never resolved
     * and the constructor was not scanned.
     * Found in: independent review of the INP branch (findNamedFunctionSpan).
     * Expected: one blocking-dialog warning. Actual: no warning.
     */
    it('flags confirm( in a constructor whose name contains $', () => {
        const src = [
            'function $Page(props, refs) {', // 1
            "    refs.save.onclick(() => confirm('x'));", // 2
            '    return { render: () => ({}) };',
            '}',
            'export const page = makeJayStackComponent().withInteractive($Page);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'confirm')]);
    });

    /**
     * Bug: a dialog in a ternary's "then" branch was read as a method declaration, because the
     * declaration check let `: ...` run on to the next `{` anywhere in the file.
     * Found in: independent review of PR #219 (DECLARATION_AFTER_PARAMS).
     * Expected: one blocking-dialog warning each. Actual: no warning.
     */
    it('flags confirm( in the then-branch of a ternary', () => {
        const body = ["const ok = dirty ? confirm('Discard?') : true;", 'if (ok) { go(); }'];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([dialogWarning(3, 'confirm')]);
    });

    it('flags confirm( in a ternary whose else-branch is an object literal', () => {
        const body = ["const choice = ok ? confirm('a') : { a: 1 };"];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([dialogWarning(3, 'confirm')]);
    });

    it('still ignores a method declaration named confirm with a return type', () => {
        const body = [
            'const dialog = {',
            "    confirm(message: string): boolean { return message !== ''; },",
            '};',
        ];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([]);
    });

    /**
     * Bug: a function constructor with an object type in its return type was never scanned —
     * the return type's `{` was taken for the function body.
     * Found in: independent review of PR #219 (findFunctionBody).
     * Expected: one blocking-dialog warning each. Actual: no warning.
     */
    it('flags alert( in a function constructor with an object return type', () => {
        const src = [
            'function Inter(props: P, refs: R): { render: () => {} } {', // 1
            "    refs.done.onclick(() => alert('done'));", // 2
            '    return { render: () => ({}) };',
            '}',
            'export const page = makeJayStackComponent().withInteractive(Inter);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'alert')]);
    });

    it('flags alert( in a function constructor with a generic object return type', () => {
        const src = [
            'function Inter(props: P, refs: R): Ret<{ a: number }> {', // 1
            "    refs.done.onclick(() => alert('done'));", // 2
            '    return { render: () => ({}) };',
            '}',
            'export const page = makeJayStackComponent().withInteractive(Inter);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'alert')]);
    });

    /**
     * Bug: a function-valued const with an object type in its return type was never scanned — the
     * `=>` inside the return type was taken for the constructor's arrow.
     * Found in: independent review of PR #219 (findArrowBody).
     * Expected: one blocking-dialog warning. Actual: no warning.
     */
    it('flags alert( in an arrow constructor with an object return type', () => {
        const src = [
            'const Page = (props: P, refs: R): { render: () => {} } => {', // 1
            "    refs.done.onclick(() => alert('done'));", // 2
            '    return { render: () => ({}) };',
            '};',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'alert')]);
    });

    it('scans nothing when the file has no withInteractive', () => {
        const src = "function renderFast() { confirm('x'); setTimeout(r, 0); }";
        expect(findInpWarnings(src, 'page.ts')).toEqual([]);
    });
});

describe('inp/settimeout-zero-yield', () => {
    it.each([
        ['setTimeout(r, 0);'],
        ['setTimeout(() => doWork(), 0);'],
        ['setTimeout(() => fn(a, b), 0);'],
        ['await new Promise(r => setTimeout(r, 0));'],
    ])('flags %s', (code) => {
        expect(findInpWarnings(namedPage([code]), 'page.ts')).toEqual([timeoutWarning(3)]);
    });

    it.each([
        ['setTimeout(r, 0.0);'],
        ['setTimeout(r, -0);'],
        ['setTimeout(r, 100);'],
        ['setTimeout(r);'],
        ['setTimeout(r, delay);'],
    ])('does not flag %s', (code) => {
        expect(findInpWarnings(namedPage([code]), 'page.ts')).toEqual([]);
    });

    it('honours // jay-inp: allow', () => {
        expect(
            findInpWarnings(namedPage(['setTimeout(r, 0); // jay-inp: allow']), 'page.ts'),
        ).toEqual([]);
    });
});

describe('maskSource', () => {
    it('keeps length and line count', () => {
        const src = "a('x\\'y'); // c\n/* b\n */ const t = `q${ `z` }w`; /re\\/[/]x/g.test(s);\n";
        const masked = maskSource(src);
        expect(masked.length).toBe(src.length);
        expect(masked.split('\n').length).toBe(src.split('\n').length);
    });

    it('blanks string, comment and regex text but keeps template expressions', () => {
        const masked = maskSource("f('confirm(') // alert(\nx = `a${ g(1) }b` + /p(/g");
        const blank = (n: number) => ' '.repeat(n);
        expect(masked).toBe(
            `f('${blank(8)}') ${blank(9)}\nx = \`${blank(1)}\${ g(1) }${blank(1)}\` + /${blank(2)}/g`,
        );
    });
});

/**
 * Bug: the masker copied the source by code point but indexed it by UTF-16 unit, so every
 * character outside the Basic Multilingual Plane (emoji) shifted the masking by one.
 * Found in: independent review of PR #219 (SourceMasker constructor).
 * Expected: masked text keeps the source length, strings after emoji stay masked, and a call after
 * an emoji comment is still found. Actual: shorter output, a false warning and a missed one.
 */
describe('maskSource with characters outside the BMP', () => {
    it('keeps the length of a source that contains emoji', () => {
        const source = "const done = '✅ Saved 🎉🎉'; // 🎉 note\nconst t = `🎉 ${x}`;";
        expect(maskSource(source).length).toEqual(source.length);
    });

    it('does not report alert( inside a string that follows emoji', () => {
        const body = [
            "const done = '✅ Saved 🎉🎉🎉🎉🎉🎉';",
            "const help = 'alert(s) are disabled';",
        ];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([]);
    });

    it('reports confirm( on the line after an emoji comment', () => {
        const body = ['// 🎉🎉🎉🎉🎉🎉 celebrate', "confirm('Discard?');"];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([dialogWarning(4, 'confirm')]);
    });
});

describe('real fake-shop product page', () => {
    const pagePath = path.resolve(
        __dirname,
        '../../../../examples/jay-stack/fake-shop/src/pages/products/[slug]/page.ts',
    );

    it('finds nothing in the page as committed', () => {
        expect(findInpWarnings(readFileSync(pagePath, 'utf-8'), 'page.ts')).toEqual([]);
    });

    it('finds a confirm( planted in the named constructor handler', () => {
        const lines = readFileSync(pagePath, 'utf-8').split('\n');
        const handlerLine = lines.findIndex((l) => l.includes('refs.addToCart.onclick('));
        expect(handlerLine).toBeGreaterThan(-1);
        lines.splice(handlerLine + 1, 0, "        if (!confirm('Add?')) return;");
        expect(findInpWarnings(lines.join('\n'), 'page.ts')).toEqual([
            dialogWarning(handlerLine + 2, 'confirm'),
        ]);
    });
});

describe('jay-stack validate integration', () => {
    const fixtures = path.resolve(__dirname, 'fixtures/inp-responsiveness');

    it('reports INP warnings next to the unchanged DOM-access warning', async () => {
        const result = await validateJayFiles({ path: path.join(fixtures, 'page-warnings') });
        const pageWarnings = result.warnings.filter((w) => w.file.endsWith('page.jay-html'));
        expect(pageWarnings.map((w) => w.message)).toEqual([
            'page.ts:3 — Direct DOM access "document.querySelector" — use Jay refs instead. ' +
                'Suppress with // jay-dom: allow on the same line. ' +
                'See agent-kit/developer/component-refs.md',
            dialogWarning(4, 'confirm'),
            timeoutWarning(5),
        ]);
    });
});

/**
 * Bug: every .jay-html in a folder falls back to the same page.ts, so a shared page.ts was scanned
 * once per jay-html and each INP warning was reported several times.
 * Found in: independent review of PR #219 (validate.ts INP call).
 * Expected: each warning once. Actual: once per jay-html file in the folder.
 */
describe('jay-stack validate with two jay-html files sharing one page.ts', () => {
    it('reports each INP warning once', async () => {
        const fixtures = path.resolve(__dirname, 'fixtures/inp-responsiveness');
        const result = await validateJayFiles({ path: path.join(fixtures, 'shared-page-ts') });
        const inpWarnings = result.warnings
            .map((w) => w.message)
            .filter((message) => message.includes(' — inp/'));
        expect(inpWarnings).toEqual([dialogWarning(4, 'confirm'), timeoutWarning(5)]);
    });
});

describe('guide pointers', () => {
    it('every INP message points to an existing agent-kit guide', () => {
        const messages = [dialogWarning(1, 'confirm'), timeoutWarning(1)];
        for (const msg of messages) {
            const guide = /See agent-kit\/(\S+)$/.exec(msg)![1];
            expect(existsSync(path.resolve(__dirname, '../agent-kit-template', guide))).toBe(true);
        }
    });
});

/** Round-3 review follow-ups (Design Log #249, Implementation Results). */
describe('round-3 review follow-ups', () => {
    /**
     * Bug: `return /'/` was read as division, so `'` opened a string and hid the rest of the line.
     * Expected: the regex is masked and the confirm( after it is reported.
     */
    it('reads a regex after the return keyword as a regex, not a string', () => {
        const body = ["const isQuote = (s) => { return /'/.test(s) && confirm('x'); };"];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([dialogWarning(3, 'confirm')]);
    });

    /**
     * Bug: a function-typed const annotation `(p) => R` was cut at the `=` of its `=>`,
     * so the body was looked up inside the type.
     */
    it('resolves a const whose type annotation is a function type', () => {
        const src = [
            'const Page: (p: P, r: R) => { render: () => {} } = function (props, refs) {',
            "    refs.a.onclick(() => confirm('x'));",
            '    return { render: () => ({}) };',
            '};',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'confirm')]);
    });

    describe('expression-bodied arrow constructor ends at the end of its expression', () => {
        it('does not scan the code after the expression', () => {
            const src = [
                'const Page = (props, refs) => wire(refs);',
                "function other() { confirm('x'); }",
                'export const page = makeJayStackComponent().withInteractive(Page);',
            ].join('\n');
            expect(findInpWarnings(src, 'page.ts')).toEqual([]);
        });

        it('scans the whole expression, across lines', () => {
            const src = [
                'const Page = (props, refs) =>',
                "    wire(refs, () => confirm('x'));",
                "function other() { alert('y'); }",
                'export const page = makeJayStackComponent().withInteractive(Page);',
            ].join('\n');
            expect(findInpWarnings(src, 'page.ts')).toEqual([dialogWarning(2, 'confirm')]);
        });
    });

    it('scans the constructor of every .withInteractive( call in the file', () => {
        const src = [
            "function A(props, refs) { confirm('a'); }",
            'function B(props, refs) { setTimeout(r, 0); }',
            "function C(props, refs) { alert('not interactive'); }",
            'export const a = makeJayStackComponent().withInteractive(A);',
            'export const b = makeJayStackComponent().withInteractive(B);',
        ].join('\n');
        expect(findInpWarnings(src, 'page.ts')).toEqual([
            dialogWarning(1, 'confirm'),
            timeoutWarning(2),
        ]);
    });

    it('keeps line numbers right after multi-line comments and templates', () => {
        const body = ['/* one', '   two */', 'const t = `a', 'b ${x} c', 'd`;', "confirm('x');"];
        expect(findInpWarnings(namedPage(body), 'page.ts')).toEqual([dialogWarning(8, 'confirm')]);
    });
});
