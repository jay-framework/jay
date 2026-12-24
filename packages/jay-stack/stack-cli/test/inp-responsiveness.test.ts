import { describe, it, expect } from 'vitest';
import path from 'path';
import { existsSync, readFileSync } from 'fs';
import { parseSource } from '@jay-framework/compiler-shared-typescript';
import { findInpWarnings } from '../lib/inp-responsiveness';
import type { CodeFinding } from '../lib/code-findings';
import { validateJayFiles } from '../lib/validate';

/** Design Log #249 — INP responsiveness validations (TS rules). */

const GUIDE = 'See agent-kit/developer/responsiveness-guide.md.';

const STACK_IMPORT = "import { makeJayStackComponent } from '@jay-framework/fullstack-component';";

/** The import goes last, so line numbers are those of `code`. */
function inpWarnings(code: string): CodeFinding[] {
    return findInpWarnings(parseSource('/project/page.ts', `${code}\n${STACK_IMPORT}`, '/project'));
}

function warning(line: number, rule: string, message: string): CodeFinding {
    return { severity: 'warning', rule, location: { file: 'page.ts', line }, message };
}

function dialogWarning(line: number, callee: string): CodeFinding {
    return warning(
        line,
        'inp/blocking-dialog',
        `"${callee}(" blocks the main thread and hurts INP; ` +
            `use an in-app dialog driven by ViewState. ${GUIDE}`,
    );
}

function timeoutWarning(line: number): CodeFinding {
    return warning(
        line,
        'inp/settimeout-zero-yield',
        'setTimeout(…, 0) queues behind all other tasks; ' +
            `yield with scheduler.yield() (with fallback). ${GUIDE}`,
    );
}

/** What `validate` reports for a finding in `file`. */
function reported(file: string, { rule, location, message }: CodeFinding) {
    return {
        file,
        line: location.line,
        rule,
        message: `${message} Suppress with // jay-allow: ${rule} on the same line or the line above.`,
    };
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
        expect(inpWarnings(src)).toEqual([dialogWarning(3, 'confirm')]);
    });

    it('flags confirm( in a named constructor defined above withInteractive(Page)', () => {
        expect(inpWarnings(namedPage(["confirm('x');"]))).toEqual([dialogWarning(3, 'confirm')]);
    });

    it('flags alert( in a named arrow constructor', () => {
        const src = [
            'const Page = (props, refs) => {',
            "    refs.a.onclick(() => alert('hi'));",
            '    return { render: () => ({}) };',
            '};',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'alert')]);
    });

    it('flags a typed const function-expression constructor', () => {
        const src = [
            'const Page: Ctor<P> = function (props, refs) {',
            "    refs.a.onclick(() => confirm('x'));",
            '    return { render: () => ({}) };',
            '};',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'confirm')]);
    });

    it('flags an exported async function constructor', () => {
        const src = [
            'export async function Page(props, refs) {',
            "    refs.a.onclick(() => confirm('x'));",
            '    return { render: () => ({}) };',
            '}',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'confirm')]);
    });

    it('does not scan withFastRender functions', () => {
        const src = [
            "function renderFast() { confirm('x'); }",
            'function Page(props, refs) { return { render: () => ({}) }; }',
            'export const page = makeJayStackComponent()',
            '    .withFastRender(renderFast)',
            '    .withInteractive(Page);',
        ].join('\n');
        expect(inpWarnings(src)).toEqual([]);
    });

    it('ignores foo.confirm(', () => {
        expect(inpWarnings(namedPage(["foo.confirm('x');"]))).toEqual([]);
    });

    it('flags window.confirm(', () => {
        expect(inpWarnings(namedPage(["window.confirm('x');"]))).toEqual([
            dialogWarning(3, 'confirm'),
        ]);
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
        expect(inpWarnings(namedPage(body))).toEqual([]);
    });

    it('flags confirm( used as a condition', () => {
        const body = ["if (confirm('x')) {", '}', "if (!confirm('y')) return;"];
        expect(inpWarnings(namedPage(body))).toEqual([
            dialogWarning(3, 'confirm'),
            dialogWarning(5, 'confirm'),
        ]);
    });

    it('ignores confirm( inside a regex literal and a nested template', () => {
        const body = ['const ok = /confirm\\(/.test(s);', 'const t = `${ `confirm(` }`;'];
        expect(inpWarnings(namedPage(body))).toEqual([]);
    });

    /**
     * Bug: a division after a postfix ++/-- was read as the start of a regex literal, so the masker
     * blanked the rest of the line and hid a real dialog call.
     * Found in: independent review of the INP branch (masker regex-preceder set).
     * Expected: one blocking-dialog warning. Actual: no warning.
     */
    it('flags confirm( after a division that follows a postfix ++', () => {
        const body = ['let a = 1;', "a++ / 2; confirm('x'); const y = 3 / 4;"];
        expect(inpWarnings(namedPage(body))).toEqual([dialogWarning(4, 'confirm')]);
    });

    it('flags confirm( after a division that follows a postfix --', () => {
        const body = ['let a = 1;', "a-- / 2; confirm('x');"];
        expect(inpWarnings(namedPage(body))).toEqual([dialogWarning(4, 'confirm')]);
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
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'confirm')]);
    });

    /**
     * Bug: a dialog in a ternary's "then" branch was read as a method declaration, because the
     * declaration check let `: ...` run on to the next `{` anywhere in the file.
     * Found in: independent review of PR #219 (DECLARATION_AFTER_PARAMS).
     * Expected: one blocking-dialog warning each. Actual: no warning.
     */
    it('flags confirm( in the then-branch of a ternary', () => {
        const body = ["const ok = dirty ? confirm('Discard?') : true;", 'if (ok) { go(); }'];
        expect(inpWarnings(namedPage(body))).toEqual([dialogWarning(3, 'confirm')]);
    });

    it('flags confirm( in a ternary whose else-branch is an object literal', () => {
        const body = ["const choice = ok ? confirm('a') : { a: 1 };"];
        expect(inpWarnings(namedPage(body))).toEqual([dialogWarning(3, 'confirm')]);
    });

    it('still ignores a method declaration named confirm with a return type', () => {
        const body = [
            'const dialog = {',
            "    confirm(message: string): boolean { return message !== ''; },",
            '};',
        ];
        expect(inpWarnings(namedPage(body))).toEqual([]);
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
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'alert')]);
    });

    it('flags alert( in a function constructor with a generic object return type', () => {
        const src = [
            'function Inter(props: P, refs: R): Ret<{ a: number }> {', // 1
            "    refs.done.onclick(() => alert('done'));", // 2
            '    return { render: () => ({}) };',
            '}',
            'export const page = makeJayStackComponent().withInteractive(Inter);',
        ].join('\n');
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'alert')]);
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
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'alert')]);
    });

    it('scans nothing when the file has no withInteractive', () => {
        const src = "function renderFast() { confirm('x'); setTimeout(r, 0); }";
        expect(inpWarnings(src)).toEqual([]);
    });
});

