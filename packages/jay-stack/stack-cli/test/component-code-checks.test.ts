import path from 'path';
import { parseSource } from '@jay-framework/compiler-shared-typescript';
import {
    checkDirectDocumentAccess,
    checkRawHtmlSinks,
    checkScrollLock,
    checkTouchListeners,
} from '../lib/component-code-checks';
import type { CodeFinding } from '../lib/code-findings';
import { validateJayFiles } from '../lib/validate';

/** DL#284 — built-in checks on component code (rules of DL#242, #244 and #248). */

const parse = (code: string | string[], file = 'page.ts') =>
    parseSource(`/project/${file}`, [code].flat().join('\n'), '/project');

/** `line: <the quoted code in the message>` for each finding. */
const summary = (findings: CodeFinding[]) =>
    findings.map(
        ({ location, message }) =>
            `${location.line}: ${/(?:"|via )(.+?)(?:"|\. Use)/.exec(message)![1]}`,
    );

describe('dom/direct-access', () => {
    const check = (code: string | string[]) => summary(checkDirectDocumentAccess(parse(code)));

    it('gives the full finding', () => {
        const source = parse("\ndocument.querySelector('.x');", 'src/lib/dom.js');
        expect(checkDirectDocumentAccess(source)).toEqual([
            {
                severity: 'warning',
                rule: 'dom/direct-access',
                location: { file: 'src/lib/dom.js', line: 2 },
                message:
                    'Direct DOM access "document.querySelector" — use Jay refs instead. ' +
                    'See agent-kit/developer/component-refs.md.',
            },
        ]);
    });

    it.each([
        ["document.getElementById('x')", 'document.getElementById'],
        ["document.querySelectorAll('x')", 'document.querySelectorAll'],
        ["document.getElementsByClassName('x')", 'document.getElementsByClassName'],
        ["document.createElement('x')", 'document.createElement'],
        ["document.addEventListener('x', f)", 'document.addEventListener'],
        ["document?.querySelector('x')", 'document.querySelector'],
        ["window.document.querySelector('x')", 'document.querySelector'],
        ["const d = document; d.querySelector('x')", 'document.querySelector'],
        ['const { body } = document; body.appendChild(x)', 'document.body.appendChild'],
    ])('warns on %s', (code, access) => {
        expect(check(code)).toEqual([`1: ${access}`]);
    });

    it.each([
        ['a comment', "// document.getElementById('x')"],
        ['a string', "const s = 'document.getElementById(x)';"],
        ['a local named document', "const document = open(); document.querySelector('x');"],
        ['a parameter named document', "(document) => document.querySelector('x')"],
        ['a property named document', "frame.document.querySelector('x')"],
        ['another element', "el.querySelector('x')"],
        ['another document property', 'document.title'],
        ['a type', 'type Q = typeof document.querySelector;'],
        ['a popstate listener on window', "window.addEventListener('popstate', close);"],
    ])('is silent on %s', (_, code) => {
        expect(check(code)).toEqual([]);
    });

    it('warns once per line', () => {
        expect(check("document.body.appendChild(document.createElement('x'));")).toEqual([
            '1: document.body.appendChild',
        ]);
    });
});

describe('dom/body-style-overflow (DL#244)', () => {
    const check = (code: string) =>
        summary(checkScrollLock(parse(code), { hasA11yValidator: false }));

    it('points to the focus guide only when a11y-validator is installed', () => {
        const source = parse("document.body.style.overflow = 'hidden';");
        const finding = {
            severity: 'warning',
            rule: 'dom/body-style-overflow',
            location: { file: 'page.ts', line: 1 },
        };
        const message =
            'Scroll lock via document.body.style.overflow. Use <dialog>.showModal() with CSS ' +
            'html:has(dialog:modal) { overflow: hidden }.';
        expect(checkScrollLock(source, { hasA11yValidator: false })).toEqual([
            { ...finding, message },
        ]);
        expect(checkScrollLock(source, { hasA11yValidator: true })).toEqual([
            { ...finding, message: `${message} See agent-kit/designer/focus-and-dialogs.md.` },
        ]);
    });

    it.each([
        ["document.body.style.overflowY = 'hidden';", 'document.body.style.overflowY'],
        [
            "document.documentElement.style.overflowX = 'hidden';",
            'document.documentElement.style.overflowX',
        ],
        ["document.body.style['overflow'] = 'hidden';", 'document.body.style.overflow'],
        ["document.body.style[`overflow`] = 'hidden';", 'document.body.style.overflow'],
        [
            "document.documentElement.style['overflow-y'] = 'hidden';",
            'document.documentElement.style.overflow-y',
        ],
        [
            "document.body.style.setProperty('overflow', 'hidden');",
            "document.body.style.setProperty('overflow', …)",
        ],
        [
            "document.documentElement.style.setProperty('overflow-y', 'hidden');",
            "document.documentElement.style.setProperty('overflow-y', …)",
        ],
        ["const { style } = document.body; style.overflow = '';", 'document.body.style.overflow'],
    ])('warns on %s', (code, access) => {
        expect(check(code)).toEqual([`1: ${access}`]);
    });

    it.each([
        ["el.style.overflow = 'hidden';"],
        ["document.body.style.color = 'red';"],
        ["document.body.style.setProperty('color', 'red');"],
    ])('is silent on %s', (code) => {
        expect(check(code)).toEqual([]);
    });
});

