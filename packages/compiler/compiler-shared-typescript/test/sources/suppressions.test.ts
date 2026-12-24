import { parseAllowDirective, parseSource } from '../../lib';

function suppressedLines(code: string, file = '/project/page.ts') {
    const { suppressions } = parseSource(file, code, '/project');
    return Object.fromEntries(
        [...suppressions].map(([line, list]) => [
            line,
            list.map(({ rule, reason }) => (reason ? `${rule} (${reason})` : rule)),
        ]),
    );
}

describe('parseAllowDirective', () => {
    it.each([
        [' jay-allow: dom/direct-access', [{ rule: 'dom/direct-access' }]],
        ['jay-allow:a/b,c/d', [{ rule: 'a/b' }, { rule: 'c/d' }]],
        [' jay-allow: a/b -- offscreen export ', [{ rule: 'a/b', reason: 'offscreen export' }]],
        [' jay-allow: a/b --', [{ rule: 'a/b' }]],
        [' jay-allow:', 'malformed'],
        [' jay-allow', 'malformed'],
        [' jay-allow: direct-access', 'malformed'],
        [' jay-allow: a/b because I say so', 'malformed'],
        [' see jay-allow: a/b', undefined],
        [' jay-allowed', undefined],
        [' jay-allow-list', undefined],
    ])('%s', (text, expected) => {
        expect(parseAllowDirective(text)).toEqual(expected);
    });
});

describe('ParsedSource.suppressions', () => {
    it('a trailing comment covers its own line only', () => {
        expect(suppressedLines('a(); // jay-allow: x/y\nb();')).toEqual({ 1: ['x/y'] });
    });

    it('a comment alone on its line covers the next code line', () => {
        expect(suppressedLines('a();\n// jay-allow: x/y -- why\n\n// note\nb();')).toEqual({
            5: ['x/y (why)'],
        });
    });

    it('stacked comments cover the same line', () => {
        expect(
            suppressedLines('// jay-allow: x/y\n// jay-allow: x/z\nb(); // jay-allow: q/r'),
        ).toEqual({ 3: ['x/y', 'x/z', 'q/r'] });
    });

    it('reads block comments', () => {
        expect(suppressedLines('/* jay-allow: x/y */ a();\nb(/* jay-allow: x/z */);')).toEqual({
            1: ['x/y'],
            2: ['x/z'],
        });
    });

    it('reads a comment inside a call and at the end of a block', () => {
        expect(
            suppressedLines('f(() => {\n  // jay-allow: x/y\n  a();\n  // jay-allow: x/z\n});'),
        ).toEqual({ 3: ['x/y'], 5: ['x/z'] });
    });

    it('ignores strings, templates, regular expressions and JSX text', () => {
        expect(
            suppressedLines(
                [
                    "a('// jay-allow: x/y');",
                    'b(`',
                    '// jay-allow: x/y',
                    '`);',
                    'c(/\\/\\/ jay-allow: x/);',
                    'd(<p>// jay-allow: x/y</p>);',
                ].join('\n'),
                '/project/page.tsx',
            ),
        ).toEqual({});
    });

    it('reads comments in a .js file, after JSDoc and a shebang', () => {
        expect(
            suppressedLines(
                '#!/usr/bin/env node\n/** @param {string} a */\nexport function f(a) {\n  g(a); // jay-allow: x/y\n}',
                '/project/page.js',
            ),
        ).toEqual({ 4: ['x/y'] });
    });

    it('handles CRLF', () => {
        expect(suppressedLines('// jay-allow: x/y\r\na(); // jay-allow: x/z\r\n')).toEqual({
            2: ['x/y', 'x/z'],
        });
    });
});