/** DL#284 Q12, and what the text scan could not see. */
describe('constructors and globals', () => {
    it('scans makeJayComponent constructors', () => {
        const src = [
            "import { makeJayComponent } from '@jay-framework/component';",
            'function Card(props, refs) {',
            "    refs.a.onclick(() => alert('hi'));",
            '}',
            'export const card = makeJayComponent(render, Card);',
        ].join('\n');
        expect(inpWarnings(src)).toEqual([dialogWarning(3, 'alert')]);
    });

    it('scans a generic arrow constructor', () => {
        const src = [
            'const Page = <T,>(props: T, refs) => {',
            "    refs.a.onclick(() => alert('hi'));",
            '};',
            'export const page = makeJayStackComponent().withInteractive(Page);',
        ].join('\n');
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'alert')]);
    });

    it('ignores a confirm that is not the global one', () => {
        expect(inpWarnings(namedPage(['const confirm = useDialog();', "confirm('x');"]))).toEqual(
            [],
        );
        expect(
            inpWarnings("import { confirm } from './dialog';\n" + namedPage(["confirm('x');"])),
        ).toEqual([]);
    });

    it('ignores a setTimeout method of another object', () => {
        expect(inpWarnings(namedPage(['clock.setTimeout(r, 0);']))).toEqual([]);
    });
});

describe('inp/settimeout-zero-yield', () => {
    it.each([
        ['setTimeout(r, 0);'],
        ['setTimeout(() => doWork(), 0);'],
        ['setTimeout(() => fn(a, b), 0);'],
        ['await new Promise(r => setTimeout(r, 0));'],
    ])('flags %s', (code) => {
        expect(inpWarnings(namedPage([code]))).toEqual([timeoutWarning(3)]);
    });

    it.each([
        ['setTimeout(r, 0.0);'],
        ['setTimeout(r, -0);'],
        ['setTimeout(r, 100);'],
        ['setTimeout(r);'],
        ['setTimeout(r, delay);'],
    ])('does not flag %s', (code) => {
        expect(inpWarnings(namedPage([code]))).toEqual([]);
    });
});

/**
 * Bug: the masker copied the source by code point but indexed it by UTF-16 unit, so every
 * character outside the Basic Multilingual Plane (emoji) shifted the masking by one.
 * Found in: independent review of PR #219 (SourceMasker constructor).
 * Expected: masked text keeps the source length, strings after emoji stay masked, and a call after
 * an emoji comment is still found. Actual: shorter output, a false warning and a missed one.
 */
