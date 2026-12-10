import {
    escapeForGrammar,
    escapeForJsString,
    escapeStaticAttrForJs,
    protectBraceEntities,
    restoreBraceSentinelsInCode,
    restoreBraceSentinelsInText,
} from '../../lib/jay-target/string-literal-escaping';

describe('string literal escaping (DL#250)', () => {
    describe('escapeForGrammar', () => {
        it('escapes backslash, single quote and backtick', () => {
            expect(escapeForGrammar("a\\b 'c' `d`")).toEqual("a\\\\b \\'c\\' \\`d\\`");
        });

        it('keeps whitespace raw so the grammar can collapse it', () => {
            expect(escapeForGrammar('first\n  second\r\n')).toEqual('first\n  second\r\n');
        });

        it('leaves double quotes and dollar signs untouched', () => {
            expect(escapeForGrammar('say "hi" $5')).toEqual('say "hi" $5');
        });
    });

    describe('escapeForJsString', () => {
        it('escapes backslash, single quote, newlines and line separators', () => {
            expect(escapeForJsString("a\\b 'c'\n\r  ")).toEqual(
                "a\\\\b \\'c\\'\\n\\r\\u2028\\u2029",
            );
        });
    });

    describe('escapeStaticAttrForJs', () => {
        it('HTML-encodes ampersand and double quote before escaping for JS', () => {
            expect(escapeStaticAttrForJs('it\'s "a" & \\b')).toEqual(
                "it\\'s &quot;a&quot; &amp; \\\\b",
            );
        });
    });
});

describe('preformatted text and literal braces (DL#262)', () => {
    describe('escapeForGrammar with preserveWhitespace', () => {
        it('escapes newlines and tabs, and every space after the first in a run', () => {
            expect(escapeForGrammar('a\n    b\tc d', { preserveWhitespace: true })).toEqual(
                'a\\n \\x20\\x20\\x20b\\tc d',
            );
        });

        it('leaves whitespace inside a binding as binding syntax', () => {
            expect(escapeForGrammar('x:  {  name  }\n', { preserveWhitespace: true })).toEqual(
                'x: \\x20{  name  }\\n',
            );
        });

        it('applies the DL#250 escapes before the whitespace escapes', () => {
            expect(escapeForGrammar("'\\'\n", { preserveWhitespace: true })).toEqual(
                "\\'\\\\\\'\\n",
            );
        });
    });

    describe('brace entities', () => {
        it('protects every form of an encoded brace, and only those', () => {
            const protectedText = protectBraceEntities(
                '&#123;&#x7b;&#X7B;&#0123;&lbrace;&lcub; &#125;&#x7d;&rbrace;&rcub; &amp; {x}',
            );
            expect(restoreBraceSentinelsInText(protectedText)).toEqual('{{{{{{ }}}} &amp; {x}');
        });

        it('restores the sentinels in code as JS escapes, so `$` cannot open `${`', () => {
            expect(restoreBraceSentinelsInCode(protectBraceEntities('$&#123;x&#125;'))).toEqual(
                '$\\u007Bx\\u007D',
            );
        });
    });
});