describe('gesture/swipe-touch-listener (DL#248)', () => {
    const check = (code: string | string[]) => summary(checkTouchListeners(parse(code)));

    it('gives the full finding', () => {
        const source = parse("const x = 1;\nrefs.card.addEventListener('touchmove', onMove);");
        expect(checkTouchListeners(source)).toEqual([
            {
                severity: 'warning',
                rule: 'gesture/swipe-touch-listener',
                location: { file: 'page.ts', line: 2 },
                message:
                    'Touch listener "addEventListener(\'touchmove\')" — build swipes with CSS ' +
                    'scroll-snap, or pointer events for drag. ' +
                    'See agent-kit/developer/component-refs.md#gestures.',
            },
        ]);
    });

    it('warns on listeners, ref handlers and assignments', () => {
        expect(
            check([
                'el.addEventListener("touchstart", f);',
                "el.addEventListener('touchcancel', f);",
                'refs.x.ontouchend(() => {});',
                'refs.x.ontouchstart$((e) => e);',
                'refs.x',
                '    .ontouchcancel(() => {});',
                'el.ontouchstart = (e) => {};',
                "el['ontouchend']=onEnd;",
            ]),
        ).toEqual([
            "1: addEventListener('touchstart')",
            "2: addEventListener('touchcancel')",
            '3: ontouchend(',
            '4: ontouchstart$(',
            '6: ontouchcancel(',
            '7: ontouchstart =',
            '8: ontouchend =',
        ]);
    });

    it('is silent on pointer events, comparisons, comments and strings', () => {
        expect(
            check([
                "refs.handle.addEventListener('pointermove', onDrag);",
                "el.removeEventListener('touchmove', f);",
                'if (el.ontouchmove == null || el.ontouchcancel === handler) {}',
                "// don't use addEventListener('touchstart', …)",
                "/* refs.x.addEventListener('touchmove', f) */",
                'const hint = "addEventListener(\'touchstart\'";',
                'const docs = `refs.x.ontouchend(() => {})`;',
            ]),
        ).toEqual([]);
    });
});

describe('html/raw-sink (DL#242)', () => {
    const check = (code: string | string[]) => summary(checkRawHtmlSinks(parse(code)));

    it('gives the full finding', () => {
        expect(checkRawHtmlSinks(parse('el.innerHTML = html;'))).toEqual([
            {
                severity: 'warning',
                rule: 'html/raw-sink',
                location: { file: 'page.ts', line: 1 },
                message:
                    'Raw HTML sink "innerHTML =". Use a text binding, or an html-content tag with ' +
                    'data sanitized at the source. See agent-kit/developer/html-safety.md.',
            },
        ]);
    });

    it('warns on every sink', () => {
        expect(
            check([
                'el.outerHTML = html;',
                'el.innerHTML += html;',
                "el.insertAdjacentHTML('beforeend', html);",
                'document.write(html);',
                'window.document.writeln(html);',
            ]),
        ).toEqual([
            '1: outerHTML =',
            '2: innerHTML +=',
            '3: insertAdjacentHTML(',
            '4: document.write(',
            '5: document.writeln(',
        ]);
    });

    it('is silent on a computed property that only shares the name', () => {
        expect(check(['el[innerHTML] = html;', 'el[insertAdjacentHTML](html);'])).toEqual([]);
    });

    it('is silent on reads, comments, strings and a local document', () => {
        expect(
            check([
                'if (el.innerHTML === html) return;',
                '// el.innerHTML = html',
                "log('el.innerHTML = html');",
                '((document) => document.write(html))(file);',
            ]),
        ).toEqual([]);
    });
});

describe('jay-stack validate with two jay-html files sharing one page.ts', () => {
    it('reports each touch-listener and DOM-access warning once', async () => {
        const root = path.resolve(__dirname, 'fixtures/validate/swipe-shared-page-ts');
        const result = await validateJayFiles({ path: root, projectRoot: root });
        expect(
            result.warnings
                .filter((w) => w.file === 'page.ts')
                .map(({ line, rule }) => `${line} ${rule}`),
        ).toEqual(['2 dom/direct-access', '3 gesture/swipe-touch-listener']);
    });
});