describe('findInpWarnings with characters outside the BMP', () => {
    it('does not report alert( inside a string that follows emoji', () => {
        const body = [
            "const done = '✅ Saved 🎉🎉🎉🎉🎉🎉';",
            "const help = 'alert(s) are disabled';",
        ];
        expect(inpWarnings(namedPage(body))).toEqual([]);
    });

    it('reports confirm( on the line after an emoji comment', () => {
        const body = ['// 🎉🎉🎉🎉🎉🎉 celebrate', "confirm('Discard?');"];
        expect(inpWarnings(namedPage(body))).toEqual([dialogWarning(4, 'confirm')]);
    });
});

describe('real fake-shop product page', () => {
    const pagePath = path.resolve(
        __dirname,
        '../../../../examples/jay-stack/fake-shop/src/pages/products/[slug]/page.ts',
    );

    it('finds nothing in the page as committed', () => {
        expect(inpWarnings(readFileSync(pagePath, 'utf-8'))).toEqual([]);
    });

    it('finds a confirm( planted in the named constructor handler', () => {
        const lines = readFileSync(pagePath, 'utf-8').split('\n');
        const handlerLine = lines.findIndex((l) => l.includes('refs.addToCart.onclick('));
        expect(handlerLine).toBeGreaterThan(-1);
        lines.splice(handlerLine + 1, 0, "        if (!confirm('Add?')) return;");
        expect(inpWarnings(lines.join('\n'))).toEqual([dialogWarning(handlerLine + 2, 'confirm')]);
    });
});

/** The page.ts warnings of a run on one of the fixture projects. */
async function pageCodeWarnings(project: string) {
    const root = path.resolve(__dirname, 'fixtures/inp-responsiveness', project);
    const result = await validateJayFiles({ path: root, projectRoot: root });
    return result.warnings.filter((w) => w.file === 'page.ts');
}

const DOM_WARNING: CodeFinding = {
    severity: 'warning',
    rule: 'dom/direct-access',
    location: { file: 'page.ts', line: 3 },
    message:
        'Direct DOM access "document.querySelector" — use Jay refs instead. ' +
        'See agent-kit/developer/component-refs.md.',
};

describe('jay-stack validate integration', () => {
    it('reports INP warnings next to the DOM-access warning', async () => {
        expect(await pageCodeWarnings('page-warnings')).toEqual([
            reported('page.ts', DOM_WARNING),
            reported('page.ts', dialogWarning(4, 'confirm')),
            reported('page.ts', timeoutWarning(5)),
        ]);
    });

    /**
     * Bug: every .jay-html in a folder falls back to the same page.ts, so a shared page.ts was scanned
     * once per jay-html and each INP warning was reported several times.
     * Found in: independent review of PR #219 (validate.ts INP call).
     * Expected: each warning once. Actual: once per jay-html file in the folder.
     */
    it('reports each warning once when two jay-html files share one page.ts', async () => {
        expect(await pageCodeWarnings('shared-page-ts')).toEqual([
            reported('page.ts', DOM_WARNING),
            reported('page.ts', dialogWarning(4, 'confirm')),
            reported('page.ts', timeoutWarning(5)),
        ]);
    });
});

describe('guide pointers', () => {
    it('every INP message points to an existing agent-kit guide', () => {
        const messages = [dialogWarning(1, 'confirm'), timeoutWarning(1)];
        for (const { message } of messages) {
            const guide = /See agent-kit\/(\S+)\.$/.exec(message)![1];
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
        expect(inpWarnings(namedPage(body))).toEqual([dialogWarning(3, 'confirm')]);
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
        expect(inpWarnings(src)).toEqual([dialogWarning(2, 'confirm')]);
    });

    describe('expression-bodied arrow constructor ends at the end of its expression', () => {
        it('does not scan the code after the expression', () => {
            const src = [
                'const Page = (props, refs) => wire(refs);',
                "function other() { confirm('x'); }",
                'export const page = makeJayStackComponent().withInteractive(Page);',
            ].join('\n');
            expect(inpWarnings(src)).toEqual([]);
        });

        it('scans the whole expression, across lines', () => {
            const src = [
                'const Page = (props, refs) =>',
                "    wire(refs, () => confirm('x'));",
                "function other() { alert('y'); }",
                'export const page = makeJayStackComponent().withInteractive(Page);',
            ].join('\n');
            expect(inpWarnings(src)).toEqual([dialogWarning(2, 'confirm')]);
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
        expect(inpWarnings(src)).toEqual([dialogWarning(1, 'confirm'), timeoutWarning(2)]);
    });

    it('keeps line numbers right after multi-line comments and templates', () => {
        const body = ['/* one', '   two */', 'const t = `a', 'b ${x} c', 'd`;', "confirm('x');"];
        expect(inpWarnings(namedPage(body))).toEqual([dialogWarning(8, 'confirm')]);
    });
});
